import type {
  ChartSettings,
  ChartSlotConfig,
  CustomScript,
  PaperAccountState,
  StrategyTesterSettings,
  WorkspaceState,
} from '../types/trading';
import { idbGet, idbSet } from './indexedDb';

const STORAGE_KEY = 'apexchart_terminal_workspace_v2';
const IDB_KEY = 'workspace_state_v2';

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  bullBody: '#089981',
  bearBody: '#F23645',
  bullBorder: '#089981',
  bearBorder: '#F23645',
  bullWick: '#089981',
  bearWick: '#F23645',
  colorBarsBasedOnPrevClose: false,
  showBody: true,
  showBorders: true,
  showWicks: true,
  precisionMode: 'auto',
  timezone: 'local',
  statusLine: {
    showSymbol: true,
    showLogo: true,
    showTitleMode: 'description',
    showMarketStatus: true,
    showOHLC: true,
    showChange: true,
    showVolume: true,
    showIndicators: true,
  },
  scales: {
    side: 'right',
    invert: false,
    showLastPriceLine: true,
    showLastPriceLabel: true,
    showCountdown: true,
    showHighLow: false,
    showIndicatorLabels: true,
    showSymbolNameLabel: false,
    showPlusButton: true,
    textSize: 11,
  },
  canvas: {
    gridStyle: 'both',
    crosshairStyle: 'dashed',
    showWatermark: true,
    watermarkMode: 'always',
    watermarkOpacity: 0.08,
    topMarginPct: 16,
    bottomMarginPct: 8,
    rightOffsetBars: 8,
    navButtonsMode: 'hover',
    paneButtonsMode: 'hover',
  },
  trading: {
    showBuySellButtons: true,
    instantOrderPlacement: false,
    showPositions: true,
    showOrders: true,
    showExecutions: true,
    extendOrderLines: true,
  },
  alertsSettings: {
    showAlertLines: true,
    onlyActiveAlerts: true,
    alertLineColor: '#D97706',
  },
  events: {
    showSessionBreaks: false,
    showEconomicSessions: true,
  },
};

export const DEFAULT_STRATEGY_SETTINGS: StrategyTesterSettings = {
  initialCapital: 10000,
  orderSizeType: 'percent_equity',
  orderSizeValue: 95,
  leverage: 1,
  commissionType: 'percent',
  commissionValue: 0.1,
  slippageTicks: 1,
  limitFillMode: 'touch',
  decideOnBarClose: true,
};

export const DEFAULT_SCRIPTS: CustomScript[] = [
  {
    id: 'script_ema_cross',
    name: 'EMA Golden/Death Cross Strategy',
    enabledOnSlots: [],
    updatedAt: Date.now(),
    code: `// ApexChart Strategy Script
const fast = ta.ema(close, input.number('Fast', 9));
const slow = ta.ema(close, input.number('Slow', 21));
plot(fast, 'EMA Fast', '#2962FF', 2);
plot(slow, 'EMA Slow', '#F59E0B', 2);

if (ta.crossover(fast, slow)) strategy.entry('Long', 'long');
if (ta.crossunder(fast, slow)) strategy.close('Long');`,
  },
  {
    id: 'script_rsi_reversion',
    name: 'RSI Mean Reversion (30/70)',
    enabledOnSlots: [],
    updatedAt: Date.now(),
    code: `//@version=5
strategy("RSI Mean Reversion", overlay=false)
const len = input.number('RSI Length', 14);
const r = ta.rsi(input.source('close'), len);
plot(r, "RSI", "#A855F7", 2);
hline(70, "Overbought", "#F23645");
hline(30, "Oversold", "#089981");

if (ta.crossover(r, 30)) {
  strategy.entry("RSI Bounce", "long", "RSI > 30");
}
if (ta.crossunder(r, 70)) {
  strategy.close("RSI Bounce", "RSI < 70");
}`,
  },
  {
    id: 'script_atr_breakout',
    name: 'Volatility ATR Breakout',
    enabledOnSlots: [],
    updatedAt: Date.now(),
    code: `//@version=5
strategy("ATR Breakout", overlay=true)
const ema20 = ta.ema(close, 20);
const atr14 = ta.atr(14);
plot(ema20, "EMA 20", "#2962FF", 2);
if (ta.crossover(close, ema20)) {
  strategy.entry("Trend Long", "long", "Break Up");
}
if (ta.crossunder(close, ema20)) {
  strategy.exit("Trend Long", { stop: close[bar_index] - (atr14[bar_index] || 0) * 2 });
}`,
  },
];

