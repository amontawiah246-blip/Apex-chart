import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AnchorPoint,
  Bar,
  ChartSettings,
  ChartSlotConfig,
  CursorMode,
  DrawingObject,
  DrawingToolType,
  PaperOrder,
  PaperPosition,
  PineExecutionResult,
  PriceAlert,
} from '../../types/trading';
import type { AggTrade } from '../../services/binanceApi';
import { computePointAndFigure, transformBarsForChartType } from '../../engine/chartTransforms';
import { computeIndicator, computeVPVR, type IndicatorComputation } from '../../engine/indicators';
import {
  formatAxisTime,
  formatCompactNumber,
  formatCountdown,
  formatFullTimestamp,
  formatPrice,
  timeframeToMs,
} from '../../utils/format';
import {
  getRequiredPointsForTool,
  hitTestDrawing,
  renderDrawing,
  renderRulerOverlay,
  renderTradingLines,
  type CoordMapper,
} from './drawingRenderer';

export interface SyncedCrosshairPayload {
  sourceSlotId: string;
  time: number | null;
  price: number | null;
}

export interface SubPaneLayoutInfo {
  id: string;
  indicatorId?: string;
  title: string;
  top: number;
  height: number;
  latestValues: { label: string; color: string; value: number | null }[];
}

export interface SuperChartCanvasHandle {
  capturePng: () => string | null;
  resetView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  goToTime: (timeMs: number) => void;
  syncTimeWindow: (barWidth: number, rightOffset: number) => void;
}

interface SuperChartCanvasProps {
  slot: ChartSlotConfig;
  bars: Bar[];
  aggTrades?: AggTrade[];
  compareSeries: Record<string, Bar[]>;
  pineResults: PineExecutionResult[];
  positions: PaperPosition[];
  orders: PaperOrder[];
  alerts: PriceAlert[];
  chartSettings: ChartSettings;
  isDark: boolean;
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onAddDrawing: (d: DrawingObject) => void;
  onUpdateDrawing: (d: DrawingObject) => void;
  onDeleteDrawing: (id: string) => void;
  onRequestTextDrawing: (point: AnchorPoint, type: DrawingObject['type'], paneId?: string) => void;
  onToolUsed: () => void;
  onHoverBarChange: (
    bar: Bar | null,
    indicatorValuesById: Record<string, { label: string; color: string; value: number | null }[]>
  ) => void;
  onSubPanesLayout?: (panes: SubPaneLayoutInfo[]) => void;
  onLoadOlderBars: () => void;
  onQuickAlertAtPrice: (price: number) => void;
  onUpdatePositionSLTP: (posId: string, stopLoss?: number, takeProfit?: number) => void;
  syncedCrosshair: SyncedCrosshairPayload | null;
  onCrosshairMove: (payload: SyncedCrosshairPayload) => void;
  syncedTimeWindow?: { sourceSlotId: string; barWidth: number; rightOffset: number } | null;
  onTimeWindowChange?: (barWidth: number, rightOffset: number) => void;
  replayPickingStart: boolean;
  replayCutoffTime: number | null;
  onSelectReplayStart: (time: number) => void;
  onChartTap?: () => void;
}

const PRICE_AXIS_W = 74;
const TIME_AXIS_H = 26;

