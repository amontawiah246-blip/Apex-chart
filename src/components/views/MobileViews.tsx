import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  CandlestickChart,
  ChevronRight,
  Clock,
  Code2,
  Download,
  Flag,
  FolderPlus,
  Grid,
  Moon,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sun,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  ChartSlotConfig,
  CustomScript,
  PaperAccountState,
  ProviderId,
  PublishedIdea,
  SymbolInfo,
  TickerSnapshot,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistItem,
} from '../../types/trading';
import { fetchBinance24hTickers, subscribeBinanceMiniTickers } from '../../services/binanceApi';
import { fetchDerivDailyStats, subscribeDerivTicks } from '../../services/derivApi';
import { formatCompactNumber, formatCurrency, formatPrice, formatSignedPercent } from '../../utils/format';

interface MobileQuote {
  price: number;
  changePct: number;
}

const FLAG_CYCLE: WatchlistFlag[] = [null, 'red', 'blue', 'green', 'amber', 'purple'];
const FLAG_COLORS: Record<Exclude<WatchlistFlag, null>, string> = {
  red: '#F23645',
  blue: '#2962FF',
  green: '#089981',
  amber: '#F59E0B',
  purple: '#A855F7',
};

function renderFormattedPriceWithPip(price: number, precision: number) {
  const txt = formatPrice(price, precision);
  if (precision >= 3 && txt.includes('.')) {
    const head = txt.slice(0, -1);
    const tail = txt.slice(-1);
    return (
      <span>
        {head}
        <sup className="text-[10px] opacity-85">{tail}</sup>
      </span>
    );
  }
  return <span>{txt}</span>;
}

function symbolBadge(symbol: string, displayName: string) {
  const palette = ['#F7931A', '#2962FF', '#089981', '#7C3AED', '#E11D48', '#0891B2', '#D97706'];
  let h = 0;
  for (const ch of symbol) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const label = symbol
    .replace(/^frx/, '')
    .replace(/^OTC_/, '')
    .slice(0, 3)
    .toUpperCase();
  return (
    <span
      title={displayName}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
      style={{ background: palette[h % palette.length] }}
    >
      {label}
    </span>
  );
}

