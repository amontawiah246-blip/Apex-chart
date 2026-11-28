export type ProviderId = 'binance' | 'deriv';

export type Timeframe =
  | '1s'
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '45m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'
  | (string & {});

export type ChartType =
  | 'candles'
  | 'hollow'
  | 'volume_candles'
  | 'ohlc'
  | 'high_low'
  | 'line'
  | 'line_markers'
  | 'step'
  | 'area'
  | 'hlc_area'
  | 'baseline'
  | 'columns'
  | 'heikin_ashi'
  | 'renko'
  | 'kagi'
  | 'line_break'
  | 'point_figure'
  | 'range'
  | 'volume_footprint'
  | 'session_vp'
  | 'tpo';

export type PriceScaleMode = 'normal' | 'log' | 'percent' | 'indexed100';

export type LayoutMode = '1x1' | '1x2' | '2x1' | '2x2' | '1+2' | '3x1' | '2x3' | '4x2';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export type CursorMode = 'cross' | 'dot' | 'arrow' | 'demonstration' | 'magic';

export interface Candle {
  time: number; // UTC timestamp in milliseconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closed: boolean;
  isTickVolume?: boolean;
}

export type Bar = Candle;

export interface FootprintLevel {
  price: number;
  buyVol: number;
  sellVol: number;
}

export interface DataSource {
  history(symbol: string, tf: Timeframe, endTime?: number, limit?: number): Promise<Candle[]>;
  subscribe(
    symbol: string,
    tf: Timeframe,
    onBar: (c: Candle) => void,
    onStatus?: (status: ConnectionStatus) => void,
    onGapFill?: (candles: Candle[]) => void
  ): () => void;
}

export interface SymbolInfo {
  symbol: string;
  displayName: string;
  provider: ProviderId;
  category: 'crypto' | 'synthetics' | 'forex' | 'commodities' | 'indices';
  baseAsset?: string;
  quoteAsset?: string;
  precision: number;
  marketDisplay?: string;
  submarketDisplay?: string;
  aliases?: string[];
  exchangeIsOpen?: boolean;
  pip?: number;
  isFormula?: boolean;
}

export interface TickerSnapshot {
  symbol: string;
  provider: ProviderId;
  displayName: string;
  category: SymbolInfo['category'];
  lastPrice: number;
  change24h: number;
  changePercent24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  quoteVolume24h: number;
  precision: number;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
}

export interface OrderBookSnapshot {
  symbol: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  lastUpdateId: number;
}

export type DrawingToolType =
  | 'cursor'
  | 'crosshair'
  | 'zoom_in'
  | 'eraser'
  | 'ruler'
  // Lines & channels
  | 'trendline'
  | 'ray'
  | 'extended'
  | 'arrow'
  | 'info_line'
  | 'trend_angle'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'cross_line'
  | 'channel'
  | 'regression_trend'
  | 'flat_top_bottom'
  | 'disjoint_channel'
  | 'pitchfork'
  | 'schiff_pitchfork'
  | 'mod_schiff_pitchfork'
  | 'inside_pitchfork'
  // Fib & Gann
  | 'fib_retracement'
  | 'fib_extension'
  | 'fib_channel'
  | 'fib_time_zone'
  | 'trend_fib_time'
  | 'speed_fan'
  | 'speed_arcs'
  | 'fib_circles'
  | 'fib_spiral'
  | 'fib_wedge'
  | 'pitchfan'
  | 'gann_box'
  | 'gann_square'
  | 'gann_square_fixed'
  | 'gann_fan'
  // Patterns & cycles
  | 'xabcd'
  | 'cypher'
  | 'abcd'
  | 'triangle_pattern'
  | 'three_drives'
  | 'head_shoulders'
  | 'elliott_impulse'
  | 'elliott_correction'
  | 'elliott_triangle'
  | 'elliott_double'
  | 'elliott_triple'
  | 'cyclic_lines'
  | 'time_cycles'
  | 'sine_line'
  // Forecasting, measurement & volume
  | 'long_position'
  | 'short_position'
  | 'forecast'
  | 'projection'
  | 'sector'
  | 'bars_pattern'
  | 'ghost_feed'
  | 'price_range'
  | 'date_range'
  | 'price_date_range'
  | 'anchored_vwap'
  | 'fixed_vp'
  | 'anchored_vp'
  // Shapes, brushes & notes
  | 'brush'
  | 'highlighter'
  | 'rect'
  | 'rotated_rect'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'arc'
  | 'curve'
  | 'double_curve'
  | 'path'
  | 'polyline'
  | 'arrow_marker'
  | 'arrow_up'
  | 'arrow_down'
  | 'flag'
  | 'text'
  | 'anchored_text'
  | 'note'
  | 'anchored_note'
  | 'pin'
  | 'callout'
  | 'comment'
  | 'signpost'
  | 'price_label'
  | 'price_note'
  | 'table'
  | 'emoji';

