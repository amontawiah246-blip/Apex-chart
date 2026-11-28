import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Calculator, Check, Plus, RefreshCw, Search, X } from 'lucide-react';
import type { SymbolInfo, WatchlistItem } from '../../types/trading';
import { fetchBinanceSymbols } from '../../services/binanceApi';
import { fetchDerivSymbols } from '../../services/derivApi';
import { inferProviderForToken, parseFormulaExpression } from '../../hooks/useChartData';

interface SymbolSearchModalProps {
  open: boolean;
  mode: 'switch' | 'compare' | 'watchlist';
  watchlist: WatchlistItem[];
  onClose: () => void;
  onSelect: (sym: SymbolInfo) => void;
  onToggleWatchlist: (sym: SymbolInfo) => void;
}

const FORMULA_EXAMPLES = [
  { expr: '=BTCUSDT/ETHUSDT', label: 'BTC / ETH Ratio' },
  { expr: '=frxXAUUSD/frxXAGUSD', label: 'Gold / Silver Ratio' },
  { expr: '=OTC_NDX/OTC_SPC', label: 'NQ / S&P 500 Spread Ratio' },
  { expr: '=1/frxEURUSD', label: 'USD / EUR Inverse' },
];

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  open,
  mode,
  watchlist,
  onClose,
  onSelect,
  onToggleWatchlist,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'crypto' | 'forex' | 'commodities' | 'indices' | 'synthetics'>('all');
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open || symbols.length > 0) return;
    setLoading(true);
    Promise.all([
      fetchBinanceSymbols().catch(() => []),
      fetchDerivSymbols().catch(() => []),
    ])
      .then(([b, d]) => {
        const priority = [
          'BTCUSDT',
          'ETHUSDT',
          'SOLUSDT',
          'OTC_NDX',
          'OTC_SPC',
          'OTC_DJI',
          'frxEURUSD',
          'frxGBPUSD',
          'frxUSDJPY',
          'frxXAUUSD',
          'frxXAGUSD',
          'R_100',
          'R_75',
          '1HZ100V',
          'BOOM1000',
          'CRASH1000',
          'BNBUSDT',
          'XRPUSDT',
        ];
        const combined = [...d, ...b];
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

  const parsedFormula = useMemo(() => {
    if (!query.trim().startsWith('=')) return null;
    return parseFormulaExpression(query);
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.startsWith('=')) return [];
    return symbols
      .filter((s) => {
        if (filter !== 'all' && s.category !== filter) return false;
        if (!q) return true;
        return (
          s.symbol.toLowerCase().includes(q) ||
          s.displayName.toLowerCase().includes(q) ||
          (s.marketDisplay || '').toLowerCase().includes(q) ||
          (s.submarketDisplay || '').toLowerCase().includes(q) ||
          (s.aliases || []).some((al) => al.toLowerCase().includes(q))
        );
      })
      .slice(0, 90);
  }, [symbols, query, filter]);

  const openFormula = (expr: string) => {
    const clean = expr.startsWith('=') ? expr.replace(/\s+/g, '') : `=${expr.replace(/\s+/g, '')}`;
    const pf = parseFormulaExpression(clean);
    if (!pf) return;
    const lhsProvider = inferProviderForToken(pf.lhs);
    onSelect({
      symbol: clean,
      displayName: clean.slice(1),
      provider: lhsProvider,
      category: lhsProvider === 'binance' ? 'crypto' : 'indices',
      precision: 4,
      marketDisplay: 'Spread Formula',
      isFormula: true,
    });
    onClose();
  };

  const title =
    mode === 'compare' ? 'Compare symbol' : mode === 'watchlist' ? 'Add to watchlist' : 'Symbol Search';

  const avatar = (sym: SymbolInfo) => {
    const palette = ['#F7931A', '#2962FF', '#089981', '#7C3AED', '#E11D48', '#0891B2', '#D97706', '#4F46E5'];
    let h = 0;
    for (const ch of sym.symbol) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const base = sym.symbol
      .replace(/^frx/, '')
      .replace(/^OTC_/, '')
      .replace(/^(1HZ|R_|CRASH|BOOM|JD|stpRNG)/, (m) => m);
    const label = base.slice(0, base.length > 3 ? 3 : base.length).toUpperCase();
    return (
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white shadow-sm"
        style={{ background: `linear-gradient(135deg, ${palette[h % palette.length]}, ${palette[(h + 3) % palette.length]})` }}
      >
        {label}
      </span>
    );
  };

  const tabs = [
    { id: 'all', label: 'All' },
    { id: 'crypto', label: 'Crypto' },
    { id: 'forex', label: 'Forex' },
    { id: 'commodities', label: 'Commodities' },
    { id: 'indices', label: 'Indices' },
    { id: 'synthetics', label: 'Synthetics' },
  ] as const;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/45 backdrop-blur-sm min-[600px]:items-start min-[600px]:p-4 min-[600px]:pt-14"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="flex w-full flex-col bg-white dark:bg-[#0f131b] min-[600px]:max-h-[80vh] min-[600px]:max-w-2xl min-[600px]:rounded-3xl min-[600px]:border min-[600px]:border-slate-200 min-[600px]:shadow-2xl dark:min-[600px]:border-white/10"
          >
            {/* Header & Search bar */}
            <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
              <div className="flex items-center justify-between mb-2">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-white">{title}</span>
                <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} aria-label="Back" className="min-[600px]:hidden rounded-full p-2 text-slate-700 active:scale-90 transition-transform dark:text-white/80">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex flex-1 items-center gap-2 rounded-2xl bg-slate-100 px-3.5 py-2.5 ring-1 ring-inset ring-transparent focus-within:ring-[#2962FF]/50 dark:bg-white/[0.06]">
                  <Search className="w-[18px] h-[18px] text-slate-400 shrink-0" />
                  <input
                    autoFocus
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && parsedFormula) {
                        openFormula(query);
                      }
                    }}
                    placeholder="Search (use = to do math: e.g. =BTCUSDT/ETHUSDT, NQ, XAUUSD...)"
                    className="min-w-0 flex-1 bg-transparent text-[14.5px] text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/35"
                  />
                  {loading ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-[#2962FF]" />
                  ) : (
                    query && (
                      <button type="button" aria-label="Clear" onClick={() => setQuery('')}>
                        <X className="w-4 h-4 text-slate-400" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Category tabs */}
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2.5 pt-0.5">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-all duration-150 ${
                    filter === t.id
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Formula builder or Symbol Results */}
            <div className="flex-1 overflow-y-auto overscroll-contain border-t border-slate-100 dark:border-white/[0.06]">
              {query.trim().startsWith('=') ? (
                <div className="p-4 space-y-4">
                  <div className="rounded-2xl border border-[#2962FF]/30 bg-[#2962FF]/5 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#2962FF]/15 text-[#2962FF] flex items-center justify-center shrink-0">
                        <Calculator className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate font-mono-tabular">
                          {parsedFormula ? `${parsedFormula.lhs} ${parsedFormula.op} ${parsedFormula.rhs}` : 'Type formula: =SYMBOL1 / SYMBOL2'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-[#8A94A6]">
                          Supports +, -, *, / across Binance & Deriv feeds or constants
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!parsedFormula || mode !== 'switch'}
                      onClick={() => openFormula(query)}
                      className="px-4 py-2 rounded-xl bg-[#2962FF] text-white text-xs font-semibold disabled:opacity-40 shrink-0"
                    >
                      Open Spread Chart
                    </button>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Popular Ratio & Spread Formulas
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {FORMULA_EXAMPLES.map((ex) => (
                        <button
                          key={ex.expr}
                          type="button"
                          onClick={() => openFormula(ex.expr)}
                          className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-white/10 hover:border-[#2962FF] text-left"
                        >
                          <div>
                            <div className="text-xs font-mono-tabular font-semibold text-slate-900 dark:text-white">
                              {ex.expr}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-[#8A94A6]">{ex.label}</div>
                          </div>
                          <Plus className="w-4 h-4 text-[#2962FF]" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-400 dark:text-white/40 px-4">
                  {loading
                    ? 'Loading live instruments from Binance & Deriv…'
                    : 'No matching symbols found. Try NQ, Gold, EURUSD, Volatility 100, or start with = for math.'}
                </div>
              ) : (
                filtered.map((s) => {
                  const inList = watchlist.some((w) => w.provider === s.provider && w.symbol === s.symbol);
                  const isClosed = s.exchangeIsOpen === false;
                  return (
                    <div
                      key={`${s.provider}:${s.symbol}`}
                      onClick={() => {
                        onSelect(s);
                        onClose();
                      }}
                      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors active:bg-slate-100 dark:active:bg-white/[0.05] min-[600px]:hover:bg-slate-50 dark:min-[600px]:hover:bg-white/[0.03]"
                    >
                      {avatar(s)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold text-slate-900 dark:text-white">
                            {s.symbol}
                          </span>
                          {isClosed && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-medium">
                              Closed
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[12.5px] text-slate-500 dark:text-white/45">
                          {s.displayName}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[12.5px] font-semibold text-slate-700 dark:text-white/80">
                          {(s.marketDisplay || '').split('·')[0].trim() || (s.provider === 'binance' ? 'Binance' : 'Deriv')}
                        </div>
                        <div className="text-[11px] capitalize text-slate-400 dark:text-white/40">
                          {s.submarketDisplay || s.category}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={inList ? 'Remove from watchlist' : 'Add to watchlist'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatchlist(s);
                        }}
                        className="rounded-full p-2 text-slate-600 hover:bg-slate-200/60 dark:hover:bg-white/10 active:scale-90 transition-transform dark:text-white/80"
                      >
                        {inList ? <Check className="w-5 h-5 text-[#089981]" /> : <Plus className="w-5 h-5" />}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
