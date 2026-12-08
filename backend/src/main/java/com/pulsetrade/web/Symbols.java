package com.pulsetrade.web;

import com.pulsetrade.model.Models.FieldIssue;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

public final class Symbols {
    private static final Pattern FORMAT = Pattern.compile("^(\\^)?[A-Z0-9]{1,8}(\\.[A-Z]{2,3})?$");

    private Symbols() {}

    public static String pattern() {
        return FORMAT.pattern();
    }

    public static boolean isValid(String normalized) {
        return normalized != null && FORMAT.matcher(normalized).matches();
    }

    public static String normalize(String raw) {
        return raw == null ? null : raw.trim().toUpperCase(Locale.ROOT);
    }

    /** Uppercases and validates the format; throws 400 on mismatch. */
    public static String require(String raw, String field) {
        String s = normalize(raw);
        if (!isValid(s)) {
            throw ApiException.validation(List.of(new FieldIssue(field, "must match " + FORMAT.pattern())));
        }
        return s;
    }
}
