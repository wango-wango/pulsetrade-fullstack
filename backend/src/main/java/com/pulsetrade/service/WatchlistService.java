package com.pulsetrade.service;

import com.pulsetrade.model.Models.AddWatchlistItemRequest;
import com.pulsetrade.model.Models.FieldIssue;
import com.pulsetrade.model.Models.Stock;
import com.pulsetrade.model.Models.Watchlist;
import com.pulsetrade.model.Models.WatchlistItem;
import com.pulsetrade.repo.WatchlistRepository;
import com.pulsetrade.web.ApiException;
import com.pulsetrade.web.Symbols;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

/** Watchlist operations for the seeded demo user (default + multi-watchlist CRUD). */
@Service
public class WatchlistService {
    public static final UUID DEFAULT_USER_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    public static final UUID DEFAULT_WATCHLIST_ID = UUID.fromString("00000000-0000-0000-0000-0000000000a1");

    private final WatchlistRepository repo;
    private final StockService stocks;

    public WatchlistService(WatchlistRepository repo, StockService stocks) {
        this.repo = repo;
        this.stocks = stocks;
    }

    public Watchlist get() {
        return getById(DEFAULT_WATCHLIST_ID);
    }

    public Watchlist getById(UUID id) {
        String name = repo.findName(id).orElseThrow(() -> ApiException.watchlistNotFound(id.toString()));
        return new Watchlist(id, name, repo.findItems(id));
    }

    public List<Watchlist> listAll() {
        return repo.findAllByUser(DEFAULT_USER_ID).stream()
                .map(row -> new Watchlist(row.id(), row.name(), repo.findItems(row.id())))
                .toList();
    }

    public Watchlist create(String rawName) {
        String name = rawName == null ? "" : rawName.trim();
        if (name.isEmpty()) {
            throw ApiException.validation(List.of(new FieldIssue("name", "must not be blank")));
        }
        var created = repo.create(DEFAULT_USER_ID, name)
                .orElseThrow(() -> ApiException.watchlistNameDuplicate(name));
        return new Watchlist(created.id(), created.name(), List.of());
    }

    public Watchlist rename(UUID id, String rawName) {
        String name = rawName == null ? "" : rawName.trim();
        if (name.isEmpty()) {
            throw ApiException.validation(List.of(new FieldIssue("name", "must not be blank")));
        }
        try {
            if (!repo.rename(id, name)) {
                throw ApiException.watchlistNotFound(id.toString());
            }
        } catch (DataIntegrityViolationException e) {
            throw ApiException.watchlistNameDuplicate(name);
        }
        return getById(id);
    }

    public void deleteWatchlist(UUID id) {
        if (DEFAULT_WATCHLIST_ID.equals(id)) {
            throw ApiException.validation(List.of(new FieldIssue("id", "cannot delete default watchlist")));
        }
        if (!repo.deleteWatchlist(id)) {
            throw ApiException.watchlistNotFound(id.toString());
        }
    }

    public WatchlistItem add(AddWatchlistItemRequest req) {
        return addItem(DEFAULT_WATCHLIST_ID, req);
    }

    public WatchlistItem addItem(UUID watchlistId, AddWatchlistItemRequest req) {
        if (repo.findName(watchlistId).isEmpty()) {
            throw ApiException.watchlistNotFound(watchlistId.toString());
        }
        Stock stock = stocks.get(req.symbol());
        return repo.insert(watchlistId, stock.symbol())
                .orElseThrow(() -> ApiException.watchlistDuplicate(stock.symbol()));
    }

    public void remove(String rawSymbol) {
        removeItem(DEFAULT_WATCHLIST_ID, rawSymbol);
    }

    public void removeItem(UUID watchlistId, String rawSymbol) {
        if (repo.findName(watchlistId).isEmpty()) {
            throw ApiException.watchlistNotFound(watchlistId.toString());
        }
        String symbol = Symbols.require(rawSymbol, "symbol");
        if (!repo.delete(watchlistId, symbol)) {
            throw ApiException.watchlistItemNotFound(symbol);
        }
    }
}