export interface AnchorPoint {
  time: number;
  price: number;
}

export interface FibLevelConfig {
  ratio: number;
  color: string;
  visible: boolean;
}

export interface DrawingStyle {
  color: string;
  fillColor?: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillOpacity?: number;
  fontSize?: number;
}

export interface DrawingObject {
  id: string;
  type: Exclude<DrawingToolType, 'cursor' | 'crosshair' | 'eraser' | 'ruler' | 'zoom_in'>;
  points: AnchorPoint[];
  style: DrawingStyle;
  text?: string;
  locked?: boolean;
  visible?: boolean;
  z?: number;
  paneId?: 'main' | string;
  timeframes?: string[] | 'all';
  groupName?: string;
  extendLeft?: boolean;
  extendRight?: boolean;
  fibLevels?: FibLevelConfig[];
  riskAccountSize?: number;
  riskPercent?: number;
  barsPatternData?: { open: number; high: number; low: number; close: number; dt: number }[];
  barsPatternMirror?: boolean;
  barsPatternFlip?: boolean;
  emoji?: string;
  tableData?: string[][];
}

export type IndicatorId =
  | 'sma'
  | 'ema'
  | 'wma'
  | 'vwma'
  | 'hma'
  | 'bollinger'
  | 'keltner'
  | 'donchian'
  | 'vwap'
  | 'ichimoku'
  | 'sar'
  | 'supertrend'
  | 'pivots'
  | 'vpvr'
  | 'volume'
  | 'rsi'
  | 'macd'
  | 'stochastic'
  | 'stoch_rsi'
  | 'atr'
  | 'cci'
  | 'willr'
  | 'roc'
  | 'momentum'
  | 'ao'
  | 'adx'
  | 'aroon'
  | 'obv'
  | 'mfi'
  | 'cmf'
  | 'ad';

export type IndicatorSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4' | (string & {});

export interface IndicatorInstance {
  id: string;
  indicatorId: IndicatorId;
  name: string;
  pane: 'main' | 'sub';
  visible: boolean;
  params: Record<string, number>;
  color: string;
  secondaryColor?: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  source?: IndicatorSource;
  visibleTimeframes?: string[] | 'all';
  commitOnClose?: boolean;
  heightRatio?: number;
}

export interface CompareOverlay {
  id: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  color: string;
  visible: boolean;
}

export interface PinePlotOutput {
  name: string;
  color: string;
  lineWidth: number;
  pane: 'main' | 'sub';
  values: (number | null)[];
  style?: 'line' | 'histogram' | 'circles';
}

export interface PineHLineOutput {
  price: number;
  color: string;
  title: string;
  pane: 'main' | 'sub';
}

export interface StrategyTrade {
  id: string;
  side: 'long' | 'short';
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  qty: number;
  pnl: number;
  pnlPercent: number;
  commission?: number;
  entryComment?: string;
  exitComment?: string;
}

export interface StrategyTesterSettings {
  initialCapital: number;
  orderSizeType: 'cash' | 'qty' | 'percent_equity';
  orderSizeValue: number;
  leverage: number;
  commissionType: 'percent' | 'fixed' | 'per_unit';
  commissionValue: number;
  slippageTicks: number;
  limitFillMode: 'touch' | 'beyond';
  decideOnBarClose: boolean;
  startDate?: number;
  endDate?: number;
}

export interface StrategyMetrics {
  netProfit: number;
  netProfitPercent: number;
  grossProfit: number;
  grossLoss: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  avgTrade: number;
  avgTradePercent: number;
  profitFactor: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  sharpeRatio: number;
  buyHoldReturnPercent: number;
  commissionsPaid: number;
  equityCurve: { time: number; equity: number }[];
  trades: StrategyTrade[];
}

