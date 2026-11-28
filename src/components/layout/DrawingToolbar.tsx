import React, { useState } from 'react';
import {
  Activity,
  ChevronRight,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  GitFork,
  Lock,
  Magnet,
  MousePointer,
  Pin,
  Ruler,
  Shapes,
  SlidersHorizontal,
  Star,
  Trash2,
  TrendingUp,
  Unlock,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CursorMode, DrawingToolType } from '../../types/trading';

interface DrawingToolbarProps {
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  favoriteTools: DrawingToolType[];
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onSelectTool: (tool: DrawingToolType) => void;
  onChangeCursorMode: (mode: CursorMode) => void;
  onCycleMagnet: () => void;
  onToggleSnapToIndicators: () => void;
  onToggleStayInDrawing: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onToggleFavoriteTool: (tool: DrawingToolType) => void;
  onClearAllDrawings: () => void;
}

interface ToolGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  tools: { id: DrawingToolType; label: string }[];
}

const GROUPS: ToolGroup[] = [
  {
    id: 'lines',
    label: 'Lines & Channels',
    icon: <TrendingUp className="w-4 h-4" />,
    tools: [
      { id: 'trendline', label: 'Trend Line' },
      { id: 'ray', label: 'Ray' },
      { id: 'extended', label: 'Extended Line' },
      { id: 'arrow', label: 'Trend Arrow' },
      { id: 'info_line', label: 'Info Line' },
      { id: 'trend_angle', label: 'Trend Angle' },
      { id: 'hline', label: 'Horizontal Line' },
      { id: 'hray', label: 'Horizontal Ray' },
      { id: 'vline', label: 'Vertical Line' },
      { id: 'cross_line', label: 'Cross Line' },
      { id: 'channel', label: 'Parallel Channel' },
      { id: 'regression_trend', label: 'Regression Trend' },
      { id: 'flat_top_bottom', label: 'Flat Top/Bottom' },
      { id: 'disjoint_channel', label: 'Disjoint Channel' },
      { id: 'pitchfork', label: 'Andrews Pitchfork' },
      { id: 'schiff_pitchfork', label: 'Schiff Pitchfork' },
      { id: 'mod_schiff_pitchfork', label: 'Modified Schiff' },
      { id: 'inside_pitchfork', label: 'Inside Pitchfork' },
    ],
  },
  {
    id: 'fib',
    label: 'Fib & Gann',
    icon: <SlidersHorizontal className="w-4 h-4" />,
    tools: [
      { id: 'fib_retracement', label: 'Fib Retracement' },
      { id: 'fib_extension', label: 'Trend-Based Fib Extension' },
      { id: 'fib_channel', label: 'Fib Channel' },
      { id: 'fib_time_zone', label: 'Fib Time Zone' },
      { id: 'trend_fib_time', label: 'Trend-Based Fib Time' },
      { id: 'speed_fan', label: 'Fib Speed Resistance Fan' },
      { id: 'speed_arcs', label: 'Fib Speed Resistance Arcs' },
      { id: 'fib_circles', label: 'Fib Circles' },
      { id: 'fib_spiral', label: 'Fib Spiral' },
      { id: 'fib_wedge', label: 'Fib Wedge' },
      { id: 'pitchfan', label: 'Pitchfan' },
      { id: 'gann_box', label: 'Gann Box' },
      { id: 'gann_square', label: 'Gann Square' },
      { id: 'gann_square_fixed', label: 'Gann Square Fixed' },
      { id: 'gann_fan', label: 'Gann Fan' },
    ],
  },
  {
    id: 'patterns',
    label: 'Patterns & Cycles',
    icon: <Activity className="w-4 h-4" />,
    tools: [
      { id: 'xabcd', label: 'XABCD Pattern' },
      { id: 'cypher', label: 'Cypher Pattern' },
      { id: 'abcd', label: 'ABCD Pattern' },
      { id: 'triangle_pattern', label: 'Triangle Pattern' },
      { id: 'three_drives', label: 'Three Drives' },
      { id: 'head_shoulders', label: 'Head & Shoulders' },
      { id: 'elliott_impulse', label: 'Elliott Impulse (1-5)' },
      { id: 'elliott_correction', label: 'Elliott Correction (A-C)' },
      { id: 'elliott_triangle', label: 'Elliott Triangle (A-E)' },
      { id: 'elliott_double', label: 'Elliott Double Combo' },
      { id: 'elliott_triple', label: 'Elliott Triple Combo' },
      { id: 'cyclic_lines', label: 'Cyclic Lines' },
      { id: 'time_cycles', label: 'Time Cycles' },
      { id: 'sine_line', label: 'Sine Line' },
    ],
  },
  {
    id: 'forecast',
    label: 'Forecast & Volume',
    icon: <GitFork className="w-4 h-4" />,
    tools: [
      { id: 'long_position', label: 'Long Position (R:R)' },
      { id: 'short_position', label: 'Short Position (R:R)' },
      { id: 'forecast', label: 'Forecast' },
      { id: 'projection', label: 'Projection' },
      { id: 'sector', label: 'Sector' },
      { id: 'bars_pattern', label: 'Bars Pattern' },
      { id: 'ghost_feed', label: 'Ghost Feed' },
      { id: 'price_range', label: 'Price Range' },
      { id: 'date_range', label: 'Date Range' },
      { id: 'price_date_range', label: 'Date & Price Range' },
      { id: 'anchored_vwap', label: 'Anchored VWAP' },
      { id: 'fixed_vp', label: 'Fixed Range Volume Profile' },
      { id: 'anchored_vp', label: 'Anchored Volume Profile' },
    ],
  },
  {
    id: 'shapes',
    label: 'Shapes & Notes',
    icon: <Shapes className="w-4 h-4" />,
    tools: [
      { id: 'brush', label: 'Brush' },
      { id: 'highlighter', label: 'Highlighter' },
      { id: 'rect', label: 'Rectangle' },
      { id: 'rotated_rect', label: 'Rotated Rectangle' },
      { id: 'circle', label: 'Circle' },
      { id: 'ellipse', label: 'Ellipse' },
      { id: 'triangle', label: 'Triangle' },
      { id: 'arc', label: 'Arc' },
      { id: 'curve', label: 'Curve' },
      { id: 'double_curve', label: 'Double Curve' },
      { id: 'path', label: 'Path' },
      { id: 'polyline', label: 'Polyline' },
      { id: 'arrow_marker', label: 'Arrow Marker' },
      { id: 'arrow_up', label: 'Arrow Mark Up' },
      { id: 'arrow_down', label: 'Arrow Mark Down' },
      { id: 'flag', label: 'Flag Mark' },
      { id: 'text', label: 'Text' },
      { id: 'anchored_text', label: 'Anchored Text' },
      { id: 'note', label: 'Note' },
      { id: 'anchored_note', label: 'Anchored Note' },
      { id: 'pin', label: 'Pin' },
      { id: 'callout', label: 'Callout' },
      { id: 'comment', label: 'Comment' },
      { id: 'signpost', label: 'Signpost' },
      { id: 'price_label', label: 'Price Label' },
      { id: 'price_note', label: 'Price Note' },
      { id: 'table', label: 'Table' },
      { id: 'emoji', label: 'Emoji Stamp' },
    ],
  },
];

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  cursorMode,
  magnetStrength,
  snapToIndicators,
  stayInDrawingMode,
  drawingsLocked,
  drawingsHidden,
  favoriteTools,
  mobileOpen,
  onCloseMobile,
  onSelectTool,
  onChangeCursorMode,
  onCycleMagnet,
  onToggleSnapToIndicators,
  onToggleStayInDrawing,
  onToggleLockAll,
  onToggleHideAll,
  onToggleFavoriteTool,
  onClearAllDrawings,
}) => {
  const [openFlyout, setOpenFlyout] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showFavBar, setShowFavBar] = useState(false);
  const [lastToolPerGroup, setLastToolPerGroup] = useState<Record<string, DrawingToolType>>({
    lines: 'trendline',
    fib: 'fib_retracement',
    patterns: 'xabcd',
    forecast: 'long_position',
    shapes: 'rect',
  });

  const btnBase =
    'w-8 h-8 flex items-center justify-center rounded transition-colors relative shrink-0';
  const activeCls = 'bg-[#2962FF] text-white';
  const idleCls =
    'text-slate-600 dark:text-[#8A94A6] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#191F2D]';

  const pickTool = (tool: DrawingToolType) => {
    onSelectTool(tool);
    setOpenFlyout(null);
    onCloseMobile?.();
  };

  return (
    <>
      {/* Desktop Left Drawing Rail (>=600px) */}
      <aside className="hidden min-[600px]:flex relative z-20 w-11 flex-col items-center py-2 gap-1 bg-white dark:bg-[#131722] border-r border-slate-200 dark:border-[#1E2634] select-none shrink-0">
        {/* Cursor & Mode Flyout */}
        <div className="relative">
          <button
            type="button"
            title={`Cursor (${cursorMode})`}
            onClick={() => {
              onSelectTool('cursor');
              setOpenFlyout(openFlyout === 'cursor' ? null : 'cursor');
            }}
            className={`${btnBase} ${
              activeTool === 'cursor' || activeTool === 'crosshair' ? activeCls : idleCls
            }`}
          >
            {activeTool === 'crosshair' ? (
              <Crosshair className="w-4 h-4" />
            ) : (
              <MousePointer className="w-4 h-4" />
            )}
            <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
          </button>

          {openFlyout === 'cursor' && (
            <div className="absolute left-10 top-0 z-50 w-44 py-1.5 rounded-lg bg-white dark:bg-[#191F2D] border border-slate-200 dark:border-[#2A3447] shadow-xl">
              <div className="px-3 py-1 text-[10px] font-semibold text-slate-400 dark:text-[#8A94A6]">
                Cursor Style
              </div>
              {(
                [
                  { mode: 'cross' as const, label: 'Crosshair' },
                  { mode: 'dot' as const, label: 'Dot' },
                  { mode: 'arrow' as const, label: 'Arrow' },
                  { mode: 'demonstration' as const, label: 'Laser Pointer' },
                  { mode: 'magic' as const, label: 'Magic' },
                ]
              ).map((c) => (
                <button
                  key={c.mode}
                  type="button"
                  onClick={() => {
                    onChangeCursorMode(c.mode);
                    onSelectTool(c.mode === 'cross' ? 'crosshair' : 'cursor');
                    setOpenFlyout(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs ${
                    cursorMode === c.mode
                      ? 'text-[#2962FF] bg-[#2962FF]/10 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232B3D]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="w-5 h-px bg-slate-200 dark:bg-[#1E2634] my-0.5" />

        {GROUPS.map((grp) => {
          const groupActive = grp.tools.some((t) => t.id === activeTool);
          const primaryTool = lastToolPerGroup[grp.id] || grp.tools[0].id;
          return (
            <div key={grp.id} className="relative">
              <button
                type="button"
                title={grp.label}
                onClick={() => {
                  if (openFlyout === grp.id) {
                    setOpenFlyout(null);
                  } else {
                    onSelectTool(primaryTool);
                    setOpenFlyout(grp.id);
                  }
                }}
                className={`${btnBase} ${groupActive ? activeCls : idleCls}`}
              >
                {grp.icon}
                <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
              </button>

              {openFlyout === grp.id && (
                <div className="absolute left-10 top-0 z-50 w-56 max-h-[68vh] overflow-y-auto py-1.5 rounded-lg bg-white dark:bg-[#191F2D] border border-slate-200 dark:border-[#2A3447] shadow-xl">
                  <div className="px-3 py-1 text-[10px] font-semibold text-slate-400 dark:text-[#8A94A6]">
                    {grp.label}
                  </div>
                  {grp.tools.map((t) => {
                    const isFav = favoriteTools.includes(t.id);
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between px-3 py-1.5 text-xs transition-colors ${
                          activeTool === t.id
                            ? 'text-[#2962FF] bg-[#2962FF]/10 font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232B3D]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setLastToolPerGroup((prev) => ({ ...prev, [grp.id]: t.id }));
                            pickTool(t.id);
                          }}
                          className="flex-1 text-left truncate pr-2"
                        >
                          {t.label}
                        </button>
                        <button
                          type="button"
                          title={isFav ? 'Remove from Favorite Tools' : 'Star Favorite Tool'}
                          onClick={() => onToggleFavoriteTool(t.id)}
                          className={`p-0.5 ${isFav ? 'text-amber-400' : 'text-slate-400 hover:text-amber-400'}`}
                        >
                          <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          title="Measure (Price & Time Ruler — or Shift+Drag)"
          onClick={() => pickTool('ruler')}
          className={`${btnBase} ${activeTool === 'ruler' ? activeCls : idleCls}`}
        >
          <Ruler className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Zoom In Box"
          onClick={() => pickTool('zoom_in')}
          className={`${btnBase} ${activeTool === 'zoom_in' ? activeCls : idleCls}`}
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <div className="w-5 h-px bg-slate-200 dark:bg-[#1E2634] my-0.5" />

        {/* Magnet Strength (Off -> Weak -> Strong) */}
        <div className="relative">
          <button
            type="button"
            title={`Magnet: ${magnetStrength.toUpperCase()} (Click to cycle, right-click for indicator snap)`}
            onClick={onCycleMagnet}
            onContextMenu={(e) => {
              e.preventDefault();
              setOpenFlyout(openFlyout === 'magnet' ? null : 'magnet');
            }}
            className={`${btnBase} ${
              magnetStrength !== 'off' ? 'text-[#2962FF] bg-[#2962FF]/15' : idleCls
            }`}
          >
            <Magnet className="w-4 h-4" />
            {magnetStrength === 'strong' && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#2962FF]" />
            )}
          </button>

          {openFlyout === 'magnet' && (
            <div className="absolute left-10 top-0 z-50 w-48 p-2 rounded-lg bg-white dark:bg-[#191F2D] border border-slate-200 dark:border-[#2A3447] shadow-xl text-xs space-y-1.5">
              <div className="font-semibold text-[10px] text-slate-400">Magnet Options</div>
              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-200">
                <span>Snap to Indicators</span>
                <input
                  type="checkbox"
                  checked={snapToIndicators}
                  onChange={onToggleSnapToIndicators}
                  className="accent-[#2962FF]"
                />
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          title="Stay in Drawing Mode"
          onClick={onToggleStayInDrawing}
          className={`${btnBase} ${stayInDrawingMode ? 'text-[#2962FF] bg-[#2962FF]/15' : idleCls}`}
        >
          <Pin className="w-4 h-4" />
        </button>

        <button
          type="button"
          title={drawingsLocked ? 'Unlock All Drawings' : 'Lock All Drawings'}
          onClick={onToggleLockAll}
          className={`${btnBase} ${drawingsLocked ? 'text-[#2962FF] bg-[#2962FF]/15' : idleCls}`}
        >
          {drawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title={drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings'}
          onClick={onToggleHideAll}
          className={`${btnBase} ${drawingsHidden ? 'text-[#2962FF] bg-[#2962FF]/15' : idleCls}`}
        >
          {drawingsHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        <button
          type="button"
          title="Eraser"
          onClick={() => pickTool('eraser')}
          className={`${btnBase} ${activeTool === 'eraser' ? activeCls : idleCls}`}
        >
          <Eraser className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Remove All Drawings"
          onClick={() => setConfirmClear(true)}
          className={`${btnBase} text-slate-500 hover:text-[#F23645] hover:bg-[#F23645]/10`}
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Toggle Floating Favorite Tools Strip"
          onClick={() => setShowFavBar((v) => !v)}
          className={`${btnBase} mt-auto ${showFavBar ? 'text-amber-400 bg-amber-400/10' : idleCls}`}
        >
          <Star className="w-3.5 h-3.5" fill={showFavBar ? 'currentColor' : 'none'} />
        </button>
      </aside>

      {/* Floating Favorite Tools Strip */}
      {showFavBar && favoriteTools.length > 0 && (
        <div className="hidden min-[600px]:flex fixed bottom-12 left-14 z-30 items-center gap-1 px-2 py-1 rounded-lg bg-white/95 dark:bg-[#191F2D]/95 border border-slate-200 dark:border-[#2A3447] shadow-lg">
          {favoriteTools.map((toolId) => (
            <button
              key={toolId}
              type="button"
              onClick={() => onSelectTool(toolId)}
              className={`px-2 py-1 text-[11px] rounded capitalize whitespace-nowrap ${
                activeTool === toolId
                  ? 'bg-[#2962FF] text-white font-semibold'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232B3D]'
              }`}
            >
              {toolId.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      )}

      {/* Mobile Slide-Up Drawing Tool Sheet (<600px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex flex-col justify-end min-[600px]:hidden"
          onClick={onCloseMobile}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78vh] rounded-t-2xl bg-white dark:bg-[#131722] border-t border-slate-200 dark:border-[#2A3447] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#1E2634]">
              <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                Drawing Tools & Controls
              </span>
              <button type="button" onClick={onCloseMobile} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 px-3 py-2 border-b border-slate-200 dark:border-[#1E2634] text-xs">
              <button
                type="button"
                onClick={() => pickTool('cursor')}
                className={`px-2.5 py-1 rounded border ${
                  activeTool === 'cursor'
                    ? 'bg-[#2962FF] text-white border-[#2962FF]'
                    : 'border-slate-200 dark:border-[#2A3447]'
                }`}
              >
                Pointer
              </button>
              <button
                type="button"
                onClick={() => pickTool('ruler')}
                className={`px-2.5 py-1 rounded border ${
                  activeTool === 'ruler'
                    ? 'bg-[#2962FF] text-white border-[#2962FF]'
                    : 'border-slate-200 dark:border-[#2A3447]'
                }`}
              >
                Measure
              </button>
              <button
                type="button"
                onClick={onCycleMagnet}
                className={`px-2.5 py-1 rounded border ${
                  magnetStrength !== 'off'
                    ? 'bg-[#2962FF]/15 text-[#2962FF] border-[#2962FF]'
                    : 'border-slate-200 dark:border-[#2A3447]'
                }`}
              >
                Magnet: {magnetStrength}
              </button>
              <button
                type="button"
                onClick={onToggleStayInDrawing}
                className={`px-2.5 py-1 rounded border ${
                  stayInDrawingMode
                    ? 'bg-[#2962FF]/15 text-[#2962FF] border-[#2962FF]'
                    : 'border-slate-200 dark:border-[#2A3447]'
                }`}
              >
                Keep Drawing
              </button>
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  setConfirmClear(true);
                }}
                className="px-2.5 py-1 rounded border border-[#F23645]/40 text-[#F23645]"
              >
                Clear All
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {GROUPS.map((grp) => (
                <div key={grp.id}>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5 flex items-center gap-1">
                    <ChevronRight className="w-3 h-3" />
                    {grp.label}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {grp.tools.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => pickTool(t.id)}
                        className={`text-left px-2.5 py-1.5 rounded text-xs border truncate ${
                          activeTool === t.id
                            ? 'bg-[#2962FF] text-white border-[#2962FF] font-semibold'
                            : 'border-slate-200 dark:border-[#1E2634] text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation Modal */}
      {confirmClear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
          onClick={() => setConfirmClear(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-80 p-4 rounded-xl bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-2xl space-y-3 text-xs"
          >
            <div className="font-semibold text-sm text-slate-900 dark:text-white">
              Remove All Drawings?
            </div>
            <p className="text-slate-500 dark:text-[#8A94A6]">
              This will clear all drawings on the active chart. You can restore them with Undo.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllDrawings();
                  setConfirmClear(false);
                }}
                className="px-3.5 py-1.5 rounded bg-[#F23645] text-white font-semibold"
              >
                Remove All
              </button>
            </div>
          </div>
        </div>
      )}

      {openFlyout && (
        <div className="fixed inset-0 z-40" onClick={() => setOpenFlyout(null)} />
      )}
    </>
  );
};