export function createEmptyPaperAccount(initialBalance = 100000): PaperAccountState {
  return {
    initialBalance,
    balance: initialBalance,
    feeRate: 0.001,
    slippagePct: 0.0002,
    positions: [],
    orders: [],
    history: [],
    equityHistory: [{ time: Date.now(), equity: initialBalance }],
  };
}

export function createDefaultSlot(id: string, overrides?: Partial<ChartSlotConfig>): ChartSlotConfig {
  return {
    id,
    provider: 'binance',
    symbol: 'BTCUSDT',
    displayName: 'BTC/USDT',
    precision: 2,
    timeframe: '15m',
    chartType: 'candles',
    priceScaleMode: 'normal',
    autoScale: true,
    showVPVR: false,
    indicators: [
      {
        id: `${id}_vol`,
        indicatorId: 'volume',
        name: 'Volume',
        pane: 'sub',
        visible: true,
        params: { maLength: 20 },
        color: '#2962FF',
        source: 'close',
        visibleTimeframes: 'all',
        heightRatio: 0.18,
      },
      {
        id: `${id}_ema20`,
        indicatorId: 'ema',
        name: 'EMA',
        pane: 'main',
        visible: true,
        params: { length: 20 },
        color: '#F59E0B',
        source: 'close',
        visibleTimeframes: 'all',
      },
    ],
    drawings: [],
    compares: [],
    ...overrides,
  };
}

