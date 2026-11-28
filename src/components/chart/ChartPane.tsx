import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AnchorPoint,
  Bar,
  ChartSettings,
  ChartSlotConfig,
  ConnectionStatus,
  CursorMode,
  CustomScript,
  DrawingObject,
  DrawingToolType,
  IndicatorInstance,
  PaperOrder,
  PaperPosition,
  PriceAlert,
} from '../../types/trading';
import { useChartData } from '../../hooks/useChartData';
import { executePineScript } from '../../engine/pineRuntime';
import { DEFAULT_FIB_LEVELS } from './drawingRenderer';
import { formatCompactNumber, formatPrice, formatSignedPercent } from '../../utils/format';
import {
  SuperChartCanvas,
  type SubPaneLayoutInfo,
  type SuperChartCanvasHandle,
  type SyncedCrosshairPayload,
} from './SuperChartCanvas';

interface ChartPaneProps {
  slot: ChartSlotConfig;
  isActive: boolean;
  isDark: boolean;
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  chartSettings: ChartSettings;
  customScripts: CustomScript[];
  positions: PaperPosition[];
  orders: PaperOrder[];
  alerts: PriceAlert[];
  syncedCrosshair: SyncedCrosshairPayload | null;
  syncedTimeWindow?: { sourceSlotId: string; barWidth: number; rightOffset: number } | null;
  replayPickingStart: boolean;
  replayCutoffTime: number | null;
  replayPlaying?: boolean;
  showQuickTrade: boolean;
  onActivate: () => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onUpdateChartSettings: (next: ChartSettings) => void;
  onAddDrawing: (d: DrawingObject) => void;
  onUpdateDrawing: (d: DrawingObject) => void;
  onDeleteDrawing: (id: string) => void;
  onToolUsed: () => void;
  onQuickAlertAtPrice: (price: number) => void;
  onQuickPaperTrade: (side: 'buy' | 'sell', price: number) => void;
  onUpdatePositionSLTP: (posId: string, sl?: number, tp?: number) => void;
  onCrosshairMove: (payload: SyncedCrosshairPayload) => void;
  onTimeWindowChange?: (barWidth: number, rightOffset: number) => void;
  onLiveBarTick: (slotId: string, bar: Bar, bars: Bar[]) => void;
  onHoverSnapshot?: (
    bar: Bar | null,
    vals: Record<string, { label: string; color: string; value: number | null }[]>
  ) => void;
  onSelectReplayStart: (time: number) => void;
  onOpenSymbolSearch: () => void;
  onOpenSymbolDetails?: () => void;
  registerCanvasHandle: (slotId: string, handle: SuperChartCanvasHandle | null) => void;
  onStatusChange?: (slotId: string, status: ConnectionStatus) => void;
  onBarsLoaded?: (slotId: string, bars: Bar[]) => void;
}

const DRAWING_COLORS = ['#2962FF', '#089981', '#F23645', '#F59E0B', '#A855F7', '#06B6D4', '#E2E8F0'];
const EMOJI_PRESETS = ['🚀', '🔥', '🎯', '⚠️', '💎', '📉', '📈', '✅', '❌'];

