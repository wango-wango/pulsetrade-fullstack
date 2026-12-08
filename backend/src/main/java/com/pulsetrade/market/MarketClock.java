package com.pulsetrade.market;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import org.springframework.stereotype.Component;

/** Trading-hours clock for Taiwan market (Mon–Fri 09:00–13:30 Asia/Taipei). */
@Component
public class MarketClock {
    public static final ZoneId TAIPEI = ZoneId.of("Asia/Taipei");
    private static final LocalTime TW_OPEN = LocalTime.of(9, 0);
    private static final LocalTime TW_CLOSE = LocalTime.of(13, 30);

    private final Clock clock;

    public MarketClock() {
        this(Clock.system(TAIPEI));
    }

    public MarketClock(Clock clock) {
        this.clock = clock;
    }

    public boolean isTwTradingHours() {
        ZonedDateTime now = ZonedDateTime.now(clock).withZoneSameInstant(TAIPEI);
        DayOfWeek dow = now.getDayOfWeek();
        if (dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY) {
            return false;
        }
        LocalTime t = now.toLocalTime();
        return !t.isBefore(TW_OPEN) && !t.isAfter(TW_CLOSE);
    }
}
