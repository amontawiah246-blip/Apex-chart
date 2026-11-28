import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Star, X } from 'lucide-react';
import type { SymbolInfo, WatchlistItem } from '../../types/trading';
import { fetchBinanceSymbols } from '../../services/binanceApi';
import { fetchDerivSymbols } from '../../services/derivApi';

interface SymbolSearchModalProps {
  open: boolean;
  mode: 'switch' | 'compare' | 'watchlist';
  watchlist: WatchlistItem[];
  onClose: () => void;
  onSelect: (sym: SymbolInfo) => void;
  onToggleWatchlist: (sym: SymbolInfo) => void;
}

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  open,
  mode,
  watchlist,
  onClose,
  onSelect,
  onToggleWatchlist,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'crypto' | 'synthetics' | 'forex' | 'commodities'>('all');
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || symbols.length > 0) return;
    setLoading(true);
    Promise.all([
      fetchBinanceSymbols().catch(() => []),
      fetchDerivSymbols().catch(() => []),
    ])
      .then(([b, d]) => {
        // Put popular USDT pairs and Deriv synthetics near top
        const priority = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'R_100', 'R_75', '1HZ100V', 'frxEURUSD', 'frxXAUUSD'];
        const combined = [...b, ...d];
        combined.sort((a, c) => {
          const ia = priority.indexOf(a.symbol);
          const ic = priority.indexOf(c.symbol);
          if (ia !== -1 && ic !== -1) return ia - ic;
          if (ia !== -1) return -1;
          if (ic !== -1) return 1;
          if (a.quoteAsset === 'USDT' && c.quoteAsset !== 'USDT') return -1;
          if (c.quoteAsset === 'USDT' && a.quoteAsset !== 'USDT') return 1;
          return a.symbol.localeCompare(c.symbol);
        });
        setSymbols(combined);
      })
      .finally(() => setLoading(false));
  }, [open, symbols.length]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return symbols
      .filter((s) => {
        if (filter !== 'all' && s.category !== filter) return false;
        if (!q) return true;
        return (
          s.symbol.toLowerCase().includes(q) ||
          s.displayName.toLowerCase().includes(q) ||
          (s.marketDisplay || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [symbols, query, filter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/55 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl mx-4 rounded-xl bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#1E2634]">
          <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            {mode === 'compare'
              ? 'Compare / Overlay Symbol'
              : mode === 'watchlist'
              ? 'Add Symbol to Watchlist'
              : 'Symbol Search'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-[#1E2634] flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search BTCUSDT, ETH, Volatility 100, EUR/USD, Gold..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
          />
          {loading && <RefreshCw className="w-4 h-4 text-[#2962FF] animate-spin" />}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-200 dark:border-[#1E2634] overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All Markets' },
              { id: 'crypto', label: 'Binance Crypto' },
              { id: 'synthetics', label: 'Deriv Synthetics' },
              { id: 'forex', label: 'Forex' },
              { id: 'commodities', label: 'Commodities' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-2.5 py-1 text-xs rounded whitespace-nowrap transition-colors ${
                filter === t.id
                  ? 'bg-[#2962FF] text-white font-medium'
                  : 'text-slate-600 dark:text-[#8A94A6] hover:bg-slate-100 dark:hover:bg-[#191F2D]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2634]/70">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {loading ? 'Loading live exchange instruments...' : 'No matching symbols found.'}
            </div>
          ) : (
            filtered.map((s) => {
              const starred = watchlist.some(
                (w) => w.provider === s.provider && w.symbol === s.symbol
              );
              return (
                <div
                  key={`${s.provider}:${s.symbol}`}
                  onClick={() => {
                    onSelect(s);
                    onClose();
                  }}
                  className="flex items-center justify-between px-4 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#191F2D] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      title={starred ? 'Remove from Watchlist' : 'Add to Watchlist'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(s);
                      }}
                      className={`p-1 rounded ${
                        starred ? 'text-amber-400' : 'text-slate-400 hover:text-amber-400'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${starred ? 'fill-amber-400' : ''}`} />
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {s.symbol}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#8A94A6] truncate">
                        {s.displayName}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {s.marketDisplay}
                    </div>
                    <div className="text-[10px] text-slate-400 capitalize">{s.category}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
