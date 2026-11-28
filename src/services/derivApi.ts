import type { Bar, ConnectionStatus, DataSource, SymbolInfo, Timeframe } from '../types/trading';
import { timeframeToMs, timeframeToSeconds } from '../utils/format';

const DERIV_WS_URL = 'wss://ws.derivws.com/websockets/v3?app_id=1089';

type MessageHandler = (msg: Record<string, any>) => void;

class DerivApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

function isMarketClosedErr(err: unknown): boolean {
  if (!err) return false;
  const code = (err as any)?.code ? String((err as any).code).toLowerCase() : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code.includes('marketisclosed') ||
    code.includes('marketclosed') ||
    msg.includes('presently closed') ||
    msg.includes('market is closed') ||
    msg.includes('trading is suspended') ||
    msg.includes('not available for subscription')
  );
}

class DerivWebSocketManager {
  private ws: WebSocket | null = null;
  private reqCounter = 1;
  private pending = new Map<number, { resolve: (data: any) => void; reject: (err: Error) => void }>();
  private subscriptions = new Map<string, MessageHandler>();
  private statusListeners = new Set<(s: ConnectionStatus) => void>();
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private status: ConnectionStatus = 'connecting';
  private openPromise: Promise<void> | null = null;
  private reconnectCallbacks = new Set<() => void>();
  private hasConnectedOnce = false;

  private setStatus(next: ConnectionStatus) {
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  public onStatus(cb: (s: ConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  public onReconnect(cb: () => void): () => void {
    this.reconnectCallbacks.add(cb);
    return () => {
      this.reconnectCallbacks.delete(cb);
    };
  }

  private ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.openPromise) return this.openPromise;

    this.setStatus('connecting');
    this.openPromise = new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        this.setStatus('connected');
        this.openPromise = null;
        resolve();
      }, 1200);

      const ws = new WebSocket(DERIV_WS_URL);
      this.ws = ws;

      ws.onopen = () => {
        window.clearTimeout(timeout);
        this.setStatus('connected');
        this.openPromise = null;
        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ ping: 1 }));
          }
        }, 25000);
        resolve();
        const isReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        if (isReconnect) this.reconnectCallbacks.forEach((cb) => cb());
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.msg_type === 'ping') return;
          const reqId = msg.req_id;
          if (reqId && this.pending.has(reqId)) {
            const entry = this.pending.get(reqId)!;
            this.pending.delete(reqId);
            if (msg.error) {
              entry.reject(new DerivApiError(msg.error.message || 'Deriv API error', msg.error.code));
            } else {
              entry.resolve(msg);
            }
          }
          const subId = msg.subscription?.id;
          if (subId && this.subscriptions.has(subId)) {
            this.subscriptions.get(subId)?.(msg);
          }
        } catch {
          // Ignore invalid JSON
        }
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        this.setStatus('connected');
        this.openPromise = null;
        resolve();
      };

      ws.onclose = () => {
        this.openPromise = null;
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.pending.forEach((p) => p.reject(new Error('Deriv socket closed')));
        this.pending.clear();
        this.subscriptions.clear();
        this.setStatus('reconnecting');
      };
    });

    return this.openPromise;
  }

  public async request<T = any>(payload: Record<string, any>): Promise<T> {
    await this.ensureConnected();
    const req_id = this.reqCounter++;
    return new Promise<T>((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Deriv WebSocket not open'));
        return;
      }
      this.pending.set(req_id, { resolve, reject });
      this.ws.send(JSON.stringify({ ...payload, req_id }));
    });
  }

  public async subscribe(
    payload: Record<string, any>,
    onMessage: MessageHandler
  ): Promise<{ initial: any; unsubscribe: () => void }> {
    const initial = await this.request({ ...payload, subscribe: 1 });
    const subId: string | undefined = initial?.subscription?.id;
    if (subId) {
      this.subscriptions.set(subId, onMessage);
    }
    return {
      initial,
      unsubscribe: () => {
        if (subId) {
          this.subscriptions.delete(subId);
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ forget: subId }));
          }
        }
      },
    };
  }
}

export const derivClient = new DerivWebSocketManager();

