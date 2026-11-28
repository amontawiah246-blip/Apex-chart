import type {
  AnchorPoint,
  Bar,
  DrawingObject,
  DrawingToolType,
  FibLevelConfig,
  PaperOrder,
  PaperPosition,
  PriceAlert,
} from '../../types/trading';
import { computeVPVR } from '../../engine/indicators';
import { formatFullTimestamp, formatPrice } from '../../utils/format';

export interface CoordMapper {
  timeToX: (time: number) => number;
  priceToY: (price: number) => number;
  paneWidth: number;
  paneHeight: number;
  paneTop?: number;
  precision: number;
  isDark: boolean;
  bars?: Bar[];
}

export const DEFAULT_FIB_LEVELS: FibLevelConfig[] = [
  { ratio: 0, color: '#64748B', visible: true },
  { ratio: 0.236, color: '#F23645', visible: true },
  { ratio: 0.382, color: '#F59E0B', visible: true },
  { ratio: 0.5, color: '#089981', visible: true },
  { ratio: 0.618, color: '#2962FF', visible: true },
  { ratio: 0.786, color: '#06B6D4', visible: true },
  { ratio: 1, color: '#64748B', visible: true },
  { ratio: 1.618, color: '#A855F7', visible: true },
  { ratio: 2.618, color: '#EC4899', visible: false },
  { ratio: 3.618, color: '#14B8A6', visible: false },
  { ratio: 4.236, color: '#8B5CF6', visible: false },
];

export function getRequiredPointsForTool(tool: DrawingToolType): number {
  switch (tool) {
    case 'hline':
    case 'hray':
    case 'vline':
    case 'cross_line':
    case 'anchored_vwap':
    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'pin':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note':
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag':
    case 'table':
    case 'emoji':
      return 1;
    case 'channel':
    case 'flat_top_bottom':
    case 'disjoint_channel':
    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'mod_schiff_pitchfork':
    case 'inside_pitchfork':
    case 'fib_extension':
    case 'fib_channel':
    case 'trend_fib_time':
    case 'fib_wedge':
    case 'pitchfan':
    case 'triangle':
    case 'rotated_rect':
    case 'double_curve':
      return 3;
    case 'abcd':
    case 'triangle_pattern':
    case 'three_drives':
    case 'elliott_correction':
      return 4;
    case 'xabcd':
    case 'cypher':
    case 'elliott_impulse':
    case 'elliott_double':
      return 5;
    case 'head_shoulders':
    case 'elliott_triple':
    case 'elliott_triangle':
      return 6;
    case 'brush':
    case 'highlighter':
      return -1; // Freehand stroke
    case 'path':
    case 'polyline':
    case 'ghost_feed':
      return 0; // Multi-click until double-click / Finish
    default:
      return 2;
  }
}

function setDash(ctx: CanvasRenderingContext2D, style: 'solid' | 'dashed' | 'dotted') {
  if (style === 'dashed') ctx.setLineDash([6, 4]);
  else if (style === 'dotted') ctx.setLineDash([2, 3]);
  else ctx.setLineDash([]);
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  size = 9
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

export function hitTestDrawing(
  d: DrawingObject,
  px: number,
  py: number,
  mapper: CoordMapper
): { hit: boolean; handleIndex: number } {
  if (d.visible === false || d.points.length === 0) return { hit: false, handleIndex: -1 };
  const pts = d.points.map((p) => ({
    x: mapper.timeToX(p.time),
    y: mapper.priceToY(p.price),
  }));

  for (let i = 0; i < pts.length; i++) {
    if (Math.hypot(px - pts[i].x, py - pts[i].y) <= 10) {
      return { hit: true, handleIndex: i };
    }
  }

  const p0 = pts[0];
  const p1 = pts[1] || p0;

  switch (d.type) {
    case 'hline':
    case 'anchored_vwap':
      return { hit: Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'hray':
      return { hit: px >= p0.x - 6 && Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'vline':
      return { hit: Math.abs(px - p0.x) <= 8, handleIndex: -1 };
    case 'cross_line':
      return { hit: Math.abs(px - p0.x) <= 8 || Math.abs(py - p0.y) <= 8, handleIndex: -1 };
    case 'trendline':
    case 'arrow':
    case 'info_line':
    case 'trend_angle': {
      if (d.extendLeft || d.extendRight) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const scale = mapper.paneWidth * 2;
        const sx = d.extendLeft ? p0.x - (dx / len) * scale : p0.x;
        const sy = d.extendLeft ? p0.y - (dy / len) * scale : p0.y;
        const ex = d.extendRight ? p1.x + (dx / len) * scale : p1.x;
        const ey = d.extendRight ? p1.y + (dy / len) * scale : p1.y;
        return { hit: distToSegment(px, py, sx, sy, ex, ey) <= 8, handleIndex: -1 };
      }
      return { hit: distToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= 8, handleIndex: -1 };
    }
    case 'ray': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const ex = p0.x + (dx / len) * mapper.paneWidth * 2;
      const ey = p0.y + (dy / len) * mapper.paneWidth * 2;
      return { hit: distToSegment(px, py, p0.x, p0.y, ex, ey) <= 8, handleIndex: -1 };
    }
    case 'extended': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const sx = p0.x - (dx / len) * mapper.paneWidth * 2;
      const sy = p0.y - (dy / len) * mapper.paneWidth * 2;
      const ex = p0.x + (dx / len) * mapper.paneWidth * 2;
      const ey = p0.y + (dy / len) * mapper.paneWidth * 2;
      return { hit: distToSegment(px, py, sx, sy, ex, ey) <= 8, handleIndex: -1 };
    }
    case 'rect':
    case 'rotated_rect':
    case 'fib_retracement':
    case 'fib_extension':
    case 'fib_time_zone':
    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed':
    case 'price_range':
    case 'date_range':
    case 'price_date_range':
    case 'fixed_vp':
    case 'anchored_vp':
    case 'bars_pattern':
    case 'regression_trend':
    case 'forecast':
    case 'projection': {
      const xs = pts.map((pt) => pt.x);
      const ys = pts.map((pt) => pt.y);
      const minX = Math.min(...xs) - 8;
      const maxX = Math.max(...xs) + 8;
      const minY = Math.min(...ys) - 8;
      const maxY = Math.max(...ys) + 8;
      return { hit: px >= minX && px <= maxX && py >= minY && py <= maxY, handleIndex: -1 };
    }
    case 'long_position':
    case 'short_position': {
      const p2 = pts[2] || p1;
      const minX = Math.min(p0.x, p1.x) - 6;
      const maxX = Math.max(p0.x, p1.x, minX + 100) + 6;
      const minY = Math.min(p0.y, p1.y, p2.y) - 6;
      const maxY = Math.max(p0.y, p1.y, p2.y) + 6;
      return { hit: px >= minX && px <= maxX && py >= minY && py <= maxY, handleIndex: -1 };
    }
    case 'ellipse':
    case 'circle':
    case 'fib_circles':
    case 'speed_arcs': {
      const r = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      if (d.type === 'circle' || d.type === 'fib_circles') {
        return { hit: Math.abs(Math.hypot(px - p0.x, py - p0.y) - r) <= 12 || Math.hypot(px - p0.x, py - p0.y) <= r, handleIndex: -1 };
      }
      const cx = (p0.x + p1.x) / 2;
      const cy = (p0.y + p1.y) / 2;
      const rx = Math.max(8, Math.abs(p1.x - p0.x) / 2);
      const ry = Math.max(8, Math.abs(p1.y - p0.y) / 2);
      const norm = ((px - cx) ** 2) / (rx ** 2) + ((py - cy) ** 2) / (ry ** 2);
      return { hit: norm <= 1.25, handleIndex: -1 };
    }
    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'pin':
    case 'callout':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note':
    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag':
    case 'emoji':
    case 'table':
      return { hit: Math.abs(px - p0.x) <= 80 && Math.abs(py - p0.y) <= 26, handleIndex: -1 };
    default: {
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= 9) {
          return { hit: true, handleIndex: -1 };
        }
      }
      return { hit: Math.hypot(px - p0.x, py - p0.y) <= 12, handleIndex: -1 };
    }
  }
}

