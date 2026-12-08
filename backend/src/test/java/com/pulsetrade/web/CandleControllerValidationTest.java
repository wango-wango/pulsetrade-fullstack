package com.pulsetrade.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pulsetrade.model.Models.CandleResponse;
import com.pulsetrade.service.CandleService;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(CandleController.class)
class CandleControllerValidationTest {
    @Autowired
    MockMvc mvc;

    @MockitoBean
    CandleService candleService;

    @Test
    void invalidIntervalAndLimitYieldProblemJsonWithErrors() throws Exception {
        mvc.perform(get("/api/v1/stocks/AAPL/candles?interval=5m&limit=5000").header("X-Request-Id", "req-1"))
                .andExpect(status().isBadRequest())
                .andExpect(header().string("Content-Type", MediaType.APPLICATION_PROBLEM_JSON_VALUE))
                .andExpect(header().string("X-Request-Id", "req-1"))
                .andExpect(jsonPath("$.type").value("https://pulsetrade.dev/problems/validation-error"))
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.requestId").value("req-1"))
                .andExpect(jsonPath("$.timestamp").exists())
                .andExpect(jsonPath("$.instance").value("/api/v1/stocks/AAPL/candles"))
                .andExpect(jsonPath("$.errors.length()").value(2))
                .andExpect(jsonPath("$.errors[0].field").value("interval"))
                .andExpect(jsonPath("$.errors[1].field").value("limit"));
    }

    @Test
    void invalidSymbolFormatIsRejected() throws Exception {
        mvc.perform(get("/api/v1/stocks/TOOLONGSYMBOL/candles"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("symbol"));
    }

    @Test
    void nonNumericLimitIsRejected() throws Exception {
        mvc.perform(get("/api/v1/stocks/AAPL/candles?limit=abc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("limit"));
    }

    @Test
    void validRequestUsesDefaultsAndGeneratesRequestId() throws Exception {
        Mockito.when(candleService.candles(Mockito.eq("AAPL"), Mockito.any(), Mockito.eq(100), Mockito.isNull()))
                .thenReturn(new CandleResponse("AAPL", "1D", 0, List.of()));
        mvc.perform(get("/api/v1/stocks/aapl/candles"))
                .andExpect(status().isOk())
                .andExpect(header().exists("X-Request-Id"))
                .andExpect(jsonPath("$.symbol").value("AAPL"))
                .andExpect(jsonPath("$.interval").value("1D"));
    }
}
