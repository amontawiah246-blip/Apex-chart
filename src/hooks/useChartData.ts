import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bar, CompareOverlay, ConnectionStatus, ProviderId, Timeframe } from '../types/trading';
import { getDataSource } from '../services/marketDataAdapter';
import { fetchBinanceAggTrades, type AggTrade } from '../services/binanceApi';

function mergeBars(existing: Bar[], incoming: Bar[]): Bar[] {
  const map = new Map<number, Bar>();
  for (const b of existing) map.set(b.time, b);
  for (const b of incoming) {
    const prev = map.get(b.time);
    map.set(b.time, {
      ...b,
      volume: prev && b.isTickVolume ? Math.max(prev.volume, b.volume) : b.volume,
    });
  }
  const sorted = Array.from(map.values()).sort((a, b) => a.time - b.time);
  for (let i = 0; i < sorted.length - 1; i++) {
    sorted[i] = { ...sorted[i], closed: true };
  }
  return sorted;
}

function upsertLiveBar(prev: Bar[], nextBar: Bar): Bar[] {
  if (prev.length === 0) return [nextBar];
  const last = prev[prev.length - 1];
  if (nextBar.time === last.time) {
    const copy = prev.slice();
    copy[copy.length - 1] = {
      ...nextBar,
      volume: nextBar.isTickVolume ? Math.max(last.volume, nextBar.volume) : nextBar.volume,
    };
    return copy;
  }
  if (nextBar.time > last.time) {
    const copy = prev.slice();
    copy[copy.length - 1] = { ...last, closed: true };
    copy.push(nextBar);
    return copy;
  }
  return prev;
}

export function useChartData(
  provider: ProviderId,
  symbol: string,
  timeframe: Timeframe,
  compares: CompareOverlay[],
  onLivePrice?: (bar: Bar, prevClose: number) => void,
  enableFootprint = false
) {
  const [bars, setBars] = useState<Bar[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [compareSeries, setCompareSeries] = useState<Record<string, Bar[]>>({});
  const [aggTrades, setAggTrades] = useState<AggTrade[]>([]);

  const exhaustedHistoryRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const barsRef = useRef<Bar[]>([]);
  barsRef.current = bars;

  const livePriceCbRef = useRef(onLivePrice);
  livePriceCbRef.current = onLivePrice;
  const lastEmittedTickRef = useRef<string>('');

  useEffect(() => {
    let active = true;
    exhaustedHistoryRef.current = false;
    loadingMoreRef.current = false;
    lastEmittedTickRef.current = '';
    setLoading(true);
    setError(null);
    setStatus('connecting');
    setBars([]);

    const source = getDataSource(provider);
    let unsub: (() => void) | null = null;

    if (provider === 'binance') {
      source
        .history(symbol, timeframe, undefined, 1000)
        .then((hist) => {
          if (!active) return;
          setBars(hist);
          setLoading(false);
          unsub = source.subscribe(
            symbol,
            timeframe,
            (liveBar) => {
              if (!active) return;
              setBars((prev) => upsertLiveBar(prev, liveBar));
            },
            (s) => {
              if (active) setStatus(s);
            },
            (gapBars) => {
              if (!active || gapBars.length === 0) return;
              setBars((prev) => mergeBars(prev, gapBars));
            }
          );
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Failed to load Binance market data');
          setLoading(false);
          setStatus('error');
        });
    } else {
      unsub = source.subscribe(
        symbol,
        timeframe,
        (liveBar) => {
          if (!active) return;
          setBars((prev) => upsertLiveBar(prev, liveBar));
        },
        (s) => {
          if (active) setStatus(s);
        },
        (hist) => {
          if (!active) return;
          setBars((prev) => (prev.length > 0 ? mergeBars(prev, hist) : hist));
          setLoading(false);
        }
      );
    }

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [provider, symbol, timeframe]);

  useEffect(() => {
    if (bars.length === 0 || !livePriceCbRef.current) return;
    const last = bars[bars.length - 1];
    const prevC = bars.length > 1 ? bars[bars.length - 2].close : last.open;
    const sig = `${provider}:${symbol}:${timeframe}:${last.time}:${last.close}:${last.high}:${last.low}:${last.volume}:${last.closed ? 1 : 0}`;
    if (sig === lastEmittedTickRef.current) return;
    lastEmittedTickRef.current = sig;
    livePriceCbRef.current(last, prevC);
  }, [bars, provider, symbol, timeframe]);

  // Fetch Binance aggTrades when Volume Footprint chart type is active
  useEffect(() => {
    if (!enableFootprint || provider !== 'binance' || bars.length === 0) {
      setAggTrades([]);
      return;
    }
    let active = true;
    const recentBars = bars.slice(-24);
    const startMs = recentBars[0].time;
    const endMs = Date.now();
    fetchBinanceAggTrades(symbol, startMs, endMs, 1000)
      .then((trades) => {
        if (active) setAggTrades(trades);
      })
      .catch(() => {
        if (active) setAggTrades([]);
      });
    return () => {
      active = false;
    };
  }, [enableFootprint, provider, symbol, timeframe, bars.length]);

  // Fetch comparison symbols
  useEffect(() => {
    let active = true;
    const activeCompares = compares.filter((c) => c.visible);
    if (activeCompares.length === 0) {
      setCompareSeries({});
      return;
    }

    const unsubs: (() => void)[] = [];
    for (const c of activeCompares) {
      const src = getDataSource(c.provider);
      if (c.provider === 'binance') {
        src
          .history(c.symbol, timeframe, undefined, 500)
          .then((data) => {
            if (active) setCompareSeries((prev) => ({ ...prev, [c.id]: data }));
          })
          .catch(() => {});
      } else {
        const u = src.subscribe(
          c.symbol,
          timeframe,
          (bar) => {
            if (active) {
              setCompareSeries((prev) => ({
                ...prev,
                [c.id]: upsertLiveBar(prev[c.id] || [], bar),
              }));
            }
          },
          undefined,
          (data) => {
            if (active) setCompareSeries((prev) => ({ ...prev, [c.id]: data }));
          }
        );
        unsubs.push(u);
      }
    }
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [compares, timeframe]);

  const loadOlderBars = useCallback(async () => {
    if (loadingMoreRef.current || exhaustedHistoryRef.current) return;
    const current = barsRef.current;
    if (current.length === 0) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const oldest = current[0].time;
      const source = getDataSource(provider);
      const older = await source.history(symbol, timeframe, oldest - 1, 1000);
      if (older.length < 5) {
        exhaustedHistoryRef.current = true;
      }
      if (older.length > 0) {
        setBars((prev) => mergeBars(older, prev));
      }
    } catch {
      // Ignore transient pagination error
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [provider, symbol, timeframe]);

  return { bars, loading, loadingMore, error, status, compareSeries, aggTrades, loadOlderBars };
}