export function renderDrawing(
  ctx: CanvasRenderingContext2D,
  d: DrawingObject,
  mapper: CoordMapper,
  selected: boolean
) {
  if (d.visible === false || d.points.length === 0) return;
  const pts = d.points.map((p) => ({
    x: mapper.timeToX(p.time),
    y: mapper.priceToY(p.price),
    raw: p,
  }));

  ctx.save();
  ctx.strokeStyle = d.style.color;
  ctx.fillStyle = d.style.color;
  ctx.lineWidth = d.style.lineWidth || 1.5;
  setDash(ctx, d.style.lineStyle);

  const p0 = pts[0];
  const p1 = pts[1] || p0;
  const p2 = pts[2] || p1;

  switch (d.type) {
    case 'trendline':
    case 'arrow':
    case 'info_line':
    case 'trend_angle': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      const sx = d.extendLeft ? p0.x - (dx / len) * scale : p0.x;
      const sy = d.extendLeft ? p0.y - (dy / len) * scale : p0.y;
      const ex = d.extendRight ? p1.x + (dx / len) * scale : p1.x;
      const ey = d.extendRight ? p1.y + (dy / len) * scale : p1.y;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      if (d.type === 'arrow') {
        drawArrowHead(ctx, p0.x, p0.y, p1.x, p1.y, 10);
      }
      if (d.type === 'info_line' || d.type === 'trend_angle') {
        const dp = p1.raw.price - p0.raw.price;
        const pct = p0.raw.price !== 0 ? (dp / p0.raw.price) * 100 : 0;
        const angle = (-Math.atan2(dy, dx) * 180) / Math.PI;
        const label =
          d.type === 'trend_angle'
            ? `${angle.toFixed(1)}°`
            : `${dp >= 0 ? '+' : ''}${formatPrice(dp, mapper.precision)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${angle.toFixed(1)}°`;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const mx = (p0.x + p1.x) / 2;
        const my = (p0.y + p1.y) / 2 - 8;
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = mapper.isDark ? 'rgba(19, 23, 34, 0.9)' : 'rgba(255,255,255,0.92)';
        ctx.fillRect(mx - tw / 2, my - 11, tw, 16);
        ctx.fillStyle = d.style.color;
        ctx.fillText(label, mx - tw / 2 + 5, my);
      }
      if (d.type === 'trend_angle') {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x + 48, p0.y);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'ray': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p0.x + (dx / len) * scale, p0.y + (dy / len) * scale);
      ctx.stroke();
      break;
    }

    case 'extended': {
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.max(mapper.paneWidth, mapper.paneHeight) * 2;
      ctx.beginPath();
      ctx.moveTo(p0.x - (dx / len) * scale, p0.y - (dy / len) * scale);
      ctx.lineTo(p0.x + (dx / len) * scale, p0.y + (dy / len) * scale);
      ctx.stroke();
      break;
    }

    case 'hline': {
      ctx.beginPath();
      ctx.moveTo(0, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.stroke();
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = d.style.color;
      ctx.fillText(`${d.text ? `${d.text} ` : ''}${formatPrice(p0.raw.price, mapper.precision)}`, 8, p0.y - 4);
      break;
    }

    case 'hray': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.stroke();
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText(formatPrice(p0.raw.price, mapper.precision), p0.x + 6, p0.y - 4);
      break;
    }

    case 'vline': {
      ctx.beginPath();
      ctx.moveTo(p0.x, 0);
      ctx.lineTo(p0.x, mapper.paneHeight);
      ctx.stroke();
      break;
    }

    case 'cross_line': {
      ctx.beginPath();
      ctx.moveTo(0, p0.y);
      ctx.lineTo(mapper.paneWidth, p0.y);
      ctx.moveTo(p0.x, 0);
      ctx.lineTo(p0.x, mapper.paneHeight);
      ctx.stroke();
      break;
    }

    case 'channel':
    case 'flat_top_bottom':
    case 'disjoint_channel': {
      const dy = p2.y - p1.y;
      const dx = d.type === 'disjoint_channel' ? 0 : p2.x - p1.x;
      const top1Y = d.type === 'flat_top_bottom' ? p0.y : p1.y;
      const bot0Y = d.type === 'flat_top_bottom' ? p2.y : p0.y + dy;
      const bot1Y = d.type === 'flat_top_bottom' ? p2.y : p1.y + dy;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, top1Y);
      ctx.moveTo(p0.x + dx, bot0Y);
      ctx.lineTo(p1.x + dx, bot1Y);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(p0.x + dx / 2, (p0.y + bot0Y) / 2);
      ctx.lineTo(p1.x + dx / 2, (top1Y + bot1Y) / 2);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, top1Y);
      ctx.lineTo(p1.x + dx, bot1Y);
      ctx.lineTo(p0.x + dx, bot0Y);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'regression_trend': {
      const bars = mapper.bars || [];
      const tMin = Math.min(p0.raw.time, p1.raw.time);
      const tMax = Math.max(p0.raw.time, p1.raw.time);
      const subset = bars.filter((b) => b.time >= tMin && b.time <= tMax);
      if (subset.length >= 2) {
        const n = subset.length;
        let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
        for (let i = 0; i < n; i++) {
          sumX += i;
          sumY += subset[i].close;
          sumXY += i * subset[i].close;
          sumXX += i * i;
        }
        const denom = n * sumXX - sumX * sumX || 1;
        const slope = (n * sumXY - sumX * sumY) / denom;
        const intercept = (sumY - slope * sumX) / n;
        let sqErr = 0;
        for (let i = 0; i < n; i++) {
          const err = subset[i].close - (intercept + slope * i);
          sqErr += err * err;
        }
        const sd = Math.sqrt(sqErr / n) * 2;
        const xStart = mapper.timeToX(subset[0].time);
        const xEnd = mapper.timeToX(subset[n - 1].time);
        const yStart = mapper.priceToY(intercept);
        const yEnd = mapper.priceToY(intercept + slope * (n - 1));
        const yU0 = mapper.priceToY(intercept + sd);
        const yU1 = mapper.priceToY(intercept + slope * (n - 1) + sd);
        const yL0 = mapper.priceToY(intercept - sd);
        const yL1 = mapper.priceToY(intercept + slope * (n - 1) - sd);

        ctx.fillStyle = d.style.color;
        ctx.globalAlpha = 0.1;
        ctx.beginPath();
        ctx.moveTo(xStart, yU0);
        ctx.lineTo(xEnd, yU1);
        ctx.lineTo(xEnd, yL1);
        ctx.lineTo(xStart, yL0);
        ctx.closePath();
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(xStart, yU0);
        ctx.lineTo(xEnd, yU1);
        ctx.moveTo(xStart, yL0);
        ctx.lineTo(xEnd, yL1);
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(xStart, yStart);
        ctx.lineTo(xEnd, yEnd);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'pitchfork':
    case 'schiff_pitchfork':
    case 'mod_schiff_pitchfork':
    case 'inside_pitchfork': {
      let originX = p0.x;
      let originY = p0.y;
      if (d.type === 'schiff_pitchfork') {
        originY = (p0.y + p1.y) / 2;
      } else if (d.type === 'mod_schiff_pitchfork') {
        originX = (p0.x + p1.x) / 2;
        originY = (p0.y + p1.y) / 2;
      }
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const dx = midX - originX;
      const dy = midY - originY;
      const len = Math.hypot(dx, dy) || 1;
      const ext = mapper.paneWidth * 1.5;
      const ux = (dx / len) * ext;
      const uy = (dy / len) * ext;

      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(originX + ux, originY + uy);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      if (d.type === 'inside_pitchfork') {
        const i1x = (p0.x + p1.x) / 2;
        const i1y = (p0.y + p1.y) / 2;
        const i2x = (p0.x + p2.x) / 2;
        const i2y = (p0.y + p2.y) / 2;
        ctx.moveTo(i1x, i1y);
        ctx.lineTo(i1x + ux, i1y + uy);
        ctx.moveTo(i2x, i2y);
        ctx.lineTo(i2x + ux, i2y + uy);
      } else {
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x + ux, p1.y + uy);
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x + ux, p2.y + uy);
      }
      ctx.stroke();
      break;
    }

    case 'fib_retracement': {
      // Exact PDF formula: Level price = B - (B - A) * ratio
      const leftX = d.extendLeft ? 0 : Math.min(p0.x, p1.x);
      const rightX = d.extendRight ? mapper.paneWidth : Math.max(p0.x, p1.x, leftX + 120);
      const priceA = p0.raw.price;
      const priceB = p1.raw.price;
      const levels = (d.fibLevels && d.fibLevels.length > 0 ? d.fibLevels : DEFAULT_FIB_LEVELS).filter((l) => l.visible);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.restore();

      ctx.font = '500 10px "JetBrains Mono", monospace';
      for (let i = 0; i < levels.length; i++) {
        const lvl = levels[i];
        const lvlPrice = priceB - (priceB - priceA) * lvl.ratio;
        const ly = mapper.priceToY(lvlPrice);

        if (i > 0 && lvl.ratio <= 1) {
          const prevPrice = priceB - (priceB - priceA) * levels[i - 1].ratio;
          const prevY = mapper.priceToY(prevPrice);
          ctx.fillStyle = lvl.color;
          ctx.globalAlpha = 0.06;
          ctx.fillRect(leftX, Math.min(ly, prevY), rightX - leftX, Math.abs(ly - prevY));
        }

        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(leftX, ly);
        ctx.lineTo(rightX, ly);
        ctx.stroke();

        ctx.fillStyle = lvl.color;
        ctx.fillText(
          `${lvl.ratio.toFixed(3)} (${formatPrice(lvlPrice, mapper.precision)})`,
          Math.max(4, Math.min(p0.x, p1.x) + 4),
          ly - 3
        );
      }
      break;
    }

    case 'fib_extension': {
      const move = p1.raw.price - p0.raw.price;
      const leftX = d.extendLeft ? 0 : Math.min(p0.x, p1.x, p2.x);
      const rightX = d.extendRight ? mapper.paneWidth : Math.max(p1.x, p2.x, leftX + 140);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();

      const extRatios = [0, 0.382, 0.618, 1, 1.272, 1.618, 2.618];
      ctx.font = '500 10px "JetBrains Mono", monospace';
      extRatios.forEach((r, idx) => {
        const lvlPrice = p2.raw.price + move * r;
        const ly = mapper.priceToY(lvlPrice);
        const col = DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(leftX, ly);
        ctx.lineTo(rightX, ly);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(`${r.toFixed(3)} (${formatPrice(lvlPrice, mapper.precision)})`, leftX + 4, ly - 3);
      });
      break;
    }

    case 'fib_channel': {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      [0, 0.382, 0.5, 0.618, 1, 1.618].forEach((r, idx) => {
        ctx.strokeStyle = DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.beginPath();
        ctx.moveTo(p0.x + dx * r, p0.y + dy * r);
        ctx.lineTo(p1.x + dx * r, p1.y + dy * r);
        ctx.stroke();
      });
      break;
    }

    case 'fib_time_zone':
    case 'trend_fib_time': {
      const baseDt = Math.max(1000, Math.abs(p1.raw.time - p0.raw.time));
      const seq = [0, 1, 2, 3, 5, 8, 13, 21, 34];
      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      seq.forEach((f) => {
        const x = mapper.timeToX(p0.raw.time + f * baseDt);
        if (x < 0 || x > mapper.paneWidth) return;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, mapper.paneHeight);
        ctx.stroke();
        ctx.fillText(String(f), x + 3, 14);
      });
      break;
    }

    case 'speed_fan': {
      const ratios = [0.25, 0.382, 0.5, 0.618, 0.75, 1];
      const dx = p1.x - p0.x || 80;
      const dy = p1.y - p0.y || -60;
      const scale = Math.max(2.5, mapper.paneWidth / Math.max(60, Math.abs(dx)));

      // Bounding box dashed outline
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.globalAlpha = 0.35;
      ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(dx), Math.abs(dy));
      ctx.restore();

      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ratios.forEach((r, idx) => {
        const col = DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        // Price-axis fan ray through (p1.x, p0.y + dy * r)
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x + dx * scale, p0.y + dy * r * scale);
        ctx.stroke();
        ctx.fillText(`${r}`, p1.x + (dx >= 0 ? 4 : -26), p0.y + dy * r + 3);
        // Time-axis fan ray through (p0.x + dx * r, p1.y)
        if (r < 1) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p0.x + dx * r * scale, p0.y + dy * scale);
          ctx.stroke();
        }
      });
      break;
    }

    case 'gann_fan':
    case 'pitchfan': {
      const ratios = d.type === 'gann_fan' ? [0.125, 0.25, 0.333, 0.5, 1, 2, 3, 4, 8] : [0.25, 0.382, 0.5, 0.618, 0.75, 1];
      const dx = p1.x - p0.x || 80;
      const dy = p1.y - p0.y;
      const scale = 3.5;
      ratios.forEach((r, idx) => {
        ctx.strokeStyle = DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x + dx * scale, p0.y + dy * r * scale);
        ctx.stroke();
      });
      break;
    }

    case 'speed_arcs':
    case 'fib_circles': {
      const radius = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const ratios = [0.382, 0.5, 0.618, 1, 1.618];
      ratios.forEach((r, idx) => {
        ctx.strokeStyle = DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.beginPath();
        if (d.type === 'speed_arcs') {
          ctx.arc(p0.x, p0.y, radius * r, -Math.PI * 0.5, Math.PI * 0.5);
        } else {
          ctx.arc(p0.x, p0.y, radius * r, 0, Math.PI * 2);
        }
        ctx.stroke();
      });
      break;
    }

    case 'fib_spiral': {
      const baseR = Math.max(8, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.15);
      const phi = 1.6180339;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 6; a += 0.12) {
        const r = baseR * Math.pow(phi, a / (Math.PI / 2));
        const sx = p0.x + Math.cos(a) * r;
        const sy = p0.y + Math.sin(a) * r;
        if (a === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      break;
    }

    case 'fib_wedge': {
      const len = Math.max(40, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const a2 = Math.atan2(p2.y - p0.y, p2.x - p0.x);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      [0.382, 0.5, 0.618, 1].forEach((r) => {
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, len * r, Math.min(a1, a2), Math.max(a1, a2));
        ctx.stroke();
      });
      break;
    }

    case 'gann_box':
    case 'gann_square':
    case 'gann_square_fixed': {
      const x = Math.min(p0.x, p1.x);
      const y = Math.min(p0.y, p1.y);
      const w = Math.max(20, Math.abs(p1.x - p0.x));
      const h = d.type === 'gann_square_fixed' ? w : Math.max(20, Math.abs(p1.y - p0.y));
      ctx.strokeRect(x, y, w, h);
      const gridRatios = d.type === 'gann_box' ? [0.25, 0.382, 0.5, 0.618, 0.75] : [0.25, 0.5, 0.75];
      gridRatios.forEach((r, idx) => {
        ctx.save();
        ctx.strokeStyle = idx === 2 ? d.style.color : DEFAULT_FIB_LEVELS[idx % DEFAULT_FIB_LEVELS.length].color;
        ctx.globalAlpha = idx === 2 ? 0.75 : 0.45;
        ctx.beginPath();
        ctx.moveTo(x + w * r, y);
        ctx.lineTo(x + w * r, y + h);
        ctx.moveTo(x, y + h * r);
        ctx.lineTo(x + w, y + h * r);
        ctx.stroke();
        ctx.restore();
      });
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y);
      if (d.type !== 'gann_box') {
        ctx.moveTo(x, y + h / 2);
        ctx.lineTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h / 2);
        ctx.lineTo(x + w / 2, y + h);
        ctx.lineTo(x, y + h / 2);
      }
      ctx.stroke();
      break;
    }

    case 'xabcd':
    case 'cypher':
    case 'abcd':
    case 'triangle_pattern':
    case 'three_drives':
    case 'head_shoulders':
    case 'elliott_impulse':
    case 'elliott_correction':
    case 'elliott_triangle':
    case 'elliott_double':
    case 'elliott_triple': {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      if (pts.length >= 3 && (d.type === 'xabcd' || d.type === 'cypher')) {
        ctx.fillStyle = d.style.color;
        ctx.globalAlpha = 0.1;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.closePath();
        ctx.fill();
        if (pts.length >= 5) {
          ctx.beginPath();
          ctx.moveTo(pts[2].x, pts[2].y);
          ctx.lineTo(pts[3].x, pts[3].y);
          ctx.lineTo(pts[4].x, pts[4].y);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Dashed harmonic legs + Fibonacci ratios
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        if (pts.length >= 4) {
          ctx.moveTo(pts[1].x, pts[1].y);
          ctx.lineTo(pts[3].x, pts[3].y);
        }
        if (pts.length >= 5) {
          ctx.moveTo(pts[2].x, pts[2].y);
          ctx.lineTo(pts[4].x, pts[4].y);
        }
        ctx.stroke();
        ctx.restore();

        ctx.font = '600 9px "JetBrains Mono", monospace';
        const xa = Math.abs(pts[1].raw.price - pts[0].raw.price);
        const ab = Math.abs(pts[2].raw.price - pts[1].raw.price);
        if (xa > 0) {
          ctx.fillText((ab / xa).toFixed(3), (pts[0].x + pts[2].x) / 2, (pts[0].y + pts[2].y) / 2 - 4);
        }
        if (pts.length >= 4 && ab > 0) {
          const bc = Math.abs(pts[3].raw.price - pts[2].raw.price);
          ctx.fillText((bc / ab).toFixed(3), (pts[1].x + pts[3].x) / 2, (pts[1].y + pts[3].y) / 2 - 4);
        }
        if (pts.length >= 5 && xa > 0) {
          const ad = Math.abs(pts[4].raw.price - pts[1].raw.price);
          ctx.fillText((ad / xa).toFixed(3), (pts[2].x + pts[4].x) / 2, (pts[2].y + pts[4].y) / 2 - 4);
        }
      }

      if (d.type === 'head_shoulders' && pts.length >= 4) {
        // Draw extended neckline through N1 (pts[1]) and N2 (pts[3])
        const n1 = pts[1];
        const n2 = pts[3];
        const dx = n2.x - n1.x || 1;
        const dy = n2.y - n1.y;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#F59E0B';
        ctx.beginPath();
        ctx.moveTo(n1.x - dx * 0.4, n1.y - dy * 0.4);
        ctx.lineTo(n2.x + dx * 0.8, n2.y + dy * 0.8);
        ctx.stroke();
        ctx.restore();
      }

      const labels =
        d.type === 'elliott_impulse'
          ? ['0', '1', '2', '3', '4', '5']
          : d.type === 'elliott_correction'
          ? ['0', 'A', 'B', 'C']
          : d.type === 'elliott_double'
          ? ['0', 'W', 'X', 'Y', 'X2', 'Z']
          : d.type === 'head_shoulders'
          ? ['LS', 'N1', 'H', 'N2', 'RS', 'Break']
          : d.type === 'abcd'
          ? ['A', 'B', 'C', 'D']
          : ['X', 'A', 'B', 'C', 'D', 'E'];

      ctx.font = '600 10px "JetBrains Mono", monospace';
      pts.forEach((pt, idx) => {
        ctx.fillStyle = d.style.color;
        ctx.fillText(labels[idx] || String(idx), pt.x + 4, pt.y - 5);
      });
      break;
    }

    case 'cyclic_lines':
    case 'time_cycles': {
      const stepPx = Math.max(12, Math.abs(p1.x - p0.x));
      const startX = Math.min(p0.x, p1.x);
      for (let x = startX; x <= mapper.paneWidth; x += stepPx) {
        if (d.type === 'cyclic_lines') {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, mapper.paneHeight);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(x + stepPx / 2, p0.y, stepPx / 2, Math.PI, 0);
          ctx.stroke();
        }
      }
      break;
    }

    case 'sine_line': {
      const amp = Math.abs(p1.y - p0.y) || 24;
      const period = Math.max(20, Math.abs(p1.x - p0.x) * 2);
      ctx.beginPath();
      for (let x = p0.x; x <= mapper.paneWidth; x += 4) {
        const y = p0.y + Math.sin(((x - p0.x) / period) * Math.PI * 2) * amp;
        if (x === p0.x) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }

    case 'long_position':
    case 'short_position': {
      const isLong = d.type === 'long_position';
      const entry = p0;
      const tp = pts[1] || {
        x: p0.x + 120,
        y: p0.y + (isLong ? -60 : 60),
        raw: { time: p0.raw.time, price: p0.raw.price * (isLong ? 1.02 : 0.98) },
      };
      const sl = pts[2] || {
        x: tp.x,
        y: p0.y + (isLong ? 30 : -30),
        raw: { time: p0.raw.time, price: p0.raw.price * (isLong ? 0.99 : 1.01) },
      };
      const leftX = Math.min(entry.x, tp.x);
      const width = Math.max(120, Math.abs(tp.x - entry.x));

      ctx.fillStyle = 'rgba(8, 153, 129, 0.18)';
      ctx.fillRect(leftX, Math.min(entry.y, tp.y), width, Math.abs(tp.y - entry.y));
      ctx.strokeStyle = '#089981';
      ctx.lineWidth = 1;
      ctx.strokeRect(leftX, Math.min(entry.y, tp.y), width, Math.abs(tp.y - entry.y));

      ctx.fillStyle = 'rgba(242, 54, 69, 0.18)';
      ctx.fillRect(leftX, Math.min(entry.y, sl.y), width, Math.abs(sl.y - entry.y));
      ctx.strokeStyle = '#F23645';
      ctx.strokeRect(leftX, Math.min(entry.y, sl.y), width, Math.abs(sl.y - entry.y));

      ctx.strokeStyle = '#8A94A6';
      ctx.beginPath();
      ctx.moveTo(leftX, entry.y);
      ctx.lineTo(leftX + width, entry.y);
      ctx.stroke();

      // Exact PDF formula: Quantity = (account * risk%) / distance_to_stop
      const rewardDist = Math.abs(tp.raw.price - entry.raw.price);
      const riskDist = Math.abs(entry.raw.price - sl.raw.price);
      const rr = riskDist > 0 ? rewardDist / riskDist : 0;
      const pctTarget = entry.raw.price > 0 ? (rewardDist / entry.raw.price) * 100 : 0;
      const pctStop = entry.raw.price > 0 ? (riskDist / entry.raw.price) * 100 : 0;
      const acct = d.riskAccountSize ?? 1000;
      const riskPct = d.riskPercent ?? 1;
      const riskCash = (acct * riskPct) / 100;
      const qty = riskDist > 0 ? riskCash / riskDist : 0;
      const posValue = qty * entry.raw.price;
      const overBudget = posValue > acct;

      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#089981';
      ctx.fillText(
        `Target ${formatPrice(tp.raw.price, mapper.precision)} (+${pctTarget.toFixed(2)}%)`,
        leftX + 6,
        Math.min(entry.y, tp.y) + 13
      );
      ctx.fillStyle = mapper.isDark ? '#E2E8F0' : '#0F172A';
      const qtyText = qty >= 1 ? qty.toFixed(2) : qty.toFixed(5);
      ctx.fillText(
        `R:R ${rr.toFixed(2)} · Qty ${qtyText} · Val $${posValue.toFixed(2)}`,
        leftX + 6,
        entry.y - 5
      );
      ctx.fillStyle = '#F23645';
      ctx.fillText(
        `Stop ${formatPrice(sl.raw.price, mapper.precision)} (-${pctStop.toFixed(2)}%)${overBudget ? ' · OVER ACCOUNT!' : ''}`,
        leftX + 6,
        Math.max(entry.y, sl.y) - 5
      );
      break;
    }

    case 'forecast':
    case 'projection': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      const dp = p1.raw.price - p0.raw.price;
      const pct = p0.raw.price > 0 ? (dp / p0.raw.price) * 100 : 0;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(
        `${d.type === 'projection' ? 'Proj' : 'Forecast'} ${dp >= 0 ? '+' : ''}${pct.toFixed(2)}%`,
        p1.x + 6,
        p1.y
      );
      break;
    }

    case 'sector': {
      const r = Math.max(15, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      ctx.fillStyle = d.style.color;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.arc(p0.x, p0.y, r, a1 - 0.35, a1 + 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      break;
    }

    case 'bars_pattern': {
      if (d.barsPatternData && d.barsPatternData.length > 0) {
        const anchorPrice = p1.raw.price || p0.raw.price;
        const anchorTime = p1.raw.time || p0.raw.time;
        const baseClose = d.barsPatternData[0].close || 1;
        const flipMul = d.barsPatternFlip ? -1 : 1;
        const mirrorMul = d.barsPatternMirror ? -1 : 1;
        ctx.globalAlpha = 0.72;
        for (const item of d.barsPatternData) {
          const x = mapper.timeToX(anchorTime + item.dt * mirrorMul);
          const mapP = (val: number) => anchorPrice + (val - baseClose) * flipMul;
          const hy = mapper.priceToY(mapP(item.high));
          const ly = mapper.priceToY(mapP(item.low));
          const oy = mapper.priceToY(mapP(item.open));
          const cy = mapper.priceToY(mapP(item.close));
          ctx.strokeStyle = cy <= oy ? '#089981' : '#F23645';
          ctx.beginPath();
          ctx.moveTo(x, hy);
          ctx.lineTo(x, ly);
          ctx.stroke();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fillRect(x - 2.5, Math.min(oy, cy), 5, Math.max(1.5, Math.abs(cy - oy)));
        }
      } else {
        ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        ctx.font = '600 10px "DM Sans", sans-serif';
        ctx.fillText('Bars Pattern', Math.min(p0.x, p1.x) + 6, Math.min(p0.y, p1.y) + 14);
      }
      break;
    }

    case 'ghost_feed': {
      ctx.save();
      ctx.globalAlpha = 0.52;
      for (let s = 1; s < pts.length; s++) {
        const a = pts[s - 1];
        const b = pts[s];
        const steps = Math.max(4, Math.min(18, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 14)));
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const cx = a.x + (b.x - a.x) * ((t0 + t1) / 2);
          const openY = a.y + (b.y - a.y) * t0 + Math.sin(k * 1.9 + s) * 6;
          const closeY = a.y + (b.y - a.y) * t1 + Math.cos(k * 2.3 + s) * 6;
          const highY = Math.min(openY, closeY) - 4 - ((k * 3) % 5);
          const lowY = Math.max(openY, closeY) + 4 + ((k * 2) % 5);
          const bull = closeY <= openY;
          ctx.strokeStyle = bull ? '#089981' : '#F23645';
          ctx.fillStyle = bull ? '#089981' : '#F23645';
          ctx.beginPath();
          ctx.moveTo(cx, highY);
          ctx.lineTo(cx, lowY);
          ctx.stroke();
          ctx.fillRect(cx - 2.5, Math.min(openY, closeY), 5, Math.max(2, Math.abs(closeY - openY)));
        }
      }
      ctx.restore();
      break;
    }

    case 'price_range':
    case 'date_range':
    case 'price_date_range': {
      const x = Math.min(p0.x, p1.x);
      const y = Math.min(p0.y, p1.y);
      const w = Math.abs(p1.x - p0.x);
      const h = Math.abs(p1.y - p0.y);
      ctx.fillStyle = d.style.color;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(x, y, Math.max(4, w), Math.max(4, h));
      ctx.globalAlpha = 1;
      ctx.strokeRect(x, y, Math.max(4, w), Math.max(4, h));
      const dp = p1.raw.price - p0.raw.price;
      const pct = p0.raw.price !== 0 ? (dp / p0.raw.price) * 100 : 0;
      const mins = Math.round(Math.abs(p1.raw.time - p0.raw.time) / 60000);
      const hrs = Math.floor(mins / 60);
      const tLbl = hrs > 24 ? `${Math.floor(hrs / 24)}d ${hrs % 24}h` : hrs > 0 ? `${hrs}h ${mins % 60}m` : `${mins}m`;
      const lbl =
        d.type === 'price_range'
          ? `${dp >= 0 ? '+' : ''}${formatPrice(dp, mapper.precision)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`
          : d.type === 'date_range'
          ? tLbl
          : `${dp >= 0 ? '+' : ''}${formatPrice(dp, mapper.precision)} (${pct.toFixed(2)}%) · ${tLbl}`;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(lbl, x + 6, y + 14);
      break;
    }

    case 'anchored_vwap': {
      const bars = mapper.bars || [];
      const anchored = bars.filter((b) => b.time >= p0.raw.time);
      if (anchored.length > 0) {
        let cumPV = 0;
        let cumV = 0;
        ctx.beginPath();
        anchored.forEach((b, idx) => {
          const tp = (b.high + b.low + b.close) / 3;
          const v = Math.max(0.0001, b.volume);
          cumPV += tp * v;
          cumV += v;
          const val = cumPV / cumV;
          const x = mapper.timeToX(b.time);
          const y = mapper.priceToY(val);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.font = '600 10px "DM Sans", sans-serif';
        ctx.fillText('AVWAP', p0.x + 4, p0.y - 6);
      }
      break;
    }

    case 'fixed_vp':
    case 'anchored_vp': {
      const bars = mapper.bars || [];
      const t0 = Math.min(p0.raw.time, p1.raw.time);
      const t1 = d.type === 'anchored_vp' ? (bars[bars.length - 1]?.time ?? p0.raw.time) : Math.max(p0.raw.time, p1.raw.time);
      const slice = bars.filter((b) => b.time >= t0 && b.time <= t1);
      const startX = mapper.timeToX(t0);
      const endX = Math.max(startX + 40, mapper.timeToX(t1));
      if (slice.length > 0) {
        const vp = computeVPVR(slice, 24);
        const maxBarW = Math.min(130, (endX - startX) * 0.85);
        for (const bk of vp.buckets) {
          const yTop = mapper.priceToY(bk.priceHigh);
          const yBot = mapper.priceToY(bk.priceLow);
          const h = Math.max(2, yBot - yTop - 1);
          const midP = (bk.priceHigh + bk.priceLow) / 2;
          const inVA = midP >= vp.valPrice && midP <= vp.vahPrice;
          const wB = vp.maxVol > 0 ? (bk.buyVol / vp.maxVol) * maxBarW : 0;
          const wS = vp.maxVol > 0 ? (bk.sellVol / vp.maxVol) * maxBarW : 0;
          ctx.fillStyle = inVA ? 'rgba(8, 153, 129, 0.45)' : 'rgba(8, 153, 129, 0.18)';
          ctx.fillRect(startX, yTop, wB, h);
          ctx.fillStyle = inVA ? 'rgba(242, 54, 69, 0.45)' : 'rgba(242, 54, 69, 0.18)';
          ctx.fillRect(startX + wB, yTop, wS, h);
        }
        const pocY = mapper.priceToY(vp.pocPrice);
        const vahY = mapper.priceToY(vp.vahPrice);
        const valY = mapper.priceToY(vp.valPrice);

        ctx.save();
        ctx.strokeStyle = 'rgba(41, 98, 255, 0.55)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(startX, vahY);
        ctx.lineTo(endX, vahY);
        ctx.moveTo(startX, valY);
        ctx.lineTo(endX, valY);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(startX, pocY);
        ctx.lineTo(endX, pocY);
        ctx.stroke();
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#F59E0B';
        ctx.fillText(`POC ${formatPrice(vp.pocPrice, mapper.precision)}`, startX + 4, pocY - 4);
        ctx.restore();
      }
      break;
    }

    case 'rect': {
      const x = Math.min(p0.x, p1.x);
      const y = Math.min(p0.y, p1.y);
      const w = Math.abs(p1.x - p0.x);
      const h = Math.abs(p1.y - p0.y);
      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.14;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
      ctx.strokeRect(x, y, w, h);
      break;
    }

    case 'rotated_rect': {
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const h = Math.max(16, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      ctx.save();
      ctx.translate(p0.x, p0.y);
      ctx.rotate(angle);
      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.14;
      ctx.fillRect(0, -h / 2, len, h);
      ctx.globalAlpha = 1;
      ctx.strokeRect(0, -h / 2, len, h);
      ctx.restore();
      break;
    }

    case 'circle': {
      const r = Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, r, 0, Math.PI * 2);
      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      break;
    }

    case 'ellipse': {
      const cx = (p0.x + p1.x) / 2;
      const cy = (p0.y + p1.y) / 2;
      const rx = Math.max(2, Math.abs(p1.x - p0.x) / 2);
      const ry = Math.max(2, Math.abs(p1.y - p0.y) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      break;
    }

    case 'triangle': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.closePath();
      ctx.fillStyle = d.style.fillColor || d.style.color;
      ctx.globalAlpha = d.style.fillOpacity ?? 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      break;
    }

    case 'arc':
    case 'curve':
    case 'double_curve': {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      if (d.type === 'double_curve' && pts.length >= 3) {
        ctx.bezierCurveTo(p1.x, p0.y, p1.x, p2.y, p2.x, p2.y);
      } else {
        const cx = (p0.x + p1.x) / 2;
        const cy = Math.min(p0.y, p1.y) - Math.max(25, Math.abs(p1.x - p0.x) * 0.35);
        ctx.quadraticCurveTo(cx, cy, p1.x, p1.y);
      }
      ctx.stroke();
      break;
    }

    case 'brush':
    case 'highlighter':
    case 'path':
    case 'polyline': {
      if (pts.length > 1) {
        if (d.type === 'highlighter') {
          ctx.lineWidth = Math.max(10, (d.style.lineWidth || 2) * 5);
          ctx.globalAlpha = 0.28;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
        }
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        if (d.type === 'polyline' && pts.length > 2) ctx.closePath();
        ctx.stroke();
        if (d.type === 'path') {
          const prev = pts[pts.length - 2];
          const last = pts[pts.length - 1];
          drawArrowHead(ctx, prev.x, prev.y, last.x, last.y, 9);
        }
      }
      break;
    }

    case 'arrow_marker':
    case 'arrow_up':
    case 'arrow_down':
    case 'flag': {
      ctx.fillStyle = d.type === 'arrow_up' ? '#089981' : d.type === 'arrow_down' ? '#F23645' : d.style.color;
      ctx.beginPath();
      if (d.type === 'arrow_up') {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x - 8, p0.y + 14);
        ctx.lineTo(p0.x + 8, p0.y + 14);
        ctx.closePath();
        ctx.fill();
      } else if (d.type === 'arrow_down') {
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x - 8, p0.y - 14);
        ctx.lineTo(p0.x + 8, p0.y - 14);
        ctx.closePath();
        ctx.fill();
      } else if (d.type === 'flag') {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p0.x, p0.y - 22);
        ctx.lineTo(p0.x + 16, p0.y - 16);
        ctx.lineTo(p0.x, p0.y - 10);
        ctx.fill();
        ctx.stroke();
      } else {
        drawArrowHead(ctx, p0.x - 18, p0.y - 14, p0.x, p0.y, 10);
        ctx.beginPath();
        ctx.moveTo(p0.x - 18, p0.y - 14);
        ctx.lineTo(p0.x, p0.y);
        ctx.stroke();
      }
      if (d.text) {
        ctx.font = '600 10px "DM Sans", sans-serif';
        ctx.fillText(d.text, p0.x + 12, p0.y + 4);
      }
      break;
    }

    case 'emoji': {
      ctx.font = `${Math.max(18, (d.style.fontSize || 16) * 1.4)}px sans-serif`;
      ctx.fillText(d.emoji || d.text || '🎯', p0.x - 10, p0.y + 6);
      break;
    }

    case 'table': {
      const rows = d.tableData || [
        ['Setup', d.text || 'Key Level'],
        ['Price', formatPrice(p0.raw.price, mapper.precision)],
        ['Time', formatFullTimestamp(p0.raw.time)],
      ];
      ctx.font = '500 10px "JetBrains Mono", monospace';
      const cellW = 105;
      const rowH = 20;
      const totalW = cellW * 2;
      const totalH = rows.length * rowH;
      ctx.fillStyle = mapper.isDark ? '#131722' : '#FFFFFF';
      ctx.strokeStyle = d.style.color;
      ctx.fillRect(p0.x, p0.y, totalW, totalH);
      ctx.strokeRect(p0.x, p0.y, totalW, totalH);
      rows.forEach((r, ri) => {
        const ry = p0.y + ri * rowH;
        ctx.beginPath();
        ctx.moveTo(p0.x, ry);
        ctx.lineTo(p0.x + totalW, ry);
        ctx.stroke();
        ctx.fillStyle = mapper.isDark ? '#E2E8F0' : '#0F172A';
        ctx.fillText(String(r[0] || ''), p0.x + 6, ry + 14);
        ctx.fillText(String(r[1] || ''), p0.x + cellW + 6, ry + 14);
      });
      break;
    }

    case 'callout': {
      const label = d.text || 'Callout';
      ctx.font = `500 ${d.style.fontSize || 12}px "DM Sans", sans-serif`;
      const boxW = ctx.measureText(label).width + 18;
      const boxH = 26;
      const bx = pts.length >= 2 ? p1.x : p0.x + 28;
      const by = pts.length >= 2 ? p1.y - boxH / 2 : p0.y - 36;
      ctx.fillStyle = mapper.isDark ? '#191F2D' : '#FFFFFF';
      ctx.strokeStyle = d.style.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(bx + 10, by + boxH / 2);
      ctx.stroke();
      ctx.fillStyle = d.style.color;
      ctx.fillText(label, bx + 9, by + 17);
      break;
    }

    case 'pin': {
      ctx.fillStyle = d.style.color;
      ctx.beginPath();
      ctx.arc(p0.x, p0.y - 14, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y - 8);
      ctx.lineTo(p0.x, p0.y);
      ctx.stroke();
      if (d.text) {
        ctx.font = '600 11px "DM Sans", sans-serif';
        ctx.fillText(d.text, p0.x + 10, p0.y - 10);
      }
      break;
    }

    case 'text':
    case 'anchored_text':
    case 'note':
    case 'anchored_note':
    case 'comment':
    case 'signpost':
    case 'price_label':
    case 'price_note': {
      const label =
        d.type === 'price_label' || d.type === 'price_note'
          ? `${d.text ? `${d.text} ` : ''}${formatPrice(p0.raw.price, mapper.precision)}`
          : d.text || 'Note';
      ctx.font = `500 ${d.style.fontSize || 12}px "DM Sans", sans-serif`;
      const metrics = ctx.measureText(label);
      const padX = 8;
      const boxW = metrics.width + padX * 2;
      const boxH = 24;
      const boxed = d.type !== 'text' && d.type !== 'anchored_text';
      if (d.type === 'signpost') {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y + 18);
        ctx.lineTo(p0.x, p0.y - boxH);
        ctx.stroke();
      }
      if (boxed) {
        ctx.fillStyle = mapper.isDark ? '#191F2D' : '#FFFFFF';
        ctx.strokeStyle = d.style.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(p0.x, p0.y - boxH / 2, boxW, boxH, 4);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = d.style.color;
      ctx.fillText(label, p0.x + (boxed ? padX : 0), p0.y + 4);
      break;
    }
  }

  if (selected && d.type !== 'brush' && d.type !== 'highlighter') {
    ctx.setLineDash([]);
    for (const pt of pts) {
      ctx.fillStyle = mapper.isDark ? '#0B0E14' : '#FFFFFF';
      ctx.strokeStyle = '#2962FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function renderRulerOverlay(
  ctx: CanvasRenderingContext2D,
  start: AnchorPoint,
  end: AnchorPoint,
  startBarIdx: number,
  endBarIdx: number,
  mapper: CoordMapper
) {
  const x1 = mapper.timeToX(start.time);
  const y1 = mapper.priceToY(start.price);
  const x2 = mapper.timeToX(end.time);
  const y2 = mapper.priceToY(end.price);

  const isUp = end.price >= start.price;
  const col = isUp ? '#089981' : '#F23645';

  ctx.save();
  ctx.fillStyle = isUp ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.14)';
  ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  ctx.strokeStyle = col;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  const priceDelta = end.price - start.price;
  const pct = start.price !== 0 ? (priceDelta / start.price) * 100 : 0;
  const barDiff = Math.abs(endBarIdx - startBarIdx);
  // Times are UTC milliseconds
  const secDiff = Math.abs(end.time - start.time) / 1000;
  const mins = Math.floor(secDiff / 60);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  const timeLabel =
    days > 0
      ? `${days}d ${hrs % 24}h`
      : hrs > 0
      ? `${hrs}h ${mins % 60}m`
      : mins > 0
      ? `${mins}m`
      : `${Math.round(secDiff)}s`;

  const line1 = `${priceDelta >= 0 ? '+' : ''}${formatPrice(priceDelta, mapper.precision)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
  const line2 = `${barDiff} bars · ${timeLabel}`;

  ctx.font = '600 11px "JetBrains Mono", monospace';
  const w = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 18;
  const h = 42;
  const bx = Math.min(mapper.paneWidth - w - 8, Math.max(8, (x1 + x2) / 2 - w / 2));
  const by = isUp ? Math.max(8, Math.min(y1, y2) - h - 8) : Math.min(mapper.paneHeight - h - 8, Math.max(y1, y2) + 8);

  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 4);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(line1, bx + 9, by + 16);
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillText(line2, bx + 9, by + 32);
  ctx.restore();
}

export function renderTradingLines(
  ctx: CanvasRenderingContext2D,
  mapper: CoordMapper,
  positions: PaperPosition[],
  orders: PaperOrder[],
  alerts: PriceAlert[],
  currentPrice: number,
  options?: {
    showPositions?: boolean;
    showOrders?: boolean;
    showAlertLines?: boolean;
    onlyActiveAlerts?: boolean;
    alertLineColor?: string;
  }
) {
  ctx.save();
  ctx.font = '600 10px "JetBrains Mono", monospace';

  const drawTagLine = (
    price: number,
    color: string,
    label: string,
    dashed = false
  ) => {
    const y = mapper.priceToY(price);
    if (y < 0 || y > mapper.paneHeight) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(mapper.paneWidth, y);
    ctx.stroke();

    const tw = ctx.measureText(label).width + 14;
    const x = mapper.paneWidth - tw - 12;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y - 9, tw, 18, 3);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, x + 7, y + 3.5);
  };

  if (options?.showPositions !== false) {
    for (const pos of positions) {
      const pnl =
        pos.side === 'long'
          ? (currentPrice - pos.entryPrice) * pos.qty
          : (pos.entryPrice - currentPrice) * pos.qty;
      const sign = pnl >= 0 ? '+' : '-';
      const col = pos.side === 'long' ? '#2962FF' : '#F59E0B';
      drawTagLine(pos.entryPrice, col, `${pos.side.toUpperCase()} ${pos.qty} · ${sign}$${Math.abs(pnl).toFixed(2)}`);
      if (pos.takeProfit) {
        drawTagLine(pos.takeProfit, '#089981', `TP ${formatPrice(pos.takeProfit, mapper.precision)}`, true);
      }
      if (pos.stopLoss) {
        drawTagLine(pos.stopLoss, '#F23645', `SL ${formatPrice(pos.stopLoss, mapper.precision)}`, true);
      }
    }
  }

  if (options?.showOrders !== false) {
    for (const ord of orders) {
      if (ord.status !== 'pending' || !ord.limitPrice) continue;
      drawTagLine(ord.limitPrice, '#8B5CF6', `${ord.type.toUpperCase()} ${ord.side.toUpperCase()} ${ord.qty}`, true);
    }
  }

  if (options?.showAlertLines !== false) {
    const alColor = options?.alertLineColor || '#D97706';
    for (const al of alerts) {
      if (options?.onlyActiveAlerts !== false && !al.active) continue;
      if (al.source === 'indicator' || al.condition.startsWith('rsi_')) continue;
      drawTagLine(al.targetPrice, alColor, `Alert ${formatPrice(al.targetPrice, mapper.precision)}`, true);
    }
  }

  ctx.restore();
}
