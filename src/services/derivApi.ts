import type { Bar, ConnectionStatus, DataSource, SymbolInfo, Timeframe } from '../types/trading';
import { timeframeToMs, timeframeToSeconds } from '../utils/format';

const DERIV_WS_URL = 'wss://ws.derivws.com/websockets/v3?app_id=1089';

type MessageHandler = (msg: Record<string, any>) => void;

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
    this.openPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(DERIV_WS_URL);
      this.ws = ws;

      ws.onopen = () => {
        this.setStatus('connected');
        this.openPromise = null;
        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ ping: 1 }));
          }
        }, 25000);
        resolve();
        this.reconnectCallbacks.forEach((cb) => cb());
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
              entry.reject(new Error(msg.error.message || 'Deriv API error'));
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
        this.setStatus('error');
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
        if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => {
          this.ensureConnected().catch(() => {});
        }, 2500);
        reject(new Error('Deriv connection closed'));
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

let cachedDerivSymbols: SymbolInfo[] | null = null;

function pipToPrecision(pip?: number): number {
  if (!pip || pip >= 1) return 2;
  const s = pip.toString();
  if (s.includes('e-')) {
    return Math.min(6, parseInt(s.split('e-')[1], 10));
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 2 : Math.min(6, s.length - dot - 1);
}

function mapDerivCategory(market: string): SymbolInfo['category'] {
  if (market === 'synthetic_index' || market === 'basket_index') return 'synthetics';
  if (market === 'forex') return 'forex';
  if (market === 'commodities') return 'commodities';
  if (market === 'cryptocurrency') return 'crypto';
  return 'indices';
}

export async function fetchDerivSymbols(): Promise<SymbolInfo[]> {
  if (cachedDerivSymbols) return cachedDerivSymbols;
  const res = await derivClient.request({
    active_symbols: 'brief',
    product_type: 'basic',
  });
  const rows = Array.isArray(res?.active_symbols) ? res.active_symbols : [];
  const list: SymbolInfo[] = rows.map((r: any) => ({
    symbol: r.symbol,
    displayName: r.display_name || r.symbol,
    provider: 'deriv' as const,
    category: mapDerivCategory(r.market),
    precision: pipToPrecision(r.pip),
    marketDisplay: `Deriv · ${r.market_display_name || r.market}`,
  }));
  cachedDerivSymbols = list;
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
  // Find largest native granularity dividing secs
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

export async function fetchDerivOlderCandles(
  symbol: string,
  timeframe: Timeframe,
  endTimeMs?: number,
  count = 500
): Promise<Bar[]> {
  const endParam = endTimeMs !== undefined ? String(Math.floor(endTimeMs / 1000)) : 'latest';
  if (timeframe === '1s') {
    const res = await derivClient.request({
      ticks_history: symbol,
      style: 'ticks',
      count,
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
    count: Math.min(1000, count),
    end: endParam,
    adjust_start_time: 1,
  });
  const candles = Array.isArray(res?.candles) ? res.candles : [];
  const now = Date.now();
  const bars: Bar[] = candles.map((c: any) => {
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
  return aggregateDerivBars(bars, timeframe, aggregateMs, isWeekly, isMonthly);
}

export function subscribeDerivCandles(
  symbol: string,
  timeframe: Timeframe,
  onHistory: (bars: Bar[]) => void,
  onBarUpdate: (bar: Bar) => void,
  onStatus?: (status: ConnectionStatus) => void
): () => void {
  let cancelled = false;
  let currentUnsub: (() => void) | null = null;
  const tickCounts = new Map<number, number>();
  let latestAggBar: Bar | null = null;

  const offStatus = derivClient.onStatus((s) => onStatus?.(s));

  const start = async () => {
    try {
      if (currentUnsub) {
        currentUnsub();
        currentUnsub = null;
      }

      if (timeframe === '1s') {
        const { initial, unsubscribe } = await derivClient.subscribe(
          {
            ticks_history: symbol,
            style: 'ticks',
            count: 1000,
            end: 'latest',
            adjust_start_time: 1,
          },
          (msg) => {
            if (cancelled || msg.msg_type !== 'tick' || !msg.tick) return;
            const t = Math.floor(Number(msg.tick.epoch)) * 1000;
            const p = Number(msg.tick.quote);
            const prevCount = tickCounts.get(t) || 0;
            tickCounts.set(t, prevCount + 1);
            onBarUpdate({
              time: t,
              open: p,
              high: p,
              low: p,
              close: p,
              volume: prevCount + 1,
              closed: false,
              isTickVolume: true,
            });
          }
        );
        if (cancelled) {
          unsubscribe();
          return;
        }
        currentUnsub = unsubscribe;
        const times: number[] = initial?.history?.times || [];
        const prices: number[] = initial?.history?.prices || [];
        const bars = aggregateTicksToOneSec(times, prices);
        bars.forEach((b) => tickCounts.set(b.time, b.volume));
        onHistory(bars);
        return;
      }

      const { granularity, aggregateMs, isWeekly, isMonthly } = resolveDerivGranularity(timeframe);
      const bucketSpanMs = aggregateMs || timeframeToMs(timeframe);
      const { initial, unsubscribe } = await derivClient.subscribe(
        {
          ticks_history: symbol,
          style: 'candles',
          granularity,
          count: 1000,
          end: 'latest',
          adjust_start_time: 1,
        },
        (msg) => {
          if (cancelled || msg.msg_type !== 'ohlc' || !msg.ohlc) return;
          const o = msg.ohlc;
          const epochMs = Number(o.open_time || o.epoch) * 1000;
          const barTime = aggregateMs || isWeekly || isMonthly
            ? getBucketTime(epochMs, timeframe, aggregateMs, isWeekly, isMonthly)
            : epochMs;

          const count = (tickCounts.get(barTime) || 0) + 1;
          tickCounts.set(barTime, count);

          if ((aggregateMs || isWeekly || isMonthly) && latestAggBar && latestAggBar.time === barTime) {
            latestAggBar = {
              time: barTime,
              open: latestAggBar.open,
              high: Math.max(latestAggBar.high, Number(o.high)),
              low: Math.min(latestAggBar.low, Number(o.low)),
              close: Number(o.close),
              volume: count,
              closed: Date.now() >= barTime + bucketSpanMs,
              isTickVolume: true,
            };
            onBarUpdate(latestAggBar);
            return;
          }

          const updated: Bar = {
            time: barTime,
            open: Number(o.open),
            high: Number(o.high),
            low: Number(o.low),
            close: Number(o.close),
            volume: count,
            closed: false,
            isTickVolume: true,
          };
          if (aggregateMs || isWeekly || isMonthly) latestAggBar = updated;
          onBarUpdate(updated);
        }
      );

      if (cancelled) {
        unsubscribe();
        return;
      }
      currentUnsub = unsubscribe;

      const rawCandles = Array.isArray(initial?.candles) ? initial.candles : [];
      const now = Date.now();
      let bars: Bar[] = rawCandles.map((c: any) => {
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
      if (aggregateMs || isWeekly || isMonthly) {
        bars = aggregateDerivBars(bars, timeframe, aggregateMs, isWeekly, isMonthly);
        latestAggBar = bars[bars.length - 1] || null;
      }
      onHistory(bars);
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
    } catch {
      // Ignore individual watchlist tick failure
    }
  };

  start();
  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}
