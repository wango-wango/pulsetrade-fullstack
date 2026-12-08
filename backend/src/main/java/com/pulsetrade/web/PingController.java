package com.pulsetrade.web;

import java.util.Map;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;

/** Diagnostics: {@code /app/ping} replies on {@code /user/queue/pong}. */
@Controller
public class PingController {
    @MessageMapping("/ping")
    @SendToUser("/queue/pong")
    public Map<String, Object> ping() {
        return Map.of("pong", true, "timestamp", System.currentTimeMillis());
    }
}
