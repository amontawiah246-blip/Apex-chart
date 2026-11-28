import React, { useRef } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Brush,
  Circle,
  Crosshair,
  Fan,
  Flag,
  GripVertical,
  Highlighter,
  MapPin,
  MessageSquare,
  Minus,
  MoveUpRight,
  Shapes,
  Spline,
  Square,
  TrendingDown,
  TrendingUp,
  Triangle,
  Type,
  Waypoints,
  X,
} from 'lucide-react';
import type { DrawingToolType } from '../../types/trading';

interface FloatingFavoritesBarProps {
  visible: boolean;
  favoriteTools: DrawingToolType[];
  activeTool: DrawingToolType;
  position: { x: number; y: number };
  onSelectTool: (tool: DrawingToolType) => void;
  onChangePosition: (pos: { x: number; y: number }) => void;
  onClose: () => void;
}

const TOOL_ICON_MAP: Partial<
  Record<DrawingToolType, React.ComponentType<{ className?: string }>>
> = {
  trendline: TrendingUp,
  ray: MoveUpRight,
  info_line: TrendingUp,
  extended: Minus,
  trend_angle: TrendingUp,
  hline: Minus,
  hray: Minus,
  vline: Minus,
  cross_line: Crosshair,
  channel: Waypoints,
  regression_trend: TrendingDown,
  pitchfork: Fan,
  fib_retracement: Activity,
  fib_extension: Activity,
  speed_fan: Fan,
  gann_fan: Fan,
  xabcd: Activity,
  cypher: Activity,
  head_shoulders: Activity,
  elliott_impulse: Activity,
  sine_line: Spline,
  long_position: TrendingUp,
  short_position: TrendingDown,
  brush: Brush,
  highlighter: Highlighter,
  arrow: MoveUpRight,
  arrow_up: ArrowUp,
  arrow_down: ArrowDown,
  rect: Square,
  circle: Circle,
  triangle: Triangle,
  text: Type,
  callout: MessageSquare,
  price_label: MessageSquare,
  pin: MapPin,
  flag: Flag,
};

export const FloatingFavoritesBar: React.FC<FloatingFavoritesBarProps> = ({
  visible,
  favoriteTools,
  activeTool,
  position,
  onSelectTool,
  onChangePosition,
  onClose,
}) => {
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!visible || favoriteTools.length === 0) return null;

  return (
    <div
      style={{ left: position.x, top: position.y }}
      className="fixed z-30 flex items-center gap-0.5 px-1.5 py-1 rounded-xl bg-white/92 dark:bg-[#131722]/92 backdrop-blur-xl border border-slate-200 dark:border-[#2A3447] shadow-lg select-none touch-none"
    >
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: position.x,
            origY: position.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const nx = Math.max(8, Math.min(window.innerWidth - 180, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
          const ny = Math.max(48, Math.min(window.innerHeight - 100, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
          onChangePosition({ x: nx, y: ny });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        title="Drag floating favorites bar"
        className="p-1 cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 dark:hover:text-white"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </div>

      {favoriteTools.slice(0, 8).map((tool) => {
        const Icon = TOOL_ICON_MAP[tool] || Shapes;
        const active = activeTool === tool;
        return (
          <button
            key={tool}
            type="button"
            title={tool.replace(/_/g, ' ')}
            onClick={() => onSelectTool(active ? 'cursor' : tool)}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              active
                ? 'bg-[#2962FF] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#191F2D]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        );
      })}

      <button
        type="button"
        title="Hide favorites bar"
        onClick={onClose}
        className="p-1 ml-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
