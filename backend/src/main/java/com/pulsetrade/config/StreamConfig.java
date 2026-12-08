package com.pulsetrade.config;

import com.pulsetrade.stream.MarketDataRouter;
import com.pulsetrade.stream.RedisQuotePublisher;
import com.pulsetrade.stream.RedisQuoteSubscriber;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.scheduling.annotation.EnableScheduling;

@Configuration
@EnableScheduling
public class StreamConfig {
    @Bean
    RedisMessageListenerContainer quoteListenerContainer(RedisConnectionFactory cf, RedisQuoteSubscriber subscriber) {
        RedisMessageListenerContainer c = new RedisMessageListenerContainer();
        c.setConnectionFactory(cf);
        c.addMessageListener(subscriber, List.of(
                new ChannelTopic(MarketDataRouter.PUBLIC_CHANNEL),
                new ChannelTopic(RedisQuotePublisher.LEGACY_CHANNEL),
                new ChannelTopic(MarketDataRouter.VIP_CHANNEL)
        ));
        return c;
    }
}