export function createDefaultWorkspace(): WorkspaceState {
  const defaultWatchlist = [
    { provider: 'binance' as const, symbol: 'BTCUSDT', displayName: 'BTC/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: 'blue' as const },
    { provider: 'binance' as const, symbol: 'ETHUSDT', displayName: 'ETH/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'SOLUSDT', displayName: 'SOL/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'BNBUSDT', displayName: 'BNB/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'XRPUSDT', displayName: 'XRP/USDT', category: 'crypto' as const, precision: 4, section: 'Crypto Spot', flag: null },
    { provider: 'deriv' as const, symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: 'red' as const },
    { provider: 'deriv' as const, symbol: 'OTC_SPC', displayName: 'US 500 (S&P)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: null },
    { provider: 'deriv' as const, symbol: 'OTC_DJI', displayName: 'Wall Street 30 (US30)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: null },
    { provider: 'deriv' as const, symbol: 'frxEURUSD', displayName: 'EUR/USD', category: 'forex' as const, precision: 5, section: 'Forex & Commodities', flag: 'red' as const },
    { provider: 'deriv' as const, symbol: 'frxGBPUSD', displayName: 'GBP/USD', category: 'forex' as const, precision: 5, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'frxUSDJPY', displayName: 'USD/JPY', category: 'forex' as const, precision: 3, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'frxXAUUSD', displayName: 'Gold / USD (XAU)', category: 'commodities' as const, precision: 2, section: 'Forex & Commodities', flag: 'green' as const },
    { provider: 'deriv' as const, symbol: 'frxXAGUSD', displayName: 'Silver / USD (XAG)', category: 'commodities' as const, precision: 3, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'R_100', displayName: 'Volatility 100', category: 'synthetics' as const, precision: 2, section: 'Deriv Synthetics', flag: 'amber' as const },
    { provider: 'deriv' as const, symbol: 'R_75', displayName: 'Volatility 75', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: '1HZ100V', displayName: 'Volatility 100 (1s)', category: 'synthetics' as const, precision: 2, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: 'BOOM1000', displayName: 'Boom 1000 Index', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: 'CRASH1000', displayName: 'Crash 1000 Index', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
  ];

  return {
    theme: 'dark',
    layout: '1x1',
    activeSlotId: 'slot_1',
    sync: {
      symbol: false,
      interval: false,
      crosshair: true,
      time: false,
      drawings: false,
    },
    slots: [
      createDefaultSlot('slot_1', { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_2', { provider: 'deriv', symbol: 'R_100', displayName: 'Volatility 100 Index', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_3', { provider: 'binance', symbol: 'ETHUSDT', displayName: 'ETH/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_4', { provider: 'deriv', symbol: 'frxEURUSD', displayName: 'EUR/USD', precision: 5, timeframe: '15m' }),
      createDefaultSlot('slot_5', { provider: 'deriv', symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_6', { provider: 'deriv', symbol: 'R_75', displayName: 'Volatility 75 Index', precision: 4, timeframe: '15m' }),
      createDefaultSlot('slot_7', { provider: 'binance', symbol: 'SOLUSDT', displayName: 'SOL/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_8', { provider: 'deriv', symbol: 'frxXAUUSD', displayName: 'Gold / USD', precision: 2, timeframe: '15m' }),
    ],
    watchlist: defaultWatchlist,
    watchlists: [
      { id: 'wl_main', name: 'Watchlist', items: defaultWatchlist },
      { id: 'wl_crypto', name: 'Crypto Spot', items: defaultWatchlist.filter((w) => w.provider === 'binance') },
      { id: 'wl_fx_nq', name: 'Forex, Gold & NQ', items: defaultWatchlist.filter((w) => w.category === 'forex' || w.category === 'commodities' || w.category === 'indices') },
    ],
    activeWatchlistId: 'wl_main',
    alerts: [],
    alertHistory: [],
    paperAccount: createEmptyPaperAccount(100000),
    replayPaperAccount: createEmptyPaperAccount(100000),
    customScripts: DEFAULT_SCRIPTS,
    favoriteTimeframes: ['1m', '5m', '15m', '1h', '4h', '1d'],
    favoriteTools: ['trendline', 'hline', 'rect', 'fib_retracement', 'long_position', 'short_position'],
    favoriteIndicators: ['ema', 'rsi', 'macd', 'bollinger', 'volume'],
    showFavoritesFloatingBar: true,
    favoriteBarPos: { x: 14, y: 54 },
    publishedIdeas: [],
    chartSettings: DEFAULT_CHART_SETTINGS,
    indicatorTemplates: [
      {
        id: 'tpl_ema_ribbon',
        name: 'EMA Triple Ribbon (20/50/200)',
        indicators: [
          { id: 'tpl_vol', indicatorId: 'volume', name: 'Volume', pane: 'sub', visible: true, params: { maLength: 20 }, color: '#2962FF' },
          { id: 'tpl_e20', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 20 }, color: '#F59E0B' },
          { id: 'tpl_e50', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 50 }, color: '#2962FF' },
          { id: 'tpl_e200', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 200 }, color: '#EC4899' },
        ],
      },
      {
        id: 'tpl_momentum',
        name: 'BB + RSI + MACD',
        indicators: [
          { id: 'tpl_bb', indicatorId: 'bollinger', name: 'BB', pane: 'main', visible: true, params: { length: 20, mult: 2 }, color: '#2962FF', secondaryColor: '#60A5FA' },
          { id: 'tpl_rsi', indicatorId: 'rsi', name: 'RSI', pane: 'sub', visible: true, params: { length: 14 }, color: '#A855F7' },
          { id: 'tpl_macd', indicatorId: 'macd', name: 'MACD', pane: 'sub', visible: true, params: { fast: 12, slow: 26, signal: 9 }, color: '#2962FF', secondaryColor: '#F59E0B' },
        ],
      },
    ],
    namedLayouts: [],
    savedScreens: [
      { id: 'scr_gainers', name: 'USDT High-Vol Movers', quoteAsset: 'USDT', minChangePct: 2, minVolume: 5_000_000, timeframe: '1h' },
      { id: 'scr_oversold', name: 'RSI Oversold (<35)', quoteAsset: 'USDT', minVolume: 10_000_000, rsiFilter: 'oversold', timeframe: '4h' },
    ],
    strategySettings: DEFAULT_STRATEGY_SETTINGS,
  };
}

export function hydrateWorkspace(parsed: Partial<WorkspaceState> | null | undefined): WorkspaceState {
  const def = createDefaultWorkspace();
  if (!parsed) return def;
  const slots = (parsed.slots && parsed.slots.length >= 8 ? parsed.slots : def.slots).map((s) => ({
    ...createDefaultSlot(s.id),
    ...s,
    drawings: Array.isArray(s.drawings)
      ? s.drawings.map((d) => ({
          ...d,
          points: Array.isArray(d.points)
            ? d.points.map((pt) => ({
                ...pt,
                time: pt.time < 100_000_000_000 ? pt.time * 1000 : pt.time,
              }))
            : [],
        }))
      : [],
  }));

  return {
    ...def,
    ...parsed,
    sync: { ...def.sync, ...(parsed.sync || {}) },
    chartSettings: {
      ...def.chartSettings,
      ...(parsed.chartSettings || {}),
      statusLine: { ...def.chartSettings.statusLine, ...(parsed.chartSettings?.statusLine || {}) },
      scales: { ...def.chartSettings.scales, ...(parsed.chartSettings?.scales || {}) },
      canvas: { ...def.chartSettings.canvas, ...(parsed.chartSettings?.canvas || {}) },
      trading: { ...def.chartSettings.trading!, ...(parsed.chartSettings?.trading || {}) },
      alertsSettings: { ...def.chartSettings.alertsSettings!, ...(parsed.chartSettings?.alertsSettings || {}) },
      events: { ...def.chartSettings.events!, ...(parsed.chartSettings?.events || {}) },
    },
    strategySettings: { ...def.strategySettings, ...(parsed.strategySettings || {}) },
    slots,
    watchlist: parsed.watchlist && parsed.watchlist.length > 0 ? parsed.watchlist : def.watchlist,
    watchlists: parsed.watchlists && parsed.watchlists.length > 0 ? parsed.watchlists : def.watchlists,
    alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
    alertHistory: Array.isArray(parsed.alertHistory) ? parsed.alertHistory : [],
    paperAccount: parsed.paperAccount
      ? { ...def.paperAccount, ...parsed.paperAccount, equityHistory: parsed.paperAccount.equityHistory || def.paperAccount.equityHistory }
      : def.paperAccount,
    replayPaperAccount: parsed.replayPaperAccount
      ? { ...def.replayPaperAccount, ...parsed.replayPaperAccount, equityHistory: parsed.replayPaperAccount.equityHistory || def.replayPaperAccount.equityHistory }
      : def.replayPaperAccount,
    customScripts: parsed.customScripts && parsed.customScripts.length > 0 ? parsed.customScripts : def.customScripts,
    favoriteTimeframes: parsed.favoriteTimeframes && parsed.favoriteTimeframes.length > 0 ? parsed.favoriteTimeframes : def.favoriteTimeframes,
    favoriteTools: Array.isArray(parsed.favoriteTools) ? parsed.favoriteTools : def.favoriteTools,
    favoriteIndicators: Array.isArray(parsed.favoriteIndicators) ? parsed.favoriteIndicators : def.favoriteIndicators,
    showFavoritesFloatingBar: parsed.showFavoritesFloatingBar ?? def.showFavoritesFloatingBar,
    favoriteBarPos: parsed.favoriteBarPos || def.favoriteBarPos,
    publishedIdeas: Array.isArray(parsed.publishedIdeas) ? parsed.publishedIdeas : [],
    indicatorTemplates: parsed.indicatorTemplates && parsed.indicatorTemplates.length > 0 ? parsed.indicatorTemplates : def.indicatorTemplates,
    namedLayouts: Array.isArray(parsed.namedLayouts) ? parsed.namedLayouts : [],
    savedScreens: parsed.savedScreens && parsed.savedScreens.length > 0 ? parsed.savedScreens : def.savedScreens,
  };
}

export function loadWorkspace(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('apexchart_terminal_workspace_v1');
    if (!raw) return createDefaultWorkspace();
    return hydrateWorkspace(JSON.parse(raw) as Partial<WorkspaceState>);
  } catch {
    return createDefaultWorkspace();
  }
}

export async function loadWorkspaceFromIDB(): Promise<WorkspaceState | null> {
  const data = await idbGet<Partial<WorkspaceState>>(IDB_KEY);
  if (!data) return null;
  return hydrateWorkspace(data);
}

export function saveWorkspace(state: WorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore localStorage quota error
  }
  void idbSet(IDB_KEY, state);
}
