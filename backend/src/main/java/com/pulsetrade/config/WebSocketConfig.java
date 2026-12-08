package com.pulsetrade.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulsetrade.auth.AuthPrincipal;
import com.pulsetrade.auth.JwtService;
import com.pulsetrade.service.StockService;
import java.security.Principal;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.converter.MessageConverter;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;

/** STOMP endpoint {@code /ws}, simple broker on {@code /topic}, app prefix {@code /app}, with RBAC. */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {
    private static final Pattern VIP_TOPIC =
            Pattern.compile("^/topic/(?:quotes|depth)/vip/([^/]+)$");
    private static final Pattern SYMBOL_TOPIC =
            Pattern.compile("^/topic/(?:quotes|depth|candles)/([^/]+)(?:/[^/]+)?$");

    private final String[] origins;
    private final ObjectMapper mapper;
    private final StockService stocks;
    private final JwtService jwtService;

    public WebSocketConfig(@Value("${pulsetrade.cors.allowed-origins:http://localhost:5173}") String[] origins,
                           ObjectMapper mapper, StockService stocks, JwtService jwtService) {
        this.origins = origins;
        this.mapper = mapper;
        this.stocks = stocks;
        this.jwtService = jwtService;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws").setAllowedOriginPatterns(origins);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        ThreadPoolTaskScheduler heartbeat = new ThreadPoolTaskScheduler();
        heartbeat.setPoolSize(1);
        heartbeat.setThreadNamePrefix("ws-heartbeat-");
        heartbeat.initialize();
        registry.setApplicationDestinationPrefixes("/app");
        registry.enableSimpleBroker("/topic")
                .setHeartbeatValue(new long[] {10000, 10000})
                .setTaskScheduler(heartbeat);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.setSendTimeLimit(10_000).setSendBufferSizeLimit(512 * 1024);
    }

    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.taskExecutor().queueCapacity(1024);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> message, MessageChannel channel) {
                StompHeaderAccessor acc = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
                if (acc == null) {
                    return message;
                }
                if (StompCommand.CONNECT.equals(acc.getCommand())) {
                    String authHeader = acc.getFirstNativeHeader("Authorization");
                    if (authHeader == null) {
                        authHeader = acc.getFirstNativeHeader("authorization");
                    }
                    AuthPrincipal principal = jwtService.resolvePrincipal(authHeader);
                    acc.setUser(principal);
                    return message;
                }
                if (StompCommand.SUBSCRIBE.equals(acc.getCommand()) && acc.getDestination() != null) {
                    String dest = acc.getDestination();
                    if (dest.startsWith("/topic/quotes/vip/") || dest.startsWith("/topic/depth/vip/")) {
                        Principal user = acc.getUser();
                        boolean isAdmin = (user instanceof AuthPrincipal ap) && ap.isAdmin();
                        if (!isAdmin) {
                            throw new MessageDeliveryException("access-denied");
                        }
                        Matcher vipMatch = VIP_TOPIC.matcher(dest);
                        if (!vipMatch.matches() || stocks.find(vipMatch.group(1).toUpperCase()).isEmpty()) {
                            throw new MessageDeliveryException("unknown-symbol");
                        }
                    } else {
                        Matcher m = SYMBOL_TOPIC.matcher(dest);
                        if (m.matches() && stocks.find(m.group(1).toUpperCase()).isEmpty()) {
                            throw new MessageDeliveryException("unknown-symbol");
                        }
                    }
                }
                return message;
            }
        });
    }

    @Override
    public boolean configureMessageConverters(List<MessageConverter> converters) {
        MappingJackson2MessageConverter c = new MappingJackson2MessageConverter();
        c.setObjectMapper(mapper);
        c.setContentTypeResolver(new org.springframework.messaging.converter.DefaultContentTypeResolver() {
            {
                setDefaultMimeType(MimeTypeUtils.APPLICATION_JSON);
            }
        });
        converters.add(c);
        return false;
    }
}
