package com.pulsetrade.web;

import com.pulsetrade.model.Models.FieldIssue;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Maps all errors to RFC 7807 {@code application/problem+json} with timestamp/requestId/errors extensions. */
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);
    private static final String BASE = "https://pulsetrade.dev/problems/";

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ProblemDetail> api(ApiException ex, HttpServletRequest req) {
        return build(ex.status(), ex.code(), ex.title(), ex.getMessage(), req, ex.errors(), ex.retryAfter());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ProblemDetail> invalidBody(MethodArgumentNotValidException ex, HttpServletRequest req) {
        List<FieldIssue> errors = ex.getBindingResult().getFieldErrors().stream()
                .map(f -> new FieldIssue(f.getField(), String.valueOf(f.getDefaultMessage()))).toList();
        return build(HttpStatus.BAD_REQUEST, "validation-error", "Validation failed",
                "Request body is invalid.", req, errors, false);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ProblemDetail> mismatch(MethodArgumentTypeMismatchException ex, HttpServletRequest req) {
        Class<?> t = ex.getRequiredType();
        String msg = "must be a valid " + (t == null ? "value" : t.getSimpleName().toLowerCase());
        return build(HttpStatus.BAD_REQUEST, "validation-error", "Validation failed",
                "Request parameters are invalid.", req, List.of(new FieldIssue(ex.getName(), msg)), false);
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    ResponseEntity<ProblemDetail> missing(MissingServletRequestParameterException ex, HttpServletRequest req) {
        return build(HttpStatus.BAD_REQUEST, "validation-error", "Validation failed",
                "Request parameters are invalid.", req,
                List.of(new FieldIssue(ex.getParameterName(), "is required")), false);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ProblemDetail> unreadable(HttpMessageNotReadableException ex, HttpServletRequest req) {
        return build(HttpStatus.BAD_REQUEST, "validation-error", "Validation failed",
                "Malformed JSON request body.", req, null, false);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<ProblemDetail> method(HttpRequestMethodNotSupportedException ex, HttpServletRequest req) {
        return build(HttpStatus.METHOD_NOT_ALLOWED, "method-not-allowed", "Method not allowed",
                "Method '" + ex.getMethod() + "' is not supported for this resource.", req, null, false);
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<ProblemDetail> mediaType(HttpMediaTypeNotSupportedException ex, HttpServletRequest req) {
        return build(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported-media-type", "Unsupported media type",
                "Content type is not supported; use application/json.", req, null, false);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<ProblemDetail> noResource(NoResourceFoundException ex, HttpServletRequest req) {
        return build(HttpStatus.NOT_FOUND, "not-found", "Resource not found",
                "No resource at this path.", req, null, false);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> unexpected(Exception ex, HttpServletRequest req) {
        log.error("Unhandled exception for {}", req.getRequestURI(), ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "internal-error", "Internal server error",
                "An unexpected error occurred.", req, null, false);
    }

    private ResponseEntity<ProblemDetail> build(HttpStatus status, String code, String title, String detail,
                                                HttpServletRequest req, List<FieldIssue> errors,
                                                boolean retryAfter) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(status, detail);
        pd.setType(URI.create(BASE + code));
        pd.setTitle(title);
        pd.setInstance(URI.create(req.getRequestURI()));
        pd.setProperty("timestamp", Instant.now().truncatedTo(ChronoUnit.SECONDS).toString());
        Object rid = req.getAttribute(RequestIdFilter.ATTR);
        if (rid != null) {
            pd.setProperty("requestId", rid.toString());
        }
        if (errors != null && !errors.isEmpty()) {
            pd.setProperty("errors", errors);
        }
        ResponseEntity.BodyBuilder b = ResponseEntity.status(status).contentType(MediaType.APPLICATION_PROBLEM_JSON);
        if (retryAfter) {
            b.header("Retry-After", "1");
        }
        return b.body(pd);
    }
}