// Curated core Deriv instruments so NQ / NAS100 / Forex / Gold / Silver / Synthetics are always discoverable
export const CURATED_DERIV_SYMBOLS: SymbolInfo[] = [
  { symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['NQ', 'NAS100', 'NASDAQ', 'US100', 'USTEC', 'NDX'] },
  { symbol: 'OTC_SPC', displayName: 'US 500 (S&P 500)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['SPX', 'US500', 'SP500', 'ES', 'SPY'] },
  { symbol: 'OTC_DJI', displayName: 'Wall Street 30 (US30)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Americas', aliases: ['US30', 'DJI', 'DOW', 'YM', 'DJIA'] },
  { symbol: 'OTC_FTSE', displayName: 'UK 100 (FTSE)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Europe', aliases: ['UK100', 'FTSE', 'FTSE100'] },
  { symbol: 'OTC_GDAXI', displayName: 'Germany 40 (DAX)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Europe', aliases: ['DAX', 'GER40', 'DE40', 'GDAXI'] },
  { symbol: 'OTC_N225', displayName: 'Japan 225 (Nikkei)', provider: 'deriv', category: 'indices', precision: 2, marketDisplay: 'Deriv · Stock Indices', submarketDisplay: 'Asia', aliases: ['JP225', 'NIKKEI', 'N225'] },
  { symbol: 'frxXAUUSD', displayName: 'Gold / USD (XAU)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['GOLD', 'XAUUSD', 'XAU', 'GC'] },
  { symbol: 'frxXAGUSD', displayName: 'Silver / USD (XAG)', provider: 'deriv', category: 'commodities', precision: 3, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['SILVER', 'XAGUSD', 'XAG', 'SI'] },
  { symbol: 'frxXPTUSD', displayName: 'Platinum / USD (XPT)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['PLATINUM', 'XPTUSD', 'XPT'] },
  { symbol: 'frxXPDUSD', displayName: 'Palladium / USD (XPD)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Metals', aliases: ['PALLADIUM', 'XPDUSD', 'XPD'] },
  { symbol: 'frxBROUSD', displayName: 'Oil / USD (Brent)', provider: 'deriv', category: 'commodities', precision: 2, marketDisplay: 'Deriv · Commodities', submarketDisplay: 'Energy', aliases: ['OIL', 'BRENT', 'UKOIL', 'CL', 'USOIL'] },
  { symbol: 'frxEURUSD', displayName: 'EUR/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['EURUSD', 'EUR', 'EURO'] },
  { symbol: 'frxGBPUSD', displayName: 'GBP/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['GBPUSD', 'CABLE', 'GBP'] },
  { symbol: 'frxUSDJPY', displayName: 'USD/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDJPY', 'JPY'] },
  { symbol: 'frxAUDUSD', displayName: 'AUD/USD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['AUDUSD', 'AUSSIE'] },
  { symbol: 'frxUSDCAD', displayName: 'USD/CAD', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDCAD', 'LOONIE'] },
  { symbol: 'frxUSDCHF', displayName: 'USD/CHF', provider: 'deriv', category: 'forex', precision: 5, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Major Pairs', aliases: ['USDCHF', 'SWISSY'] },
  { symbol: 'frxGBPJPY', displayName: 'GBP/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Minor Pairs', aliases: ['GBPJPY', 'GJ'] },
  { symbol: 'frxEURJPY', displayName: 'EUR/JPY', provider: 'deriv', category: 'forex', precision: 3, marketDisplay: 'Deriv · Forex', submarketDisplay: 'Minor Pairs', aliases: ['EURJPY', 'EJ'] },
  { symbol: 'R_100', displayName: 'Volatility 100 Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V100', 'R100', 'VOL100'] },
  { symbol: 'R_75', displayName: 'Volatility 75 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V75', 'R75', 'VOL75'] },
  { symbol: 'R_50', displayName: 'Volatility 50 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V50', 'R50'] },
  { symbol: 'R_25', displayName: 'Volatility 25 Index', provider: 'deriv', category: 'synthetics', precision: 3, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V25', 'R25'] },
  { symbol: 'R_10', displayName: 'Volatility 10 Index', provider: 'deriv', category: 'synthetics', precision: 3, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V10', 'R10'] },
  { symbol: '1HZ100V', displayName: 'Volatility 100 (1s) Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V100 1S', '1HZ100'] },
  { symbol: '1HZ75V', displayName: 'Volatility 75 (1s) Index', provider: 'deriv', category: 'synthetics', precision: 2, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Continuous Indices', aliases: ['V75 1S', '1HZ75'] },
  { symbol: 'BOOM1000', displayName: 'Boom 1000 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['BOOM1000'] },
  { symbol: 'CRASH1000', displayName: 'Crash 1000 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['CRASH1000'] },
  { symbol: 'BOOM500', displayName: 'Boom 500 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['BOOM500'] },
  { symbol: 'CRASH500', displayName: 'Crash 500 Index', provider: 'deriv', category: 'synthetics', precision: 4, marketDisplay: 'Deriv · Derived', submarketDisplay: 'Crash/Boom', aliases: ['CRASH500'] },
];

const CURATED_ALIAS_MAP = new Map(CURATED_DERIV_SYMBOLS.map((s) => [s.symbol, s]));

let cachedDerivSymbols: SymbolInfo[] | null = null;
let cachedAt = 0;

function pipToPrecision(pip?: number): number {
  if (!pip || pip >= 1) return 2;
  const s = pip.toString();
  if (s.includes('e-')) {
    return Math.min(6, parseInt(s.split('e-')[1], 10));
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 2 : Math.min(6, s.length - dot - 1);
}

function mapDerivCategory(market: string, submarket = '', symbol = ''): SymbolInfo['category'] {
  const m = market.toLowerCase();
  const sm = submarket.toLowerCase();
  const sym = symbol.toUpperCase();
  if (m === 'synthetic_index' || m === 'basket_index' || m === 'derived') return 'synthetics';
  if (m === 'forex') {
    if (sym.includes('XAU') || sym.includes('XAG') || sym.includes('XPT') || sym.includes('XPD') || sm.includes('metal')) {
      return 'commodities';
    }
    return 'forex';
  }
  if (m === 'commodities' || sm.includes('metal') || sm.includes('energy') || sym.includes('OIL')) return 'commodities';
  if (m === 'cryptocurrency' || m === 'crypto') return 'crypto';
  return 'indices';
}

function deriveAliases(sym: string, displayName: string): string[] {
  const base = CURATED_ALIAS_MAP.get(sym)?.aliases || [];
  const extra: string[] = [...base];
  const up = sym.toUpperCase();
  const dn = displayName.toUpperCase();
  if (up.includes('NDX') || dn.includes('TECH 100') || dn.includes('NASDAQ')) extra.push('NQ', 'NAS100', 'NASDAQ', 'US100', 'USTEC');
  if (up.includes('SPC') || dn.includes('US 500')) extra.push('SPX', 'SP500', 'US500', 'ES');
  if (up.includes('DJI') || dn.includes('WALL STREET')) extra.push('US30', 'DJI', 'DOW');
  if (up.includes('XAU') || dn.includes('GOLD')) extra.push('GOLD', 'XAUUSD', 'XAU');
  if (up.includes('XAG') || dn.includes('SILVER')) extra.push('SILVER', 'XAGUSD', 'XAG');
  if (up.includes('OIL') || up.includes('BRO') || dn.includes('OIL')) extra.push('OIL', 'WTI', 'BRENT', 'USOIL', 'UKOIL');
  if (up.startsWith('FRX')) extra.push(up.slice(3));
  return Array.from(new Set(extra));
}

export async function fetchDerivSymbols(): Promise<SymbolInfo[]> {
  if (cachedDerivSymbols && cachedDerivSymbols.length > CURATED_DERIV_SYMBOLS.length && Date.now() - cachedAt < 300_000) {
    return cachedDerivSymbols;
  }

  let rows: any[] = [];
  try {
    const res = await derivClient.request({ active_symbols: 'full' });
    rows = Array.isArray(res?.active_symbols) ? res.active_symbols : [];
  } catch {
    try {
      const res = await derivClient.request({ active_symbols: 'brief' });
      rows = Array.isArray(res?.active_symbols) ? res.active_symbols : [];
    } catch {
      rows = [];
    }
  }

  const bySymbol = new Map<string, SymbolInfo>();
  for (const c of CURATED_DERIV_SYMBOLS) {
    bySymbol.set(c.symbol, c);
  }

  for (const r of rows) {
    const sym = String(r.symbol || '');
    if (!sym) continue;
    const curated = CURATED_ALIAS_MAP.get(sym);
    const displayName = curated?.displayName || r.display_name || sym;
    const cat = mapDerivCategory(String(r.market || ''), String(r.submarket || ''), sym);
    bySymbol.set(sym, {
      symbol: sym,
      displayName,
      provider: 'deriv',
      category: curated?.category || cat,
      precision: pipToPrecision(r.pip) || curated?.precision || 2,
      pip: r.pip ? Number(r.pip) : undefined,
      marketDisplay: `Deriv · ${r.market_display_name || r.market || 'Market'}`,
      submarketDisplay: r.submarket_display_name || r.submarket || curated?.submarketDisplay,
      exchangeIsOpen: r.exchange_is_open === undefined ? true : Boolean(r.exchange_is_open) && !Boolean(r.is_trading_suspended),
      aliases: deriveAliases(sym, displayName),
    });
  }

  const list = Array.from(bySymbol.values());
  if (rows.length > 0) {
    cachedDerivSymbols = list;
    cachedAt = Date.now();
  }
  return list;
}

const DERIV_NATIVE_GRANULARITIES = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];

export function resolveDerivGranularity(tf: Timeframe): { granularity: number; aggregateMs: number | null; isMonthly?: boolean; isWeekly?: boolean } {
  if (tf === '1s') return { granularity: 1, aggregateMs: null };
  if (tf === '1w') return { granularity: 86400, aggregateMs: 604800_000, isWeekly: true };
  if (tf === '1M') return { granularity: 86400, aggregateMs: 2592000_000, isMonthly: true };
  const secs = timeframeToSeconds(tf);
  if (DERIV_NATIVE_GRANULARITIES.includes(secs)) {
    return { granularity: secs, aggregateMs: null };
  }
  for (let i = DERIV_NATIVE_GRANULARITIES.length - 1; i >= 0; i--) {
    const g = DERIV_NATIVE_GRANULARITIES[i];
    if (secs >= g && secs % g === 0) {
      return { granularity: g, aggregateMs: secs * 1000 };
    }
  }
  return { granularity: 60, aggregateMs: secs * 1000 };
}

function getBucketTime(epochMs: number, tf: Timeframe, aggregateMs: number | null, isWeekly?: boolean, isMonthly?: boolean): number {
  if (isWeekly || tf === '1w') {
    const d = new Date(epochMs);
    const diffToMonday = (d.getUTCDay() + 6) % 7;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMonday);
  }
  if (isMonthly || tf === '1M') {
    const d = new Date(epochMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }
  if (aggregateMs) {
    return Math.floor(epochMs / aggregateMs) * aggregateMs;
  }
  return epochMs;
}

function aggregateDerivBars(rawBars: Bar[], tf: Timeframe, aggregateMs: number | null, isWeekly?: boolean, isMonthly?: boolean): Bar[] {
  if (!aggregateMs && !isWeekly && !isMonthly) return rawBars;
  const buckets = new Map<number, Bar>();
  for (const b of rawBars) {
    const bt = getBucketTime(b.time, tf, aggregateMs, isWeekly, isMonthly);
    const existing = buckets.get(bt);
    if (!existing) {
      buckets.set(bt, { ...b, time: bt });
    } else {
      existing.high = Math.max(existing.high, b.high);
      existing.low = Math.min(existing.low, b.low);
      existing.close = b.close;
      existing.volume += b.volume;
      existing.closed = b.closed;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function aggregateTicksToOneSec(times: number[], prices: number[]): Bar[] {
  const map = new Map<number, Bar>();
  for (let i = 0; i < times.length; i++) {
    const t = Math.floor(times[i]) * 1000;
    const p = Number(prices[i]);
    const existing = map.get(t);
    if (!existing) {
      map.set(t, { time: t, open: p, high: p, low: p, close: p, volume: 1, closed: true, isTickVolume: true });
    } else {
      existing.high = Math.max(existing.high, p);
      existing.low = Math.min(existing.low, p);
      existing.close = p;
      existing.volume += 1;
    }
  }
  const arr = Array.from(map.values()).sort((a, b) => a.time - b.time);
  if (arr.length > 0) arr[arr.length - 1].closed = false;
  return arr;
}

function mapRawCandles(candles: any[], granularity: number): Bar[] {
  const now = Date.now();
  return candles.map((c: any) => {
    const tMs = Number(c.epoch) * 1000;
    return {
      time: tMs,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: 1,
      closed: now >= tMs + granularity * 1000,
      isTickVolume: true,
    };
  });
}

export async function fetchDerivOlderCandles(
  symbol: string,
  timeframe: Timeframe,
  endTimeMs?: number,
  count = 1000
): Promise<Bar[]> {
  const endParam = endTimeMs !== undefined ? String(Math.floor(endTimeMs / 1000)) : 'latest';
  if (timeframe === '1s') {
    const res = await derivClient.request({
      ticks_history: symbol,
      style: 'ticks',
      count: Math.min(5000, count),
      end: endParam,
      adjust_start_time: 1,
    });
    const times: number[] = res?.history?.times || [];
    const prices: number[] = res?.history?.prices || [];
    return aggregateTicksToOneSec(times, prices);
  }
  const { granularity, aggregateMs, isWeekly, isMonthly } = resolveDerivGranularity(timeframe);
  const res = await derivClient.request({
    ticks_history: symbol,
    style: 'candles',
    granularity,
    count: Math.min(5000, count),
    end: endParam,
    adjust_start_time: 1,
  });
  const candles = Array.isArray(res?.candles) ? res.candles : [];
  const bars = mapRawCandles(candles, granularity);
  return aggregateDerivBars(bars, timeframe, aggregateMs, isWeekly, isMonthly);
}

export function subscribeDerivCandles(
  symbol: string,
  timeframe: Timeframe,
  onHistory: (bars: Bar[]) => void,
  onBarUpdate: (bar: Bar) => void,
  onStatus?: (status: ConnectionStatus) => void,
  onMarketClosed?: (closed: boolean) => void
): () => void {
  let cancelled = false;
  let currentUnsub: (() => void) | null = null;
  let closedRetryTimer: number | null = null;
  let activeBars: Bar[] = [];

  const offStatus = derivClient.onStatus((s) => onStatus?.(s));

  const start = async () => {
    try {
      if (currentUnsub) {
        currentUnsub();
        currentUnsub = null;
      }
      if (closedRetryTimer !== null) {
        window.clearTimeout(closedRetryTimer);
        closedRetryTimer = null;
      }

      onStatus?.('connecting');
      let histBars: Bar[] = [];
      try {
        histBars = await fetchDerivOlderCandles(symbol, timeframe, undefined, 1000);
        if (cancelled) return;
        activeBars = histBars;
        onHistory(histBars);
        onMarketClosed?.(false);
        onStatus?.('connected');
      } catch (err) {
        if (isMarketClosedErr(err)) {
          onMarketClosed?.(true);
          onStatus?.('connected');
          histBars = await fetchDerivOlderCandles(symbol, timeframe, undefined, 1000);
          if (!cancelled) {
            activeBars = histBars;
            onHistory(histBars);
          }
          closedRetryTimer = window.setTimeout(() => { if (!cancelled) void start(); }, 60_000);
          return;
        }
        onStatus?.('error');
        throw err;
      }

      const { aggregateMs, isWeekly, isMonthly } = resolveDerivGranularity(timeframe);
      const tfMs = timeframeToMs(timeframe);

      const { unsubscribe } = await derivClient.subscribe(
        { ticks: symbol },
        (msg) => {
          if (cancelled || (msg.msg_type !== 'tick' && !msg.tick)) return;
          const tick = msg.tick || msg;
          const epochMs = Number(tick.epoch) * 1000;
          const price = Number(tick.quote);
          if (!Number.isFinite(price)) return;

          const bucketTime =
            timeframe === '1s'
              ? Math.floor(epochMs / 1000) * 1000
              : aggregateMs || isWeekly || isMonthly
              ? getBucketTime(epochMs, timeframe, aggregateMs, isWeekly, isMonthly)
              : Math.floor(epochMs / tfMs) * tfMs;

          if (activeBars.length > 0) {
            const last = activeBars[activeBars.length - 1];
            if (last.time === bucketTime) {
              const updated: Bar = {
                ...last,
                high: Math.max(last.high, price),
                low: Math.min(last.low, price),
                close: price,
                volume: last.volume + 1,
                closed: false,
              };
              activeBars[activeBars.length - 1] = updated;
              onBarUpdate(updated);
              return;
            }
            if (bucketTime > last.time) {
              const newBar: Bar = {
                time: bucketTime,
                open: last.close,
                high: Math.max(last.close, price),
                low: Math.min(last.close, price),
                close: price,
                volume: 1,
                closed: false,
                isTickVolume: true,
              };
              activeBars.push(newBar);
              if (activeBars.length > 3000) activeBars.shift();
              onBarUpdate(newBar);
              return;
            }
          } else {
            const newBar: Bar = {
              time: bucketTime,
              open: price,
              high: price,
              low: price,
              close: price,
              volume: 1,
              closed: false,
              isTickVolume: true,
            };
            activeBars.push(newBar);
            onBarUpdate(newBar);
          }
        }
      );
      if (cancelled) {
        unsubscribe();
        return;
      }
      currentUnsub = unsubscribe;
    } catch {
      if (!cancelled) onStatus?.('error');
    }
  };

  start();
  const offReconnect = derivClient.onReconnect(() => {
    if (!cancelled) start();
  });

  return () => {
    cancelled = true;
    offStatus();
    offReconnect();
    if (closedRetryTimer !== null) window.clearTimeout(closedRetryTimer);
    if (currentUnsub) currentUnsub();
  };
}

export const derivDataSource: DataSource = {
  history: (symbol: string, tf: Timeframe, endTime?: number, limit = 1000) =>
    fetchDerivOlderCandles(symbol, tf, endTime, limit),
  subscribe: (
    symbol: string,
    tf: Timeframe,
    onBar: (c: Bar) => void,
    onStatus?: (status: ConnectionStatus) => void,
    onGapFill?: (candles: Bar[]) => void
  ) =>
    subscribeDerivCandles(
      symbol,
      tf,
      (hist) => onGapFill?.(hist),
      onBar,
      onStatus
    ),
};

export async function fetchDerivDailyStats(symbol: string): Promise<{
  lastPrice: number;
  prevClose: number;
  change: number;
  changePercent: number;
  high24h: number;
  low24h: number;
} | null> {
  try {
    const res = await derivClient.request({
      ticks_history: symbol,
      style: 'candles',
      granularity: 86400,
      count: 3,
      end: 'latest',
      adjust_start_time: 1,
    });
    const candles = Array.isArray(res?.candles) ? res.candles : [];
    if (candles.length === 0) return null;
    const latest = candles[candles.length - 1];
    const prev = candles.length > 1 ? candles[candles.length - 2] : latest;
    const lastPrice = Number(latest.close);
    const prevClose = candles.length > 1 ? Number(prev.close) : Number(latest.open);
    const change = lastPrice - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
    return {
      lastPrice,
      prevClose,
      change,
      changePercent,
      high24h: Number(latest.high),
      low24h: Number(latest.low),
    };
  } catch {
    return null;
  }
}

export function subscribeDerivTicks(
  symbol: string,
  onTick: (quote: number, epoch: number) => void
): () => void {
  let cancelled = false;
  let unsub: (() => void) | null = null;

  const start = async () => {
    try {
      const { initial, unsubscribe } = await derivClient.subscribe(
        { ticks_history: symbol, style: 'ticks', count: 2, end: 'latest' },
        (msg) => {
          if (cancelled || msg.msg_type !== 'tick' || !msg.tick) return;
          onTick(Number(msg.tick.quote), Number(msg.tick.epoch));
        }
      );
      if (cancelled) {
        unsubscribe();
        return;
      }
      unsub = unsubscribe;
      const prices: number[] = initial?.history?.prices || [];
      const times: number[] = initial?.history?.times || [];
      if (prices.length > 0) {
        onTick(Number(prices[prices.length - 1]), Number(times[times.length - 1]));
      }
    } catch (err) {
      if (isMarketClosedErr(err) && !cancelled) {
        // Fetch closed market last known candle/tick cleanly so watchlist doesn't stay blank
        const stats = await fetchDerivDailyStats(symbol);
        if (stats && !cancelled) {
          onTick(stats.lastPrice, Math.floor(Date.now() / 1000));
        }
      }
    }
  };

  start();
  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