export interface PineExecutionResult {
  scriptId: string;
  scriptName: string;
  isStrategy: boolean;
  plots: PinePlotOutput[];
  hlines: PineHLineOutput[];
  bgColors: (string | null)[];
  markers: { time: number; price: number; side: 'buy' | 'sell'; text: string }[];
  alerts?: { time: number; message: string }[];
  strategy?: StrategyMetrics;
  error?: string;
}

export interface CustomScript {
  id: string;
  name: string;
  code: string;
  enabledOnSlots: string[];
  updatedAt: number;
}

export type ChartTimezone = 'local' | 'UTC' | 'America/New_York' | 'Europe/London' | 'Asia/Tokyo';

export interface ChartSettings {
  bullBody: string;
  bearBody: string;
  bullBorder: string;
  bearBorder: string;
  bullWick: string;
  bearWick: string;
  colorBarsBasedOnPrevClose?: boolean;
  showBody?: boolean;
  showBorders?: boolean;
  showWicks?: boolean;
  precisionMode: 'auto' | number;
  timezone: ChartTimezone;
  statusLine: {
    showSymbol: boolean;
    showLogo?: boolean;
    showTitleMode?: 'description' | 'ticker';
    showMarketStatus?: boolean;
    showOHLC: boolean;
    showChange: boolean;
    showVolume: boolean;
    showIndicators: boolean;
  };
  scales: {
    side: 'right' | 'left';
    invert: boolean;
    showLastPriceLine: boolean;
    showLastPriceLabel: boolean;
    showCountdown: boolean;
    showHighLow: boolean;
    showIndicatorLabels: boolean;
    showSymbolNameLabel?: boolean;
    showPlusButton?: boolean;
    textSize?: number;
    scaleLineColor?: string;
    scaleTextColor?: string;
  };
  canvas: {
    gridStyle: 'both' | 'vert' | 'horiz' | 'none';
    crosshairStyle: 'dashed' | 'solid' | 'dotted';
    showWatermark: boolean;
    watermarkMode?: 'replay' | 'always' | 'off';
    watermarkColor?: string;
    watermarkOpacity?: number;
    topMarginPct: number;
    bottomMarginPct: number;
    rightOffsetBars: number;
    navButtonsMode?: 'hover' | 'always' | 'never';
    paneButtonsMode?: 'hover' | 'always' | 'never';
    customBgDark?: string;
    customBgLight?: string;
    gridColorDark?: string;
    gridColorLight?: string;
  };
  trading?: {
    showBuySellButtons: boolean;
    instantOrderPlacement: boolean;
    showPositions: boolean;
    showOrders: boolean;
    showExecutions: boolean;
    extendOrderLines: boolean;
  };
  alertsSettings?: {
    showAlertLines: boolean;
    onlyActiveAlerts: boolean;
    alertLineColor: string;
  };
  events?: {
    showSessionBreaks: boolean;
    showEconomicSessions: boolean;
  };
}

export interface ChartSlotConfig {
  id: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  precision: number;
  timeframe: Timeframe;
  chartType: ChartType;
  priceScaleMode: PriceScaleMode;
  autoScale: boolean;
  showVPVR: boolean;
  indicators: IndicatorInstance[];
  drawings: DrawingObject[];
  compares: CompareOverlay[];
  baselineLevel?: number;
}

export type AlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater'
  | 'less'
  | 'enter_channel'
  | 'exit_channel'
  | 'percent_up'
  | 'percent_down'
  | 'amount_up'
  | 'amount_down'
  | 'rsi_overbought'
  | 'rsi_oversold';

export interface AlertTriggerEntry {
  id: string;
  time: number;
  price: number;
  message: string;
}

export interface PriceAlert {
  id: string;
  name?: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  timeframe?: Timeframe;
  source?: 'price' | 'indicator' | 'drawing' | 'strategy';
  sourceId?: string;
  sourceLabel?: string;
  condition: AlertCondition;
  targetPrice: number;
  upperTarget?: number;
  lowerTarget?: number;
  basePrice?: number;
  threshold?: number;
  frequency: 'once' | 'every_bar' | 'every_bar_close' | 'every_minute';
  expiresAt?: number;
  active: boolean;
  sound: boolean;
  popup?: boolean;
  notification?: boolean;
  webhookUrl?: string;
  note: string;
  createdAt: number;
  triggeredAt?: number;
  lastTriggeredBarTime?: number;
  lastTriggeredAt?: number;
  lastValue?: number;
}