export const ChartPane: React.FC<ChartPaneProps> = ({
  slot,
  isActive,
  isDark,
  activeTool,
  cursorMode,
  magnetStrength,
  snapToIndicators,
  stayInDrawingMode,
  drawingsLocked,
  drawingsHidden,
  chartSettings,
  customScripts,
  positions,
  orders,
  alerts,
  syncedCrosshair,
  syncedTimeWindow,
  replayPickingStart,
  replayCutoffTime,
  showQuickTrade,
  onActivate,
  onUpdateSlot,
  onUpdateChartSettings,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onToolUsed,
  onQuickAlertAtPrice,
  onQuickPaperTrade,
  onUpdatePositionSLTP,
  onCrosshairMove,
  onTimeWindowChange,
  onLiveBarTick,
  onHoverSnapshot,
  onSelectReplayStart,
  onOpenSymbolSearch,
  onOpenSymbolDetails,
  registerCanvasHandle,
  onStatusChange,
  onBarsLoaded,
}) => {
  const canvasRef = useRef<SuperChartCanvasHandle>(null);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [hoverBar, setHoverBar] = useState<Bar | null>(null);
  const [hoverIndVals, setHoverIndVals] = useState<
    Record<string, { label: string; color: string; value: number | null }[]>
  >({});
  const [subPanes, setSubPanes] = useState<SubPaneLayoutInfo[]>([]);
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [editingIndicator, setEditingIndicator] = useState<IndicatorInstance | null>(null);
  const [editingDrawingText, setEditingDrawingText] = useState<DrawingObject | null>(null);
  const [textModal, setTextModal] = useState<{
    point: AnchorPoint;
    type: DrawingObject['type'];
    paneId?: string;
  } | null>(null);
  const [textInput, setTextInput] = useState('');
  const [showMobileControls, setShowMobileControls] = useState(false);
  const mobileTimerRef = useRef<number | null>(null);

  const barsHistoryRef = useRef<Bar[]>([]);
  const effectivePrecision =
    chartSettings.precisionMode === 'auto' ? slot.precision : chartSettings.precisionMode;

  const { bars, loading, error, status, marketClosed, compareSeries, aggTrades, loadOlderBars } = useChartData(
    slot.provider,
    slot.symbol,
    slot.timeframe,
    slot.compares,
    (liveBar) => {
      onLiveBarTick(slot.id, liveBar, barsHistoryRef.current);
    },
    slot.chartType === 'volume_footprint'
  );
  barsHistoryRef.current = bars;

  useEffect(() => {
    onBarsLoaded?.(slot.id, bars);
  }, [slot.id, bars, onBarsLoaded]);

  useEffect(() => {
    onStatusChange?.(slot.id, status);
  }, [slot.id, status, onStatusChange]);

  useEffect(() => {
    registerCanvasHandle(slot.id, canvasRef.current);
    return () => registerCanvasHandle(slot.id, null);
  }, [slot.id, registerCanvasHandle]);

  useEffect(() => {
    return () => {
      if (mobileTimerRef.current) window.clearTimeout(mobileTimerRef.current);
    };
  }, []);

  const triggerMobileControls = () => {
    setShowMobileControls(true);
    if (mobileTimerRef.current) window.clearTimeout(mobileTimerRef.current);
    mobileTimerRef.current = window.setTimeout(() => setShowMobileControls(false), 3000);
  };

  const effectiveBars = useMemo(() => {
    if (!replayPickingStart && replayCutoffTime !== null) {
      return bars.filter((b) => b.time <= replayCutoffTime);
    }
    return bars;
  }, [bars, replayPickingStart, replayCutoffTime]);

  const pineResults = useMemo(() => {
    const enabled = customScripts.filter((s) => s.enabledOnSlots.includes(slot.id));
    if (enabled.length === 0 || effectiveBars.length === 0) return [];
    return enabled.map((sc) => executePineScript(sc.id, sc.name, sc.code, effectiveBars));
  }, [customScripts, slot.id, effectiveBars]);

  const displayBar =
    hoverBar || (effectiveBars.length > 0 ? effectiveBars[effectiveBars.length - 1] : null);
  const changeAbs = displayBar ? displayBar.close - displayBar.open : 0;
  const changePct =
    displayBar && displayBar.open > 0
      ? ((displayBar.close - displayBar.open) / displayBar.open) * 100
      : 0;
  const isUp = displayBar ? displayBar.close >= displayBar.open : true;

  const slotPositions = useMemo(
    () => positions.filter((p) => p.provider === slot.provider && p.symbol === slot.symbol),
    [positions, slot.provider, slot.symbol]
  );
  const slotOrders = useMemo(
    () => orders.filter((o) => o.provider === slot.provider && o.symbol === slot.symbol),
    [orders, slot.provider, slot.symbol]
  );
  const slotAlerts = useMemo(
    () => alerts.filter((a) => a.provider === slot.provider && a.symbol === slot.symbol),
    [alerts, slot.provider, slot.symbol]
  );

  const selectedDrawing = useMemo(
    () => slot.drawings.find((d) => d.id === selectedDrawingId) || null,
    [slot.drawings, selectedDrawingId]
  );

  const mainIndicators = useMemo(
    () => slot.indicators.filter((i) => i.pane === 'main'),
    [slot.indicators]
  );

  const handleConfirmText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textModal) return;
    if (editingDrawingText) {
      onUpdateDrawing({ ...editingDrawingText, text: textInput.trim() || editingDrawingText.text });
      setEditingDrawingText(null);
      setTextModal(null);
      setTextInput('');
      return;
    }
    if (!textInput.trim() && textModal.type !== 'emoji') {
      setTextModal(null);
      return;
    }
    const newObj: DrawingObject = {
      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: textModal.type,
      points: [textModal.point],
      paneId: textModal.paneId || 'main',
      text: textModal.type === 'emoji' ? textInput || '🚀' : textInput.trim(),
      emoji: textModal.type === 'emoji' ? textInput || '🚀' : undefined,
      tableData:
        textModal.type === 'table'
          ? [
              ['Level', 'Bias', 'Note'],
              [formatPrice(textModal.point.price, effectivePrecision), 'Key', textInput.trim() || 'Zone'],
            ]
          : undefined,
      style: { color: '#2962FF', lineWidth: 1.5, lineStyle: 'solid', fontSize: 12 },
    };
    onAddDrawing(newObj);
    setSelectedDrawingId(newObj.id);
    setTextModal(null);
    setTextInput('');
  };

  const renderIndicatorRow = (ind: IndicatorInstance, compact = false) => {
    const paramSummary = Object.values(ind.params).join(', ');
    const vals = hoverIndVals[ind.id] || [];
    return (
      <div
        key={ind.id}
        className="group flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8A94A6] w-fit bg-white/80 dark:bg-[#0B0E14]/80 backdrop-blur-xs rounded px-1.5 py-0.5"
      >
        <span
          className={`font-medium ${
            ind.visible ? 'text-slate-700 dark:text-slate-300' : 'opacity-45 line-through'
          }`}
        >
          {ind.name}
          {paramSummary ? ` (${paramSummary})` : ''}
        </span>
        {vals.map((v, idx) =>
          v.value !== null ? (
            <span key={idx} className="font-mono-tabular" style={{ color: v.color }}>
              {Math.abs(v.value) > 1000 ? formatCompactNumber(v.value) : v.value.toFixed(2)}
            </span>
          ) : null
        )}
        <div
          className={`flex items-center gap-0.5 transition-opacity ${
            compact
              ? 'opacity-80 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100'
              : 'opacity-80 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100'
          }`}
        >
          <button
            type="button"
            title={ind.visible ? 'Hide indicator' : 'Show indicator'}
            onClick={() =>
              onUpdateSlot({
                indicators: slot.indicators.map((x) =>
                  x.id === ind.id ? { ...x, visible: !x.visible } : x
                ),
              })
            }
            className="p-0.5 hover:text-slate-900 dark:hover:text-white"
          >
            {ind.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
          </button>
          <button
            type="button"
            title="Indicator Settings"
            onClick={() => setEditingIndicator(ind)}
            className="p-0.5 hover:text-[#2962FF]"
          >
            <Settings2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Remove indicator"
            onClick={() =>
              onUpdateSlot({
                indicators: slot.indicators.filter((x) => x.id !== ind.id),
              })
            }
            className="p-0.5 hover:text-[#F23645]"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const scaleLeft = chartSettings.scales.side === 'left';

  return (
    <div
      onMouseDown={onActivate}
      className={`relative w-full h-full overflow-hidden bg-white dark:bg-[#0B0E14] transition-colors ${
        isActive
          ? 'ring-1 ring-inset ring-[#2962FF]/70'
          : 'ring-1 ring-inset ring-slate-200 dark:ring-[#1E2634]'
      }`}
    >
      {/* Top-Left OHLCV & Main-Pane Indicator Legend */}
      <div
        style={{ left: scaleLeft ? 80 : 10 }}
        className="absolute top-2 z-10 pointer-events-none flex flex-col gap-1 max-w-[calc(100%-96px)]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pointer-events-auto bg-white/85 dark:bg-[#0B0E14]/85 backdrop-blur-xs rounded px-1.5 py-0.5 w-fit">
          {chartSettings.statusLine.showSymbol && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSymbolSearch();
                }}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-[#2962FF] transition-colors whitespace-nowrap"
              >
                <span className="font-display">
                  {chartSettings.statusLine.showTitleMode === 'ticker' ? slot.symbol : slot.displayName}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#8A94A6] font-normal">
                  {slot.timeframe} · {slot.provider === 'binance' ? 'Binance' : 'Deriv'}
                </span>
              </button>

              {chartSettings.statusLine.showMarketStatus !== false && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSymbolDetails?.();
                  }}
                  title={marketClosed ? 'Market presently closed — showing historical bars' : 'Click for Symbol Overview & Technicals'}
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-1 rounded hover:bg-slate-200/60 dark:hover:bg-white/10 ${
                    marketClosed
                      ? 'text-amber-500'
                      : status === 'connected'
                      ? 'text-[#089981]'
                      : status === 'error'
                      ? 'text-[#F23645]'
                      : 'text-amber-500'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      marketClosed
                        ? 'bg-amber-500'
                        : status === 'connected'
                        ? 'bg-[#089981]'
                        : status === 'error'
                        ? 'bg-[#F23645]'
                        : 'bg-amber-500 animate-pulse'
                    }`}
                  />
                  {marketClosed
                    ? 'Closed'
                    : status === 'connected'
                    ? 'Live'
                    : status === 'reconnecting'
                    ? 'Reconnecting'
                    : status === 'error'
                    ? 'Offline'
                    : 'Connecting'}
                </button>
              )}
            </>
          )}

          {displayBar && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular">
              {chartSettings.statusLine.showOHLC && (
                <>
                  <span className="text-slate-500 dark:text-[#8A94A6]">
                    O <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.open, effectivePrecision)}</span>
                  </span>
                  <span className="text-slate-500 dark:text-[#8A94A6]">
                    H <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.high, effectivePrecision)}</span>
                  </span>
                  <span className="text-slate-500 dark:text-[#8A94A6]">
                    L <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.low, effectivePrecision)}</span>
                  </span>
                  <span className="text-slate-500 dark:text-[#8A94A6]">
                    C <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>{formatPrice(displayBar.close, effectivePrecision)}</span>
                  </span>
                </>
              )}
              {chartSettings.statusLine.showChange && (
                <span className={isUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                  {changeAbs >= 0 ? '+' : ''}
                  {formatPrice(changeAbs, effectivePrecision)} ({formatSignedPercent(changePct)})
                </span>
              )}
              {chartSettings.statusLine.showVolume && (
                <span className="text-slate-500 dark:text-[#8A94A6]">
                  {displayBar.isTickVolume ? 'Ticks' : 'Vol'} {formatCompactNumber(displayBar.volume)}
                </span>
              )}
            </div>
          )}

          {(mainIndicators.length > 0 || slot.compares.length > 0) && (
            <button
              type="button"
              onClick={() => setLegendExpanded((v) => !v)}
              title={legendExpanded ? 'Collapse Indicator Legend' : 'Expand Indicator Legend'}
              className="p-0.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              {legendExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
        </div>

        {/* Quick One-Click Paper Buy/Sell Bar */}
        {(showQuickTrade && chartSettings.trading?.showBuySellButtons !== false) && displayBar && (
          <div className="flex items-center gap-1.5 pointer-events-auto mt-0.5">
            <button
              type="button"
              onClick={() => onQuickPaperTrade('sell', displayBar.close)}
              className="px-2 py-0.5 rounded border border-[#F23645]/50 bg-[#F23645]/10 hover:bg-[#F23645] text-[#F23645] hover:text-white text-[11px] font-mono-tabular font-semibold transition-colors whitespace-nowrap"
            >
              SELL {formatPrice(displayBar.close, effectivePrecision)}
            </button>
            <button
              type="button"
              onClick={() => onQuickPaperTrade('buy', displayBar.close)}
              className="px-2 py-0.5 rounded border border-[#2962FF]/50 bg-[#2962FF]/10 hover:bg-[#2962FF] text-[#2962FF] hover:text-white text-[11px] font-mono-tabular font-semibold transition-colors whitespace-nowrap"
            >
              BUY {formatPrice(displayBar.close, effectivePrecision)}
            </button>
          </div>
        )}

        {/* Main-Pane Overlay Indicators Only (Never duplicates sub-pane headers) */}
        {chartSettings.statusLine.showIndicators && legendExpanded && (
          <div className="flex flex-col gap-0.5 pointer-events-auto">
            {mainIndicators.map((ind) => renderIndicatorRow(ind))}

            {slot.compares.map((cmp) => (
              <div
                key={cmp.id}
                className="group flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 w-fit bg-white/80 dark:bg-[#0B0E14]/80 backdrop-blur-xs rounded px-1.5 py-0.5"
              >
                <span className="inline-block w-2 h-0.5" style={{ backgroundColor: cmp.color }} />
                <span>Compare: {cmp.displayName} (%)</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlot({
                      compares: slot.compares.filter((x) => x.id !== cmp.id),
                    })
                  }
                  className="opacity-80 min-[600px]:opacity-0 min-[600px]:group-hover:opacity-100 p-0.5 hover:text-[#F23645]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-SubPane Overlay Headers (exact position aligned to canvas dividers) */}
      {chartSettings.statusLine.showIndicators &&
        subPanes.map((sp) => {
          const ind = sp.indicatorId
            ? slot.indicators.find((x) => x.id === sp.indicatorId)
            : undefined;
          return (
            <div
              key={sp.id}
              style={{ top: sp.top + 3, left: scaleLeft ? 80 : 8 }}
              className="absolute z-10 pointer-events-auto"
            >
              {ind ? (
                renderIndicatorRow(ind, true)
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8A94A6] bg-white/80 dark:bg-[#0B0E14]/80 backdrop-blur-xs rounded px-1.5 py-0.5">
                  <span className="font-medium">{sp.title}</span>
                  {sp.latestValues.map((v, i) =>
                    v.value !== null ? (
                      <span key={i} className="font-mono-tabular" style={{ color: v.color }}>
                        {v.value.toFixed(2)}
                      </span>
                    ) : null
                  )}
                </div>
              )}
            </div>
          );
        })}

      {/* Replay Start Picking Banner */}
      {replayPickingStart && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-md bg-[#2962FF] text-white text-xs font-medium shadow-md pointer-events-none whitespace-nowrap">
          Click any historical candle on the chart to start Bar Replay
        </div>
      )}

      {/* Selected Drawing Floating Contextual Toolbar */}
      {selectedDrawing && (
        <div
          style={{ right: scaleLeft ? 12 : 80 }}
          className="absolute top-2 z-20 flex flex-wrap items-center gap-1 px-2 py-1 rounded-md bg-white/95 dark:bg-[#191F2D]/95 border border-slate-200 dark:border-[#2A3447] shadow-md max-w-[90vw]"
        >
          {DRAWING_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() =>
                onUpdateDrawing({
                  ...selectedDrawing,
                  style: { ...selectedDrawing.style, color: c, fillColor: c },
                })
              }
              className={`w-3.5 h-3.5 rounded-sm border ${
                selectedDrawing.style.color === c ? 'border-white scale-110' : 'border-transparent'
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
          <div className="w-px h-4 bg-slate-200 dark:bg-[#2A3447] mx-0.5" />
          <select
            value={selectedDrawing.style.lineWidth}
            onChange={(e) =>
              onUpdateDrawing({
                ...selectedDrawing,
                style: { ...selectedDrawing.style, lineWidth: Number(e.target.value) },
              })
            }
            className="bg-transparent text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none"
          >
            <option value={1}>1px</option>
            <option value={2}>2px</option>
            <option value={3}>3px</option>
            <option value={4}>4px</option>
          </select>
          <select
            value={selectedDrawing.style.lineStyle}
            onChange={(e) =>
              onUpdateDrawing({
                ...selectedDrawing,
                style: {
                  ...selectedDrawing.style,
                  lineStyle: e.target.value as 'solid' | 'dashed' | 'dotted',
                },
              })
            }
            className="bg-transparent text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none"
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="dotted">Dotted</option>
          </select>

          {['trendline', 'channel', 'regression_trend'].includes(selectedDrawing.type) && (
            <button
              type="button"
              title="Toggle Extend Right"
              onClick={() =>
                onUpdateDrawing({ ...selectedDrawing, extendRight: !selectedDrawing.extendRight })
              }
              className={`px-1.5 py-0.5 text-[10px] rounded ${
                selectedDrawing.extendRight ? 'bg-[#2962FF] text-white' : 'text-slate-500'
              }`}
            >
              Ext→
            </button>
          )}

          {(selectedDrawing.type === 'fib_retracement' ||
            selectedDrawing.type === 'fib_extension') && (
            <button
              type="button"
              title="Toggle Golden / Extended Fib Levels"
              onClick={() => {
                const current = selectedDrawing.fibLevels || DEFAULT_FIB_LEVELS;
                onUpdateDrawing({
                  ...selectedDrawing,
                  fibLevels: current.map((lv) =>
                    lv.ratio > 1 ? { ...lv, visible: !lv.visible } : lv
                  ),
                });
              }}
              className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-[#0B0E14] text-slate-600 dark:text-slate-300"
            >
              Fib Ext
            </button>
          )}

          {(selectedDrawing.type === 'long_position' ||
            selectedDrawing.type === 'short_position') && (
            <div className="flex items-center gap-1 pl-1 border-l border-slate-200 dark:border-[#2A3447]">
              <input
                type="number"
                title="Account Size ($)"
                value={selectedDrawing.riskAccountSize ?? 10000}
                onChange={(e) =>
                  onUpdateDrawing({
                    ...selectedDrawing,
                    riskAccountSize: Math.max(1, Number(e.target.value) || 10000),
                  })
                }
                className="w-16 px-1 py-0.5 text-[10px] font-mono-tabular rounded border border-slate-200 dark:border-[#2A3447] bg-transparent"
              />
              <input
                type="number"
                step="0.25"
                title="Risk %"
                value={selectedDrawing.riskPercent ?? 1}
                onChange={(e) =>
                  onUpdateDrawing({
                    ...selectedDrawing,
                    riskPercent: Math.max(0.1, Number(e.target.value) || 1),
                  })
                }
                className="w-11 px-1 py-0.5 text-[10px] font-mono-tabular rounded border border-slate-200 dark:border-[#2A3447] bg-transparent"
              />
              <span className="text-[10px] text-slate-400">%</span>
            </div>
          )}

          {selectedDrawing.text !== undefined && (
            <button
              type="button"
              onClick={() => {
                setEditingDrawingText(selectedDrawing);
                setTextInput(selectedDrawing.text || '');
                setTextModal({ point: selectedDrawing.points[0], type: selectedDrawing.type });
              }}
              className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-[#0B0E14] text-slate-600 dark:text-slate-300"
            >
              Edit Text
            </button>
          )}

          <button
            type="button"
            title="Clone Drawing"
            onClick={() => {
              const cloned: DrawingObject = {
                ...selectedDrawing,
                id: `drw_${Date.now()}_c`,
                points: selectedDrawing.points.map((pt) => ({
                  time: pt.time,
                  price: pt.price * 1.003,
                })),
              };
              onAddDrawing(cloned);
              setSelectedDrawingId(cloned.id);
            }}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={selectedDrawing.locked ? 'Unlock' : 'Lock'}
            onClick={() => onUpdateDrawing({ ...selectedDrawing, locked: !selectedDrawing.locked })}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            {selectedDrawing.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            title="Delete drawing"
            onClick={() => {
              onDeleteDrawing(selectedDrawing.id);
              setSelectedDrawingId(null);
            }}
            className="p-1 text-slate-500 hover:text-[#F23645]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Indicator Quick Settings Modal */}
      {editingIndicator && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-3"
          onClick={() => setEditingIndicator(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-72 p-3 rounded-lg bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-xl space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-white">
                {editingIndicator.name} Settings
              </span>
              <button type="button" onClick={() => setEditingIndicator(null)}>
                <X className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(editingIndicator.params).map(([k, v]) => (
                <label key={k} className="text-slate-500 dark:text-[#8A94A6] capitalize">
                  {k}
                  <input
                    type="number"
                    step="any"
                    value={v}
                    onChange={(e) =>
                      setEditingIndicator({
                        ...editingIndicator,
                        params: { ...editingIndicator.params, [k]: parseFloat(e.target.value) || 0 },
                      })
                    }
                    className="mt-1 w-full px-2 py-1 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                  />
                </label>
              ))}
              <label className="text-slate-500 dark:text-[#8A94A6]">
                Color
                <input
                  type="color"
                  value={editingIndicator.color}
                  onChange={(e) =>
                    setEditingIndicator({ ...editingIndicator, color: e.target.value })
                  }
                  className="mt-1 w-full h-7 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="text-slate-500 dark:text-[#8A94A6]">
                Width
                <select
                  value={editingIndicator.lineWidth ?? 1.6}
                  onChange={(e) =>
                    setEditingIndicator({ ...editingIndicator, lineWidth: Number(e.target.value) })
                  }
                  className="mt-1 w-full px-2 py-1 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                >
                  {[1, 1.5, 2, 3, 4].map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editingIndicator.commitOnClose)}
                onChange={(e) =>
                  setEditingIndicator({ ...editingIndicator, commitOnClose: e.target.checked })
                }
                className="accent-[#2962FF]"
              />
              Commit on Bar Close only
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingIndicator(null)}
                className="px-2.5 py-1 text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateSlot({
                    indicators: slot.indicators.map((x) =>
                      x.id === editingIndicator.id ? editingIndicator : x
                    ),
                  });
                  setEditingIndicator(null);
                }}
                className="px-3 py-1 rounded bg-[#2962FF] text-white font-semibold"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Text / Note / Callout / Emoji / Table Input Modal */}
      {textModal && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 p-3">
          <form
            onSubmit={handleConfirmText}
            className="w-72 p-3 rounded-lg bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-lg"
          >
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
              {textModal.type === 'emoji'
                ? 'Select Emoji Stamp'
                : textModal.type === 'callout'
                ? 'Price Callout'
                : 'Chart Annotation'}
            </div>
            {textModal.type === 'emoji' && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {EMOJI_PRESETS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setTextInput(em)}
                    className={`w-7 h-7 rounded border text-sm ${
                      textInput === em
                        ? 'border-[#2962FF] bg-[#2962FF]/15'
                        : 'border-slate-200 dark:border-[#2A3447]'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
            <input
              autoFocus
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={textModal.type === 'emoji' ? 'Or type emoji...' : 'Enter annotation text...'}
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-[#2A3447] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white focus:outline-none focus:border-[#2962FF]"
            />
            <div className="flex justify-end gap-2 mt-2.5">
              <button
                type="button"
                onClick={() => {
                  setTextModal(null);
                  setEditingDrawingText(null);
                }}
                className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium rounded bg-[#2962FF] text-white hover:bg-[#1E53E5]"
              >
                {editingDrawingText ? 'Update' : 'Place'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Canvas */}
      <SuperChartCanvas
        ref={canvasRef}
        slot={slot}
        bars={bars}
        aggTrades={aggTrades}
        compareSeries={compareSeries}
        pineResults={pineResults}
        positions={slotPositions}
        orders={slotOrders}
        alerts={slotAlerts}
        chartSettings={chartSettings}
        isDark={isDark}
        activeTool={activeTool}
        cursorMode={cursorMode}
        magnetStrength={magnetStrength}
        snapToIndicators={snapToIndicators}
        stayInDrawingMode={stayInDrawingMode}
        drawingsLocked={drawingsLocked}
        drawingsHidden={drawingsHidden}
        selectedDrawingId={selectedDrawingId}
        onSelectDrawing={setSelectedDrawingId}
        onAddDrawing={onAddDrawing}
        onUpdateDrawing={onUpdateDrawing}
        onDeleteDrawing={onDeleteDrawing}
        onRequestTextDrawing={(pt, type, paneId) => {
          setEditingDrawingText(null);
          setTextInput(type === 'emoji' ? '🚀' : '');
          setTextModal({ point: pt, type, paneId });
        }}
        onToolUsed={onToolUsed}
        onHoverBarChange={(b, valsById) => {
          setHoverBar(b);
          setHoverIndVals(valsById);
          onHoverSnapshot?.(b, valsById);
        }}
        onSubPanesLayout={setSubPanes}
        onLoadOlderBars={loadOlderBars}
        onQuickAlertAtPrice={onQuickAlertAtPrice}
        onUpdatePositionSLTP={onUpdatePositionSLTP}
        syncedCrosshair={syncedCrosshair}
        onCrosshairMove={onCrosshairMove}
        syncedTimeWindow={syncedTimeWindow}
        onTimeWindowChange={onTimeWindowChange}
        replayPickingStart={replayPickingStart}
        replayCutoffTime={replayCutoffTime}
        onSelectReplayStart={onSelectReplayStart}
        onChartTap={triggerMobileControls}
      />

      {/* Bottom-Right Chart Controls (Auto-hides on <600px unless tapped) */}
      <div
        style={{ right: scaleLeft ? 10 : 76 }}
        className={`absolute bottom-7 z-10 flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/85 dark:bg-[#131722]/85 border border-slate-200 dark:border-[#1E2634] backdrop-blur-xs transition-opacity duration-300 ${
          showMobileControls
            ? 'opacity-100 pointer-events-auto'
            : 'max-[599px]:opacity-0 max-[599px]:pointer-events-none'
        }`}
      >
        <button
          type="button"
          title="Zoom Out"
          onClick={() => canvasRef.current?.zoomOut()}
          className="p-1 text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Zoom In"
          onClick={() => canvasRef.current?.zoomIn()}
          className="p-1 text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Reset Chart View"
          onClick={() => canvasRef.current?.resetView()}
          className="p-1 text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-3.5 bg-slate-200 dark:bg-[#1E2634]" />
        <button
          type="button"
          title="Toggle Visible Range Volume Profile (VPVR)"
          onClick={() => onUpdateSlot({ showVPVR: !slot.showVPVR })}
          className={`px-1.5 py-0.5 text-[10px] font-medium rounded flex items-center gap-1 ${
            slot.showVPVR
              ? 'bg-[#2962FF] text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white'
          }`}
        >
          <BarChart2 className="w-3 h-3" />
          VPVR
        </button>
        <button
          type="button"
          title="Percentage Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'percent' ? 'normal' : 'percent',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'percent'
              ? 'bg-[#2962FF] text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white'
          }`}
        >
          %
        </button>
        <button
          type="button"
          title="Logarithmic Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'log' ? 'normal' : 'log',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'log'
              ? 'bg-[#2962FF] text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white'
          }`}
        >
          log
        </button>
        <button
          type="button"
          title="Indexed to 100 Price Scale"
          onClick={() =>
            onUpdateSlot({
              priceScaleMode: slot.priceScaleMode === 'indexed100' ? 'normal' : 'indexed100',
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.priceScaleMode === 'indexed100'
              ? 'bg-[#2962FF] text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-[#8A94A6] dark:hover:text-white'
          }`}
        >
          100
        </button>
        <button
          type="button"
          title="Invert Price Scale"
          onClick={() =>
            onUpdateChartSettings({
              ...chartSettings,
              scales: { ...chartSettings.scales, invert: !chartSettings.scales.invert },
            })
          }
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            chartSettings.scales.invert
              ? 'bg-[#2962FF] text-white'
              : 'text-slate-500 dark:text-[#8A94A6]'
          }`}
        >
          inv
        </button>
        <button
          type="button"
          title="Auto Scale"
          onClick={() => onUpdateSlot({ autoScale: !slot.autoScale })}
          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded ${
            slot.autoScale
              ? 'text-[#2962FF] font-semibold'
              : 'text-slate-500 dark:text-[#8A94A6]'
          }`}
        >
          auto
        </button>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/80 dark:bg-[#0B0E14]/80 pointer-events-none">
          <RefreshCw className="w-5 h-5 text-[#2962FF] animate-spin mb-2" />
          <div className="text-xs text-slate-600 dark:text-[#8A94A6]">
            Loading {slot.displayName} ({slot.timeframe}) live stream...
          </div>
        </div>
      )}

      {/* Error State */}
      {error && !loading && bars.length === 0 && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/90 dark:bg-[#0B0E14]/90 p-4 text-center">
          <div className="text-xs font-semibold text-[#F23645] mb-1">Market Feed Unavailable</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8A94A6] max-w-xs mb-3">
            {error}
          </div>
          <button
            type="button"
            onClick={() => onUpdateSlot({ symbol: slot.symbol })}
            className="px-3 py-1.5 text-xs font-medium rounded bg-[#2962FF] text-white hover:bg-[#1E53E5]"
          >
            Retry Connection
          </button>
        </div>
      )}
    </div>
  );
};
