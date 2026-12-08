package com.pulsetrade.sim;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Geometric Brownian Motion helpers. */
public final class Gbm {
    private Gbm() {}

    /**
     * One log-normal step: {@code price * exp((drift - vol^2/2) + vol * z)}. All parameters are per-step
     * (not annualised); {@code z} is a standard-normal draw.
     */
    public static double step(double price, double drift, double vol, double z) {
        return price * Math.exp((drift - 0.5 * vol * vol) + vol * z);
    }

    public static double round(double v, int scale) {
        return BigDecimal.valueOf(v).setScale(scale, RoundingMode.HALF_UP).doubleValue();
    }
}
