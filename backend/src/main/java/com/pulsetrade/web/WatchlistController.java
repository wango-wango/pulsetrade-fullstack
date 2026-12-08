package com.pulsetrade.web;

import com.pulsetrade.model.Models.AddWatchlistItemRequest;
import com.pulsetrade.model.Models.CreateWatchlistRequest;
import com.pulsetrade.model.Models.RenameWatchlistRequest;
import com.pulsetrade.model.Models.Watchlist;
import com.pulsetrade.model.Models.WatchlistItem;
import com.pulsetrade.service.WatchlistService;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/watchlists")
public class WatchlistController {
    private final WatchlistService service;

    public WatchlistController(WatchlistService service) {
        this.service = service;
    }

    @GetMapping
    public Watchlist get() {
        return service.get();
    }

    @GetMapping("/all")
    public List<Watchlist> listAll() {
        return service.listAll();
    }

    @PostMapping
    public ResponseEntity<Watchlist> create(@Valid @RequestBody CreateWatchlistRequest req) {
        Watchlist created = service.create(req.name());
        return ResponseEntity.created(URI.create("/api/v1/watchlists/" + created.id())).body(created);
    }

    @PutMapping("/{id}")
    public Watchlist rename(@PathVariable UUID id, @Valid @RequestBody RenameWatchlistRequest req) {
        return service.rename(id, req.name());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        service.deleteWatchlist(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/items")
    public ResponseEntity<WatchlistItem> add(@Valid @RequestBody AddWatchlistItemRequest req) {
        WatchlistItem item = service.add(req);
        return ResponseEntity.created(URI.create("/api/v1/watchlists/items/" + item.symbol())).body(item);
    }

    @DeleteMapping("/items/{symbol}")
    public ResponseEntity<Void> remove(@PathVariable String symbol) {
        service.remove(symbol);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/items")
    public ResponseEntity<WatchlistItem> addItem(@PathVariable UUID id,
                                                 @Valid @RequestBody AddWatchlistItemRequest req) {
        WatchlistItem item = service.addItem(id, req);
        return ResponseEntity.created(URI.create("/api/v1/watchlists/" + id + "/items/" + item.symbol())).body(item);
    }

    @DeleteMapping("/{id}/items/{symbol}")
    public ResponseEntity<Void> removeItem(@PathVariable UUID id, @PathVariable String symbol) {
        service.removeItem(id, symbol);
        return ResponseEntity.noContent().build();
    }
}