export interface PaperOrder {
  id: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit' | 'stop' | 'stop_limit';
  qty: number;
  limitPrice?: number;
  stopPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  ocoGroupId?: string;
  leverage: number;
  status: 'pending' | 'filled' | 'canceled';
  createdAt: number;
  filledAt?: number;
  filledPrice?: number;
}

export interface PaperPosition {
  id: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  leverage: number;
  openedAt: number;
  entryFee?: number;
}

export interface PaperTradeRecord {
  id: string;
  provider: ProviderId;
  symbol: string;
  displayName: string;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  exitPrice: number;
  feePaid?: number;
  realizedPnl: number;
  realizedPnlPercent: number;
  openedAt: number;
  closedAt: number;
  reason: 'manual' | 'stop_loss' | 'take_profit';
}

export interface PaperAccountState {
  initialBalance: number;
  balance: number;
  feeRate: number; // e.g., 0.001 (0.1%)
  slippagePct: number; // e.g., 0.0002 (0.02%)
  positions: PaperPosition[];
  orders: PaperOrder[];
  history: PaperTradeRecord[];
  equityHistory: { time: number; equity: number }[];
}

export type WatchlistFlag = 'red' | 'blue' | 'green' | 'amber' | 'purple' | null;

export interface WatchlistItem {
  provider: ProviderId;
  symbol: string;
  displayName: string;
  category: SymbolInfo['category'];
  precision: number;
  section?: string;
  flag?: WatchlistFlag;
}

export interface WatchlistCollection {
  id: string;
  name: string;
  items: WatchlistItem[];
}

export interface SyncOptions {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  time: boolean;
  drawings: boolean;
}

export interface IndicatorTemplate {
  id: string;
  name: string;
  indicators: IndicatorInstance[];
}

export interface NamedLayout {
  id: string;
  name: string;
  savedAt: number;
  layout: LayoutMode;
  slots: ChartSlotConfig[];
}

export interface SavedScreen {
  id: string;
  name: string;
  quoteAsset: string;
  minPrice?: number;
  maxPrice?: number;
  minChangePct?: number;
  maxChangePct?: number;
  minVolume?: number;
  rsiFilter?: 'any' | 'overbought' | 'oversold';
  maCross?: 'any' | 'above_sma20' | 'below_sma20' | 'golden_cross';
  timeframe: Timeframe;
}

export interface PublishedIdea {
  id: string;
  title: string;
  notes: string;
  bias: 'long' | 'short' | 'neutral';
  provider: ProviderId;
  symbol: string;
  displayName: string;
  timeframe: Timeframe;
  entryPrice: number;
  indicators: string[];
  drawingsCount: number;
  snapshotSlot: ChartSlotConfig;
  createdAt: number;
}

export interface WorkspaceState {
  theme: 'dark' | 'light';
  layout: LayoutMode;
  activeSlotId: string;
  sync: SyncOptions;
  slots: ChartSlotConfig[];
  watchlist: WatchlistItem[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  alerts: PriceAlert[];
  alertHistory: AlertTriggerEntry[];
  paperAccount: PaperAccountState;
  replayPaperAccount: PaperAccountState;
  customScripts: CustomScript[];
  favoriteTimeframes: Timeframe[];
  favoriteTools: DrawingToolType[];
  favoriteIndicators?: IndicatorId[];
  showFavoritesFloatingBar?: boolean;
  favoriteBarPos?: { x: number; y: number };
  publishedIdeas?: PublishedIdea[];
  chartSettings: ChartSettings;
  indicatorTemplates: IndicatorTemplate[];
  namedLayouts: NamedLayout[];
  savedScreens: SavedScreen[];
  strategySettings: StrategyTesterSettings;
}

export interface ReplayState {
  active: boolean;
  pickingStart: boolean;
  playing: boolean;
  speed: number;
  cutoffTime: number | null;
  slotId: string | null;
  useLowerTimeframe: boolean;
}
