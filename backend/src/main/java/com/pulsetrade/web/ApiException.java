package com.pulsetrade.web;

import com.pulsetrade.model.Models.FieldIssue;
import java.util.List;
import org.springframework.http.HttpStatus;

/** Domain error mapped to an RFC 7807 problem by {@link GlobalExceptionHandler}. */
public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;
    private final String title;
    private final List<FieldIssue> errors;
    private final boolean retryAfter;

    public ApiException(HttpStatus status, String code, String title, String detail,
                        List<FieldIssue> errors, boolean retryAfter) {
        super(detail);
        this.status = status;
        this.code = code;
        this.title = title;
        this.errors = errors;
        this.retryAfter = retryAfter;
    }

    public HttpStatus status() { return status; }
    public String code() { return code; }
    public String title() { return title; }
    public List<FieldIssue> errors() { return errors; }
    public boolean retryAfter() { return retryAfter; }

    public static ApiException validation(List<FieldIssue> errors) {
        return new ApiException(HttpStatus.BAD_REQUEST, "validation-error", "Validation failed",
                "Request parameters are invalid.", errors, false);
    }

    public static ApiException stockNotFound(String symbol) {
        return new ApiException(HttpStatus.NOT_FOUND, "stock-not-found", "Stock not found",
                "Symbol '" + symbol + "' is not supported.", null, false);
    }

    public static ApiException watchlistItemNotFound(String symbol) {
        return new ApiException(HttpStatus.NOT_FOUND, "watchlist-item-not-found", "Watchlist item not found",
                "Symbol '" + symbol + "' is not in your watchlist.", null, false);
    }

    public static ApiException watchlistDuplicate(String symbol) {
        return new ApiException(HttpStatus.CONFLICT, "watchlist-duplicate", "Symbol already in watchlist",
                "Symbol '" + symbol + "' is already in your watchlist.", null, false);
    }

    public static ApiException watchlistNotFound(String id) {
        return new ApiException(HttpStatus.NOT_FOUND, "watchlist-not-found", "Watchlist not found",
                "Watchlist '" + id + "' was not found.", null, false);
    }

    public static ApiException watchlistNameDuplicate(String name) {
        return new ApiException(HttpStatus.CONFLICT, "watchlist-name-duplicate", "Watchlist name already exists",
                "Watchlist '" + name + "' already exists.", null, false);
    }

    public static ApiException quotesUnavailable(String detail) {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "quotes-unavailable", "Quotes unavailable",
                detail, null, true);
    }

    public static ApiException invalidCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "invalid-credentials", "Invalid credentials",
                "Invalid username or password.", null, false);
    }

    public static ApiException unauthorized(String detail) {
        return new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized", "Authentication required",
                detail != null && !detail.isBlank() ? detail : "Authentication is required to access this resource.",
                null, false);
    }

    public static ApiException tradeNotFound(long id) {
        return new ApiException(HttpStatus.NOT_FOUND, "trade-not-found", "Trade not found",
                "Trade '" + id + "' was not found.", null, false);
    }

    public static ApiException reportNotFound(String market) {
        return new ApiException(HttpStatus.NOT_FOUND, "report-not-found", "Report not found",
                "No daily report found for market '" + market + "'.", null, false);
    }
}
