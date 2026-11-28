import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpen,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flag,
  FolderPlus,
  Gauge,
  Layers,
  List,
  Lock,
  Plus,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AlertTriggerEntry,
  Bar,
  ChartSlotConfig,
  ChartTimezone,
  OrderBookSnapshot,
  PriceAlert,
  ProviderId,
  SymbolInfo,
  TickerSnapshot,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistItem,
} from '../../types/trading';
import {
  fetchBinance24hTickers,
  subscribeBinanceDepth,
  subscribeBinanceMiniTickers,
} from '../../services/binanceApi';
import { fetchDerivDailyStats, subscribeDerivTicks } from '../../services/derivApi';
import {
  formatCompactNumber,
  formatFullTimestamp,
  formatPrice,
  formatSignedPercent,
} from '../../utils/format';

interface RightPanelProps {
  activeSlot: ChartSlotConfig;
  watchlist: WatchlistItem[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  alerts: PriceAlert[];
  alertHistory: AlertTriggerEntry[];
  timezone: ChartTimezone;
  hoverBar: Bar | null;
  hoverIndVals: Record<string, { label: string; color: string; value: number | null }[]>;
  collapsed: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onToggleCollapse: () => void;
  onSelectSymbol: (item: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => void;
  onRemoveWatchlistItem: (provider: ProviderId, symbol: string) => void;
  onUpdateWatchlistItem: (
    provider: ProviderId,
    symbol: string,
    patch: Partial<WatchlistItem>
  ) => void;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => void;
  onOpenAddSymbol: () => void;
  onOpenAlertModal: (prefillPrice?: number, editing?: PriceAlert) => void;
  onToggleAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
  onClearAlertHistory: () => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onPickOrderBookPrice: (price: number) => void;
  onOpenSymbolDetail?: (item: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision' | 'category'>) => void;
  requestedTab?: RightTab;
}

export type RightTab = 'watchlist' | 'datawindow' | 'orderbook' | 'alerts' | 'objects';

interface LiveQuote {
  price: number;
  changePct?: number;
  high24h?: number;
  low24h?: number;
  vol24h?: number;
  prevPrice?: number;
}

const FLAG_CYCLE: WatchlistFlag[] = [null, 'red', 'blue', 'green', 'amber', 'purple'];
const FLAG_COLOR_MAP: Record<Exclude<WatchlistFlag, null>, string> = {
  red: '#F23645',
  blue: '#2962FF',
  green: '#089981',
  amber: '#F59E0B',
  purple: '#A855F7',
};

export const RightPanel: React.FC<RightPanelProps> = ({
  activeSlot,
  watchlist,
  watchlists,
  activeWatchlistId,
  alerts,
  alertHistory,
  timezone,
  hoverBar,
  hoverIndVals,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  onSelectSymbol,
  onRemoveWatchlistItem,
  onUpdateWatchlistItem,
  onSelectWatchlist,
  onCreateWatchlist,
  onOpenAddSymbol,
  onOpenAlertModal,
  onToggleAlert,
  onDeleteAlert,
  onClearAlertHistory,
  onUpdateSlot,
  onPickOrderBookPrice,
  onOpenSymbolDetail,
  requestedTab,
}) => {
  const [tab, setTab] = useState<RightTab>('watchlist');
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [depth, setDepth] = useState<OrderBookSnapshot | null>(null);
  const [sortBy, setSortBy] = useState<'none' | 'symbol' | 'last' | 'chg'>('none');
  const [sortAsc, setSortAsc] = useState(true);
  const [newListMode, setNewListMode] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [activeTickerDetail, setActiveTickerDetail] = useState<TickerSnapshot | null>(null);
  const [alertSubTab, setAlertSubTab] = useState<'active' | 'log'>('active');

  // Stream live Binance miniTickers for watchlist
  useEffect(() => {
    const unsub = subscribeBinanceMiniTickers((map) => {
      setQuotes((prev) => {
        const next = { ...prev };
        for (const item of watchlist) {
          if (item.provider !== 'binance') continue;
          const tk = map[item.symbol];
          if (tk) {
            const pct = tk.open > 0 ? ((tk.close - tk.open) / tk.open) * 100 : 0;
            next[`binance:${item.symbol}`] = {
              price: tk.close,
              changePct: pct,
              high24h: tk.high,
              low24h: tk.low,
              vol24h: tk.volume,
              prevPrice: prev[`binance:${item.symbol}`]?.price,
            };
          }
        }
        return next;
      });
    });
    return unsub;
  }, [watchlist]);

  // Load Binance 24h details for active symbol card
  useEffect(() => {
    if (activeSlot.provider !== 'binance') {
      setActiveTickerDetail(null);
      return;
    }
    let mounted = true;
    fetchBinance24hTickers()
      .then((list) => {
        if (!mounted) return;
        const found = list.find((t) => t.symbol === activeSlot.symbol) || null;
        setActiveTickerDetail(found);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [activeSlot.provider, activeSlot.symbol]);

  // Stream live Deriv ticks + 24h daily stats for Deriv watchlist items
  useEffect(() => {
    let active = true;
    const derivItems = watchlist.filter((w) => w.provider === 'deriv');
    const unsubs: (() => void)[] = [];
    const baseCloseMap: Record<string, number> = {};

    for (const item of derivItems) {
      fetchDerivDailyStats(item.symbol)
        .then((st) => {
          if (!active || !st) return;
          baseCloseMap[item.symbol] = st.prevClose;
          setQuotes((prev) => ({
            ...prev,
            [`deriv:${item.symbol}`]: {
              price: prev[`deriv:${item.symbol}`]?.price || st.lastPrice,
              changePct: st.changePercent,
              high24h: st.high24h,
              low24h: st.low24h,
              prevPrice: st.prevClose,
            },
          }));
        })
        .catch(() => {});

      const u = subscribeDerivTicks(item.symbol, (quote) => {
        if (!active) return;
        setQuotes((prev) => {
          const key = `deriv:${item.symbol}`;
          const prevBase = baseCloseMap[item.symbol] || prev[key]?.prevPrice || quote;
          const pct = prevBase > 0 ? ((quote - prevBase) / prevBase) * 100 : 0;
          return {
            ...prev,
            [key]: {
              ...prev[key],
              price: quote,
              changePct: pct,
              prevPrice: prevBase,
            },
          };
        });
      });
      unsubs.push(u);
    }
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [watchlist]);

  // Stream live Binance L2 Order Book when Order Book tab is open
  useEffect(() => {
    const visible = mobileOpen || !collapsed;
    if (tab !== 'orderbook' || !visible || activeSlot.provider !== 'binance') {
      setDepth(null);
      return;
    }
    const unsub = subscribeBinanceDepth(activeSlot.symbol, setDepth);
    return unsub;
  }, [tab, collapsed, mobileOpen, activeSlot.provider, activeSlot.symbol]);

  const sortedWatchlist = useMemo(() => {
    const copy = [...watchlist];
    if (sortBy === 'symbol') {
      copy.sort((a, b) =>
        sortAsc
          ? a.displayName.localeCompare(b.displayName)
          : b.displayName.localeCompare(a.displayName)
      );
    } else if (sortBy === 'last') {
      copy.sort((a, b) => {
        const pa = quotes[`${a.provider}:${a.symbol}`]?.price || 0;
        const pb = quotes[`${b.provider}:${b.symbol}`]?.price || 0;
        return sortAsc ? pa - pb : pb - pa;
      });
    } else if (sortBy === 'chg') {
      copy.sort((a, b) => {
        const ca = quotes[`${a.provider}:${a.symbol}`]?.changePct || 0;
        const cb = quotes[`${b.provider}:${b.symbol}`]?.changePct || 0;
        return sortAsc ? ca - cb : cb - ca;
      });
    }
    return copy;
  }, [watchlist, sortBy, sortAsc, quotes]);

  const groupedWatchlist = useMemo(() => {
    if (sortBy !== 'none') {
      return [{ section: 'Sorted Watchlist', items: sortedWatchlist }];
    }
    const groups = new Map<string, WatchlistItem[]>();
    for (const item of sortedWatchlist) {
      const sec = item.section || 'General';
      if (!groups.has(sec)) groups.set(sec, []);
      groups.get(sec)!.push(item);
    }
    return Array.from(groups.entries()).map(([section, items]) => ({ section, items }));
  }, [sortedWatchlist, sortBy]);

  const sortedDrawings = useMemo(
    () =>
      [...activeSlot.drawings].sort(
        (a, b) => (b.z ?? 0) - (a.z ?? 0)
      ),
    [activeSlot.drawings]
  );

  const tabItems = [
    { id: 'watchlist' as const, icon: <List className="w-4 h-4" />, label: 'Watchlist' },
    { id: 'datawindow' as const, icon: <FileSpreadsheet className="w-4 h-4" />, label: 'Data Window' },
    { id: 'orderbook' as const, icon: <BookOpen className="w-4 h-4" />, label: 'Order Book' },
    { id: 'alerts' as const, icon: <Bell className="w-4 h-4" />, label: 'Alerts' },
    { id: 'objects' as const, icon: <Layers className="w-4 h-4" />, label: 'Object Tree' },
  ];

  const activeLiveQuote = quotes[`${activeSlot.provider}:${activeSlot.symbol}`];

  const panelBody = (
    <div className="flex-1 flex flex-col bg-white dark:bg-[#131722] overflow-hidden">
      {/* Panel Header */}
      <div className="h-9 flex items-center justify-between px-3 border-b border-slate-200 dark:border-[#1E2634] shrink-0">
        <span className="text-xs font-display font-semibold text-slate-900 dark:text-white truncate">
          {tab === 'watchlist'
            ? 'Watchlist'
            : tab === 'datawindow'
            ? 'Data Window'
            : tab === 'orderbook'
            ? `Order Book · ${activeSlot.symbol}`
            : tab === 'alerts'
            ? 'Alerts & Trigger Log'
            : 'Object Tree'}
        </span>
        <div className="flex items-center gap-1">
          {tab === 'watchlist' && (
            <>
              <button
                type="button"
                onClick={() => setNewListMode((v) => !v)}
                title="Create New Watchlist"
                className="p-1 rounded text-slate-500 hover:text-[#2962FF] hover:bg-slate-100 dark:hover:bg-[#191F2D]"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenAddSymbol}
                title="Add Symbol to Watchlist"
                className="p-1 rounded text-slate-500 hover:text-[#2962FF] hover:bg-slate-100 dark:hover:bg-[#191F2D]"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {tab === 'alerts' && (
            <button
              type="button"
              onClick={() => onOpenAlertModal()}
              title="Create Alert"
              className="p-1 rounded text-slate-500 hover:text-[#2962FF] hover:bg-slate-100 dark:hover:bg-[#191F2D]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1 text-slate-400 min-[600px]:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto">
        {tab === 'watchlist' && (
          <div className="flex flex-col h-full">
            {/* Multiple Watchlists Selector */}
            <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-[#1E2634] flex items-center gap-1.5">
              <select
                value={activeWatchlistId}
                onChange={(e) => onSelectWatchlist(e.target.value)}
                className="flex-1 px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
              >
                {watchlists.map((wl) => (
                  <option key={wl.id} value={wl.id}>
                    {wl.name} ({wl.items.length})
                  </option>
                ))}
              </select>
              {sortBy !== 'none' && (
                <button
                  type="button"
                  onClick={() => setSortBy('none')}
                  className="text-[10px] text-[#2962FF] hover:underline whitespace-nowrap"
                >
                  Grouped
                </button>
              )}
            </div>

            {newListMode && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newListName.trim()) {
                    onCreateWatchlist(newListName.trim());
                    setNewListName('');
                    setNewListMode(false);
                  }
                }}
                className="px-2.5 py-1.5 border-b border-slate-200 dark:border-[#1E2634] flex gap-1.5"
              >
                <input
                  autoFocus
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="New watchlist name..."
                  className="flex-1 px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]"
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded bg-[#2962FF] text-white text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            )}

            {/* Sortable Header */}
            <div className="grid grid-cols-12 px-3 py-1.5 text-[10px] font-medium text-slate-400 dark:text-[#8A94A6] border-b border-slate-100 dark:border-[#1E2634]">
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'symbol' ? !sortAsc : true);
                  setSortBy('symbol');
                }}
                className="col-span-5 text-left hover:text-slate-900 dark:hover:text-white"
              >
                Symbol {sortBy === 'symbol' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'last' ? !sortAsc : false);
                  setSortBy('last');
                }}
                className="col-span-4 text-right hover:text-slate-900 dark:hover:text-white"
              >
                Last {sortBy === 'last' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'chg' ? !sortAsc : false);
                  setSortBy('chg');
                }}
                className="col-span-3 text-right hover:text-slate-900 dark:hover:text-white"
              >
                Chg % {sortBy === 'chg' ? (sortAsc ? '↑' : '↓') : ''}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2634]/70">
              {groupedWatchlist.map((grp) => (
                <div key={grp.section}>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider bg-slate-50 dark:bg-[#0B0E14] text-slate-400 dark:text-[#8A94A6]">
                    {grp.section}
                  </div>
                  {grp.items.map((item) => {
                    const q = quotes[`${item.provider}:${item.symbol}`];
                    const isSelected =
                      activeSlot.provider === item.provider && activeSlot.symbol === item.symbol;
                    const pct = q?.changePct ?? 0;
                    return (
                      <div
                        key={`${item.provider}:${item.symbol}`}
                        onClick={() => {
                          onSelectSymbol(item);
                          onCloseMobile?.();
                        }}
                        className={`group grid grid-cols-12 items-center px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#2962FF]/10'
                            : 'hover:bg-slate-50 dark:hover:bg-[#191F2D]'
                        }`}
                      >
                        <div className="col-span-5 min-w-0 pr-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Cycle Color Flag"
                            onClick={(e) => {
                              e.stopPropagation();
                              const idx = FLAG_CYCLE.indexOf(item.flag ?? null);
                              const nextFlag = FLAG_CYCLE[(idx + 1) % FLAG_CYCLE.length];
                              onUpdateWatchlistItem(item.provider, item.symbol, { flag: nextFlag });
                            }}
                            className="shrink-0 p-0.5 text-slate-300 dark:text-slate-600 hover:text-slate-500"
                          >
                            <Flag
                              className="w-3 h-3"
                              style={
                                item.flag
                                  ? { color: FLAG_COLOR_MAP[item.flag], fill: FLAG_COLOR_MAP[item.flag] }
                                  : undefined
                              }
                            />
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {item.displayName}
                            </div>
                            <div className="text-[10px] text-slate-400 dark:text-[#8A94A6] truncate">
                              {item.provider === 'binance' ? 'Binance' : 'Deriv'} · {item.symbol}
                            </div>
                          </div>
                        </div>
                        <div className="col-span-4 text-right font-mono-tabular text-slate-900 dark:text-slate-100">
                          {q ? formatPrice(q.price, item.precision) : '—'}
                        </div>
                        <div className="col-span-3 flex items-center justify-end gap-1">
                          <span
                            className={`font-mono-tabular text-[11px] ${
                              pct > 0
                                ? 'text-[#089981]'
                                : pct < 0
                                ? 'text-[#F23645]'
                                : 'text-slate-500 dark:text-[#8A94A6]'
                            }`}
                          >
                            {q ? formatSignedPercent(pct) : '—'}
                          </span>
                          <button
                            type="button"
                            title="Remove from watchlist"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveWatchlistItem(item.provider, item.symbol);
                            }}
                            className="opacity-70 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100 text-slate-400 hover:text-[#F23645]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Active Symbol Details Summary Card */}
            <div className="p-2.5 border-t border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-[11px] shrink-0">
              <div className="flex items-center justify-between mb-1">
                <span className="font-display font-semibold text-slate-900 dark:text-white truncate pr-2">
                  {activeSlot.displayName}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onOpenSymbolDetail && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSymbolDetail({
                          provider: activeSlot.provider,
                          symbol: activeSlot.symbol,
                          displayName: activeSlot.displayName,
                          precision: activeSlot.precision,
                          category: activeSlot.provider === 'binance' ? 'crypto' : 'forex',
                        })
                      }
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#2962FF]/12 text-[#2962FF] hover:bg-[#2962FF] hover:text-white text-[10px] font-semibold transition-colors"
                    >
                      <Gauge className="w-3 h-3" />
                      Technicals
                    </button>
                  )}
                  <span className="text-[10px] text-slate-400 uppercase">
                    {activeSlot.provider}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono-tabular text-[10.5px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Last</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {activeLiveQuote
                      ? formatPrice(activeLiveQuote.price, activeSlot.precision)
                      : activeTickerDetail
                      ? formatPrice(activeTickerDetail.lastPrice, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">24h Chg</span>
                  <span
                    className={
                      (activeTickerDetail?.changePercent24h ?? activeLiveQuote?.changePct ?? 0) >= 0
                        ? 'text-[#089981]'
                        : 'text-[#F23645]'
                    }
                  >
                    {activeTickerDetail
                      ? formatSignedPercent(activeTickerDetail.changePercent24h)
                      : activeLiveQuote?.changePct !== undefined
                      ? formatSignedPercent(activeLiveQuote.changePct)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">24h High</span>
                  <span>
                    {activeTickerDetail
                      ? formatPrice(activeTickerDetail.high24h, activeSlot.precision)
                      : activeLiveQuote?.high24h
                      ? formatPrice(activeLiveQuote.high24h, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">24h Low</span>
                  <span>
                    {activeTickerDetail
                      ? formatPrice(activeTickerDetail.low24h, activeSlot.precision)
                      : activeLiveQuote?.low24h
                      ? formatPrice(activeLiveQuote.low24h, activeSlot.precision)
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between col-span-2">
                  <span className="text-slate-400">24h Quote Vol</span>
                  <span>
                    {activeTickerDetail
                      ? `$${formatCompactNumber(activeTickerDetail.quoteVolume24h)}`
                      : 'Tick Stream'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'datawindow' && (
          <div className="p-3 space-y-3 text-xs">
            <div className="font-semibold text-slate-900 dark:text-white flex items-center justify-between">
              <span>{activeSlot.displayName}</span>
              <span className="text-[11px] font-mono-tabular text-slate-400">
                {activeSlot.timeframe}
              </span>
            </div>
            {!hoverBar ? (
              <div className="py-8 text-center text-slate-400">
                Hover or tap any candle on the chart to inspect exact OHLCV & indicator values.
              </div>
            ) : (
              <>
                <div className="space-y-1 p-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] font-mono-tabular">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">Time</span>
                    <span>{formatFullTimestamp(hoverBar.time, timezone)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Open</span>
                    <span>{formatPrice(hoverBar.open, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">High</span>
                    <span>{formatPrice(hoverBar.high, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Low</span>
                    <span>{formatPrice(hoverBar.low, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Close</span>
                    <span>{formatPrice(hoverBar.close, activeSlot.precision)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">
                      {hoverBar.isTickVolume ? 'Tick Vol' : 'Volume'}
                    </span>
                    <span>{formatCompactNumber(hoverBar.volume)}</span>
                  </div>
                </div>

                {activeSlot.indicators.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Active Indicators
                    </div>
                    {activeSlot.indicators.map((ind) => {
                      const vals = hoverIndVals[ind.id] || [];
                      return (
                        <div
                          key={ind.id}
                          className="p-2 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] space-y-0.5"
                        >
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            {ind.name} ({Object.values(ind.params).join(', ')})
                          </div>
                          {vals.map((v, i) => (
                            <div key={i} className="flex justify-between font-mono-tabular text-[11px]">
                              <span className="text-slate-400">{v.label}</span>
                              <span style={{ color: v.color }}>
                                {v.value !== null ? v.value.toFixed(4) : '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'orderbook' && (
          <div className="p-2">
            {activeSlot.provider !== 'binance' ? (
              <div className="p-4 text-center text-xs text-slate-500 dark:text-[#8A94A6]">
                <p className="mb-2">
                  Level 2 Order Book depth is available for Binance Spot instruments. Deriv synthetic & forex feeds stream quote ticks without exchange order book depth.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onSelectSymbol({
                      provider: 'binance',
                      symbol: 'BTCUSDT',
                      displayName: 'BTC/USDT',
                      precision: 2,
                    })
                  }
                  className="px-3 py-1.5 rounded bg-[#2962FF] text-white text-xs font-medium"
                >
                  Switch to BTC/USDT
                </button>
              </div>
            ) : !depth ? (
              <div className="p-4 text-center text-xs text-slate-500 dark:text-[#8A94A6]">
                Streaming live Level 2 depth...
              </div>
            ) : (
              <div className="text-[11px] font-mono-tabular">
                <div className="grid grid-cols-3 text-[10px] text-slate-400 dark:text-[#8A94A6] pb-1 px-1">
                  <span>Price</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Total</span>
                </div>
                <div className="flex flex-col-reverse">
                  {depth.asks.slice(0, 14).map((lvl, idx) => {
                    const maxTotal = depth.asks[Math.min(13, depth.asks.length - 1)]?.total || 1;
                    const pct = Math.min(100, (lvl.total / maxTotal) * 100);
                    return (
                      <div
                        key={`a_${idx}`}
                        onClick={() => onPickOrderBookPrice(lvl.price)}
                        className="relative grid grid-cols-3 px-1 py-0.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#191F2D]"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-[#F23645]/12 pointer-events-none"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative text-[#F23645]">
                          {formatPrice(lvl.price, activeSlot.precision)}
                        </span>
                        <span className="relative text-right text-slate-700 dark:text-slate-300">
                          {lvl.size.toFixed(4)}
                        </span>
                        <span className="relative text-right text-slate-500 dark:text-[#8A94A6]">
                          {formatCompactNumber(lvl.total)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {depth.asks[0] && depth.bids[0] && (
                  <div className="my-1.5 py-1 px-2 rounded bg-slate-100 dark:bg-[#191F2D] flex items-center justify-between text-[10px] text-slate-600 dark:text-[#8A94A6]">
                    <span>Spread</span>
                    <span>
                      {formatPrice(depth.asks[0].price - depth.bids[0].price, activeSlot.precision)} (
                      {(((depth.asks[0].price - depth.bids[0].price) / depth.asks[0].price) * 100).toFixed(
                        3
                      )}
                      %)
                    </span>
                  </div>
                )}

                <div>
                  {depth.bids.slice(0, 14).map((lvl, idx) => {
                    const maxTotal = depth.bids[Math.min(13, depth.bids.length - 1)]?.total || 1;
                    const pct = Math.min(100, (lvl.total / maxTotal) * 100);
                    return (
                      <div
                        key={`b_${idx}`}
                        onClick={() => onPickOrderBookPrice(lvl.price)}
                        className="relative grid grid-cols-3 px-1 py-0.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#191F2D]"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-[#089981]/12 pointer-events-none"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative text-[#089981]">
                          {formatPrice(lvl.price, activeSlot.precision)}
                        </span>
                        <span className="relative text-right text-slate-700 dark:text-slate-300">
                          {lvl.size.toFixed(4)}
                        </span>
                        <span className="relative text-right text-slate-500 dark:text-[#8A94A6]">
                          {formatCompactNumber(lvl.total)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'alerts' && (
          <div className="p-2.5 space-y-2">
            <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-[#1E2634] pb-1.5 text-xs">
              <button
                type="button"
                onClick={() => setAlertSubTab('active')}
                className={`px-2 py-0.5 rounded ${
                  alertSubTab === 'active'
                    ? 'bg-[#2962FF] text-white font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Alerts ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertSubTab('log')}
                className={`px-2 py-0.5 rounded ${
                  alertSubTab === 'log'
                    ? 'bg-[#2962FF] text-white font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Trigger Log ({alertHistory.length})
              </button>
            </div>

            {alertSubTab === 'active' ? (
              alerts.length === 0 ? (
                <div className="py-8 px-3 text-center">
                  <p className="text-xs text-slate-500 dark:text-[#8A94A6] mb-3">
                    No alerts configured. Click + above to create a price, indicator, or drawing alert.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenAlertModal()}
                    className="px-3 py-1.5 rounded bg-[#2962FF] text-white text-xs font-medium"
                  >
                    Create First Alert
                  </button>
                </div>
              ) : (
                alerts.map((al) => (
                  <div
                    key={al.id}
                    className="p-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate pr-2">
                        {al.name || al.displayName}
                      </span>
                      <span
                        className={`text-[10px] font-medium shrink-0 ${
                          al.active
                            ? 'text-[#089981]'
                            : al.triggeredAt
                            ? 'text-amber-500'
                            : 'text-slate-400'
                        }`}
                      >
                        {al.active ? 'Active' : al.triggeredAt ? 'Triggered' : 'Paused'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-[#8A94A6] mb-1">
                      {al.sourceLabel || 'Price'} · {al.condition.replace(/_/g, ' ')} @{' '}
                      {formatPrice(al.targetPrice, 2)}
                    </div>
                    {al.note && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1.5 truncate">
                        {al.note}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{al.frequency.replace(/_/g, ' ')}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenAlertModal(undefined, al)}
                          className="text-slate-400 hover:text-[#2962FF]"
                          title="Edit Alert"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleAlert(al.id)}
                          className="text-[#2962FF] hover:underline"
                        >
                          {al.active ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAlert(al.id)}
                          className="text-slate-400 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )
            ) : alertHistory.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No alert triggers logged yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearAlertHistory}
                    className="text-[10px] text-slate-400 hover:text-[#F23645]"
                  >
                    Clear Log
                  </button>
                </div>
                {alertHistory.map((h) => (
                  <div
                    key={h.id}
                    className="p-2 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-[11px]"
                  >
                    <div className="flex justify-between font-mono-tabular text-[10px] text-slate-400 mb-0.5">
                      <span>{formatFullTimestamp(h.time, timezone)}</span>
                      <span>{formatPrice(h.price, activeSlot.precision)}</span>
                    </div>
                    <div className="text-slate-800 dark:text-slate-200">{h.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'objects' && (
          <div className="p-2.5 space-y-3">
            <div>
              <div className="text-[10px] font-semibold text-slate-400 dark:text-[#8A94A6] mb-1.5">
                Indicators ({activeSlot.indicators.length})
              </div>
              {activeSlot.indicators.length === 0 ? (
                <div className="text-xs text-slate-400">No indicators active</div>
              ) : (
                <div className="space-y-1">
                  {activeSlot.indicators.map((ind) => (
                    <div
                      key={ind.id}
                      className="flex items-center justify-between px-2 py-1.5 rounded bg-slate-50 dark:bg-[#0B0E14] text-xs"
                    >
                      <span className="truncate text-slate-700 dark:text-slate-200">
                        {ind.name} ({Object.values(ind.params).join(', ')})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              indicators: activeSlot.indicators.map((x) =>
                                x.id === ind.id ? { ...x, visible: !x.visible } : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          {ind.visible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              indicators: activeSlot.indicators.filter((x) => x.id !== ind.id),
                            })
                          }
                          className="text-slate-500 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] font-semibold text-slate-400 dark:text-[#8A94A6] mb-1.5">
                Drawings ({activeSlot.drawings.length})
              </div>
              {sortedDrawings.length === 0 ? (
                <div className="text-xs text-slate-400">No drawings placed on this chart</div>
              ) : (
                <div className="space-y-1">
                  {sortedDrawings.map((drw) => (
                    <div
                      key={drw.id}
                      className="flex items-center justify-between px-2 py-1.5 rounded bg-slate-50 dark:bg-[#0B0E14] text-xs"
                    >
                      <div className="flex items-center gap-1.5 truncate pr-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: drw.style.color }}
                        />
                        <span className="truncate text-slate-700 dark:text-slate-200 capitalize">
                          {drw.text || drw.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="Bring Forward"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, z: (x.z ?? 0) + 1 } : x
                              ),
                            })
                          }
                          className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Send Back"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, z: (x.z ?? 0) - 1 } : x
                              ),
                            })
                          }
                          className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id ? { ...x, locked: !x.locked } : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          {drw.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.map((x) =>
                                x.id === drw.id
                                  ? { ...x, visible: x.visible === false ? true : false }
                                  : x
                              ),
                            })
                          }
                          className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          {drw.visible === false ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSlot({
                              drawings: activeSlot.drawings.filter((x) => x.id !== drw.id),
                            })
                          }
                          className="text-slate-500 hover:text-[#F23645]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const tabRail = (
    <div className="w-10 flex flex-col items-center py-2 gap-1.5 bg-white dark:bg-[#131722] border-l border-slate-200 dark:border-[#1E2634] shrink-0">
      {tabItems.map((t) => {
        const active = !collapsed && tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            title={t.label}
            onClick={() => {
              if (tab === t.id && !collapsed) onToggleCollapse();
              else {
                setTab(t.id);
                if (collapsed) onToggleCollapse();
              }
            }}
            className={`w-8 h-8 flex items-center justify-center rounded transition-colors ${
              active
                ? 'bg-[#2962FF] text-white'
                : 'text-slate-500 dark:text-[#8A94A6] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#191F2D]'
            }`}
          >
            {t.icon}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* Desktop Right Panel (>=600px) */}
      <div className="hidden min-[600px]:flex h-full shrink-0">
        {!collapsed && (
          <div className="w-[290px] h-full flex border-l border-slate-200 dark:border-[#1E2634] overflow-hidden">
            {panelBody}
          </div>
        )}
        {tabRail}
      </div>

      {/* Mobile Slide-Up Panels Sheet (<600px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex flex-col justify-end min-[600px]:hidden"
          onClick={onCloseMobile}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-[78vh] rounded-t-2xl bg-white dark:bg-[#131722] border-t border-slate-200 dark:border-[#2A3447] flex flex-col overflow-hidden"
          >
            <div className="flex items-center gap-1 px-2 py-2 border-b border-slate-200 dark:border-[#1E2634] overflow-x-auto">
              {tabItems.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded whitespace-nowrap ${
                    tab === t.id
                      ? 'bg-[#2962FF] text-white font-semibold'
                      : 'text-slate-600 dark:text-[#8A94A6]'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
            {panelBody}
          </div>
        </div>
      )}
    </>
  );
};