export const SuperChartCanvas = forwardRef<SuperChartCanvasHandle, SuperChartCanvasProps>(
  function SuperChartCanvas(props, ref) {
    const {
      slot,
      bars: rawBars,
      aggTrades = [],
      compareSeries,
      pineResults,
      positions,
      orders,
      alerts,
      chartSettings,
      isDark,
      activeTool,
      cursorMode,
      magnetStrength,
      snapToIndicators,
      stayInDrawingMode,
      drawingsLocked,
      drawingsHidden,
      selectedDrawingId,
      onSelectDrawing,
      onAddDrawing,
      onUpdateDrawing,
      onDeleteDrawing,
      onRequestTextDrawing,
      onToolUsed,
      onHoverBarChange,
      onSubPanesLayout,
      onLoadOlderBars,
      onQuickAlertAtPrice,
      onUpdatePositionSLTP,
      syncedCrosshair,
      onCrosshairMove,
      syncedTimeWindow,
      onTimeWindowChange,
      replayPickingStart,
      replayCutoffTime,
      onSelectReplayStart,
      onChartTap,
    } = props;

    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [size, setSize] = useState({ width: 800, height: 500 });
    const [, setRenderTick] = useState(0);

    const precision =
      chartSettings.precisionMode === 'auto' ? slot.precision : chartSettings.precisionMode;

    // Effective bars (sliced if Replay active and not picking)
    const effectiveRawBars = useMemo(() => {
      if (!replayPickingStart && replayCutoffTime !== null) {
        return rawBars.filter((b) => b.time <= replayCutoffTime);
      }
      return rawBars;
    }, [rawBars, replayPickingStart, replayCutoffTime]);

    // Transformed bars for chart type (Heikin Ashi, Renko, Kagi, Line Break, Range)
    const bars = useMemo(
      () => transformBarsForChartType(effectiveRawBars, slot.chartType),
      [effectiveRawBars, slot.chartType]
    );

    // Filter indicators visible on current timeframe
    const visibleIndicators = useMemo(
      () =>
        slot.indicators.filter((ind) => {
          if (!ind.visible) return false;
          if (!ind.visibleTimeframes || ind.visibleTimeframes === 'all') return true;
          return ind.visibleTimeframes.includes(slot.timeframe);
        }),
      [slot.indicators, slot.timeframe]
    );

    // Precompute indicators sequentially so indicators-on-indicators work!
    const computedIndicators = useMemo(() => {
      const map = new Map<string, IndicatorComputation>();
      const primarySeriesMap = new Map<string, (number | null)[]>();
      for (const ind of visibleIndicators) {
        const comp = computeIndicator(ind, bars, primarySeriesMap);
        map.set(ind.id, comp);
        if (comp.series.length > 0) {
          primarySeriesMap.set(ind.id, comp.series[0].values);
        }
      }
      return map;
    }, [visibleIndicators, bars]);

    const subIndicators = useMemo(
      () => visibleIndicators.filter((i) => i.pane === 'sub'),
      [visibleIndicators]
    );

    const subPinePlots = useMemo(
      () =>
        pineResults.flatMap((res) =>
          res.plots.filter((p) => p.pane === 'sub').map((p) => ({ res, plot: p }))
        ),
      [pineResults]
    );

    const viewRef = useRef({
      barWidth: 9,
      rightOffset: chartSettings.canvas.rightOffsetBars ?? 8,
      manualMinPrice: null as number | null,
      manualMaxPrice: null as number | null,
      hoverX: -1,
      hoverY: -1,
      subPaneHeights: {} as Record<string, number>,
      touchCrosshairActive: false,
    });

    const multiPointDraftRef = useRef<DrawingObject | null>(null);
    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchStartRef = useRef<{ dist: number; barWidth: number } | null>(null);
    const longPressTimerRef = useRef<number | null>(null);

    const dragRef = useRef<{
      mode:
        | 'none'
        | 'pan'
        | 'priceScale'
        | 'timeScale'
        | 'draw'
        | 'moveDrawing'
        | 'dragHandle'
        | 'dragSLTP'
        | 'ruler'
        | 'zoomBox'
        | 'resizeSubPane';
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      moved: boolean;
      startRightOffset: number;
      startBarWidth: number;
      startMinP: number;
      startMaxP: number;
      drawingDraft: DrawingObject | null;
      movingDrawingOrig: DrawingObject | null;
      handleIdx: number;
      sltpTarget?: { posId: string; kind: 'sl' | 'tp' };
      rulerStart?: { point: AnchorPoint; barIdx: number };
      rulerEnd?: { point: AnchorPoint; barIdx: number };
      resizePaneId?: string;
      resizeStartH?: number;
    }>({
      mode: 'none',
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      moved: false,
      startRightOffset: 8,
      startBarWidth: 9,
      startMinP: 0,
      startMaxP: 1,
      drawingDraft: null,
      movingDrawingOrig: null,
      handleIdx: -1,
    });

    const latestMapperRef = useRef<CoordMapper | null>(null);
    const latestSubMappersRef = useRef<Map<string, CoordMapper>>(new Map());
    const latestPriceRangeRef = useRef<{ min: number; max: number }>({ min: 0, max: 1 });
    const prevSymbolRef = useRef(`${slot.provider}:${slot.symbol}:${slot.timeframe}`);

    useEffect(() => {
      const key = `${slot.provider}:${slot.symbol}:${slot.timeframe}`;
      if (prevSymbolRef.current !== key) {
        prevSymbolRef.current = key;
        viewRef.current.rightOffset = chartSettings.canvas.rightOffsetBars ?? 8;
        viewRef.current.manualMinPrice = null;
        viewRef.current.manualMaxPrice = null;
        multiPointDraftRef.current = null;
      }
    }, [slot.provider, slot.symbol, slot.timeframe, chartSettings.canvas.rightOffsetBars]);

    // Sync time window from sibling chart when sync.time is enabled
    useEffect(() => {
      if (
        syncedTimeWindow &&
        syncedTimeWindow.sourceSlotId !== slot.id
      ) {
        viewRef.current.barWidth = syncedTimeWindow.barWidth;
        viewRef.current.rightOffset = syncedTimeWindow.rightOffset;
        setRenderTick((t) => t + 1);
      }
    }, [syncedTimeWindow, slot.id]);

    // Cancel multi-point draft if active tool changes
    useEffect(() => {
      multiPointDraftRef.current = null;
      setRenderTick((t) => t + 1);
    }, [activeTool]);

    useImperativeHandle(ref, () => ({
      capturePng: () => (canvasRef.current ? canvasRef.current.toDataURL('image/png') : null),
      resetView: () => {
        viewRef.current.barWidth = 9;
        viewRef.current.rightOffset = chartSettings.canvas.rightOffsetBars ?? 8;
        viewRef.current.manualMinPrice = null;
        viewRef.current.manualMaxPrice = null;
        setRenderTick((t) => t + 1);
      },
      zoomIn: () => {
        viewRef.current.barWidth = Math.min(48, viewRef.current.barWidth * 1.2);
        setRenderTick((t) => t + 1);
      },
      zoomOut: () => {
        viewRef.current.barWidth = Math.max(2, viewRef.current.barWidth / 1.2);
        setRenderTick((t) => t + 1);
      },
      goToTime: (timeMs: number) => {
        if (bars.length === 0) return;
        let closestIdx = bars.length - 1;
        let bestDiff = Infinity;
        for (let i = 0; i < bars.length; i++) {
          const d = Math.abs(bars[i].time - timeMs);
          if (d < bestDiff) {
            bestDiff = d;
            closestIdx = i;
          }
        }
        const chartW = Math.max(100, size.width - PRICE_AXIS_W);
        const visibleBars = chartW / viewRef.current.barWidth;
        const barsFromEnd = bars.length - 1 - closestIdx;
        viewRef.current.rightOffset = Math.max(-bars.length + 5, -barsFromEnd + visibleBars / 2);
        setRenderTick((t) => t + 1);
      },
      syncTimeWindow: (barWidth: number, rightOffset: number) => {
        viewRef.current.barWidth = barWidth;
        viewRef.current.rightOffset = rightOffset;
        setRenderTick((t) => t + 1);
      },
    }));

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 10 && height > 10) {
            setSize({ width: Math.floor(width), height: Math.floor(height) });
          }
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    useEffect(() => {
      const id = window.setInterval(() => setRenderTick((t) => t + 1), 1000);
      return () => window.clearInterval(id);
    }, []);

    const getLayoutGeometry = useCallback(() => {
      const totalW = size.width;
      const totalH = size.height;
      const isLeftAxis = chartSettings.scales.side === 'left';
      const chartX = isLeftAxis ? PRICE_AXIS_W : 0;
      const axisX = isLeftAxis ? 0 : Math.max(100, totalW - PRICE_AXIS_W);
      const chartW = Math.max(100, totalW - PRICE_AXIS_W);
      const chartAreaH = Math.max(80, totalH - TIME_AXIS_H);

      const paneEntries: { id: string; indicatorId?: string; title: string; height: number }[] = [];
      const totalPanes = subIndicators.length + (subPinePlots.length > 0 ? 1 : 0);
      const defaultSubH =
        totalPanes > 0 ? Math.min(115, Math.max(66, Math.floor((chartAreaH * 0.36) / totalPanes))) : 0;

      for (const ind of subIndicators) {
        const customH = viewRef.current.subPaneHeights[ind.id];
        const h = Math.max(48, Math.min(220, customH ?? defaultSubH));
        paneEntries.push({
          id: ind.id,
          indicatorId: ind.id,
          title: ind.indicatorId === 'volume' && bars[0]?.isTickVolume ? 'Tick Volume' : ind.name,
          height: h,
        });
      }
      if (subPinePlots.length > 0) {
        const pineId = `pine_${subPinePlots[0].res.scriptId}`;
        const customH = viewRef.current.subPaneHeights[pineId];
        const h = Math.max(48, Math.min(220, customH ?? defaultSubH));
        paneEntries.push({
          id: pineId,
          title: subPinePlots[0].res.scriptName,
          height: h,
        });
      }

      let sumSubH = paneEntries.reduce((acc, p) => acc + p.height, 0);
      const maxAllowedSub = Math.floor(chartAreaH * 0.65);
      if (sumSubH > maxAllowedSub && sumSubH > 0) {
        const ratio = maxAllowedSub / sumSubH;
        paneEntries.forEach((p) => {
          p.height = Math.max(44, Math.floor(p.height * ratio));
        });
        sumSubH = paneEntries.reduce((acc, p) => acc + p.height, 0);
      }

      const mainH = Math.max(80, chartAreaH - sumSubH);
      const subPanes: { id: string; indicatorId?: string; title: string; top: number; height: number }[] = [];
      let curTop = mainH;
      for (const p of paneEntries) {
        subPanes.push({ ...p, top: curTop });
        curTop += p.height;
      }

      return { totalW, totalH, chartX, axisX, chartW, chartAreaH, mainH, subPanes, isLeftAxis };
    }, [size, chartSettings.scales.side, subIndicators, subPinePlots, bars]);

    const indexToX = useCallback(
      (idx: number, chartX: number, chartW: number, totalBars: number): number => {
        const bw = viewRef.current.barWidth;
        const ro = viewRef.current.rightOffset;
        const rightBarFloat = totalBars - 1 + ro;
        return chartX + chartW - (rightBarFloat - idx) * bw - bw / 2;
      },
      []
    );

    const xToIndexFloat = useCallback(
      (x: number, chartX: number, chartW: number, totalBars: number): number => {
        const bw = viewRef.current.barWidth;
        const ro = viewRef.current.rightOffset;
        const rightBarFloat = totalBars - 1 + ro;
        return rightBarFloat - (chartX + chartW - x - bw / 2) / bw;
      },
      []
    );

    const timeToX = useCallback(
      (time: number, chartX: number, chartW: number): number => {
        if (bars.length === 0) return chartX + chartW / 2;
        if (bars.length === 1) return indexToX(0, chartX, chartW, 1);

        if (time <= bars[0].time) {
          const step = Math.max(1, bars[1].time - bars[0].time);
          return indexToX((time - bars[0].time) / step, chartX, chartW, bars.length);
        }
        const hiInit = bars.length - 1;
        if (time >= bars[hiInit].time) {
          const step = Math.max(1, bars[hiInit].time - bars[hiInit - 1].time);
          return indexToX(hiInit + (time - bars[hiInit].time) / step, chartX, chartW, bars.length);
        }

        let lo = 0;
        let hi = hiInit;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (bars[mid].time === time) return indexToX(mid, chartX, chartW, bars.length);
          if (bars[mid].time < time) lo = mid + 1;
          else hi = mid - 1;
        }
        const i0 = Math.max(0, hi);
        const i1 = Math.min(bars.length - 1, lo);
        const span = bars[i1].time - bars[i0].time || 1;
        return indexToX(i0 + (time - bars[i0].time) / span, chartX, chartW, bars.length);
      },
      [bars, indexToX]
    );

    const xToTime = useCallback(
      (x: number, chartX: number, chartW: number): number => {
        if (bars.length === 0) return Date.now();
        const idxF = xToIndexFloat(x, chartX, chartW, bars.length);
        const tfMs = timeframeToMs(slot.timeframe);
        if (idxF <= 0) {
          const step = bars.length > 1 ? bars[1].time - bars[0].time : tfMs;
          return Math.round(bars[0].time + idxF * step);
        }
        if (idxF >= bars.length - 1) {
          const step = bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time : tfMs;
          return Math.round(bars[bars.length - 1].time + (idxF - (bars.length - 1)) * step);
        }
        const i0 = Math.floor(idxF);
        const frac = idxF - i0;
        return Math.round(bars[i0].time + frac * (bars[i0 + 1].time - bars[i0].time));
      },
      [bars, slot.timeframe, xToIndexFloat]
    );

    // Emit sub-pane coordinates to ChartPane for crisp overlay headers
    const lastPaneSigRef = useRef('');
    useEffect(() => {
      if (!onSubPanesLayout) return;
      const { subPanes } = getLayoutGeometry();
      const idx =
        viewRef.current.hoverX >= 0
          ? Math.max(
              0,
              Math.min(
                bars.length - 1,
                Math.round(
                  xToIndexFloat(
                    viewRef.current.hoverX,
                    getLayoutGeometry().chartX,
                    getLayoutGeometry().chartW,
                    bars.length
                  )
                )
              )
            )
          : bars.length - 1;

      const payload: SubPaneLayoutInfo[] = subPanes.map((sp) => {
        const comp = sp.indicatorId ? computedIndicators.get(sp.indicatorId) : undefined;
        const latestValues = comp
          ? comp.series.map((s) => ({
              label: s.label,
              color: s.color,
              value: idx >= 0 ? s.values[idx] ?? null : null,
            }))
          : [];
        return { ...sp, latestValues };
      });
      const sig = JSON.stringify(
        payload.map((p) => [p.id, p.top, p.height, p.latestValues.map((v) => v.value)])
      );
      if (sig !== lastPaneSigRef.current) {
        lastPaneSigRef.current = sig;
        onSubPanesLayout(payload);
      }
    });

    // Main render loop
    const draw = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const { totalW, totalH, chartX, axisX, chartW, chartAreaH, mainH, subPanes } =
        getLayoutGeometry();

      if (canvas.width !== totalW * dpr || canvas.height !== totalH * dpr) {
        canvas.width = totalW * dpr;
        canvas.height = totalH * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = isDark
        ? chartSettings.canvas.customBgDark || '#0B0E14'
        : chartSettings.canvas.customBgLight || '#FFFFFF';
      const gridColor = isDark
        ? chartSettings.canvas.gridColorDark || 'rgba(30, 38, 52, 0.72)'
        : chartSettings.canvas.gridColorLight || 'rgba(226, 232, 240, 0.85)';
      const borderColor = chartSettings.scales.scaleLineColor || (isDark ? '#1E2634' : '#E2E8F0');
      const axisText = chartSettings.scales.scaleTextColor || (isDark ? '#8A94A6' : '#64748B');
      const axisFontSize = chartSettings.scales.textSize || 10.5;
      const bullCol = chartSettings.bullBody || '#089981';
      const bearCol = chartSettings.bearBody || '#F23645';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, totalW, totalH);

      if (bars.length === 0) {
        ctx.restore();
        return;
      }

      const bw = viewRef.current.barWidth;
      const leftIdx = Math.max(0, Math.floor(xToIndexFloat(chartX, chartX, chartW, bars.length)) - 1);
      const rightIdx = Math.min(
        bars.length - 1,
        Math.ceil(xToIndexFloat(chartX + chartW, chartX, chartW, bars.length)) + 1
      );

      let minP = Infinity;
      let maxP = -Infinity;
      let maxVol = 0;
      let hiBarIdx = leftIdx;
      let loBarIdx = leftIdx;
      for (let i = leftIdx; i <= rightIdx; i++) {
        const b = bars[i];
        if (!b) continue;
        if (b.low < minP) {
          minP = b.low;
          loBarIdx = i;
        }
        if (b.high > maxP) {
          maxP = b.high;
          hiBarIdx = i;
        }
        if (b.volume > maxVol) maxVol = b.volume;
      }

      for (const ind of visibleIndicators) {
        if (ind.pane !== 'main') continue;
        const comp = computedIndicators.get(ind.id);
        if (!comp) continue;
        for (const s of comp.series) {
          for (let i = leftIdx; i <= rightIdx; i++) {
            const v = s.values[i];
            if (v !== null && Number.isFinite(v)) {
              if (v < minP) minP = v;
              if (v > maxP) maxP = v;
            }
          }
        }
      }

      if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
        const last = bars[bars.length - 1];
        minP = last.low * 0.99;
        maxP = last.high * 1.01;
      }
      if (maxP <= minP) {
        const pad = Math.max(0.0001, Math.abs(maxP) * 0.01);
        minP -= pad;
        maxP += pad;
      }

      const topPct = Math.max(0.04, Math.min(0.35, (chartSettings.canvas.topMarginPct ?? 16) / 100));
      const botPct = Math.max(0.04, Math.min(0.25, (chartSettings.canvas.bottomMarginPct ?? 8) / 100));
      const spanRaw = maxP - minP;
      let viewMinP = minP - spanRaw * botPct;
      let viewMaxP = maxP + spanRaw * topPct;
      if (!slot.autoScale && viewRef.current.manualMinPrice !== null && viewRef.current.manualMaxPrice !== null) {
        viewMinP = viewRef.current.manualMinPrice;
        viewMaxP = viewRef.current.manualMaxPrice;
      }
      latestPriceRangeRef.current = { min: viewMinP, max: viewMaxP };

      const baseRefPrice = bars[Math.max(0, leftIdx)]?.close || 1;
      const toScaleVal = (p: number) => {
        if (slot.priceScaleMode === 'log') return Math.log(Math.max(1e-9, p));
        if (slot.priceScaleMode === 'percent') return ((p - baseRefPrice) / baseRefPrice) * 100;
        if (slot.priceScaleMode === 'indexed100') return (p / baseRefPrice) * 100;
        return p;
      };
      const fromScaleVal = (v: number) => {
        if (slot.priceScaleMode === 'log') return Math.exp(v);
        if (slot.priceScaleMode === 'percent') return baseRefPrice * (1 + v / 100);
        if (slot.priceScaleMode === 'indexed100') return baseRefPrice * (v / 100);
        return v;
      };

      const sMin = toScaleVal(viewMinP);
      const sMax = toScaleVal(viewMaxP);
      const sSpan = sMax - sMin || 1;
      const inverted = chartSettings.scales.invert;

      const priceToY = (p: number) => {
        const norm = (toScaleVal(p) - sMin) / sSpan;
        return inverted ? norm * mainH : mainH - norm * mainH;
      };

      const yToPrice = (y: number) => {
        const norm = inverted ? y / mainH : (mainH - y) / mainH;
        return fromScaleVal(sMin + norm * sSpan);
      };

      const mapper: CoordMapper = {
        timeToX: (t) => timeToX(t, chartX, chartW),
        priceToY,
        paneWidth: chartX + chartW,
        paneHeight: mainH,
        precision,
        isDark,
        bars,
      };
      latestMapperRef.current = mapper;

      // Clip main pane
      ctx.save();
      ctx.beginPath();
      ctx.rect(chartX, 0, chartW, mainH);
      ctx.clip();

      // Watermark
      const wmMode = chartSettings.canvas.watermarkMode ?? (chartSettings.canvas.showWatermark ? 'always' : 'off');
      const showWm = wmMode === 'always' || (wmMode === 'replay' && replayCutoffTime !== null);
      if (showWm && chartSettings.canvas.showWatermark) {
        ctx.save();
        ctx.globalAlpha = chartSettings.canvas.watermarkOpacity ?? 0.08;
        ctx.fillStyle = chartSettings.canvas.watermarkColor || (isDark ? '#8A94A6' : '#64748B');
        ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${slot.symbol} · ${slot.timeframe}`, chartX + chartW / 2, mainH / 2 + 10);
        ctx.restore();
      }

      // Pine bgColors
      for (const res of pineResults) {
        for (let i = leftIdx; i <= rightIdx; i++) {
          const bgc = res.bgColors[i];
          if (bgc) {
            const x = indexToX(i, chartX, chartW, bars.length);
            ctx.fillStyle = bgc;
            ctx.fillRect(x - bw / 2, 0, bw, mainH);
          }
        }
      }

      // Session Breaks (00:00 UTC day boundaries)
      if (chartSettings.events?.showSessionBreaks) {
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.2)';
        ctx.setLineDash([4, 4]);
        let prevDay = -1;
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          if (!b) continue;
          const day = Math.floor(b.time / 86400000);
          if (prevDay !== -1 && day !== prevDay) {
            const sx = Math.round(indexToX(i, chartX, chartW, bars.length)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, mainH);
            ctx.stroke();
          }
          prevDay = day;
        }
        ctx.restore();
      }

      // Gridlines
      const priceSteps = 6;
      const gridMode = chartSettings.canvas.gridStyle;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      if (gridMode === 'both' || gridMode === 'horiz') {
        for (let g = 1; g < priceSteps; g++) {
          const y = Math.round((mainH / priceSteps) * g) + 0.5;
          ctx.beginPath();
          ctx.moveTo(chartX, y);
          ctx.lineTo(chartX + chartW, y);
          ctx.stroke();
        }
      }

      const minLabelPx = 95;
      const barsPerTick = Math.max(1, Math.ceil(minLabelPx / bw));
      const timeTicks: { x: number; time: number }[] = [];
      for (let i = leftIdx; i <= rightIdx; i++) {
        if (i % barsPerTick === 0 && bars[i]) {
          const x = Math.round(indexToX(i, chartX, chartW, bars.length)) + 0.5;
          timeTicks.push({ x, time: bars[i].time });
          if (gridMode === 'both' || gridMode === 'vert') {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, mainH);
            ctx.stroke();
          }
        }
      }

      // Visible Range Volume Profile (VPVR)
      if (slot.showVPVR) {
        const visibleSlice = bars.slice(Math.max(0, leftIdx), Math.min(bars.length, rightIdx + 1));
        const vpvr = computeVPVR(visibleSlice, 30);
        if (vpvr.maxVol > 0) {
          const maxBarPx = Math.min(140, chartW * 0.22);
          for (const bk of vpvr.buckets) {
            const yTop = Math.min(priceToY(bk.priceHigh), priceToY(bk.priceLow));
            const yBot = Math.max(priceToY(bk.priceHigh), priceToY(bk.priceLow));
            const h = Math.max(2, yBot - yTop - 1);
            const wBuy = (bk.buyVol / vpvr.maxVol) * maxBarPx;
            const wSell = (bk.sellVol / vpvr.maxVol) * maxBarPx;
            ctx.fillStyle = 'rgba(8, 153, 129, 0.28)';
            ctx.fillRect(chartX + chartW - wBuy - wSell, yTop, wBuy, h);
            ctx.fillStyle = 'rgba(242, 54, 69, 0.28)';
            ctx.fillRect(chartX + chartW - wSell, yTop, wSell, h);
          }
          const pocY = priceToY(vpvr.pocPrice);
          const vahY = priceToY(vpvr.vahPrice);
          const valY = priceToY(vpvr.valPrice);
          ctx.save();
          ctx.strokeStyle = '#F59E0B';
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(chartX, pocY);
          ctx.lineTo(chartX + chartW, pocY);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(41, 98, 255, 0.4)';
          ctx.beginPath();
          ctx.moveTo(chartX, vahY);
          ctx.lineTo(chartX + chartW, vahY);
          ctx.moveTo(chartX, valY);
          ctx.lineTo(chartX + chartW, valY);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Session Volume Profile (per UTC day)
      if (slot.chartType === 'session_vp') {
        const dayMap = new Map<number, Bar[]>();
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          if (!b) continue;
          const day = Math.floor(b.time / 86400000);
          if (!dayMap.has(day)) dayMap.set(day, []);
          dayMap.get(day)!.push(b);
        }
        dayMap.forEach((dayBars) => {
          const vp = computeVPVR(dayBars, 18);
          if (vp.maxVol <= 0) return;
          const sx = timeToX(dayBars[0].time, chartX, chartW);
          const ex = timeToX(dayBars[dayBars.length - 1].time, chartX, chartW);
          const maxW = Math.max(24, Math.min(90, (ex - sx) * 0.7));
          for (const bk of vp.buckets) {
            const yTop = Math.min(priceToY(bk.priceHigh), priceToY(bk.priceLow));
            const yBot = Math.max(priceToY(bk.priceHigh), priceToY(bk.priceLow));
            const h = Math.max(2, yBot - yTop - 1);
            const w = (bk.totalVol / vp.maxVol) * maxW;
            ctx.fillStyle = 'rgba(41, 98, 255, 0.25)';
            ctx.fillRect(sx, yTop, w, h);
          }
          const pocY = priceToY(vp.pocPrice);
          ctx.strokeStyle = '#F59E0B';
          ctx.beginPath();
          ctx.moveTo(sx, pocY);
          ctx.lineTo(ex, pocY);
          ctx.stroke();
        });
      }

      // TPO Market Profile
      if (slot.chartType === 'tpo') {
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
        const dayMap = new Map<number, Bar[]>();
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          if (!b) continue;
          const day = Math.floor(b.time / 86400000);
          if (!dayMap.has(day)) dayMap.set(day, []);
          dayMap.get(day)!.push(b);
        }
        ctx.font = '600 9px "JetBrains Mono", monospace';
        dayMap.forEach((dayBars) => {
          const minDay = Math.min(...dayBars.map((b) => b.low));
          const maxDay = Math.max(...dayBars.map((b) => b.high));
          const rows = 20;
          const step = Math.max(1e-6, (maxDay - minDay) / rows);
          const sx = timeToX(dayBars[0].time, chartX, chartW);
          const colBuckets: string[][] = Array.from({ length: rows }, () => []);
          dayBars.forEach((b, bi) => {
            const ch = letters[bi % letters.length];
            const loR = Math.max(0, Math.min(rows - 1, Math.floor((b.low - minDay) / step)));
            const hiR = Math.max(0, Math.min(rows - 1, Math.floor((b.high - minDay) / step)));
            for (let r = loR; r <= hiR; r++) colBuckets[r].push(ch);
          });
          colBuckets.forEach((chs, r) => {
            const py = priceToY(minDay + (r + 0.5) * step);
            ctx.fillStyle = chs.length >= 4 ? '#F59E0B' : '#60A5FA';
            ctx.fillText(chs.slice(0, 14).join(''), sx, py + 3);
          });
        });
      }

      // Draw Price Series for all 21 ChartTypes
      const candleBodyW = Math.max(1.5, Math.min(28, bw * 0.72));

      if (slot.chartType === 'point_figure') {
        const cols = computePointAndFigure(bars.slice(Math.max(0, leftIdx - 40), rightIdx + 1), 3);
        ctx.font = '700 10px "JetBrains Mono", monospace';
        cols.forEach((col, ci) => {
          const x = chartX + 20 + ci * Math.max(10, bw);
          if (x > chartX + chartW) return;
          ctx.fillStyle = col.kind === 'X' ? bullCol : bearCol;
          for (let p = col.lowBox; p <= col.highBox; p += col.boxSize) {
            const y = priceToY(p);
            ctx.fillText(col.kind, x, y + 3);
          }
        });
      } else if (
        slot.chartType === 'line' ||
        slot.chartType === 'line_markers' ||
        slot.chartType === 'area' ||
        slot.chartType === 'hlc_area' ||
        slot.chartType === 'baseline' ||
        slot.chartType === 'step'
      ) {
        const baselineVal = slot.baselineLevel ?? (viewMinP + viewMaxP) / 2;
        const baseY = priceToY(baselineVal);

        if (slot.chartType === 'hlc_area') {
          ctx.beginPath();
          const upPts: { x: number; y: number }[] = [];
          const loPts: { x: number; y: number }[] = [];
          for (let i = leftIdx; i <= rightIdx; i++) {
            const x = indexToX(i, chartX, chartW, bars.length);
            upPts.push({ x, y: priceToY(bars[i].high) });
            loPts.push({ x, y: priceToY(bars[i].low) });
          }
          if (upPts.length > 1) {
            ctx.moveTo(upPts[0].x, upPts[0].y);
            for (const p of upPts) ctx.lineTo(p.x, p.y);
            for (let k = loPts.length - 1; k >= 0; k--) ctx.lineTo(loPts[k].x, loPts[k].y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(41, 98, 255, 0.16)';
            ctx.fill();
          }
        }

        if (slot.chartType === 'area') {
          ctx.beginPath();
          let started = false;
          let firstX = 0;
          let lastX = 0;
          for (let i = leftIdx; i <= rightIdx; i++) {
            const x = indexToX(i, chartX, chartW, bars.length);
            const y = priceToY(bars[i].close);
            if (!started) {
              ctx.moveTo(x, y);
              firstX = x;
              started = true;
            } else ctx.lineTo(x, y);
            lastX = x;
          }
          if (started) {
            ctx.lineTo(lastX, mainH);
            ctx.lineTo(firstX, mainH);
            ctx.closePath();
            const grad = ctx.createLinearGradient(0, 0, 0, mainH);
            grad.addColorStop(0, 'rgba(41, 98, 255, 0.28)');
            grad.addColorStop(1, 'rgba(41, 98, 255, 0.0)');
            ctx.fillStyle = grad;
            ctx.fill();
          }
        }

        if (slot.chartType === 'baseline') {
          ctx.save();
          ctx.strokeStyle = axisText;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(chartX, baseY);
          ctx.lineTo(chartX + chartW, baseY);
          ctx.stroke();
          ctx.restore();

          // Two-color baseline: clip above baseline in bullCol, below in bearCol
          const drawBaselineSide = (isAbove: boolean) => {
            ctx.save();
            ctx.beginPath();
            if (isAbove) ctx.rect(chartX, 0, chartW, baseY);
            else ctx.rect(chartX, baseY, chartW, mainH - baseY);
            ctx.clip();

            ctx.beginPath();
            let firstX = 0;
            let lastX = 0;
            for (let i = leftIdx; i <= rightIdx; i++) {
              const x = indexToX(i, chartX, chartW, bars.length);
              const y = priceToY(bars[i].close);
              if (i === leftIdx) {
                ctx.moveTo(x, y);
                firstX = x;
              } else ctx.lineTo(x, y);
              lastX = x;
            }
            ctx.strokeStyle = isAbove ? bullCol : bearCol;
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.lineTo(lastX, baseY);
            ctx.lineTo(firstX, baseY);
            ctx.closePath();
            ctx.fillStyle = isAbove ? 'rgba(8, 153, 129, 0.16)' : 'rgba(242, 54, 69, 0.16)';
            ctx.fill();
            ctx.restore();
          };
          drawBaselineSide(true);
          drawBaselineSide(false);
        } else {
          ctx.strokeStyle = '#2962FF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = leftIdx; i <= rightIdx; i++) {
            const x = indexToX(i, chartX, chartW, bars.length);
            const y = priceToY(bars[i].close);
            if (i === leftIdx) ctx.moveTo(x, y);
            else if (slot.chartType === 'step') {
              const prevY = priceToY(bars[i - 1].close);
              ctx.lineTo(x, prevY);
              ctx.lineTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();

          if (slot.chartType === 'line_markers') {
            ctx.fillStyle = '#2962FF';
            for (let i = leftIdx; i <= rightIdx; i++) {
              const x = indexToX(i, chartX, chartW, bars.length);
              const y = priceToY(bars[i].close);
              ctx.beginPath();
              ctx.arc(x, y, Math.min(3.5, Math.max(1.8, bw * 0.22)), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      } else if (slot.chartType === 'columns') {
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          const x = indexToX(i, chartX, chartW, bars.length);
          const cy = priceToY(b.close);
          ctx.fillStyle = b.close >= b.open ? 'rgba(8, 153, 129, 0.6)' : 'rgba(242, 54, 69, 0.6)';
          ctx.fillRect(x - candleBodyW / 2, cy, candleBodyW, Math.max(2, mainH - cy));
        }
      } else if (slot.chartType === 'ohlc' || slot.chartType === 'high_low') {
        ctx.lineWidth = Math.max(1.2, Math.min(2.6, bw * 0.16));
        const tickLen = Math.max(2, candleBodyW * 0.45);
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          const x = indexToX(i, chartX, chartW, bars.length);
          const col = b.close >= b.open ? bullCol : bearCol;
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.moveTo(x, priceToY(b.high));
          ctx.lineTo(x, priceToY(b.low));
          if (slot.chartType === 'ohlc') {
            const oy = priceToY(b.open);
            const cy = priceToY(b.close);
            ctx.moveTo(x - tickLen, oy);
            ctx.lineTo(x, oy);
            ctx.moveTo(x, cy);
            ctx.lineTo(x + tickLen, cy);
          }
          ctx.stroke();
        }
      } else {
        // Candlesticks, Hollow, Volume Candles, Heikin Ashi, Renko, Kagi, Line Break, Range, Volume Footprint, Session VP / TPO base candles
        const tfMs = timeframeToMs(slot.timeframe);
        const showBody = chartSettings.showBody !== false;
        const showBorders = chartSettings.showBorders !== false;
        const showWicks = chartSettings.showWicks !== false;
        const colorByPrevClose = Boolean(chartSettings.colorBarsBasedOnPrevClose);
        for (let i = leftIdx; i <= rightIdx; i++) {
          const b = bars[i];
          const prevB = i > 0 ? bars[i - 1] : null;
          const x = indexToX(i, chartX, chartW, bars.length);
          const isUp = colorByPrevClose && prevB ? b.close >= prevB.close : b.close >= b.open;
          const bodyCol = isUp ? bullCol : bearCol;
          const borderCol = isUp ? chartSettings.bullBorder || bodyCol : chartSettings.bearBorder || bodyCol;
          const wickCol = isUp ? chartSettings.bullWick || bodyCol : chartSettings.bearWick || bodyCol;

          const hy = priceToY(b.high);
          const ly = priceToY(b.low);
          const oy = priceToY(b.open);
          const cy = priceToY(b.close);

          const bodyTop = Math.min(oy, cy);
          const bodyH = Math.max(1.5, Math.abs(cy - oy));
          let w = candleBodyW;
          if (slot.chartType === 'volume_candles' && maxVol > 0) {
            const ratio = 0.35 + 0.95 * (b.volume / maxVol);
            w = Math.max(2, Math.min(bw * 0.95, candleBodyW * ratio));
          }

          if (showWicks) {
            ctx.strokeStyle = wickCol;
            ctx.lineWidth = Math.max(1, Math.min(1.6, bw * 0.12));
            ctx.beginPath();
            ctx.moveTo(x, hy);
            ctx.lineTo(x, ly);
            ctx.stroke();
          }

          if (showBody) {
            if (slot.chartType === 'hollow' && isUp) {
              ctx.fillStyle = bg;
              ctx.fillRect(x - w / 2, bodyTop, w, bodyH);
              if (showBorders) {
                ctx.strokeStyle = borderCol;
                ctx.lineWidth = 1.25;
                ctx.strokeRect(x - w / 2, bodyTop, w, bodyH);
              }
            } else {
              ctx.fillStyle = bodyCol;
              ctx.fillRect(x - w / 2, bodyTop, w, bodyH);
              if (showBorders && borderCol !== bodyCol) {
                ctx.strokeStyle = borderCol;
                ctx.lineWidth = 1;
                ctx.strokeRect(x - w / 2, bodyTop, w, bodyH);
              }
            }
          } else if (showBorders) {
            ctx.strokeStyle = borderCol;
            ctx.lineWidth = 1;
            ctx.strokeRect(x - w / 2, bodyTop, w, bodyH);
          }

          // Footprint delta overlay inside wide bars or recent Binance aggTrades
          if (slot.chartType === 'volume_footprint' && bw >= 18) {
            const barTrades = aggTrades.filter((t) => t.time >= b.time && t.time < b.time + tfMs);
            let buyQ = 0;
            let sellQ = 0;
            if (barTrades.length > 0) {
              for (const tr of barTrades) {
                if (tr.isBuyerMaker) sellQ += tr.qty;
                else buyQ += tr.qty;
              }
            } else {
              buyQ = isUp ? b.volume * 0.62 : b.volume * 0.38;
              sellQ = b.volume - buyQ;
            }
            ctx.font = '600 8.5px "JetBrains Mono", monospace';
            ctx.fillStyle = '#FFFFFF';
            const delta = buyQ - sellQ;
            ctx.fillText(
              `${delta >= 0 ? '+' : ''}${formatCompactNumber(delta)}`,
              x - w / 2 + 2,
              bodyTop + Math.min(bodyH - 2, 11)
            );
          }
        }
      }

      // High / Low price labels on chart
      if (chartSettings.scales.showHighLow && bars[hiBarIdx] && bars[loBarIdx]) {
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const hx = indexToX(hiBarIdx, chartX, chartW, bars.length);
        const hy = priceToY(bars[hiBarIdx].high);
        ctx.fillStyle = bullCol;
        ctx.fillText(`H ${formatPrice(bars[hiBarIdx].high, precision)}`, hx - 20, Math.max(12, hy - 6));

        const lx = indexToX(loBarIdx, chartX, chartW, bars.length);
        const ly = priceToY(bars[loBarIdx].low);
        ctx.fillStyle = bearCol;
        ctx.fillText(`L ${formatPrice(bars[loBarIdx].low, precision)}`, lx - 20, Math.min(mainH - 6, ly + 13));
      }

      // Comparison Overlays
      for (const cmp of slot.compares) {
        if (!cmp.visible) continue;
        const cmpBars = compareSeries[cmp.id];
        if (!cmpBars || cmpBars.length === 0) continue;
        const cmpMap = new Map<number, number>();
        for (const cb of cmpBars) cmpMap.set(cb.time, cb.close);

        const anchorTime = bars[leftIdx]?.time;
        const mainAnchor = bars[leftIdx]?.close || 1;
        let cmpAnchor: number | null = null;
        for (const cb of cmpBars) {
          if (cb.time >= anchorTime) {
            cmpAnchor = cb.close;
            break;
          }
        }
        if (!cmpAnchor) cmpAnchor = cmpBars[0].close;

        ctx.save();
        ctx.strokeStyle = cmp.color;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        let started = false;
        for (let i = leftIdx; i <= rightIdx; i++) {
          const val = cmpMap.get(bars[i].time);
          if (val === undefined) continue;
          const scaledPrice = mainAnchor * (val / cmpAnchor);
          const x = indexToX(i, chartX, chartW, bars.length);
          const y = priceToY(scaledPrice);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Main-Pane Indicators
      for (const ind of visibleIndicators) {
        if (ind.pane !== 'main') continue;
        const comp = computedIndicators.get(ind.id);
        if (!comp) continue;

        if (comp.fillBetween) {
          const up = comp.series.find((s) => s.key === comp.fillBetween!.upperKey);
          const lo = comp.series.find((s) => s.key === comp.fillBetween!.lowerKey);
          if (up && lo) {
            ctx.save();
            ctx.fillStyle = comp.fillBetween.color;
            ctx.beginPath();
            const ptsU: { x: number; y: number }[] = [];
            const ptsL: { x: number; y: number }[] = [];
            for (let i = leftIdx; i <= rightIdx; i++) {
              const uv = up.values[i];
              const lv = lo.values[i];
              if (uv !== null && lv !== null) {
                const x = indexToX(i, chartX, chartW, bars.length);
                ptsU.push({ x, y: priceToY(uv) });
                ptsL.push({ x, y: priceToY(lv) });
              }
            }
            if (ptsU.length > 1) {
              ctx.moveTo(ptsU[0].x, ptsU[0].y);
              for (const p of ptsU) ctx.lineTo(p.x, p.y);
              for (let k = ptsL.length - 1; k >= 0; k--) ctx.lineTo(ptsL[k].x, ptsL[k].y);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }
        }

        for (const s of comp.series) {
          ctx.save();
          if (s.lineStyle === 'dashed') ctx.setLineDash([6, 4]);
          else if (s.lineStyle === 'dotted') ctx.setLineDash([2, 3]);
          if (s.style === 'dots') {
            ctx.fillStyle = s.color;
            for (let i = leftIdx; i <= rightIdx; i++) {
              const v = s.values[i];
              if (v === null) continue;
              ctx.beginPath();
              ctx.arc(indexToX(i, chartX, chartW, bars.length), priceToY(v), 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            ctx.lineWidth = s.lineWidth || ind.lineWidth || 1.5;
            if (s.colorPerBar) {
              for (let i = leftIdx + 1; i <= rightIdx; i++) {
                const v0 = s.values[i - 1];
                const v1 = s.values[i];
                if (v0 === null || v1 === null) continue;
                ctx.strokeStyle = s.colorPerBar[i] || s.color;
                ctx.beginPath();
                ctx.moveTo(indexToX(i - 1, chartX, chartW, bars.length), priceToY(v0));
                ctx.lineTo(indexToX(i, chartX, chartW, bars.length), priceToY(v1));
                ctx.stroke();
              }
            } else {
              ctx.strokeStyle = s.color;
              ctx.beginPath();
              let started = false;
              for (let i = leftIdx; i <= rightIdx; i++) {
                const v = s.values[i];
                if (v === null) {
                  started = false;
                  continue;
                }
                const x = indexToX(i, chartX, chartW, bars.length);
                const y = priceToY(v);
                if (!started) {
                  ctx.moveTo(x, y);
                  started = true;
                } else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }

      // Pine Plots & Markers
      for (const res of pineResults) {
        for (const p of res.plots) {
          if (p.pane !== 'main') continue;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.lineWidth || 1.8;
          ctx.beginPath();
          let started = false;
          for (let i = leftIdx; i <= rightIdx; i++) {
            const v = p.values[i];
            if (v === null || v === undefined) {
              started = false;
              continue;
            }
            const x = indexToX(i, chartX, chartW, bars.length);
            const y = priceToY(v);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }

        ctx.font = '600 9px "DM Sans", sans-serif';
        for (const mk of res.markers) {
          const x = timeToX(mk.time, chartX, chartW);
          if (x < chartX - 20 || x > chartX + chartW + 20) continue;
          const y = priceToY(mk.price);
          const isBuy = mk.side === 'buy';
          ctx.fillStyle = isBuy ? bullCol : bearCol;
          ctx.beginPath();
          if (isBuy) {
            ctx.moveTo(x, y + 10);
            ctx.lineTo(x - 5, y + 19);
            ctx.lineTo(x + 5, y + 19);
          } else {
            ctx.moveTo(x, y - 10);
            ctx.lineTo(x - 5, y - 19);
            ctx.lineTo(x + 5, y - 19);
          }
          ctx.closePath();
          ctx.fill();
          ctx.fillText(mk.text, x + 7, isBuy ? y + 18 : y - 11);
        }
      }

      // Replay start picking overlay
      if (replayPickingStart && viewRef.current.hoverX >= chartX) {
        ctx.fillStyle = isDark ? 'rgba(11, 14, 20, 0.65)' : 'rgba(255, 255, 255, 0.65)';
        ctx.fillRect(viewRef.current.hoverX, 0, chartX + chartW - viewRef.current.hoverX, mainH);
        ctx.strokeStyle = '#2962FF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(viewRef.current.hoverX, 0);
        ctx.lineTo(viewRef.current.hoverX, mainH);
        ctx.stroke();
      }

      // Current Live Price Line
      const lastBar = bars[bars.length - 1];
      const lastY = priceToY(lastBar.close);
      const lastUp = lastBar.close >= lastBar.open;
      const lastCol = lastUp ? bullCol : bearCol;
      if (chartSettings.scales.showLastPriceLine && lastY >= 0 && lastY <= mainH) {
        ctx.save();
        ctx.strokeStyle = lastCol;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(chartX, lastY);
        ctx.lineTo(chartX + chartW, lastY);
        ctx.stroke();
        ctx.restore();
      }

      renderTradingLines(ctx, mapper, positions, orders, alerts, lastBar.close, {
        showPositions: chartSettings.trading?.showPositions ?? true,
        showOrders: chartSettings.trading?.showOrders ?? true,
        showAlertLines: chartSettings.alertsSettings?.showAlertLines ?? true,
        onlyActiveAlerts: chartSettings.alertsSettings?.onlyActiveAlerts ?? true,
        alertLineColor: chartSettings.alertsSettings?.alertLineColor,
      });

      // User Drawings (Main pane)
      const visibleDrawings = slot.drawings
        .filter((d) => {
          if (d.visible === false) return false;
          if (d.paneId && d.paneId !== 'main') return false;
          if (d.timeframes && d.timeframes !== 'all' && !d.timeframes.includes(slot.timeframe)) return false;
          return true;
        })
        .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

      if (!drawingsHidden) {
        for (const d of visibleDrawings) {
          renderDrawing(ctx, d, mapper, d.id === selectedDrawingId);
        }
        if (dragRef.current.drawingDraft && (!dragRef.current.drawingDraft.paneId || dragRef.current.drawingDraft.paneId === 'main')) {
          renderDrawing(ctx, dragRef.current.drawingDraft, mapper, true);
        }
        if (multiPointDraftRef.current && (!multiPointDraftRef.current.paneId || multiPointDraftRef.current.paneId === 'main')) {
          renderDrawing(ctx, multiPointDraftRef.current, mapper, true);
        }
      }

      if (dragRef.current.mode === 'ruler' && dragRef.current.rulerStart && dragRef.current.rulerEnd) {
        renderRulerOverlay(
          ctx,
          dragRef.current.rulerStart.point,
          dragRef.current.rulerEnd.point,
          dragRef.current.rulerStart.barIdx,
          dragRef.current.rulerEnd.barIdx,
          mapper
        );
      }

      if (dragRef.current.mode === 'zoomBox') {
        const zx = Math.min(dragRef.current.startX, dragRef.current.curX);
        const zy = Math.min(dragRef.current.startY, dragRef.current.curY);
        const zw = Math.abs(dragRef.current.curX - dragRef.current.startX);
        const zh = Math.abs(dragRef.current.curY - dragRef.current.startY);
        ctx.fillStyle = 'rgba(41, 98, 255, 0.14)';
        ctx.fillRect(zx, zy, zw, zh);
        ctx.strokeStyle = '#2962FF';
        ctx.lineWidth = 1;
        ctx.strokeRect(zx, zy, zw, zh);
      }

      ctx.restore(); // End main pane clip

      // Sub-Panes
      latestSubMappersRef.current.clear();
      const renderSubPane = (
        paneId: string,
        top: number,
        subH: number,
        seriesList: IndicatorComputation['series'],
        hlines?: IndicatorComputation['hlines']
      ) => {
        // Resizable top divider
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, top + 0.5);
        ctx.lineTo(totalW, top + 0.5);
        ctx.stroke();

        let sMinV = Infinity;
        let sMaxV = -Infinity;
        for (const s of seriesList) {
          for (let i = leftIdx; i <= rightIdx; i++) {
            const v = s.values[i];
            if (v !== null && Number.isFinite(v)) {
              if (v < sMinV) sMinV = v;
              if (v > sMaxV) sMaxV = v;
            }
          }
        }
        if (hlines) {
          for (const hl of hlines) {
            if (hl.value < sMinV) sMinV = hl.value;
            if (hl.value > sMaxV) sMaxV = hl.value;
          }
        }
        if (!Number.isFinite(sMinV) || !Number.isFinite(sMaxV)) {
          sMinV = 0;
          sMaxV = 100;
        }
        const isVolLike = seriesList.some((s) => s.style === 'histogram' && s.key === 'vol');
        if (isVolLike) sMinV = 0;
        if (sMaxV <= sMinV) sMaxV = sMinV + 1;
        const pad = (sMaxV - sMinV) * 0.14;
        const vMin = isVolLike ? 0 : sMinV - pad;
        const vMax = sMaxV + pad;
        const vSpan = vMax - vMin || 1;
        const valToY = (v: number) => top + subH - ((v - vMin) / vSpan) * subH;

        const subMapper: CoordMapper = {
          timeToX: (t) => timeToX(t, chartX, chartW),
          priceToY: valToY,
          paneWidth: chartX + chartW,
          paneHeight: top + subH,
          paneTop: top,
          precision: 2,
          isDark,
          bars,
        };
        latestSubMappersRef.current.set(paneId, subMapper);

        ctx.save();
        ctx.beginPath();
        ctx.rect(chartX, top, chartW, subH);
        ctx.clip();

        if (hlines) {
          for (const hl of hlines) {
            const hy = valToY(hl.value);
            ctx.save();
            ctx.strokeStyle = hl.color;
            ctx.globalAlpha = 0.45;
            ctx.setLineDash(hl.dashed ? [4, 4] : []);
            ctx.beginPath();
            ctx.moveTo(chartX, hy);
            ctx.lineTo(chartX + chartW, hy);
            ctx.stroke();
            ctx.restore();
          }
        }

        for (const s of seriesList) {
          if (s.style === 'histogram') {
            const zeroY = isVolLike ? top + subH : Math.min(top + subH, Math.max(top, valToY(0)));
            for (let i = leftIdx; i <= rightIdx; i++) {
              const v = s.values[i];
              if (v === null) continue;
              const x = indexToX(i, chartX, chartW, bars.length);
              const vy = valToY(v);
              ctx.fillStyle = s.colorPerBar?.[i] || s.color;
              ctx.fillRect(x - candleBodyW / 2, Math.min(vy, zeroY), candleBodyW, Math.max(1, Math.abs(zeroY - vy)));
            }
          } else {
            ctx.strokeStyle = s.color;
            ctx.lineWidth = s.lineWidth || 1.4;
            ctx.beginPath();
            let started = false;
            for (let i = leftIdx; i <= rightIdx; i++) {
              const v = s.values[i];
              if (v === null) {
                started = false;
                continue;
              }
              const x = indexToX(i, chartX, chartW, bars.length);
              const y = valToY(v);
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        }

        // Sub-pane drawings
        if (!drawingsHidden) {
          for (const d of slot.drawings) {
            if (d.paneId !== paneId || d.visible === false) continue;
            renderDrawing(ctx, d, subMapper, d.id === selectedDrawingId);
          }
          if (dragRef.current.drawingDraft?.paneId === paneId) {
            renderDrawing(ctx, dragRef.current.drawingDraft, subMapper, true);
          }
        }
        ctx.restore();

        // Sub-pane axis ticks
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillStyle = axisText;
        const fmt = (v: number) => (Math.abs(v) >= 1000 ? formatCompactNumber(v) : v.toFixed(2));
        ctx.fillText(fmt(vMax * 0.92), axisX + 8, top + 14);
        ctx.fillText(fmt((vMin + vMax) / 2), axisX + 8, top + subH / 2 + 3);
        ctx.fillText(fmt(vMin), axisX + 8, top + subH - 6);
      };

      for (const sp of subPanes) {
        if (sp.indicatorId) {
          const comp = computedIndicators.get(sp.indicatorId);
          if (comp) renderSubPane(sp.id, sp.top, sp.height, comp.series, comp.hlines);
        } else if (subPinePlots.length > 0) {
          const pineSeries: IndicatorComputation['series'] = subPinePlots.map((s, i) => ({
            key: `p_${i}`,
            label: s.plot.name,
            color: s.plot.color,
            lineWidth: s.plot.lineWidth,
            style: s.plot.style === 'histogram' ? 'histogram' : 'line',
            values: s.plot.values,
          }));
          const pineHL = subPinePlots[0].res.hlines
            .filter((h) => h.pane === 'sub')
            .map((h) => ({ value: h.price, color: h.color, dashed: true }));
          renderSubPane(sp.id, sp.top, sp.height, pineSeries, pineHL);
        }
      }

      // Draw Price Axis Background & Border
      ctx.fillStyle = bg;
      ctx.fillRect(axisX, 0, PRICE_AXIS_W, chartAreaH);
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      const borderX = chartSettings.scales.side === 'left' ? PRICE_AXIS_W + 0.5 : chartW + 0.5;
      ctx.beginPath();
      ctx.moveTo(borderX, 0);
      ctx.lineTo(borderX, totalH);
      ctx.stroke();

      // Main price ticks
      ctx.font = `500 ${axisFontSize}px "JetBrains Mono", monospace`;
      ctx.fillStyle = axisText;
      for (let g = 1; g < priceSteps; g++) {
        const y = (mainH / priceSteps) * g;
        const p = yToPrice(y);
        const label =
          slot.priceScaleMode === 'percent'
            ? `${(((p - baseRefPrice) / baseRefPrice) * 100).toFixed(2)}%`
            : slot.priceScaleMode === 'indexed100'
            ? `${((p / baseRefPrice) * 100).toFixed(1)}`
            : formatPrice(p, precision);
        ctx.fillText(label, axisX + 7, y + 3.5);
      }

      // Indicator value tags on price axis
      if (chartSettings.scales.showIndicatorLabels) {
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        for (const ind of visibleIndicators) {
          if (ind.pane !== 'main') continue;
          const comp = computedIndicators.get(ind.id);
          const s = comp?.series[0];
          if (!s) continue;
          const v = s.values[bars.length - 1];
          if (v === null || v === undefined) continue;
          const iy = priceToY(v);
          if (iy < 10 || iy > mainH - 10) continue;
          ctx.fillStyle = ind.color;
          ctx.beginPath();
          ctx.roundRect(axisX + 2, iy - 8, PRICE_AXIS_W - 4, 16, 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(formatPrice(v, precision), axisX + 6, iy + 3);
        }
      }

      // Live Last Price Badge + Countdown Timer
      if (chartSettings.scales.showLastPriceLabel && lastY >= 8 && lastY <= mainH - 8) {
        const showCd = chartSettings.scales.showCountdown;
        const badgeH = showCd ? 30 : 18;
        const badgeY = Math.max(2, Math.min(mainH - badgeH - 2, lastY - badgeH / 2));
        ctx.fillStyle = lastCol;
        ctx.beginPath();
        ctx.roundRect(axisX + 2, badgeY, PRICE_AXIS_W - 4, badgeH, 3);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 10.5px "JetBrains Mono", monospace';
        const priceTxt =
          slot.priceScaleMode === 'percent'
            ? `${(((lastBar.close - baseRefPrice) / baseRefPrice) * 100).toFixed(2)}%`
            : slot.priceScaleMode === 'indexed100'
            ? `${((lastBar.close / baseRefPrice) * 100).toFixed(2)}`
            : formatPrice(lastBar.close, precision);
        ctx.fillText(priceTxt, axisX + 7, badgeY + 13);

        if (showCd) {
          const tfMs = timeframeToMs(slot.timeframe);
          const secsLeft = Math.max(0, Math.floor((lastBar.time + tfMs - Date.now()) / 1000));
          ctx.font = '500 9.5px "JetBrains Mono", monospace';
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillText(formatCountdown(secsLeft), axisX + 7, badgeY + 25);
        }
      }

      // Bottom Time Axis
      ctx.fillStyle = bg;
      ctx.fillRect(0, chartAreaH, totalW, TIME_AXIS_H);
      ctx.strokeStyle = borderColor;
      ctx.beginPath();
      ctx.moveTo(0, chartAreaH + 0.5);
      ctx.lineTo(totalW, chartAreaH + 0.5);
      ctx.stroke();

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = axisText;
      for (const tk of timeTicks) {
        const lbl = formatAxisTime(tk.time, slot.timeframe, false, chartSettings.timezone);
        const tw = ctx.measureText(lbl).width;
        ctx.fillText(lbl, tk.x - tw / 2, chartAreaH + 17);
      }

      // Crosshair (local OR synced)
      let chX = viewRef.current.hoverX;
      let chY = viewRef.current.hoverY;
      let isSyncedOnly = false;
      if ((chX < chartX || chX > chartX + chartW) && syncedCrosshair && syncedCrosshair.sourceSlotId !== slot.id && syncedCrosshair.time !== null) {
        chX = timeToX(syncedCrosshair.time, chartX, chartW);
        chY = syncedCrosshair.price !== null ? priceToY(syncedCrosshair.price) : -1;
        isSyncedOnly = true;
      }

      if (chX >= chartX && chX <= chartX + chartW) {
        if (cursorMode === 'demonstration') {
          ctx.save();
          ctx.fillStyle = 'rgba(242, 54, 69, 0.25)';
          ctx.beginPath();
          ctx.arc(chX, chY, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#F23645';
          ctx.beginPath();
          ctx.arc(chX, chY, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.save();
          ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.55)';
          const chStyle = chartSettings.canvas.crosshairStyle;
          if (chStyle === 'dashed') ctx.setLineDash([4, 4]);
          else if (chStyle === 'dotted') ctx.setLineDash([2, 3]);
          else ctx.setLineDash([]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(chX, 0);
          ctx.lineTo(chX, chartAreaH);
          if (chY >= 0 && chY <= chartAreaH) {
            ctx.moveTo(chartX, chY);
            ctx.lineTo(chartX + chartW, chY);
          }
          ctx.stroke();
          ctx.restore();
        }

        const chTime = xToTime(chX, chartX, chartW);
        const tStr = formatFullTimestamp(chTime, chartSettings.timezone);
        ctx.font = '500 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(tStr).width + 14;
        const tx = Math.max(chartX + 4, Math.min(chartX + chartW - tw - 4, chX - tw / 2));
        ctx.fillStyle = isDark ? '#252E3F' : '#1E293B';
        ctx.beginPath();
        ctx.roundRect(tx, chartAreaH + 3, tw, 20, 3);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(tStr, tx + 7, chartAreaH + 16);

        if (!isSyncedOnly && chY >= 0 && chY <= mainH) {
          const chPrice = yToPrice(chY);
          const pStr = formatPrice(chPrice, precision);
          ctx.fillStyle = isDark ? '#252E3F' : '#1E293B';
          ctx.beginPath();
          ctx.roundRect(axisX + 2, chY - 10, PRICE_AXIS_W - 4, 20, 3);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillText(pStr, axisX + 7, chY + 3.5);

          if (chartSettings.scales.showPlusButton !== false) {
            const plusX = chartSettings.scales.side === 'left' ? chartX + 10 : chartW - 10;
            ctx.fillStyle = '#2962FF';
            ctx.beginPath();
            ctx.arc(plusX, chY, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '700 12px "DM Sans", sans-serif';
            ctx.fillText('+', plusX - 3.5, chY + 4);
          }
        }
      }

      ctx.restore();
    }, [
      aggTrades,
      alerts,
      bars,
      chartSettings,
      compareSeries,
      computedIndicators,
      cursorMode,
      drawingsHidden,
      getLayoutGeometry,
      indexToX,
      isDark,
      orders,
      pineResults,
      positions,
      precision,
      replayPickingStart,
      replayCutoffTime,
      selectedDrawingId,
      slot.autoScale,
      slot.baselineLevel,
      slot.chartType,
      slot.compares,
      slot.drawings,
      slot.priceScaleMode,
      slot.showVPVR,
      slot.symbol,
      slot.timeframe,
      subPinePlots,
      syncedCrosshair,
      timeToX,
      visibleIndicators,
      xToIndexFloat,
      xToTime,
    ]);

    useEffect(() => {
      const raf = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(raf);
    });

    // Magnet & coordinate conversion (supports main or sub-pane)
    const getAnchorFromPointer = useCallback(
      (x: number, y: number, paneId = 'main'): { point: AnchorPoint; barIdx: number } => {
        const { chartX, chartW, mainH } = getLayoutGeometry();
        const rawTime = xToTime(x, chartX, chartW);
        const idx = Math.max(0, Math.min(bars.length - 1, Math.round(xToIndexFloat(x, chartX, chartW, bars.length))));

        if (paneId !== 'main' && latestSubMappersRef.current.has(paneId)) {
          // Approximate linear inversion from subpane
          const sm = latestSubMappersRef.current.get(paneId)!;
          const top = sm.paneTop || mainH;
          const h = sm.paneHeight - top;
          const norm = 1 - (y - top) / Math.max(1, h);
          return { point: { time: rawTime, price: norm * 100 }, barIdx: idx };
        }

        const { min, max } = latestPriceRangeRef.current;
        const baseRef = bars[0]?.close || 1;
        const inverted = chartSettings.scales.invert;
        const normY = inverted ? y / mainH : (mainH - y) / mainH;

        const yToP = () => {
          if (slot.priceScaleMode === 'log') {
            const sMin = Math.log(Math.max(1e-9, min));
            const sMax = Math.log(Math.max(1e-9, max));
            return Math.exp(sMin + normY * (sMax - sMin));
          }
          if (slot.priceScaleMode === 'percent') {
            const sMin = ((min - baseRef) / baseRef) * 100;
            const sMax = ((max - baseRef) / baseRef) * 100;
            return baseRef * (1 + (sMin + normY * (sMax - sMin)) / 100);
          }
          if (slot.priceScaleMode === 'indexed100') {
            const sMin = (min / baseRef) * 100;
            const sMax = (max / baseRef) * 100;
            return baseRef * ((sMin + normY * (sMax - sMin)) / 100);
          }
          return min + normY * (max - min);
        };

        let price = yToP();
        let time = rawTime;

        if (magnetStrength !== 'off' && bars[idx] && latestMapperRef.current) {
          const b = bars[idx];
          const candidates = [b.open, b.high, b.low, b.close];
          if (snapToIndicators) {
            for (const ind of visibleIndicators) {
              if (ind.pane !== 'main') continue;
              const comp = computedIndicators.get(ind.id);
              comp?.series.forEach((s) => {
                const v = s.values[idx];
                if (v !== null && Number.isFinite(v)) candidates.push(v);
              });
            }
          }
          let bestP = price;
          let bestDist = Infinity;
          for (const cp of candidates) {
            const cy = latestMapperRef.current.priceToY(cp);
            const dist = Math.abs(cy - y);
            if (dist < bestDist) {
              bestDist = dist;
              bestP = cp;
            }
          }
          const threshold = magnetStrength === 'strong' ? 9999 : 36;
          if (bestDist <= threshold) {
            price = bestP;
            time = b.time;
          }
        }

        return { point: { time, price }, barIdx: idx };
      },
      [
        bars,
        chartSettings.scales.invert,
        computedIndicators,
        getLayoutGeometry,
        magnetStrength,
        slot.priceScaleMode,
        snapToIndicators,
        visibleIndicators,
        xToIndexFloat,
        xToTime,
      ]
    );

    const finalizeDrawing = useCallback(
      (draft: DrawingObject) => {
        if (
          (draft.type === 'channel' ||
            draft.type === 'flat_top_bottom' ||
            draft.type === 'disjoint_channel' ||
            draft.type === 'pitchfork' ||
            draft.type === 'schiff_pitchfork' ||
            draft.type === 'mod_schiff_pitchfork' ||
            draft.type === 'inside_pitchfork' ||
            draft.type === 'triangle' ||
            draft.type === 'fib_extension') &&
          draft.points.length === 2
        ) {
          const p0 = draft.points[0];
          const p1 = draft.points[1];
          const offset =
            Math.abs(p1.price - p0.price) * 0.45 ||
            (latestPriceRangeRef.current.max - latestPriceRangeRef.current.min) * 0.08;
          draft.points.push({ time: p1.time, price: p1.price - offset });
        }
        onAddDrawing(draft);
        onSelectDrawing(draft.id);
        if (!stayInDrawingMode) onToolUsed();
      },
      [onAddDrawing, onSelectDrawing, onToolUsed, stayInDrawingMode]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const { chartX, axisX, chartW, chartAreaH, mainH, subPanes, isLeftAxis } = getLayoutGeometry();

      e.currentTarget.setPointerCapture(e.pointerId);
      activePointersRef.current.set(e.pointerId, { x, y });

      // 2-finger pinch start
      if (activePointersRef.current.size === 2) {
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        const pts = Array.from(activePointersRef.current.values());
        pinchStartRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          barWidth: viewRef.current.barWidth,
        };
        return;
      }

      // Long press on touch to activate crosshair inspect mode
      if (e.pointerType === 'touch') {
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = window.setTimeout(() => {
          viewRef.current.touchCrosshairActive = true;
          viewRef.current.hoverX = x;
          viewRef.current.hoverY = y;
          setRenderTick((t) => t + 1);
        }, 400);
      }

      const inChartX = x >= chartX && x <= chartX + chartW;
      const onAxisX = isLeftAxis ? x < PRICE_AXIS_W : x >= axisX;

      if (replayPickingStart && inChartX && y < mainH) {
        onSelectReplayStart(xToTime(x, chartX, chartW));
        return;
      }

      // Sub-pane divider drag resize check
      for (const sp of subPanes) {
        if (Math.abs(y - sp.top) <= 6) {
          dragRef.current = {
            ...dragRef.current,
            mode: 'resizeSubPane',
            startX: x,
            startY: y,
            curX: x,
            curY: y,
            moved: false,
            resizePaneId: sp.id,
            resizeStartH: sp.height,
          };
          return;
        }
      }

      // Quick '+' Alert trigger near price axis
      if (chartSettings.scales.showPlusButton !== false) {
        const plusX = isLeftAxis ? chartX + 10 : chartW - 10;
        if (Math.abs(x - plusX) <= 14 && y <= mainH && latestMapperRef.current) {
          const { point } = getAnchorFromPointer(x, y);
          onQuickAlertAtPrice(point.price);
          return;
        }
      }

      if (onAxisX && y < mainH) {
        dragRef.current = {
          ...dragRef.current,
          mode: 'priceScale',
          startX: x,
          startY: y,
          curX: x,
          curY: y,
          moved: false,
          startMinP: latestPriceRangeRef.current.min,
          startMaxP: latestPriceRangeRef.current.max,
        };
        return;
      }

      if (y >= chartAreaH && inChartX) {
        dragRef.current = {
          ...dragRef.current,
          mode: 'timeScale',
          startX: x,
          startY: y,
          curX: x,
          curY: y,
          moved: false,
          startBarWidth: viewRef.current.barWidth,
        };
        return;
      }

      if (activeTool === 'zoom_in' && inChartX && y < mainH) {
        dragRef.current = {
          ...dragRef.current,
          mode: 'zoomBox',
          startX: x,
          startY: y,
          curX: x,
          curY: y,
          moved: false,
        };
        return;
      }

      if ((activeTool === 'ruler' || e.shiftKey) && inChartX && y < mainH) {
        const anchor = getAnchorFromPointer(x, y);
        dragRef.current = {
          ...dragRef.current,
          mode: 'ruler',
          startX: x,
          startY: y,
          curX: x,
          curY: y,
          moved: false,
          rulerStart: anchor,
          rulerEnd: anchor,
        };
        setRenderTick((t) => t + 1);
        return;
      }

      // Check SL/TP drag
      if ((activeTool === 'cursor' || activeTool === 'crosshair') && latestMapperRef.current && y < mainH) {
        for (const pos of positions) {
          if (pos.stopLoss && Math.abs(latestMapperRef.current.priceToY(pos.stopLoss) - y) <= 7) {
            dragRef.current = { ...dragRef.current, mode: 'dragSLTP', sltpTarget: { posId: pos.id, kind: 'sl' }, startX: x, startY: y, curX: x, curY: y, moved: false };
            return;
          }
          if (pos.takeProfit && Math.abs(latestMapperRef.current.priceToY(pos.takeProfit) - y) <= 7) {
            dragRef.current = { ...dragRef.current, mode: 'dragSLTP', sltpTarget: { posId: pos.id, kind: 'tp' }, startX: x, startY: y, curX: x, curY: y, moved: false };
            return;
          }
        }
      }

      // Eraser
      if (activeTool === 'eraser' && latestMapperRef.current && !drawingsLocked) {
        for (let i = slot.drawings.length - 1; i >= 0; i--) {
          const d = slot.drawings[i];
          const m = d.paneId && d.paneId !== 'main' ? latestSubMappersRef.current.get(d.paneId) : latestMapperRef.current;
          if (m && hitTestDrawing(d, x, y, m).hit) {
            onDeleteDrawing(d.id);
            return;
          }
        }
      }

      // Active Drawing Tool Placement
      if (
        activeTool !== 'cursor' &&
        activeTool !== 'crosshair' &&
        activeTool !== 'eraser' &&
        activeTool !== 'ruler' &&
        activeTool !== 'zoom_in' &&
        inChartX &&
        y < chartAreaH
      ) {
        // Detect if placed inside a sub-pane
        let targetPaneId = 'main';
        for (const sp of subPanes) {
          if (y >= sp.top && y <= sp.top + sp.height) {
            targetPaneId = sp.id;
            break;
          }
        }
        const { point } = getAnchorFromPointer(x, y, targetPaneId);
        const reqPts = getRequiredPointsForTool(activeTool);

        // Text / note / emoji / table prompt
        if (
          activeTool === 'text' ||
          activeTool === 'anchored_text' ||
          activeTool === 'note' ||
          activeTool === 'anchored_note' ||
          activeTool === 'callout' ||
          activeTool === 'comment' ||
          activeTool === 'signpost' ||
          activeTool === 'price_note'
        ) {
          onRequestTextDrawing(point, activeTool, targetPaneId);
          if (!stayInDrawingMode) onToolUsed();
          return;
        }

        // Single click tools
        if (reqPts === 1) {
          const newObj: DrawingObject = {
            id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: activeTool,
            paneId: targetPaneId,
            points: [point],
            style: { color: '#2962FF', lineWidth: 1.5, lineStyle: 'solid' },
          };
          onAddDrawing(newObj);
          onSelectDrawing(newObj.id);
          if (!stayInDrawingMode) onToolUsed();
          return;
        }

        // Long / Short Position presets
        if (activeTool === 'long_position' || activeTool === 'short_position') {
          const isLong = activeTool === 'long_position';
          const delta = (latestPriceRangeRef.current.max - latestPriceRangeRef.current.min) * 0.12;
          const stepMs = timeframeToMs(slot.timeframe) * 14;
          const tpPoint: AnchorPoint = { time: point.time + stepMs, price: point.price + (isLong ? delta * 2 : -delta * 2) };
          const slPoint: AnchorPoint = { time: point.time + stepMs, price: point.price + (isLong ? -delta : delta) };
          const newObj: DrawingObject = {
            id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: activeTool,
            paneId: 'main',
            points: [point, tpPoint, slPoint],
            riskAccountSize: 1000,
            riskPercent: 1,
            style: { color: isLong ? '#089981' : '#F23645', lineWidth: 1.5, lineStyle: 'solid' },
          };
          onAddDrawing(newObj);
          onSelectDrawing(newObj.id);
          if (!stayInDrawingMode) onToolUsed();
          return;
        }

        // Freehand brush / highlighter
        if (reqPts === -1) {
          const draft: DrawingObject = {
            id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: activeTool,
            paneId: targetPaneId,
            points: [point],
            style: { color: activeTool === 'highlighter' ? '#F59E0B' : '#2962FF', lineWidth: 2, lineStyle: 'solid' },
          };
          dragRef.current = { ...dragRef.current, mode: 'draw', startX: x, startY: y, curX: x, curY: y, moved: false, drawingDraft: draft };
          setRenderTick((t) => t + 1);
          return;
        }

        // Multi-point (>=3 or variable 0) tap-by-tap tools
        if (reqPts >= 3 || reqPts === 0) {
          if (!multiPointDraftRef.current) {
            multiPointDraftRef.current = {
              id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: activeTool,
              paneId: targetPaneId,
              points: [point, point],
              style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid', fillOpacity: 0.12 },
            };
          } else {
            const cur = multiPointDraftRef.current;
            const committed = [...cur.points.slice(0, -1), point];
            if (reqPts > 0 && committed.length >= reqPts) {
              finalizeDrawing({ ...cur, points: committed });
              multiPointDraftRef.current = null;
            } else {
              multiPointDraftRef.current = { ...cur, points: [...committed, point] };
            }
          }
          setRenderTick((t) => t + 1);
          return;
        }

        // 2-point drag or tap-tap tool
        const draft: DrawingObject = {
          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: activeTool,
          paneId: targetPaneId,
          points: [point, point],
          style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid', fillOpacity: 0.12 },
        };
        if (activeTool === 'bars_pattern' && bars.length > 10) {
          const slice = bars.slice(Math.max(0, bars.length - 12));
          const t0 = slice[0].time;
          draft.barsPatternData = slice.map((b) => ({
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            dt: b.time - t0,
          }));
        }
        dragRef.current = { ...dragRef.current, mode: 'draw', startX: x, startY: y, curX: x, curY: y, moved: false, drawingDraft: draft };
        setRenderTick((t) => t + 1);
        return;
      }

      // Check existing drawings for selection / move
      if (latestMapperRef.current && !drawingsHidden && y < chartAreaH) {
        for (let i = slot.drawings.length - 1; i >= 0; i--) {
          const d = slot.drawings[i];
          const m = d.paneId && d.paneId !== 'main' ? latestSubMappersRef.current.get(d.paneId) : latestMapperRef.current;
          if (!m) continue;
          const res = hitTestDrawing(d, x, y, m);
          if (res.hit) {
            onSelectDrawing(d.id);
            if (!d.locked && !drawingsLocked) {
              dragRef.current = {
                ...dragRef.current,
                mode: res.handleIndex >= 0 ? 'dragHandle' : 'moveDrawing',
                startX: x,
                startY: y,
                curX: x,
                curY: y,
                moved: false,
                movingDrawingOrig: JSON.parse(JSON.stringify(d)),
                handleIdx: res.handleIndex,
              };
            }
            return;
          }
        }
      }

      onSelectDrawing(null);
      dragRef.current = {
        ...dragRef.current,
        mode: 'pan',
        startX: x,
        startY: y,
        curX: x,
        curY: y,
        moved: false,
        startRightOffset: viewRef.current.rightOffset,
      };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const { chartX, chartW, mainH } = getLayoutGeometry();

      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x, y });
      }

      // Handle 2-finger pinch zoom
      if (activePointersRef.current.size === 2 && pinchStartRef.current) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (pinchStartRef.current.dist > 10) {
          const scale = dist / pinchStartRef.current.dist;
          viewRef.current.barWidth = Math.max(2, Math.min(48, pinchStartRef.current.barWidth * scale));
          onTimeWindowChange?.(viewRef.current.barWidth, viewRef.current.rightOffset);
          setRenderTick((t) => t + 1);
        }
        return;
      }

      const d = dragRef.current;
      if (Math.hypot(x - d.startX, y - d.startY) > 6 && longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      if (e.pointerType !== 'touch' || viewRef.current.touchCrosshairActive) {
        viewRef.current.hoverX = x;
        viewRef.current.hoverY = y;
      }

      const idx = Math.round(xToIndexFloat(x, chartX, chartW, bars.length));
      if (idx >= 0 && idx < bars.length) {
        const hoveredBar = bars[idx];
        const byId: Record<string, { label: string; color: string; value: number | null }[]> = {};
        for (const ind of visibleIndicators) {
          const comp = computedIndicators.get(ind.id);
          if (!comp) continue;
          byId[ind.id] = comp.series.map((s) => ({
            label: s.label,
            color: s.color,
            value: s.values[idx] ?? null,
          }));
        }
        onHoverBarChange(hoveredBar, byId);
      }

      if (x >= chartX && x <= chartX + chartW && y < mainH) {
        const { point } = getAnchorFromPointer(x, y);
        onCrosshairMove({ sourceSlotId: slot.id, time: point.time, price: point.price });
      }

      // Live preview for multi-point draft
      if (multiPointDraftRef.current) {
        const { point } = getAnchorFromPointer(x, y, multiPointDraftRef.current.paneId || 'main');
        const pts = multiPointDraftRef.current.points.slice(0, -1);
        multiPointDraftRef.current = { ...multiPointDraftRef.current, points: [...pts, point] };
      }

      if (Math.hypot(x - d.startX, y - d.startY) > 4) d.moved = true;
      d.curX = x;
      d.curY = y;

      if (viewRef.current.touchCrosshairActive && e.pointerType === 'touch') {
        setRenderTick((t) => t + 1);
        return;
      }

      if (d.mode === 'resizeSubPane' && d.resizePaneId && d.resizeStartH !== undefined) {
        const delta = d.startY - y;
        viewRef.current.subPaneHeights[d.resizePaneId] = Math.max(48, Math.min(220, d.resizeStartH + delta));
      } else if (d.mode === 'pan') {
        const dx = x - d.startX;
        viewRef.current.rightOffset = Math.max(-bars.length + 5, Math.min(120, d.startRightOffset + dx / viewRef.current.barWidth));
        onTimeWindowChange?.(viewRef.current.barWidth, viewRef.current.rightOffset);
        if (xToIndexFloat(chartX, chartX, chartW, bars.length) < 25) {
          onLoadOlderBars();
        }
      } else if (d.mode === 'priceScale') {
        const dy = y - d.startY;
        const factor = Math.exp(dy * 0.008);
        const mid = (d.startMinP + d.startMaxP) / 2;
        const half = ((d.startMaxP - d.startMinP) / 2) * factor;
        viewRef.current.manualMinPrice = mid - half;
        viewRef.current.manualMaxPrice = mid + half;
      } else if (d.mode === 'timeScale') {
        const dx = x - d.startX;
        viewRef.current.barWidth = Math.max(2, Math.min(48, d.startBarWidth * Math.exp(dx * 0.006)));
        onTimeWindowChange?.(viewRef.current.barWidth, viewRef.current.rightOffset);
      } else if (d.mode === 'draw' && d.drawingDraft) {
        const { point } = getAnchorFromPointer(x, y, d.drawingDraft.paneId || 'main');
        if (d.drawingDraft.type === 'brush' || d.drawingDraft.type === 'highlighter') {
          d.drawingDraft = { ...d.drawingDraft, points: [...d.drawingDraft.points, point] };
        } else {
          d.drawingDraft = { ...d.drawingDraft, points: [d.drawingDraft.points[0], point] };
        }
      } else if (d.mode === 'ruler') {
        d.rulerEnd = getAnchorFromPointer(x, y);
      } else if (d.mode === 'dragHandle' && d.movingDrawingOrig) {
        const { point } = getAnchorFromPointer(x, y, d.movingDrawingOrig.paneId || 'main');
        const updatedPts = d.movingDrawingOrig.points.slice();
        updatedPts[d.handleIdx] = point;
        onUpdateDrawing({ ...d.movingDrawingOrig, points: updatedPts });
      } else if (d.mode === 'moveDrawing' && d.movingDrawingOrig) {
        const pId = d.movingDrawingOrig.paneId || 'main';
        const startAnchor = getAnchorFromPointer(d.startX, d.startY, pId).point;
        const curAnchor = getAnchorFromPointer(x, y, pId).point;
        const dt = curAnchor.time - startAnchor.time;
        const dp = curAnchor.price - startAnchor.price;
        onUpdateDrawing({
          ...d.movingDrawingOrig,
          points: d.movingDrawingOrig.points.map((p) => ({ time: p.time + dt, price: p.price + dp })),
        });
      } else if (d.mode === 'dragSLTP' && d.sltpTarget) {
        const { point } = getAnchorFromPointer(x, y);
        const pos = positions.find((p) => p.id === d.sltpTarget!.posId);
        if (pos) {
          onUpdatePositionSLTP(
            pos.id,
            d.sltpTarget.kind === 'sl' ? point.price : pos.stopLoss,
            d.sltpTarget.kind === 'tp' ? point.price : pos.takeProfit
          );
        }
      }

      setRenderTick((t) => t + 1);
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) pinchStartRef.current = null;
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (e.pointerType === 'touch' && viewRef.current.touchCrosshairActive) {
        viewRef.current.touchCrosshairActive = false;
      }

      const d = dragRef.current;
      if (d.mode === 'pan' && !d.moved) {
        onChartTap?.();
      }
      if (d.mode === 'zoomBox' && Math.abs(d.curX - d.startX) > 12) {
        const { chartX, chartW } = getLayoutGeometry();
        const i0 = xToIndexFloat(Math.min(d.startX, d.curX), chartX, chartW, bars.length);
        const i1 = xToIndexFloat(Math.max(d.startX, d.curX), chartX, chartW, bars.length);
        const spanBars = Math.max(8, i1 - i0);
        const nextBw = Math.max(2, Math.min(48, chartW / spanBars));
        viewRef.current.barWidth = nextBw;
        viewRef.current.rightOffset = Math.max(-bars.length + 5, bars.length - 1 - i1);
        onTimeWindowChange?.(viewRef.current.barWidth, viewRef.current.rightOffset);
      }
      if (d.mode === 'draw' && d.drawingDraft) {
        finalizeDrawing(d.drawingDraft);
      }

      dragRef.current = {
        ...dragRef.current,
        mode: 'none',
        drawingDraft: null,
        movingDrawingOrig: null,
        rulerStart: undefined,
        rulerEnd: undefined,
      };
      setRenderTick((t) => t + 1);
    };

    const handlePointerLeave = () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      viewRef.current.hoverX = -1;
      viewRef.current.hoverY = -1;
      onHoverBarChange(null, {});
      onCrosshairMove({ sourceSlotId: slot.id, time: null, price: null });
      setRenderTick((t) => t + 1);
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const { chartX, chartW } = getLayoutGeometry();

      const delta = e.deltaX !== 0 ? e.deltaX : e.deltaY;
      if (e.ctrlKey || e.metaKey) {
        const prevBw = viewRef.current.barWidth;
        const anchorIdx = xToIndexFloat(x, chartX, chartW, bars.length);
        const factor = delta < 0 ? 1.12 : 0.89;
        const nextBw = Math.max(2, Math.min(48, prevBw * factor));
        viewRef.current.barWidth = nextBw;
        const rightBarFloat = anchorIdx + (chartX + chartW - x - nextBw / 2) / nextBw;
        viewRef.current.rightOffset = rightBarFloat - (bars.length - 1);
      } else {
        viewRef.current.rightOffset = Math.max(
          -bars.length + 5,
          Math.min(120, viewRef.current.rightOffset + delta / (viewRef.current.barWidth * 1.2))
        );
      }
      onTimeWindowChange?.(viewRef.current.barWidth, viewRef.current.rightOffset);
      setRenderTick((t) => t + 1);
    };

    const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (multiPointDraftRef.current) {
        const pts = multiPointDraftRef.current.points.slice(0, -1);
        if (pts.length >= 2) {
          finalizeDrawing({ ...multiPointDraftRef.current, points: pts });
        }
        multiPointDraftRef.current = null;
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const { axisX, chartAreaH, isLeftAxis } = getLayoutGeometry();
      const onAxisX = isLeftAxis ? x < PRICE_AXIS_W : x >= axisX;
      if (onAxisX) {
        viewRef.current.manualMinPrice = null;
        viewRef.current.manualMaxPrice = null;
      } else if (y >= chartAreaH) {
        viewRef.current.barWidth = 9;
        viewRef.current.rightOffset = chartSettings.canvas.rightOffsetBars ?? 8;
      } else {
        viewRef.current.manualMinPrice = null;
        viewRef.current.manualMaxPrice = null;
        viewRef.current.rightOffset = chartSettings.canvas.rightOffsetBars ?? 8;
      }
      setRenderTick((t) => t + 1);
    };

    return (
      <div ref={containerRef} className="relative w-full h-full select-none overflow-hidden touch-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerLeave}
          onWheel={handleWheel}
          onDoubleClick={handleDoubleClick}
          className={`block w-full h-full ${
            replayPickingStart
              ? 'cursor-col-resize'
              : activeTool === 'zoom_in'
              ? 'cursor-zoom-in'
              : activeTool === 'cursor'
              ? cursorMode === 'arrow'
                ? 'cursor-default'
                : 'cursor-crosshair'
              : 'cursor-crosshair'
          }`}
        />
      </div>
    );
  }
);
