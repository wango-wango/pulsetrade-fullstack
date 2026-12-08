package com.pulsetrade;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

/**
 * End-to-end test against real Postgres + Redis. Skipped (not failed) when Docker is unavailable.
 * Runs in the failsafe phase ({@code mvn verify}).
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        // keep the simulator quiet so Redis quote state is deterministic
        "pulsetrade.simulator.tick-interval-ms=3600000",
        "pulsetrade.simulator.initial-delay-ms=3600000"
})
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class PulseTradeIT {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Container
    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("pulsetrade.mode", () -> "simulator");
        r.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        r.add("spring.datasource.username", POSTGRES::getUsername);
        r.add("spring.datasource.password", POSTGRES::getPassword);
        r.add("spring.data.redis.host", REDIS::getHost);
        r.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    }

    @Autowired
    TestRestTemplate http;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    StringRedisTemplate redis;
    @Autowired
    ObjectMapper mapper;

    private JsonNode json(String body) throws Exception {
        return mapper.readTree(body);
    }

    @Test
    @Order(1)
    void flywayMigrationsApplied() {
        Integer applied = jdbc.queryForObject(
                "SELECT count(*) FROM flyway_schema_history WHERE success", Integer.class);
        assertThat(applied).isGreaterThanOrEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stocks", Integer.class)).isGreaterThan(0);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM watchlists WHERE id = '00000000-0000-0000-0000-0000000000a1'",
                Integer.class)).isEqualTo(1);
    }

    @Test
    @Order(2)
    void candlesAreAscendingAndRespectLimit() throws Exception {
        ResponseEntity<String> res =
                http.getForEntity("/api/v1/stocks/AAPL/candles?interval=1D&limit=25", String.class);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode body = json(res.getBody());
        assertThat(body.get("symbol").asText()).isEqualTo("AAPL");
        assertThat(body.get("interval").asText()).isEqualTo("1D");
        assertThat(body.get("count").asInt()).isEqualTo(25);
        JsonNode candles = body.get("candles");
        assertThat(candles).hasSize(25);
        List<Long> times = new ArrayList<>();
        candles.forEach(c -> times.add(c.get("time").asLong()));
        assertThat(times).isSorted();
        assertThat(times).doesNotHaveDuplicates();
        assertThat(times.get(times.size() - 1)).isLessThanOrEqualTo(Instant.now().getEpochSecond() + 86400);
    }

    @Test
    @Order(3)
    void candleValidationAndUnknownSymbol() {
        assertThat(http.getForEntity("/api/v1/stocks/AAPL/candles?limit=5000", String.class)
                .getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(http.getForEntity("/api/v1/stocks/ZZZZ/candles", String.class)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    @Order(4)
    void watchlistAddDuplicateAndDelete() throws Exception {
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        HttpEntity<String> req = new HttpEntity<>("{\"symbol\":\"AAPL\"}", h);

        ResponseEntity<String> created = http.postForEntity("/api/v1/watchlists/items", req, String.class);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(json(created.getBody()).get("symbol").asText()).isEqualTo("AAPL");

        ResponseEntity<String> dup = http.postForEntity("/api/v1/watchlists/items", req, String.class);
        assertThat(dup.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        JsonNode list = json(http.getForObject("/api/v1/watchlists", String.class));
        assertThat(list.get("items").toString()).contains("AAPL");

        http.delete("/api/v1/watchlists/items/AAPL");
        JsonNode after = json(http.getForObject("/api/v1/watchlists", String.class));
        assertThat(after.get("items").toString()).doesNotContain("AAPL");

        ResponseEntity<String> missing =
                http.exchange("/api/v1/watchlists/items/AAPL", org.springframework.http.HttpMethod.DELETE,
                        null, String.class);
        assertThat(missing.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    @Order(5)
    void quoteEndpointReadsRedisSnapshot() throws Exception {
        ResponseEntity<String> none = http.getForEntity("/api/v1/quotes/MSFT", String.class);
        assertThat(none.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);

        String quote = "{\"symbol\":\"AAPL\",\"seq\":7,\"timestamp\":\"2025-01-01T00:00:00Z\","
                + "\"price\":225.5,\"bid\":225.49,\"ask\":225.51,\"spread\":0.02,\"bidSize\":100,"
                + "\"askSize\":100,\"open\":224,\"high\":226,\"low\":223,\"prevClose\":224.5,"
                + "\"change\":1.0,\"changePercent\":0.45,\"volume\":1000,\"marketCap\":1,\"currency\":\"USD\"}";
        redis.opsForValue().set("quote:AAPL", quote);

        ResponseEntity<String> res = http.getForEntity("/api/v1/quotes/AAPL", String.class);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode q = json(res.getBody());
        assertThat(q.get("symbol").asText()).isEqualTo("AAPL");
        assertThat(q.get("price").asDouble()).isEqualTo(225.5);
        assertThat(q.get("seq").asLong()).isEqualTo(7);
    }
}