/* ============================================================================
   1. MOBILE WATCHLIST VIEW
============================================================================ */
interface MobileWatchlistViewProps {
  watchlist: WatchlistItem[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  activeSlot: ChartSlotConfig;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => void;
  onOpenAddSymbol: () => void;
  onUpdateWatchlistItem: (provider: ProviderId, symbol: string, patch: Partial<WatchlistItem>) => void;
  onRemoveWatchlistItem: (provider: ProviderId, symbol: string) => void;
  onOpenSymbolDetail: (item: WatchlistItem, livePrice?: number) => void;
  onOpenChartSymbol: (item: WatchlistItem) => void;
}

export const MobileWatchlistView: React.FC<MobileWatchlistViewProps> = ({
  watchlist,
  watchlists,
  activeWatchlistId,
  activeSlot,
  onSelectWatchlist,
  onCreateWatchlist,
  onOpenAddSymbol,
  onUpdateWatchlistItem,
  onRemoveWatchlistItem,
  onOpenSymbolDetail,
  onOpenChartSymbol,
}) => {
  const [quotes, setQuotes] = useState<Record<string, MobileQuote>>({});
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState('');

  useEffect(() => {
    const unsub = subscribeBinanceMiniTickers((map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of watchlist) {
          if (item.provider !== 'binance') continue;
          const tk = map[item.symbol];
          if (tk) {
            const pct = tk.open > 0 ? ((tk.close - tk.open) / tk.open) * 100 : 0;
            next[`binance:${item.symbol}`] = { price: tk.close, changePct: pct };
          }
        }
        return next;
      });
    });
    return unsub;
  }, [watchlist]);

  useEffect(() => {
    let active = true;
    const derivItems = watchlist.filter((w) => w.provider === 'deriv');
    const unsubs: (() => void)[] = [];
    const baseOpenMap: Record<string, number> = {};

    for (const item of derivItems) {
      fetchDerivDailyStats(item.symbol)
        .then((st) => {
          if (!active || !st) return;
          baseOpenMap[item.symbol] = st.prevClose;
          setQuotes((prev) => ({
            ...prev,
            [`deriv:${item.symbol}`]: {
              price: st.lastPrice,
              changePct: st.changePercent,
            },
          }));
        })
        .catch(() => {});

      const u = subscribeDerivTicks(item.symbol, (quote) => {
        if (!active) return;
        setQuotes((prev) => {
          const key = `deriv:${item.symbol}`;
          const prevOpen = baseOpenMap[item.symbol] || prev[key]?.price || quote;
          const pct = prevOpen > 0 ? ((quote - prevOpen) / prevOpen) * 100 : 0;
          return { ...prev, [key]: { price: quote, changePct: pct } };
        });
      });
      unsubs.push(u);
    }

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [watchlist]);

  const grouped = useMemo(() => {
    const map = new Map<string, WatchlistItem[]>();
    for (const item of watchlist) {
      const sec = item.section || 'General';
      if (!map.has(sec)) map.set(sec, []);
      map.get(sec)!.push(item);
    }
    return Array.from(map.entries());
  }, [watchlist]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-[#0B0E14]">
      <header className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-[#1E2634] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <select
            value={activeWatchlistId}
            onChange={(e) => onSelectWatchlist(e.target.value)}
            className="font-display text-lg font-bold bg-transparent text-slate-900 dark:text-white outline-none truncate max-w-[200px]"
          >
            {watchlists.map((w) => (
              <option key={w.id} value={w.id} className="bg-white dark:bg-[#131722]">
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setNewListOpen((v) => !v)}
            aria-label="New watchlist"
            className="p-2 rounded-full text-slate-600 dark:text-slate-300 active:bg-slate-100 dark:active:bg-white/10"
          >
            <FolderPlus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onOpenAddSymbol}
            aria-label="Add symbol"
            className="p-2 rounded-full text-slate-900 dark:text-white active:bg-slate-100 dark:active:bg-white/10"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {newListOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newListName.trim()) {
              onCreateWatchlist(newListName.trim());
              setNewListName('');
              setNewListOpen(false);
            }
          }}
          className="flex gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-[#1E2634] bg-slate-50 dark:bg-[#131722]"
        >
          <input
            autoFocus
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="New watchlist name..."
            className="flex-1 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14]"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#2962FF] text-white text-xs font-semibold">
            Create
          </button>
        </form>
      )}

      <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-[#1E2634]/70">
        {grouped.map(([section, items]) => (
          <div key={section}>
            <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-[#131722]/60">
              {section}
            </div>
            {items.map((item) => {
              const q = quotes[`${item.provider}:${item.symbol}`];
              const pct = q?.changePct ?? 0;
              const isActive = activeSlot.provider === item.provider && activeSlot.symbol === item.symbol;
              return (
                <div
                  key={`${item.provider}:${item.symbol}`}
                  onClick={() => onOpenSymbolDetail(item, q?.price)}
                  className={`flex items-center justify-between gap-3 px-4 py-3 active:bg-slate-100 dark:active:bg-white/[0.04] ${
                    isActive ? 'bg-[#2962FF]/5' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const idx = FLAG_CYCLE.indexOf(item.flag ?? null);
                        onUpdateWatchlistItem(item.provider, item.symbol, {
                          flag: FLAG_CYCLE[(idx + 1) % FLAG_CYCLE.length],
                        });
                      }}
                      className="p-1 text-slate-300 dark:text-slate-600 shrink-0"
                    >
                      <Flag
                        className="w-3.5 h-3.5"
                        style={item.flag ? { color: FLAG_COLORS[item.flag], fill: FLAG_COLORS[item.flag] } : undefined}
                      />
                    </button>
                    {symbolBadge(item.symbol, item.displayName)}
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-semibold text-slate-900 dark:text-white truncate">
                        {item.displayName}
                      </div>
                      <div className="text-[11.5px] text-slate-400 truncate">
                        {item.symbol} · {item.provider === 'binance' ? 'Binance' : 'Deriv'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono-tabular">
                      <div className="text-[14.5px] font-semibold text-slate-900 dark:text-white">
                        {q ? renderFormattedPriceWithPip(q.price, item.precision) : '—'}
                      </div>
                      <div
                        className={`text-[12px] font-medium ${
                          pct > 0 ? 'text-[#089981]' : pct < 0 ? 'text-[#F23645]' : 'text-slate-400'
                        }`}
                      >
                        {q ? formatSignedPercent(pct) : '—'}
                      </div>
                    </div>
                    <button
                      type="button"
                      title="Open Chart"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenChartSymbol(item);
                      }}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-200"
                    >
                      <CandlestickChart className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      title="Remove"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveWatchlistItem(item.provider, item.symbol);
                      }}
                      className="p-1.5 text-slate-400 hover:text-[#F23645]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
   2. MOBILE EXPLORE VIEW (LIVE MOVERS, DERIV INDICES/FX/GOLD, HEATMAP, SESSIONS)
============================================================================ */
interface MobileExploreViewProps {
  onSelectSymbol: (sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
  onOpenSearch: () => void;
}

const FEATURED_DERIV = [
  { symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', precision: 2, category: 'indices' as const },
  { symbol: 'OTC_SPC', displayName: 'US 500 (SPX)', precision: 2, category: 'indices' as const },
  { symbol: 'frxXAUUSD', displayName: 'Gold / USD', precision: 2, category: 'commodities' as const },
  { symbol: 'frxEURUSD', displayName: 'EUR / USD', precision: 5, category: 'forex' as const },
  { symbol: 'R_100', displayName: 'Volatility 100', precision: 2, category: 'synthetics' as const },
];

export const MobileExploreView: React.FC<MobileExploreViewProps> = ({
  onSelectSymbol,
  onOpenSearch,
}) => {
  const [tickers, setTickers] = useState<TickerSnapshot[]>([]);
  const [derivStats, setDerivStats] = useState<
    Record<string, { lastPrice: number; changePercent: number }>
  >({});
  const [loading, setLoading] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const bin = await fetchBinance24hTickers().catch(() => []);
      setTickers(bin);
      const entries = await Promise.all(
        FEATURED_DERIV.map(async (f) => {
          const st = await fetchDerivDailyStats(f.symbol);
          return [f.symbol, st] as const;
        })
      );
      const map: Record<string, { lastPrice: number; changePercent: number }> = {};
      for (const [sym, st] of entries) {
        if (st) map[sym] = { lastPrice: st.lastPrice, changePercent: st.changePercent };
      }
      setDerivStats(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const gainers = useMemo(
    () => [...tickers].sort((a, b) => b.changePercent24h - a.changePercent24h).slice(0, 6),
    [tickers]
  );
  const losers = useMemo(
    () => [...tickers].sort((a, b) => a.changePercent24h - b.changePercent24h).slice(0, 6),
    [tickers]
  );
  const heat = useMemo(() => tickers.slice(0, 12), [tickers]);

  const now = new Date();
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const isWknd = now.getUTCDay() === 0 || now.getUTCDay() === 6;
  const sessions = [
    { name: 'Sydney', open: !isWknd && (utcMin >= 22 * 60 || utcMin < 7 * 60) },
    { name: 'Tokyo', open: !isWknd && utcMin < 9 * 60 },
    { name: 'London', open: !isWknd && utcMin >= 8 * 60 && utcMin < 16 * 60 + 30 },
    { name: 'New York', open: !isWknd && utcMin >= 13 * 60 + 30 && utcMin < 20 * 60 },
  ];

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-[#0B0E14]">
      <header className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-[#1E2634] shrink-0">
        <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">Explore Markets</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="p-2 rounded-full text-slate-500 hover:text-[#2962FF]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onOpenSearch}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-xs font-semibold text-slate-700 dark:text-white"
          >
            Search
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-5">
        {/* Global Market Sessions */}
        <section>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            <Clock className="w-3.5 h-3.5 text-[#2962FF]" />
            Global Sessions (UTC {now.toISOString().slice(11, 16)})
          </div>
          <div className="grid grid-cols-2 gap-2">
            {sessions.map((s) => (
              <div key={s.name} className="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-[#131722] border border-slate-100 dark:border-[#1E2634]">
                <span className="text-xs font-semibold text-slate-800 dark:text-white">{s.name}</span>
                <span className={`text-[11px] font-semibold ${s.open ? 'text-[#089981]' : 'text-slate-400'}`}>
                  {s.open ? '● Open' : 'Closed'}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Deriv Forex, Gold, NQ & Synthetics Snapshot */}
        <section>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Indices (NQ / SPX), Gold, Forex & Synthetics
          </div>
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {FEATURED_DERIV.map((f) => {
              const st = derivStats[f.symbol];
              const pct = st?.changePercent ?? 0;
              return (
                <button
                  key={f.symbol}
                  type="button"
                  onClick={() =>
                    onSelectSymbol({
                      provider: 'deriv',
                      symbol: f.symbol,
                      displayName: f.displayName,
                      precision: f.precision,
                    })
                  }
                  className="shrink-0 w-36 p-3 rounded-2xl border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#131722] text-left"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{f.displayName}</div>
                  <div className="text-[10.5px] text-slate-400 mb-1.5">{f.symbol}</div>
                  <div className="text-sm font-mono-tabular font-bold text-slate-900 dark:text-white">
                    {st ? formatPrice(st.lastPrice, f.precision) : '—'}
                  </div>
                  <div className={`text-[11px] font-mono-tabular font-semibold ${pct >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                    {st ? formatSignedPercent(pct) : 'Loading…'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Crypto Heatmap */}
        <section>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            24h Crypto Volume Heatmap
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {heat.map((c) => {
              const pct = c.changePercent24h;
              const bg =
                pct >= 4 ? 'bg-[#089981]' : pct > 0 ? 'bg-[#089981]/80' : pct <= -4 ? 'bg-[#F23645]' : 'bg-[#F23645]/80';
              return (
                <button
                  key={c.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(c)}
                  className={`${bg} text-white rounded-xl p-2.5 flex flex-col items-center justify-center text-center`}
                >
                  <span className="text-xs font-bold">{c.symbol.replace('USDT', '')}</span>
                  <span className="text-[11px] font-mono-tabular">{formatSignedPercent(pct)}</span>
                  <span className="text-[9.5px] font-mono-tabular opacity-80">${formatCompactNumber(c.quoteVolume24h)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Live Top Gainers & Losers */}
        <section className="grid grid-cols-1 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-[#1E2634] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#131722] flex items-center gap-1.5 text-xs font-bold text-[#089981]">
              <TrendingUp className="w-4 h-4" /> Top 24h Gainers
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#1E2634]">
              {gainers.map((g) => (
                <button
                  key={g.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(g)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-[#191F2D]"
                >
                  <span className="font-semibold text-slate-900 dark:text-white">{g.displayName}</span>
                  <div className="text-right font-mono-tabular">
                    <span className="text-slate-700 dark:text-slate-200 mr-2">{formatPrice(g.lastPrice, g.precision)}</span>
                    <span className="text-[#089981] font-semibold">{formatSignedPercent(g.changePercent24h)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-[#1E2634] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#131722] flex items-center gap-1.5 text-xs font-bold text-[#F23645]">
              <TrendingDown className="w-4 h-4" /> Top 24h Losers
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#1E2634]">
              {losers.map((g) => (
                <button
                  key={g.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(g)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-[#191F2D]"
                >
                  <span className="font-semibold text-slate-900 dark:text-white">{g.displayName}</span>
                  <div className="text-right font-mono-tabular">
                    <span className="text-slate-700 dark:text-slate-200 mr-2">{formatPrice(g.lastPrice, g.precision)}</span>
                    <span className="text-[#F23645] font-semibold">{formatSignedPercent(g.changePercent24h)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

/* ============================================================================
   3. MOBILE IDEAS & SCRIPTS VIEW (LOCAL REAL SNAPSHOTS & SCRIPTS)
============================================================================ */
interface MobileCommunityViewProps {
  activeSlot: ChartSlotConfig;
  currentPrice: number;
  publishedIdeas: PublishedIdea[];
  customScripts: CustomScript[];
  onPublishIdea: (idea: Omit<PublishedIdea, 'id' | 'createdAt'>) => void;
  onLoadIdeaSetup: (idea: PublishedIdea) => void;
  onDeleteIdea: (id: string) => void;
  onToggleScript: (scriptId: string) => void;
}

export const MobileCommunityView: React.FC<MobileCommunityViewProps> = ({
  activeSlot,
  currentPrice,
  publishedIdeas,
  customScripts,
  onPublishIdea,
  onLoadIdeaSetup,
  onDeleteIdea,
  onToggleScript,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [bias, setBias] = useState<'long' | 'short' | 'neutral'>('long');

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-[#0B0E14]">
      <header className="px-4 py-3 border-b border-slate-100 dark:border-[#1E2634] shrink-0">
        <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Trade Ideas & Scripts
        </h1>
        <p className="text-[11px] text-slate-400">
          Save annotated chart setups & toggle your Pine scripts
        </p>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-5">
        {/* Publish Snapshot Idea Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            onPublishIdea({
              title: title.trim(),
              notes: notes.trim(),
              bias,
              provider: activeSlot.provider,
              symbol: activeSlot.symbol,
              displayName: activeSlot.displayName,
              timeframe: activeSlot.timeframe,
              entryPrice: currentPrice,
              indicators: activeSlot.indicators.map((i) => i.name),
              drawingsCount: activeSlot.drawings.length,
              snapshotSlot: JSON.parse(JSON.stringify(activeSlot)),
            });
            setTitle('');
            setNotes('');
          }}
          className="p-4 rounded-2xl border border-slate-200 dark:border-[#1E2634] bg-slate-50/70 dark:bg-[#131722] space-y-3"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              Save Current Chart Setup ({activeSlot.displayName} · {activeSlot.timeframe})
            </span>
            <span className="font-mono-tabular text-slate-500">
              {currentPrice > 0 ? formatPrice(currentPrice, activeSlot.precision) : ''}
            </span>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Setup title (e.g. NQ Liquidity Sweep Long)..."
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14]"
          />
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Entry rationale, invalidation, key levels..."
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14] resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(['long', 'short', 'neutral'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBias(b)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                    bias === b
                      ? b === 'long'
                        ? 'bg-[#089981] text-white'
                        : b === 'short'
                        ? 'bg-[#F23645] text-white'
                        : 'bg-slate-600 text-white'
                      : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={!title.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2962FF] text-white text-xs font-semibold disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" /> Save Setup
            </button>
          </div>
        </form>

        {/* Saved Setups */}
        <section className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Saved Chart Setups ({publishedIdeas.length})
          </div>
          {publishedIdeas.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 rounded-2xl border border-dashed border-slate-200 dark:border-[#1E2634]">
              Save your chart drawings & indicators above to build a reusable playbook.
            </div>
          ) : (
            publishedIdeas.map((idea) => (
              <div
                key={idea.id}
                className="p-3.5 rounded-2xl border border-slate-200 dark:border-[#1E2634] bg-white dark:bg-[#131722] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          idea.bias === 'long'
                            ? 'bg-[#089981]/15 text-[#089981]'
                            : idea.bias === 'short'
                            ? 'bg-[#F23645]/15 text-[#F23645]'
                            : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {idea.bias}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{idea.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {idea.displayName} · {idea.timeframe} · {idea.drawingsCount} drawings · {idea.indicators.length} studies
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteIdea(idea.id)}
                    className="p-1 text-slate-400 hover:text-[#F23645]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {idea.notes && <p className="text-xs text-slate-600 dark:text-slate-300">{idea.notes}</p>}
                <button
                  type="button"
                  onClick={() => onLoadIdeaSetup(idea)}
                  className="w-full py-2 rounded-xl bg-[#2962FF]/10 text-[#2962FF] text-xs font-semibold hover:bg-[#2962FF] hover:text-white transition-colors"
                >
                  Load Setup onto Chart
                </button>
              </div>
            ))
          )}
        </section>

        {/* Custom Pine Scripts */}
        <section className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Pine Script Library
          </div>
          {customScripts.map((sc) => {
            const on = sc.enabledOnSlots.includes(activeSlot.id);
            return (
              <div
                key={sc.id}
                onClick={() => onToggleScript(sc.id)}
                className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 dark:border-[#1E2634] bg-white dark:bg-[#131722] cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Code2 className="w-4 h-4 text-purple-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{sc.name}</span>
                </div>
                <span className={`text-xs font-semibold ${on ? 'text-[#089981]' : 'text-[#2962FF]'}`}>
                  {on ? 'Active' : 'Apply'}
                </span>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
};

/* ============================================================================
   4. MOBILE MENU VIEW
============================================================================ */
interface MobileMenuViewProps {
  isDark: boolean;
  paperAccount: PaperAccountState;
  latestPrices: Record<string, number>;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenIndicators: () => void;
  onOpenAlerts: () => void;
  onOpenPaperTrading: () => void;
  onOpenPineEditor: () => void;
  onOpenScreener: () => void;
  onOpenHeatmap: () => void;
  onToggleReplay: () => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (file: File) => void;
}

export const MobileMenuView: React.FC<MobileMenuViewProps> = ({
  isDark,
  paperAccount,
  latestPrices,
  onToggleTheme,
  onOpenSettings,
  onOpenIndicators,
  onOpenAlerts,
  onOpenPaperTrading,
  onOpenPineEditor,
  onOpenScreener,
  onOpenHeatmap,
  onToggleReplay,
  onExportWorkspace,
  onImportWorkspace,
}) => {
  const unreal = paperAccount.positions.reduce((acc, p) => {
    const m = latestPrices[`${p.provider}:${p.symbol}`] || p.entryPrice;
    return acc + (p.side === 'long' ? m - p.entryPrice : p.entryPrice - m) * p.qty;
  }, 0);
  const equity = paperAccount.balance + unreal;

  const rows = [
    { label: 'Paper Trading Ticket', icon: <Wallet className="w-5 h-5 text-[#089981]" />, action: onOpenPaperTrading },
    { label: 'Pine Editor & Strategy Tester', icon: <Code2 className="w-5 h-5 text-purple-400" />, action: onOpenPineEditor },
    { label: 'Multi-Market Screener', icon: <BarChart3 className="w-5 h-5 text-[#2962FF]" />, action: onOpenScreener },
    { label: 'Crypto Volume Heatmap', icon: <Grid className="w-5 h-5 text-[#089981]" />, action: onOpenHeatmap },
    { label: 'Indicators & Templates', icon: <Activity className="w-5 h-5 text-[#2962FF]" />, action: onOpenIndicators },
    { label: 'Alerts Manager', icon: <Bell className="w-5 h-5 text-amber-500" />, action: onOpenAlerts },
    { label: 'Bar Replay Simulator', icon: <PlayCircle className="w-5 h-5 text-[#2962FF]" />, action: onToggleReplay },
    { label: 'Chart Settings', icon: <Settings className="w-5 h-5 text-slate-500" />, action: onOpenSettings },
  ];

  return (
    <div className="flex-1 flex flex-col overflow-y-auto overscroll-contain bg-white dark:bg-[#0B0E14] p-4 space-y-4">
      <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">Workspace & Tools</h1>

      {/* Paper Broker Balance Card */}
      <div
        onClick={onOpenPaperTrading}
        className="p-4 rounded-2xl bg-gradient-to-br from-[#2962FF] to-[#1E40AF] text-white shadow-lg cursor-pointer"
      >
        <div className="text-xs opacity-80">Paper Trading Equity</div>
        <div className="text-2xl font-mono-tabular font-bold mt-0.5">{formatCurrency(equity)}</div>
        <div className="flex items-center justify-between text-xs mt-2 opacity-90 font-mono-tabular">
          <span>Open P&L: {unreal >= 0 ? '+' : ''}{formatCurrency(unreal)}</span>
          <span>{paperAccount.positions.length} open positions →</span>
        </div>
      </div>

      {/* Theme Toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#131722]"
      >
        <div className="flex items-center gap-3">
          {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-[#2962FF]" />}
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {isDark ? 'Dark Theme Active' : 'Light Theme Active'}
          </span>
        </div>
        <span className="text-xs text-[#2962FF] font-semibold">Switch</span>
      </button>

      {/* Tool Rows */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#1E2634] divide-y divide-slate-100 dark:divide-[#1E2634] overflow-hidden">
        {rows.map((r) => (
          <button
            key={r.label}
            type="button"
            onClick={r.action}
            className="w-full flex items-center justify-between px-4 py-3.5 bg-white dark:bg-[#131722] active:bg-slate-100 dark:active:bg-white/[0.04]"
          >
            <div className="flex items-center gap-3">
              {r.icon}
              <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{r.label}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        ))}
      </div>

      {/* Export / Import */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onExportWorkspace}
          className="flex items-center justify-center gap-2 py-3 rounded-2xl border border-slate-200 dark:border-[#1E2634] text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          <Download className="w-4 h-4" /> Export JSON
        </button>
        <label className="flex items-center justify-center gap-2 py-3 rounded-2xl border border-slate-200 dark:border-[#1E2634] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
          <Upload className="w-4 h-4" /> Import JSON
          <input
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportWorkspace(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
    </div>
  );
};
