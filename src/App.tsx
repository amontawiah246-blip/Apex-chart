import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  MoreHorizontal,
  PenLine,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  Bar,
  ChartSlotConfig,
  ChartType,
  CursorMode,
  CustomScript,
  DrawingObject,
  DrawingToolType,
  IndicatorId,
  IndicatorInstance,
  LayoutMode,
  PaperAccountState,
  PaperOrder,
  PaperPosition,
  PriceAlert,
  ProviderId,
  PublishedIdea,
  ReplayState,
  SymbolInfo,
  SyncOptions,
  Timeframe,
  WorkspaceState,
} from './types/trading';
import {
  createEmptyPaperAccount,
  loadWorkspace,
  loadWorkspaceFromIDB,
  saveWorkspace,
} from './utils/storage';
import { calcRSI, computeIndicator } from './engine/indicators';
import { executePineScript } from './engine/pineRuntime';
import { subscribeBinanceDepth } from './services/binanceApi';
import { playAlertChime } from './utils/audioAlert';
import { formatFullTimestamp, formatPrice, timeframeToMs } from './utils/format';
import { TopToolbar } from './components/layout/TopToolbar';
import { DrawingToolbar } from './components/layout/DrawingToolbar';
import { MobileNavBar, type MobilePrimaryTab } from './components/layout/MobileNavBar';
import { ChartPane } from './components/chart/ChartPane';
import type { SuperChartCanvasHandle, SyncedCrosshairPayload } from './components/chart/SuperChartCanvas';
import { FloatingFavoritesBar } from './components/chart/FloatingFavoritesBar';
import { ReplayController } from './components/chart/ReplayController';
import { RightPanel, type RightTab } from './components/panels/RightPanel';
import { BottomDrawer, type BottomTab } from './components/panels/BottomDrawer';
import { SymbolSearchModal } from './components/modals/SymbolSearchModal';
import { IndicatorsModal } from './components/modals/IndicatorsModal';
import { AlertModal } from './components/modals/AlertModal';
import { ChartSettingsModal } from './components/modals/ChartSettingsModal';
import { SymbolDetailModal } from './components/modals/SymbolDetailModal';
import { AnalysisHubSheet } from './components/modals/AnalysisHubSheet';
import {
  MobileCommunityView,
  MobileExploreView,
  MobileMenuView,
  MobileWatchlistView,
} from './components/views/MobileViews';

interface ToastMessage {
  id: string;
  title: string;
  detail: string;
  tone: 'info' | 'alert' | 'success';
}

const COMPARE_COLORS = ['#A855F7', '#F59E0B', '#06B6D4', '#EC4899'];

function visibleSlotCount(layout: LayoutMode): number {
  switch (layout) {
    case '1x1': return 1;
    case '1x2':
    case '2x1': return 2;
    case '1+2':
    case '3x1': return 3;
    case '2x2': return 4;
    case '2x3': return 6;
    case '4x2': return 8;
  }
}

function interpolateDrawingPrice(d: DrawingObject, timeMs: number): number | null {
  if (!d.points || d.points.length === 0) return null;
  if (d.type === 'hline' || d.type === 'hray' || d.points.length === 1) {
    return d.points[0].price;
  }
  const p0 = d.points[0];
  const p1 = d.points[1];
  const dt = p1.time - p0.time;
  if (Math.abs(dt) < 1) return p0.price;
  return p0.price + ((p1.price - p0.price) * (timeMs - p0.time)) / dt;
}

function stepPaperAccountOnBar(
  account: PaperAccountState,
  provider: ProviderId,
  symbol: string,
  price: number,
  barHigh: number,
  barLow: number,
  precision: number,
  onEvent?: (title: string, detail: string, tone: ToastMessage['tone'], sound: 'fill') => void
): { next: PaperAccountState; changed: boolean } {
  let changed = false;
  const slip = account.slippagePct ?? 0.0002;
  const feeRate = account.feeRate ?? 0.001;
  let balance = account.balance;
  let positions = [...account.positions];
  const history = [...account.history];

  const orders = account.orders.map((ord) => {
    if (ord.status !== 'pending' || ord.provider !== provider || ord.symbol !== symbol) {
      return ord;
    }

    // Check stop_limit trigger first
    if (ord.type === 'stop_limit' && ord.stopPrice) {
      const triggered =
        (ord.side === 'buy' && barHigh >= ord.stopPrice) ||
        (ord.side === 'sell' && barLow <= ord.stopPrice);
      if (!triggered) return ord;
      const lim = ord.limitPrice || ord.stopPrice;
      const limHit =
        (ord.side === 'buy' && barLow <= lim) || (ord.side === 'sell' && barHigh >= lim);
      if (!limHit) {
        changed = true;
        return { ...ord, type: 'limit' as const };
      }
      changed = true;
      const fillP = ord.side === 'buy' ? lim * (1 + slip) : lim * (1 - slip);
      const entryFee = fillP * ord.qty * feeRate;
      balance -= entryFee;
      positions.push({
        id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        provider: ord.provider,
        symbol: ord.symbol,
        displayName: ord.displayName,
        side: ord.side === 'buy' ? 'long' : 'short',
        qty: ord.qty,
        entryPrice: fillP,
        stopLoss: ord.stopLoss,
        takeProfit: ord.takeProfit,
        leverage: ord.leverage,
        openedAt: Date.now(),
        entryFee,
      });
      onEvent?.(
        `Stop-Limit Filled · ${ord.displayName}`,
        `${ord.side.toUpperCase()} ${ord.qty} @ ${formatPrice(fillP, precision)}`,
        'success',
        'fill'
      );
      return { ...ord, status: 'filled' as const, filledAt: Date.now(), filledPrice: fillP };
    }

    if (!ord.limitPrice) return ord;
    const shouldFill =
      (ord.type === 'limit' && ord.side === 'buy' && barLow <= ord.limitPrice) ||
      (ord.type === 'limit' && ord.side === 'sell' && barHigh >= ord.limitPrice) ||
      (ord.type === 'stop' && ord.side === 'buy' && barHigh >= ord.limitPrice) ||
      (ord.type === 'stop' && ord.side === 'sell' && barLow <= ord.limitPrice);

    if (!shouldFill) return ord;
    changed = true;
    const fillP =
      ord.type === 'stop'
        ? ord.side === 'buy'
          ? ord.limitPrice * (1 + slip)
          : ord.limitPrice * (1 - slip)
        : ord.limitPrice;
    const entryFee = fillP * ord.qty * feeRate;
    balance -= entryFee;
    positions.push({
      id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      provider: ord.provider,
      symbol: ord.symbol,
      displayName: ord.displayName,
      side: ord.side === 'buy' ? 'long' : 'short',
      qty: ord.qty,
      entryPrice: fillP,
      stopLoss: ord.stopLoss,
      takeProfit: ord.takeProfit,
      leverage: ord.leverage,
      openedAt: Date.now(),
      entryFee,
    });
    onEvent?.(
      `Order Filled · ${ord.displayName}`,
      `${ord.side.toUpperCase()} ${ord.qty} @ ${formatPrice(fillP, precision)}`,
      'success',
      'fill'
    );
    return { ...ord, status: 'filled' as const, filledAt: Date.now(), filledPrice: fillP };
  });

  // Evaluate Stop-Loss / Take-Profit (Stop evaluated conservatively before TP)
  const remaining: PaperPosition[] = [];
  for (const pos of positions) {
    if (pos.provider !== provider || pos.symbol !== symbol) {
      remaining.push(pos);
      continue;
    }
    let hitReason: 'stop_loss' | 'take_profit' | null = null;
    let exitPrice = price;
    if (pos.side === 'long') {
      if (pos.stopLoss && barLow <= pos.stopLoss) {
        hitReason = 'stop_loss';
        exitPrice = pos.stopLoss * (1 - slip);
      } else if (pos.takeProfit && barHigh >= pos.takeProfit) {
        hitReason = 'take_profit';
        exitPrice = pos.takeProfit;
      }
    } else {
      if (pos.stopLoss && barHigh >= pos.stopLoss) {
        hitReason = 'stop_loss';
        exitPrice = pos.stopLoss * (1 + slip);
      } else if (pos.takeProfit && barLow <= pos.takeProfit) {
        hitReason = 'take_profit';
        exitPrice = pos.takeProfit;
      }
    }

    if (!hitReason) {
      remaining.push(pos);
      continue;
    }
    changed = true;
    const rawPnl =
      (pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.qty;
    const exitFee = exitPrice * pos.qty * feeRate;
    const pnl = rawPnl - exitFee;
    const cost = pos.entryPrice * pos.qty;
    balance += pnl;
    history.unshift({
      id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      provider: pos.provider,
      symbol: pos.symbol,
      displayName: pos.displayName,
      side: pos.side,
      qty: pos.qty,
      entryPrice: pos.entryPrice,
      exitPrice,
      feePaid: (pos.entryFee || 0) + exitFee,
      realizedPnl: pnl,
      realizedPnlPercent: cost > 0 ? (pnl / cost) * 100 * pos.leverage : 0,
      openedAt: pos.openedAt,
      closedAt: Date.now(),
      reason: hitReason,
    });
    onEvent?.(
      `${hitReason === 'take_profit' ? 'Take Profit' : 'Stop Loss'} Hit`,
      `${pos.displayName} closed @ ${formatPrice(exitPrice, precision)} (${
        pnl >= 0 ? '+' : ''
      }$${pnl.toFixed(2)})`,
      pnl >= 0 ? 'success' : 'alert',
      'fill'
    );
  }

  let equityHistory = account.equityHistory || [];
  if (changed) {
    equityHistory = [...equityHistory.slice(-199), { time: Date.now(), equity: balance }];
  }

  return {
    changed,
    next: {
      ...account,
      balance,
      positions: remaining,
      orders,
      history,
      equityHistory,
    },
  };
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspace());
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [cursorMode, setCursorMode] = useState<CursorMode>('cross');
  const [magnetStrength, setMagnetStrength] = useState<'off' | 'weak' | 'strong'>('off');
  const [snapToIndicators, setSnapToIndicators] = useState(false);
  const [stayInDrawingMode, setStayInDrawingMode] = useState(false);
  const [drawingsLocked, setDrawingsLocked] = useState(false);
  const [drawingsHidden, setDrawingsHidden] = useState(false);
  const [showQuickTrade, setShowQuickTrade] = useState(false);

  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [bottomOpen, setBottomOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomTab>('paper');
  const [mobileTab, setMobileTab] = useState<MobilePrimaryTab>('chart');
  const [mobileDrawOpen, setMobileDrawOpen] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [requestedRightTab, setRequestedRightTab] = useState<RightTab | undefined>(undefined);

  const [symbolModal, setSymbolModal] = useState<{
    open: boolean;
    mode: 'switch' | 'compare' | 'watchlist';
  }>({ open: false, mode: 'switch' });
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailModal, setDetailModal] = useState<{
    open: boolean;
    symbolInfo: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision' | 'category'>;
    initialTab: 'overview' | 'technicals' | 'specs';
    livePrice?: number;
  }>({
    open: false,
    symbolInfo: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      precision: 2,
      category: 'crypto',
    },
    initialTab: 'overview',
  });
  const [alertModal, setAlertModal] = useState<{
    open: boolean;
    prefillPrice?: number;
    editingAlert?: PriceAlert | null;
  }>({ open: false });
  const [prefillOrderPrice, setPrefillOrderPrice] = useState<number | null>(null);

  const [latestPrices, setLatestPrices] = useState<Record<string, number>>({});
  const [bestQuotes, setBestQuotes] = useState<Record<string, { bid: number; ask: number }>>({});
  const prevTickValuesRef = useRef<Record<string, number>>({});
  const slotBarsRef = useRef<Record<string, Bar[]>>({});
  const [hoverSnapshot, setHoverSnapshot] = useState<{
    bar: Bar | null;
    vals: Record<string, { label: string; color: string; value: number | null }[]>;
  }>({ bar: null, vals: {} });

  const [syncedCrosshair, setSyncedCrosshair] = useState<SyncedCrosshairPayload | null>(null);
  const [syncedTimeWindow, setSyncedTimeWindow] = useState<{
    sourceSlotId: string;
    barWidth: number;
    rightOffset: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Undo / Redo drawing history per slot
  const [undoStack, setUndoStack] = useState<{ slotId: string; drawings: DrawingObject[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ slotId: string; drawings: DrawingObject[] }[]>([]);

  const [replay, setReplay] = useState<ReplayState>({
    active: false,
    pickingStart: false,
    playing: false,
    speed: 1,
    cutoffTime: null,
    slotId: null,
    useLowerTimeframe: false,
  });

  const canvasHandlesRef = useRef<Record<string, SuperChartCanvasHandle | null>>({});
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef(redoStack);
  redoStackRef.current = redoStack;

  // Hydrate workspace from IndexedDB on mount
  useEffect(() => {
    let active = true;
    loadWorkspaceFromIDB().then((idbState) => {
      if (active && idbState) {
        setWorkspace(idbState);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist workspace to localStorage + IndexedDB
  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (workspace.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [workspace.theme]);

  const pushToast = useCallback(
    (title: string, detail: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5500);
    },
    []
  );

  const visibleSlots = useMemo(
    () => workspace.slots.slice(0, visibleSlotCount(workspace.layout)),
    [workspace.slots, workspace.layout]
  );

  const activeSlot = useMemo(
    () =>
      visibleSlots.find((s) => s.id === workspace.activeSlotId) ||
      visibleSlots[0] ||
      workspace.slots[0],
    [visibleSlots, workspace.activeSlotId, workspace.slots]
  );

  // Stream top-of-book bid/ask for active Binance symbol for realistic market fills
  useEffect(() => {
    if (activeSlot.provider !== 'binance') return;
    const key = `${activeSlot.provider}:${activeSlot.symbol}`;
    const unsub = subscribeBinanceDepth(activeSlot.symbol, (snap) => {
      if (snap.bids[0] && snap.asks[0]) {
        setBestQuotes((prev) => ({
          ...prev,
          [key]: { bid: snap.bids[0].price, ask: snap.asks[0].price },
        }));
      }
    });
    return unsub;
  }, [activeSlot.provider, activeSlot.symbol]);

  const updateSlot = useCallback((slotId: string, patch: Partial<ChartSlotConfig>) => {
    setWorkspace((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => (s.id === slotId ? { ...s, ...patch } : s)),
    }));
  }, []);

  const commitDrawingsWithUndo = useCallback(
    (slotId: string, nextDrawings: DrawingObject[]) => {
      const target = workspaceRef.current.slots.find((s) => s.id === slotId);
      if (!target) return;
      setUndoStack((u) => [...u.slice(-39), { slotId, drawings: target.drawings }]);
      setRedoStack([]);
      setWorkspace((prev) => {
        const cur = prev.slots.find((s) => s.id === slotId);
        if (!cur) return prev;
        const symKey = `${cur.provider}:${cur.symbol}`;
        return {
          ...prev,
          slots: prev.slots.map((s) => {
            if (s.id === slotId) return { ...s, drawings: nextDrawings };
            if (prev.sync.drawings && `${s.provider}:${s.symbol}` === symKey) {
              return { ...s, drawings: nextDrawings };
            }
            return s;
          }),
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    const u = undoStackRef.current;
    if (u.length === 0) return;
    const last = u[u.length - 1];
    const curSlot = workspaceRef.current.slots.find((s) => s.id === last.slotId);
    if (curSlot) {
      setRedoStack((r) => [...r, { slotId: last.slotId, drawings: curSlot.drawings }]);
    }
    setUndoStack((prev) => prev.slice(0, -1));
    setWorkspace((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.id === last.slotId ? { ...s, drawings: last.drawings } : s
      ),
    }));
  }, []);

  const handleRedo = useCallback(() => {
    const r = redoStackRef.current;
    if (r.length === 0) return;
    const next = r[r.length - 1];
    const curSlot = workspaceRef.current.slots.find((s) => s.id === next.slotId);
    if (curSlot) {
      setUndoStack((u) => [...u, { slotId: next.slotId, drawings: curSlot.drawings }]);
    }
    setRedoStack((prev) => prev.slice(0, -1));
    setWorkspace((prev) => ({
      ...prev,
      slots: prev.slots.map((s) =>
        s.id === next.slotId ? { ...s, drawings: next.drawings } : s
      ),
    }));
  }, []);

  // Global keyboard shortcuts (Cmd/Ctrl+K, Ctrl+Z/Y, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSymbolModal({ open: true, mode: 'switch' });
      } else if ((e.metaKey || e.ctrlKey) && !inInput && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && !inInput && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        setSymbolModal((s) => ({ ...s, open: false }));
        setIndicatorsOpen(false);
        setAlertModal({ open: false });
        setSettingsOpen(false);
        setHubOpen(false);
        setMobileDrawOpen(false);
        setDetailModal((d) => ({ ...d, open: false }));
        setActiveTool('cursor');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // Replay playback timer (uses UTC ms + optional lower-TF sub-bar steps)
  useEffect(() => {
    if (!replay.active || !replay.playing || replay.pickingStart || replay.cutoffTime === null) {
      return;
    }
    const targetSlot = workspace.slots.find((s) => s.id === replay.slotId) || activeSlot;
    const baseMs = timeframeToMs(targetSlot.timeframe);
    const stepMs = replay.useLowerTimeframe ? Math.max(60_000, Math.round(baseMs / 4)) : baseMs;
    const intervalMs = Math.max(100, Math.round(1000 / replay.speed));

    const timer = window.setInterval(() => {
      setReplay((prev) => {
        if (!prev.active || !prev.playing || prev.cutoffTime === null) return prev;
        return { ...prev, cutoffTime: prev.cutoffTime + stepMs };
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    replay.active,
    replay.playing,
    replay.pickingStart,
    replay.speed,
    replay.slotId,
    replay.cutoffTime,
    replay.useLowerTimeframe,
    workspace.slots,
    activeSlot,
  ]);

  // Isolated Replay Paper Trading step evaluation whenever cutoffTime advances
  useEffect(() => {
    if (!replay.active || replay.pickingStart || replay.cutoffTime === null) return;
    const targetSlot = workspace.slots.find((s) => s.id === replay.slotId) || activeSlot;
    const bars = slotBarsRef.current[targetSlot.id] || [];
    const revealed = bars.filter((b) => b.time <= replay.cutoffTime!);
    const lastBar = revealed[revealed.length - 1];
    if (!lastBar) return;

    const key = `${targetSlot.provider}:${targetSlot.symbol}`;
    setLatestPrices((prev) => (prev[key] === lastBar.close ? prev : { ...prev, [key]: lastBar.close }));

    const pendingEvents: {
      title: string;
      detail: string;
      tone: ToastMessage['tone'];
      sound: 'alert' | 'fill';
    }[] = [];

    const { next, changed } = stepPaperAccountOnBar(
      workspaceRef.current.replayPaperAccount,
      targetSlot.provider,
      targetSlot.symbol,
      lastBar.close,
      lastBar.high,
      lastBar.low,
      targetSlot.precision,
      (title, detail, tone, sound) => {
        pendingEvents.push({ title, detail, tone, sound });
      }
    );

    if (changed) {
      workspaceRef.current = { ...workspaceRef.current, replayPaperAccount: next };
      setWorkspace((prev) => ({ ...prev, replayPaperAccount: next }));
    }

    for (const ev of pendingEvents) {
      playAlertChime(ev.sound);
      pushToast(ev.title, ev.detail, ev.tone);
    }
  }, [replay.active, replay.pickingStart, replay.cutoffTime, replay.slotId, activeSlot, workspace.slots, pushToast]);

  const handleSelectSymbol = useCallback(
    (sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'>) => {
      setWorkspace((prev) => {
        const updateOne = (s: ChartSlotConfig): ChartSlotConfig => ({
          ...s,
          provider: sym.provider,
          symbol: sym.symbol,
          displayName: sym.displayName,
          precision: sym.precision,
        });
        return {
          ...prev,
          slots: prev.slots.map((s) => {
            if (prev.sync.symbol) return updateOne(s);
            return s.id === activeSlot.id ? updateOne(s) : s;
          }),
        };
      });
    },
    [activeSlot.id]
  );

  const handleChangeTimeframe = useCallback(
    (tf: Timeframe) => {
      setWorkspace((prev) => ({
        ...prev,
        slots: prev.slots.map((s) => {
          if (prev.sync.interval) return { ...s, timeframe: tf };
          return s.id === activeSlot.id ? { ...s, timeframe: tf } : s;
        }),
      }));
    },
    [activeSlot.id]
  );

  const handleLiveBarTick = useCallback(
    (slotId: string, bar: Bar, history: Bar[]) => {
      const curWorkspace = workspaceRef.current;
      const slot = curWorkspace.slots.find((s) => s.id === slotId);
      if (!slot) return;
      // Strict Replay Isolation: never allow live WebSocket ticks to mutate state for the slot currently in Bar Replay
      if (replay.active && (replay.slotId === slotId || (!replay.slotId && slotId === activeSlot.id))) {
        return;
      }

      const key = `${slot.provider}:${slot.symbol}`;
      const price = bar.close;
      const prevPrice = prevTickValuesRef.current[key] ?? price;
      prevTickValuesRef.current[key] = price;
      setLatestPrices((prev) => (prev[key] === price ? prev : { ...prev, [key]: price }));

      let changed = false;
      let nextAlerts = curWorkspace.alerts;
      const addedAlertLogs = [...curWorkspace.alertHistory];
      let nextPaper = curWorkspace.paperAccount;
      const now = Date.now();

      const pendingToasts: { title: string; detail: string; tone: ToastMessage['tone'] }[] = [];
      const pendingSounds: ('alert' | 'fill')[] = [];
      const pendingNotifications: string[] = [];
      const pendingWebhooks: { url: string; body: string }[] = [];

      // 1. Evaluate Active Alerts (Price, Indicator, Drawing, Strategy, Channels, Expiry)
      const matchingAlerts = curWorkspace.alerts.filter(
        (a) => a.active && a.provider === slot.provider && a.symbol === slot.symbol
      );
      if (matchingAlerts.length > 0) {
        let rsiNow: number | null = null;
        if (matchingAlerts.some((a) => a.condition.startsWith('rsi_')) && history.length >= 16) {
          const rSeries = calcRSI(history.map((b) => b.close), 14);
          rsiNow = rSeries[rSeries.length - 1];
        }

        nextAlerts = curWorkspace.alerts.map((al) => {
          if (!al.active || al.provider !== slot.provider || al.symbol !== slot.symbol) return al;
          if (al.expiresAt && now > al.expiresAt) {
            changed = true;
            return { ...al, active: false };
          }
          if (al.frequency === 'every_bar' && al.lastTriggeredBarTime === bar.time) return al;
          if (al.frequency === 'every_bar_close' && !bar.closed) return al;
          if (
            al.frequency === 'every_minute' &&
            al.lastTriggeredAt &&
            now - al.lastTriggeredAt < 60_000
          ) {
            return al;
          }

          let curVal = price;
          let prevVal = prevPrice;
          let targetVal = al.targetPrice;

          if (al.source === 'indicator' && al.sourceId && history.length > 5) {
            const ind = slot.indicators.find((i) => i.id === al.sourceId);
            if (ind) {
              const comp = computeIndicator(ind, history);
              const ser = comp.series[0]?.values;
              if (ser && ser.length >= 2) {
                const vNow = ser[ser.length - 1];
                const vPrev = ser[ser.length - 2];
                if (vNow !== null && vPrev !== null) {
                  curVal = vNow;
                  prevVal = vPrev;
                }
              }
            }
          } else if (al.source === 'drawing' && al.sourceId) {
            const drw = slot.drawings.find((d) => d.id === al.sourceId);
            if (drw) {
              const interp = interpolateDrawingPrice(drw, bar.time);
              if (interp !== null) targetVal = interp;
            }
          }

          const prevAlertVal = al.lastValue ?? prevVal;
          let fired = false;

          if (al.source === 'strategy') {
            const enabledScripts = curWorkspace.customScripts.filter((sc) =>
              sc.enabledOnSlots.includes(slot.id)
            );
            for (const sc of enabledScripts) {
              const res = executePineScript(sc.id, sc.name, sc.code, history);
              const lastMarker = res.markers[res.markers.length - 1];
              if (lastMarker && lastMarker.time === bar.time) fired = true;
            }
          } else if (al.condition === 'crossing') {
            fired =
              (prevAlertVal < targetVal && curVal >= targetVal) ||
              (prevAlertVal > targetVal && curVal <= targetVal);
          } else if (al.condition === 'crossing_up') {
            fired = prevAlertVal < targetVal && curVal >= targetVal;
          } else if (al.condition === 'crossing_down') {
            fired = prevAlertVal > targetVal && curVal <= targetVal;
          } else if (al.condition === 'greater') {
            fired = curVal > targetVal;
          } else if (al.condition === 'less') {
            fired = curVal < targetVal;
          } else if (
            al.condition === 'enter_channel' &&
            al.upperTarget !== undefined &&
            al.lowerTarget !== undefined
          ) {
            const hi = Math.max(al.upperTarget, al.lowerTarget);
            const lo = Math.min(al.upperTarget, al.lowerTarget);
            const wasOut = prevAlertVal > hi || prevAlertVal < lo;
            const isIn = curVal <= hi && curVal >= lo;
            fired = wasOut && isIn;
          } else if (
            al.condition === 'exit_channel' &&
            al.upperTarget !== undefined &&
            al.lowerTarget !== undefined
          ) {
            const hi = Math.max(al.upperTarget, al.lowerTarget);
            const lo = Math.min(al.upperTarget, al.lowerTarget);
            const wasIn = prevAlertVal <= hi && prevAlertVal >= lo;
            const isOut = curVal > hi || curVal < lo;
            fired = wasIn && isOut;
          } else if (al.condition === 'percent_up' && al.basePrice && al.threshold) {
            fired = ((curVal - al.basePrice) / al.basePrice) * 100 >= al.threshold;
          } else if (al.condition === 'percent_down' && al.basePrice && al.threshold) {
            fired = ((al.basePrice - curVal) / al.basePrice) * 100 >= al.threshold;
          } else if (al.condition === 'amount_up' && al.basePrice && al.threshold) {
            fired = curVal - al.basePrice >= al.threshold;
          } else if (al.condition === 'amount_down' && al.basePrice && al.threshold) {
            fired = al.basePrice - curVal >= al.threshold;
          } else if (al.condition === 'rsi_overbought' && rsiNow !== null) {
            fired = rsiNow >= 70;
          } else if (al.condition === 'rsi_oversold' && rsiNow !== null) {
            fired = rsiNow <= 30;
          }

          if (!fired) {
            if (al.lastValue !== curVal) {
              changed = true;
              return { ...al, lastValue: curVal };
            }
            return al;
          }

          changed = true;
          const formattedMsg = (al.note || `${al.displayName} alert triggered @ {{price}}`)
            .replace(/\{\{symbol\}\}/g, al.displayName)
            .replace(/\{\{price\}\}/g, formatPrice(price, slot.precision))
            .replace(/\{\{time\}\}/g, formatFullTimestamp(now, curWorkspace.chartSettings.timezone));

          if (al.sound) pendingSounds.push('alert');
          if (al.popup !== false) {
            pendingToasts.push({
              title: `Alert · ${al.name || al.displayName}`,
              detail: formattedMsg,
              tone: 'alert',
            });
          }
          if (al.notification && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            pendingNotifications.push(formattedMsg);
          }
          if (al.webhookUrl) {
            pendingWebhooks.push({
              url: al.webhookUrl,
              body: JSON.stringify({
                symbol: al.symbol,
                price,
                time: now,
                message: formattedMsg,
              }),
            });
          }

          addedAlertLogs.unshift({
            id: `log_${now}_${Math.random().toString(36).slice(2, 5)}`,
            time: now,
            price,
            message: formattedMsg,
          });

          return {
            ...al,
            active: al.frequency === 'once' ? false : true,
            triggeredAt: now,
            lastTriggeredAt: now,
            lastTriggeredBarTime: bar.time,
            lastValue: curVal,
          };
        });
      }

      // 2. Paper Trading engine on live ticks
      const paperRes = stepPaperAccountOnBar(
        nextPaper,
        slot.provider,
        slot.symbol,
        price,
        bar.high,
        bar.low,
        slot.precision,
        (title, detail, tone, sound) => {
          pendingSounds.push(sound);
          pendingToasts.push({ title, detail, tone });
        }
      );
      if (paperRes.changed) {
        changed = true;
        nextPaper = paperRes.next;
      }

      if (changed) {
        const slicedLogs = addedAlertLogs.slice(0, 100);
        workspaceRef.current = {
          ...curWorkspace,
          alerts: nextAlerts,
          alertHistory: slicedLogs,
          paperAccount: nextPaper,
        };
        setWorkspace((prev) => ({
          ...prev,
          alerts: nextAlerts,
          alertHistory: slicedLogs,
          paperAccount: nextPaper,
        }));
      }

      for (const s of pendingSounds) playAlertChime(s);
      for (const t of pendingToasts) pushToast(t.title, t.detail, t.tone);
      for (const body of pendingNotifications) {
        try {
          new Notification(`ApexChart Alert · ${slot.displayName}`, { body });
        } catch {
          // Ignore browser notification error
        }
      }
      for (const wh of pendingWebhooks) {
        void fetch(wh.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: wh.body,
        }).catch(() => {});
      }
    },
    [replay.active, replay.slotId, activeSlot.id, pushToast]
  );

  const handlePlacePaperOrder = useCallback(
    (orderInput: Omit<PaperOrder, 'id' | 'status' | 'createdAt'>) => {
      const id = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';

      if (orderInput.type === 'market') {
        const key = `${orderInput.provider}:${orderInput.symbol}`;
        const q = bestQuotes[key];
        const basePrice =
          orderInput.side === 'buy'
            ? q?.ask || orderInput.limitPrice || latestPrices[key] || 0
            : q?.bid || orderInput.limitPrice || latestPrices[key] || 0;
        if (basePrice <= 0) return;

        setWorkspace((prev) => {
          const acct = prev[accountKey];
          const slip = acct.slippagePct ?? 0.0002;
          const feeRate = acct.feeRate ?? 0.001;
          const fillPrice =
            orderInput.side === 'buy' ? basePrice * (1 + slip) : basePrice * (1 - slip);
          const entryFee = fillPrice * orderInput.qty * feeRate;
          const pos: PaperPosition = {
            id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            provider: orderInput.provider,
            symbol: orderInput.symbol,
            displayName: orderInput.displayName,
            side: orderInput.side === 'buy' ? 'long' : 'short',
            qty: orderInput.qty,
            entryPrice: fillPrice,
            stopLoss: orderInput.stopLoss,
            takeProfit: orderInput.takeProfit,
            leverage: orderInput.leverage,
            openedAt: Date.now(),
            entryFee,
          };
          const nextBal = acct.balance - entryFee;
          return {
            ...prev,
            [accountKey]: {
              ...acct,
              balance: nextBal,
              positions: [pos, ...acct.positions],
              orders: [
                {
                  ...orderInput,
                  id,
                  status: 'filled',
                  createdAt: Date.now(),
                  filledAt: Date.now(),
                  filledPrice: fillPrice,
                },
                ...acct.orders,
              ],
              equityHistory: [
                ...(acct.equityHistory || []).slice(-199),
                { time: Date.now(), equity: nextBal },
              ],
            },
          };
        });
        playAlertChime('fill');
        pushToast(
          `${replay.active ? 'Replay ' : ''}Position Opened · ${orderInput.displayName}`,
          `${orderInput.side.toUpperCase()} ${orderInput.qty} @ ${formatPrice(basePrice, 2)}`,
          'success'
        );
      } else {
        setWorkspace((prev) => {
          const acct = prev[accountKey];
          return {
            ...prev,
            [accountKey]: {
              ...acct,
              orders: [
                { ...orderInput, id, status: 'pending', createdAt: Date.now() },
                ...acct.orders,
              ],
            },
          };
        });
        pushToast(
          `Order Placed · ${orderInput.displayName}`,
          `${orderInput.type.toUpperCase()} ${orderInput.side.toUpperCase()} @ ${orderInput.limitPrice}`,
          'info'
        );
      }
    },
    [replay.active, bestQuotes, latestPrices, pushToast]
  );

  const handleClosePosition = useCallback(
    (posId: string) => {
      const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';
      const hadPos = workspaceRef.current[accountKey].positions.some((p) => p.id === posId);
      setWorkspace((prev) => {
        const acct = prev[accountKey];
        const pos = acct.positions.find((p) => p.id === posId);
        if (!pos) return prev;
        const key = `${pos.provider}:${pos.symbol}`;
        const mark = latestPrices[key] || pos.entryPrice;
        const slip = acct.slippagePct ?? 0.0002;
        const feeRate = acct.feeRate ?? 0.001;
        const exitPrice = pos.side === 'long' ? mark * (1 - slip) : mark * (1 + slip);
        const exitFee = exitPrice * pos.qty * feeRate;
        const rawPnl =
          (pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.qty;
        const pnl = rawPnl - exitFee;
        const cost = pos.entryPrice * pos.qty;
        const nextBal = acct.balance + pnl;
        return {
          ...prev,
          [accountKey]: {
            ...acct,
            balance: nextBal,
            positions: acct.positions.filter((p) => p.id !== posId),
            history: [
              {
                id: `tr_${Date.now()}`,
                provider: pos.provider,
                symbol: pos.symbol,
                displayName: pos.displayName,
                side: pos.side,
                qty: pos.qty,
                entryPrice: pos.entryPrice,
                exitPrice,
                feePaid: (pos.entryFee || 0) + exitFee,
                realizedPnl: pnl,
                realizedPnlPercent: cost > 0 ? (pnl / cost) * 100 * pos.leverage : 0,
                openedAt: pos.openedAt,
                closedAt: Date.now(),
                reason: 'manual',
              },
              ...acct.history,
            ],
            equityHistory: [
              ...(acct.equityHistory || []).slice(-199),
              { time: Date.now(), equity: nextBal },
            ],
          },
        };
      });
      if (hadPos) playAlertChime('fill');
    },
    [replay.active, latestPrices]
  );

  const handleUpdatePositionSLTP = useCallback(
    (posId: string, stopLoss?: number, takeProfit?: number) => {
      const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';
      setWorkspace((prev) => ({
        ...prev,
        [accountKey]: {
          ...prev[accountKey],
          positions: prev[accountKey].positions.map((p) =>
            p.id === posId ? { ...p, stopLoss, takeProfit } : p
          ),
        },
      }));
    },
    [replay.active]
  );

  const handleTakeSnapshot = () => {
    const handle = canvasHandlesRef.current[activeSlot.id];
    const dataUrl = handle?.capturePng();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${activeSlot.symbol}-${activeSlot.timeframe}.png`;
    a.click();
    pushToast('Snapshot Saved', `Downloaded ${activeSlot.symbol}-${activeSlot.timeframe}.png`, 'info');
  };

  const handleExportWorkspace = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `apexchart-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Workspace Exported', 'Saved layouts, drawings, scripts, and alerts to JSON.', 'info');
  };

  const handleImportWorkspace = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && Array.isArray(parsed.slots)) {
          setWorkspace((prev) => ({ ...prev, ...parsed }));
          pushToast('Workspace Restored', 'Successfully imported saved layout and studies.', 'success');
        }
      } catch {
        pushToast('Import Failed', 'Invalid workspace JSON file.', 'alert');
      }
    };
    reader.readAsText(file);
  };

  const inferCategory = useCallback(
    (provider: ProviderId, symbol: string): SymbolInfo['category'] => {
      const wlMatch = workspaceRef.current.watchlist.find(
        (w) => w.provider === provider && w.symbol === symbol
      );
      if (wlMatch) return wlMatch.category;
      if (provider === 'binance') return 'crypto';
      if (symbol.startsWith('OTC_')) return 'indices';
      if (symbol.includes('XAU') || symbol.includes('XAG')) return 'commodities';
      if (symbol.startsWith('frx')) return 'forex';
      return 'synthetics';
    },
    []
  );

  const openSymbolDetailForSlot = useCallback(
    (
      sym: Pick<SymbolInfo, 'provider' | 'symbol' | 'displayName' | 'precision'> & {
        category?: SymbolInfo['category'];
      },
      initialTab: 'overview' | 'technicals' | 'specs' = 'overview',
      livePriceOverride?: number
    ) => {
      const key = `${sym.provider}:${sym.symbol}`;
      setDetailModal({
        open: true,
        initialTab,
        livePrice: livePriceOverride ?? latestPrices[key],
        symbolInfo: {
          provider: sym.provider,
          symbol: sym.symbol,
          displayName: sym.displayName,
          precision: sym.precision,
          category: sym.category || inferCategory(sym.provider, sym.symbol),
        },
      });
    },
    [inferCategory, latestPrices]
  );

  const handleExportCsv = useCallback(() => {
    const bars = slotBarsRef.current[activeSlot.id] || [];
    if (bars.length === 0) {
      pushToast('No Chart Data', 'Wait for historical candles to finish loading before exporting.', 'alert');
      return;
    }
    const header = 'time_iso,timestamp_ms,open,high,low,close,volume';
    const rows = bars.map(
      (b) => `${new Date(b.time).toISOString()},${b.time},${b.open},${b.high},${b.low},${b.close},${b.volume}`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSlot.symbol}_${activeSlot.timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('CSV Exported', `Downloaded ${bars.length} candles for ${activeSlot.displayName}.`, 'success');
  }, [activeSlot.id, activeSlot.symbol, activeSlot.timeframe, activeSlot.displayName, pushToast]);

  const handlePublishIdea = useCallback(
    (idea: Omit<PublishedIdea, 'id' | 'createdAt'>) => {
      const fullIdea: PublishedIdea = {
        ...idea,
        id: `idea_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        createdAt: Date.now(),
      };
      setWorkspace((prev) => ({
        ...prev,
        publishedIdeas: [fullIdea, ...(prev.publishedIdeas || [])],
      }));
      pushToast('Setup Saved', `Saved "${fullIdea.title}" to Ideas & Scripts.`, 'success');
    },
    [pushToast]
  );

  const handleLoadIdeaSetup = useCallback(
    (idea: PublishedIdea) => {
      updateSlot(activeSlot.id, {
        provider: idea.snapshotSlot.provider,
        symbol: idea.snapshotSlot.symbol,
        displayName: idea.snapshotSlot.displayName,
        precision: idea.snapshotSlot.precision,
        timeframe: idea.snapshotSlot.timeframe,
        chartType: idea.snapshotSlot.chartType,
        indicators: idea.snapshotSlot.indicators,
        drawings: idea.snapshotSlot.drawings,
      });
      setMobileTab('chart');
      pushToast('Setup Applied', `Loaded "${idea.title}" onto active chart.`, 'info');
    },
    [activeSlot.id, updateSlot, pushToast]
  );

  const handleToggleFavoriteIndicator = useCallback((id: IndicatorId) => {
    setWorkspace((prev) => {
      const cur = prev.favoriteIndicators || [];
      return {
        ...prev,
        favoriteIndicators: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
      };
    });
  }, []);

  const gridClass =
    workspace.layout === '1x1'
      ? 'grid-cols-1 grid-rows-1'
      : workspace.layout === '1x2'
      ? 'grid-cols-2 grid-rows-1'
      : workspace.layout === '2x1'
      ? 'grid-cols-1 grid-rows-2'
      : workspace.layout === '3x1'
      ? 'grid-cols-3 grid-rows-1'
      : workspace.layout === '2x2' || workspace.layout === '1+2'
      ? 'grid-cols-2 grid-rows-2'
      : workspace.layout === '2x3'
      ? 'grid-cols-3 grid-rows-2'
      : 'grid-cols-4 grid-rows-2';

  const activeCurrentPrice = latestPrices[`${activeSlot.provider}:${activeSlot.symbol}`] || 0;
  const activeReplayAcct = workspace.replayPaperAccount;
  const replayUnrealized = activeReplayAcct.positions.reduce((acc, pos) => {
    const mark = latestPrices[`${pos.provider}:${pos.symbol}`] || pos.entryPrice;
    return acc + (pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark) * pos.qty;
  }, 0);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      <TopToolbar
        activeSlot={activeSlot}
        layout={workspace.layout}
        sync={workspace.sync}
        isDark={workspace.theme === 'dark'}
        replayActive={replay.active}
        showQuickTrade={showQuickTrade}
        favoriteTimeframes={workspace.favoriteTimeframes}
        namedLayouts={workspace.namedLayouts}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenSymbolSearch={() => setSymbolModal({ open: true, mode: 'switch' })}
        onChangeTimeframe={handleChangeTimeframe}
        onToggleFavoriteTimeframe={(tf) =>
          setWorkspace((prev) => ({
            ...prev,
            favoriteTimeframes: prev.favoriteTimeframes.includes(tf)
              ? prev.favoriteTimeframes.filter((t) => t !== tf)
              : [...prev.favoriteTimeframes, tf],
          }))
        }
        onChangeChartType={(ct: ChartType) => updateSlot(activeSlot.id, { chartType: ct })}
        onOpenIndicators={() => setIndicatorsOpen(true)}
        onOpenCompare={() => setSymbolModal({ open: true, mode: 'compare' })}
        onOpenAlertModal={() => setAlertModal({ open: true })}
        onToggleReplay={() =>
          setReplay((prev) =>
            prev.active
              ? {
                  active: false,
                  pickingStart: false,
                  playing: false,
                  speed: 1,
                  cutoffTime: null,
                  slotId: null,
                  useLowerTimeframe: false,
                }
              : {
                  active: true,
                  pickingStart: true,
                  playing: false,
                  speed: 1,
                  cutoffTime: null,
                  slotId: activeSlot.id,
                  useLowerTimeframe: false,
                }
          )
        }
        onToggleQuickTrade={() => setShowQuickTrade((v) => !v)}
        onChangeLayout={(layout) => setWorkspace((prev) => ({ ...prev, layout }))}
        onToggleSync={(key: keyof SyncOptions) =>
          setWorkspace((prev) => ({
            ...prev,
            sync: { ...prev.sync, [key]: !prev.sync[key] },
          }))
        }
        onSaveNamedLayout={(name) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: [
              {
                id: `nl_${Date.now()}`,
                name,
                savedAt: Date.now(),
                layout: prev.layout,
                slots: prev.slots,
              },
              ...prev.namedLayouts,
            ],
          }))
        }
        onLoadNamedLayout={(id) =>
          setWorkspace((prev) => {
            const found = prev.namedLayouts.find((n) => n.id === id);
            if (!found) return prev;
            return { ...prev, layout: found.layout, slots: found.slots };
          })
        }
        onDeleteNamedLayout={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: prev.namedLayouts.filter((n) => n.id !== id),
          }))
        }
        onGoToTime={(ms) => canvasHandlesRef.current[activeSlot.id]?.goToTime(ms)}
        onOpenChartSettings={() => setSettingsOpen(true)}
        onTakeSnapshot={handleTakeSnapshot}
        onToggleTheme={() =>
          setWorkspace((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
        }
        onExportWorkspace={handleExportWorkspace}
        onImportWorkspace={handleImportWorkspace}
        onOpenTechnicals={() => openSymbolDetailForSlot(activeSlot, 'technicals')}
        onOpenAnalysisHub={() => setHubOpen(true)}
        hiddenOnMobile={mobileTab !== 'chart'}
      />

      {/* Mobile Primary Views (<600px) when not on Chart tab */}
      {mobileTab === 'watchlist' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileWatchlistView
            watchlist={workspace.watchlist}
            watchlists={workspace.watchlists}
            activeWatchlistId={workspace.activeWatchlistId}
            activeSlot={activeSlot}
            onSelectWatchlist={(id) =>
              setWorkspace((prev) => {
                const found = prev.watchlists.find((w) => w.id === id);
                if (!found) return prev;
                return { ...prev, activeWatchlistId: id, watchlist: found.items };
              })
            }
            onCreateWatchlist={(name) =>
              setWorkspace((prev) => {
                const newWl = { id: `wl_${Date.now()}`, name, items: [] };
                return {
                  ...prev,
                  watchlists: [...prev.watchlists, newWl],
                  activeWatchlistId: newWl.id,
                  watchlist: [],
                };
              })
            }
            onOpenAddSymbol={() => setSymbolModal({ open: true, mode: 'watchlist' })}
            onUpdateWatchlistItem={(provider, symbol, patch) =>
              setWorkspace((prev) => {
                const nextItems = prev.watchlist.map((w) =>
                  w.provider === provider && w.symbol === symbol ? { ...w, ...patch } : w
                );
                return {
                  ...prev,
                  watchlist: nextItems,
                  watchlists: prev.watchlists.map((wl) =>
                    wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                  ),
                };
              })
            }
            onRemoveWatchlistItem={(provider, symbol) =>
              setWorkspace((prev) => {
                const nextItems = prev.watchlist.filter(
                  (w) => !(w.provider === provider && w.symbol === symbol)
                );
                return {
                  ...prev,
                  watchlist: nextItems,
                  watchlists: prev.watchlists.map((wl) =>
                    wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                  ),
                };
              })
            }
            onOpenSymbolDetail={(item, livePrice) => openSymbolDetailForSlot(item, 'overview', livePrice)}
            onOpenChartSymbol={(item) => {
              handleSelectSymbol(item);
              setMobileTab('chart');
            }}
          />
        </div>
      )}

      {mobileTab === 'explore' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileExploreView
            onSelectSymbol={(sym) => {
              handleSelectSymbol(sym);
              setMobileTab('chart');
            }}
            onOpenSearch={() => setSymbolModal({ open: true, mode: 'switch' })}
          />
        </div>
      )}

      {mobileTab === 'community' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileCommunityView
            activeSlot={activeSlot}
            currentPrice={activeCurrentPrice}
            publishedIdeas={workspace.publishedIdeas || []}
            customScripts={workspace.customScripts}
            onPublishIdea={handlePublishIdea}
            onLoadIdeaSetup={handleLoadIdeaSetup}
            onDeleteIdea={(id) =>
              setWorkspace((prev) => ({
                ...prev,
                publishedIdeas: (prev.publishedIdeas || []).filter((x) => x.id !== id),
              }))
            }
            onToggleScript={(scriptId) =>
              setWorkspace((prev) => ({
                ...prev,
                customScripts: prev.customScripts.map((sc) => {
                  if (sc.id !== scriptId) return sc;
                  const exists = sc.enabledOnSlots.includes(activeSlot.id);
                  return {
                    ...sc,
                    enabledOnSlots: exists
                      ? sc.enabledOnSlots.filter((id) => id !== activeSlot.id)
                      : [...sc.enabledOnSlots, activeSlot.id],
                  };
                }),
              }))
            }
          />
        </div>
      )}

      {mobileTab === 'menu' && (
        <div className="flex-1 flex flex-col min-h-0 min-[600px]:hidden">
          <MobileMenuView
            isDark={workspace.theme === 'dark'}
            paperAccount={replay.active ? workspace.replayPaperAccount : workspace.paperAccount}
            latestPrices={latestPrices}
            onToggleTheme={() =>
              setWorkspace((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
            }
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenIndicators={() => setIndicatorsOpen(true)}
            onOpenAlerts={() => {
              setRequestedRightTab('alerts');
              setMobilePanelOpen(true);
            }}
            onOpenPaperTrading={() => {
              setBottomTab('paper');
              setBottomOpen(true);
            }}
            onOpenPineEditor={() => {
              setBottomTab('script');
              setBottomOpen(true);
            }}
            onOpenScreener={() => {
              setBottomTab('screener');
              setBottomOpen(true);
            }}
            onOpenHeatmap={() => {
              setBottomTab('heatmap');
              setBottomOpen(true);
            }}
            onToggleReplay={() => {
              setMobileTab('chart');
              setReplay((prev) =>
                prev.active
                  ? {
                      active: false,
                      pickingStart: false,
                      playing: false,
                      speed: 1,
                      cutoffTime: null,
                      slotId: null,
                      useLowerTimeframe: false,
                    }
                  : {
                      active: true,
                      pickingStart: true,
                      playing: false,
                      speed: 1,
                      cutoffTime: null,
                      slotId: activeSlot.id,
                      useLowerTimeframe: false,
                    }
              );
            }}
            onExportWorkspace={handleExportWorkspace}
            onImportWorkspace={handleImportWorkspace}
          />
        </div>
      )}

      {/* Middle Workspace (Always visible on >=600px desktop; visible on <600px when Chart tab active) */}
      <div
        className={`${
          mobileTab === 'chart' ? 'flex-1 flex' : 'hidden min-[600px]:flex flex-1'
        } min-h-0 overflow-hidden relative`}
      >
        <DrawingToolbar
          activeTool={activeTool}
          cursorMode={cursorMode}
          magnetStrength={magnetStrength}
          snapToIndicators={snapToIndicators}
          stayInDrawingMode={stayInDrawingMode}
          drawingsLocked={drawingsLocked}
          drawingsHidden={drawingsHidden}
          favoriteTools={workspace.favoriteTools}
          showFavoritesFloatingBar={Boolean(workspace.showFavoritesFloatingBar)}
          mobileOpen={mobileDrawOpen}
          onCloseMobile={() => setMobileDrawOpen(false)}
          onSelectTool={setActiveTool}
          onChangeCursorMode={setCursorMode}
          onCycleMagnet={() =>
            setMagnetStrength((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'))
          }
          onToggleSnapToIndicators={() => setSnapToIndicators((v) => !v)}
          onToggleStayInDrawing={() => setStayInDrawingMode((v) => !v)}
          onToggleLockAll={() => setDrawingsLocked((v) => !v)}
          onToggleHideAll={() => setDrawingsHidden((v) => !v)}
          onToggleFavoriteTool={(tool) =>
            setWorkspace((prev) => ({
              ...prev,
              favoriteTools: prev.favoriteTools.includes(tool)
                ? prev.favoriteTools.filter((t) => t !== tool)
                : [...prev.favoriteTools, tool],
            }))
          }
          onToggleFavoritesFloatingBar={() =>
            setWorkspace((prev) => ({
              ...prev,
              showFavoritesFloatingBar: !prev.showFavoritesFloatingBar,
            }))
          }
          onZoomOut={() => canvasHandlesRef.current[activeSlot.id]?.zoomOut()}
          onClearAllDrawings={() => commitDrawingsWithUndo(activeSlot.id, [])}
        />

        {/* Multi-Chart Canvas Grid */}
        <main
          className={`flex-1 grid ${gridClass} max-[599px]:!grid-cols-1 max-[599px]:!grid-rows-1 min-w-0 min-h-0 bg-slate-200 dark:bg-[#1E2634] gap-px`}
        >
          {visibleSlots.map((slot, idx) => {
            const isReplaySlot =
              replay.active && (replay.slotId === slot.id || (!replay.slotId && idx === 0));
            const spanClass = workspace.layout === '1+2' && idx === 0 ? 'min-[600px]:row-span-2' : '';
            const mobileVisClass = slot.id === activeSlot.id ? '' : 'max-[599px]:hidden';
            const slotPaper = isReplaySlot ? workspace.replayPaperAccount : workspace.paperAccount;
            return (
              <div key={slot.id} className={`min-w-0 min-h-0 ${spanClass} ${mobileVisClass}`}>
                <ChartPane
                  slot={slot}
                  isActive={slot.id === activeSlot.id}
                  isDark={workspace.theme === 'dark'}
                  activeTool={activeTool}
                  cursorMode={cursorMode}
                  magnetStrength={magnetStrength}
                  snapToIndicators={snapToIndicators}
                  stayInDrawingMode={stayInDrawingMode}
                  drawingsLocked={drawingsLocked}
                  drawingsHidden={drawingsHidden}
                  chartSettings={workspace.chartSettings}
                  customScripts={workspace.customScripts}
                  positions={slotPaper.positions}
                  orders={slotPaper.orders}
                  alerts={workspace.alerts}
                  syncedCrosshair={workspace.sync.crosshair ? syncedCrosshair : null}
                  syncedTimeWindow={workspace.sync.time ? syncedTimeWindow : null}
                  replayPickingStart={isReplaySlot && replay.pickingStart}
                  replayCutoffTime={isReplaySlot ? replay.cutoffTime : null}
                  replayPlaying={isReplaySlot && replay.playing}
                  showQuickTrade={showQuickTrade}
                  onActivate={() => setWorkspace((prev) => ({ ...prev, activeSlotId: slot.id }))}
                  onUpdateSlot={(patch) => updateSlot(slot.id, patch)}
                  onUpdateChartSettings={(next) =>
                    setWorkspace((prev) => ({ ...prev, chartSettings: next }))
                  }
                  onAddDrawing={(d: DrawingObject) =>
                    commitDrawingsWithUndo(slot.id, [...slot.drawings, d])
                  }
                  onUpdateDrawing={(d: DrawingObject) =>
                    commitDrawingsWithUndo(
                      slot.id,
                      slot.drawings.map((x) => (x.id === d.id ? d : x))
                    )
                  }
                  onDeleteDrawing={(id: string) =>
                    commitDrawingsWithUndo(
                      slot.id,
                      slot.drawings.filter((x) => x.id !== id)
                    )
                  }
                  onToolUsed={() => setActiveTool('cursor')}
                  onQuickAlertAtPrice={(price) => setAlertModal({ open: true, prefillPrice: price })}
                  onQuickPaperTrade={(side, price) =>
                    handlePlacePaperOrder({
                      provider: slot.provider,
                      symbol: slot.symbol,
                      displayName: slot.displayName,
                      side,
                      type: 'market',
                      qty: 0.1,
                      limitPrice: price,
                      leverage: 1,
                    })
                  }
                  onUpdatePositionSLTP={handleUpdatePositionSLTP}
                  onCrosshairMove={setSyncedCrosshair}
                  onTimeWindowChange={(barWidth, rightOffset) => {
                    if (workspace.sync.time) {
                      setSyncedTimeWindow({ sourceSlotId: slot.id, barWidth, rightOffset });
                    }
                  }}
                  onLiveBarTick={handleLiveBarTick}
                  onHoverSnapshot={(b, vals) => {
                    if (slot.id === activeSlot.id) setHoverSnapshot({ bar: b, vals });
                  }}
                  onBarsLoaded={(sId, loadedBars) => {
                    slotBarsRef.current[sId] = loadedBars;
                  }}
                  onSelectReplayStart={(time) =>
                    setReplay((prev) => ({
                      ...prev,
                      pickingStart: false,
                      cutoffTime: time,
                      slotId: slot.id,
                    }))
                  }
                  onOpenSymbolSearch={() => {
                    setWorkspace((prev) => ({ ...prev, activeSlotId: slot.id }));
                    setSymbolModal({ open: true, mode: 'switch' });
                  }}
                  onOpenSymbolDetails={() => openSymbolDetailForSlot(slot, 'overview')}
                  registerCanvasHandle={(id, h) => {
                    canvasHandlesRef.current[id] = h;
                  }}
                />
              </div>
            );
          })}
        </main>

        <RightPanel
          activeSlot={activeSlot}
          watchlist={workspace.watchlist}
          watchlists={workspace.watchlists}
          activeWatchlistId={workspace.activeWatchlistId}
          alerts={workspace.alerts}
          alertHistory={workspace.alertHistory}
          timezone={workspace.chartSettings.timezone}
          hoverBar={hoverSnapshot.bar}
          hoverIndVals={hoverSnapshot.vals}
          collapsed={rightCollapsed}
          mobileOpen={mobilePanelOpen}
          requestedTab={requestedRightTab}
          onCloseMobile={() => setMobilePanelOpen(false)}
          onToggleCollapse={() => setRightCollapsed((c) => !c)}
          onSelectSymbol={handleSelectSymbol}
          onOpenSymbolDetail={(item) => openSymbolDetailForSlot(item, 'technicals')}
          onRemoveWatchlistItem={(provider: ProviderId, symbol: string) =>
            setWorkspace((prev) => {
              const nextItems = prev.watchlist.filter(
                (w) => !(w.provider === provider && w.symbol === symbol)
              );
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            })
          }
          onUpdateWatchlistItem={(provider, symbol, patch) =>
            setWorkspace((prev) => {
              const nextItems = prev.watchlist.map((w) =>
                w.provider === provider && w.symbol === symbol ? { ...w, ...patch } : w
              );
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            })
          }
          onSelectWatchlist={(id) =>
            setWorkspace((prev) => {
              const found = prev.watchlists.find((w) => w.id === id);
              if (!found) return prev;
              return { ...prev, activeWatchlistId: id, watchlist: found.items };
            })
          }
          onCreateWatchlist={(name) =>
            setWorkspace((prev) => {
              const newWl = { id: `wl_${Date.now()}`, name, items: [] };
              return {
                ...prev,
                watchlists: [...prev.watchlists, newWl],
                activeWatchlistId: newWl.id,
                watchlist: [],
              };
            })
          }
          onOpenAddSymbol={() => setSymbolModal({ open: true, mode: 'watchlist' })}
          onOpenAlertModal={(prefill, editing) =>
            setAlertModal({ open: true, prefillPrice: prefill, editingAlert: editing || null })
          }
          onToggleAlert={(id) =>
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.map((a) => (a.id === id ? { ...a, active: !a.active } : a)),
            }))
          }
          onDeleteAlert={(id) =>
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.filter((a) => a.id !== id),
            }))
          }
          onClearAlertHistory={() => setWorkspace((prev) => ({ ...prev, alertHistory: [] }))}
          onUpdateSlot={(patch) => updateSlot(activeSlot.id, patch)}
          onPickOrderBookPrice={(price) => {
            setPrefillOrderPrice(price);
            setBottomTab('paper');
            setBottomOpen(true);
          }}
        />
      </div>

      <div className={bottomOpen ? 'block' : 'hidden min-[600px]:block'}>
        <BottomDrawer
          activeTab={bottomTab}
          open={bottomOpen}
        activeSlot={activeSlot}
        latestPrices={latestPrices}
        bestQuotes={bestQuotes}
        paperAccount={workspace.paperAccount}
        replayActive={replay.active}
        replayPaperAccount={workspace.replayPaperAccount}
        timezone={workspace.chartSettings.timezone}
        strategySettings={workspace.strategySettings}
        savedScreens={workspace.savedScreens}
        customScripts={workspace.customScripts}
        prefillOrderPrice={prefillOrderPrice}
        onChangeTab={setBottomTab}
        onToggleOpen={() => setBottomOpen((v) => !v)}
        onPlacePaperOrder={handlePlacePaperOrder}
        onClosePosition={handleClosePosition}
        onCancelOrder={(orderId) => {
          const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';
          setWorkspace((prev) => ({
            ...prev,
            [accountKey]: {
              ...prev[accountKey],
              orders: prev[accountKey].orders.map((o) =>
                o.id === orderId ? { ...o, status: 'canceled' } : o
              ),
            },
          }));
        }}
        onResetPaperAccount={(startingBalance, feeRate, slippagePct) => {
          const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';
          setWorkspace((prev) => {
            const fresh = createEmptyPaperAccount(startingBalance);
            return {
              ...prev,
              [accountKey]: {
                ...fresh,
                feeRate: feeRate ?? prev[accountKey].feeRate,
                slippagePct: slippagePct ?? prev[accountKey].slippagePct,
              },
            };
          });
        }}
        onUpdatePaperSettings={(feeRate, slippagePct) => {
          const accountKey = replay.active ? 'replayPaperAccount' : 'paperAccount';
          setWorkspace((prev) => ({
            ...prev,
            [accountKey]: { ...prev[accountKey], feeRate, slippagePct },
          }));
        }}
        onUpdateStrategySettings={(next) =>
          setWorkspace((prev) => ({ ...prev, strategySettings: next }))
        }
        onSaveScreen={(scr) =>
          setWorkspace((prev) => ({ ...prev, savedScreens: [...prev.savedScreens, scr] }))
        }
        onDeleteScreen={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            savedScreens: prev.savedScreens.filter((s) => s.id !== id),
          }))
        }
        onSaveScript={(script: CustomScript) =>
          setWorkspace((prev) => ({
            ...prev,
            customScripts: prev.customScripts.map((s) => (s.id === script.id ? script : s)),
          }))
        }
        onToggleScriptOnSlot={(scriptId, slotId) =>
          setWorkspace((prev) => ({
            ...prev,
            customScripts: prev.customScripts.map((sc) => {
              if (sc.id !== scriptId) return sc;
              const exists = sc.enabledOnSlots.includes(slotId);
              return {
                ...sc,
                enabledOnSlots: exists
                  ? sc.enabledOnSlots.filter((id) => id !== slotId)
                  : [...sc.enabledOnSlots, slotId],
              };
            }),
          }))
        }
        onCreateScript={() => {
          const newScript: CustomScript = {
            id: `script_${Date.now()}`,
            name: `Custom Script ${workspace.customScripts.length + 1}`,
            enabledOnSlots: [activeSlot.id],
            updatedAt: Date.now(),
            code: `//@version=5\nindicator("Custom SMA Ribbon", overlay=true)\nconst sma20 = ta.sma(close, 20);\nconst sma50 = ta.sma(close, 50);\nplot(sma20, "SMA 20", "#2962FF", 2);\nplot(sma50, "SMA 50", "#089981", 2);`,
          };
          setWorkspace((prev) => ({
            ...prev,
            customScripts: [newScript, ...prev.customScripts],
          }));
        }}
        onSelectSymbol={handleSelectSymbol}
      />
      </div>

      {/* Mobile Chart Action Bar (<600px, right above MobileNavBar) */}
      {mobileTab === 'chart' && (
        <div className="min-[600px]:hidden shrink-0 h-11 px-2 flex items-center justify-between gap-1 bg-white dark:bg-[#131722] border-t border-slate-200 dark:border-[#1E2634] select-none">
          <button
            type="button"
            onClick={() => setSymbolModal({ open: true, mode: 'switch' })}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#191F2D] text-xs font-bold text-slate-900 dark:text-white truncate max-w-[115px]"
          >
            {activeSlot.symbol}
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setMobileDrawOpen(true)}
              title="Drawings"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 active:bg-slate-100 dark:active:bg-[#191F2D]"
            >
              <PenLine className="w-4 h-4 text-[#2962FF]" />
            </button>
            <button
              type="button"
              onClick={() => setIndicatorsOpen(true)}
              title="Indicators"
              className="px-2 py-1.5 rounded-lg text-xs font-semibold italic text-slate-700 dark:text-slate-200 active:bg-slate-100 dark:active:bg-[#191F2D] flex items-center gap-1"
            >
              <Activity className="w-3.5 h-3.5 text-[#089981]" />
              <span>fx</span>
            </button>
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 disabled:opacity-30"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 disabled:opacity-30"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setHubOpen(true)}
              title="Chart Hub"
              className="p-2 rounded-lg text-slate-700 dark:text-slate-200 active:bg-slate-100 dark:active:bg-[#191F2D]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Primary 5-Tab Bottom Navigation (<600px) */}
      <MobileNavBar activeTab={mobileTab} onChangeTab={setMobileTab} />

      <FloatingFavoritesBar
        visible={Boolean(workspace.showFavoritesFloatingBar)}
        favoriteTools={workspace.favoriteTools}
        activeTool={activeTool}
        position={workspace.favoriteBarPos || { x: 76, y: 84 }}
        onSelectTool={setActiveTool}
        onChangePosition={(pos) => setWorkspace((prev) => ({ ...prev, favoriteBarPos: pos }))}
        onClose={() => setWorkspace((prev) => ({ ...prev, showFavoritesFloatingBar: false }))}
      />

      <ReplayController
        replay={replay}
        timezone={workspace.chartSettings.timezone}
        replayEquity={activeReplayAcct.balance + replayUnrealized}
        onTogglePlay={() => setReplay((prev) => ({ ...prev, playing: !prev.playing }))}
        onStepForward={() => {
          const tfMs = timeframeToMs(activeSlot.timeframe);
          const stepMs = replay.useLowerTimeframe ? Math.max(60_000, Math.round(tfMs / 4)) : tfMs;
          setReplay((prev) => ({
            ...prev,
            playing: false,
            cutoffTime: (prev.cutoffTime ?? Date.now()) + stepMs,
          }));
        }}
        onChangeSpeed={(speed) => setReplay((prev) => ({ ...prev, speed }))}
        onPickStart={() => setReplay((prev) => ({ ...prev, playing: false, pickingStart: true }))}
        onJumpToTime={(ms) =>
          setReplay((prev) => ({
            ...prev,
            pickingStart: false,
            playing: false,
            cutoffTime: ms,
            slotId: prev.slotId || activeSlot.id,
          }))
        }
        onJumpFirstBar={() => {
          const bars = slotBarsRef.current[replay.slotId || activeSlot.id] || [];
          const targetBar = bars[Math.min(20, Math.max(0, bars.length - 1))];
          if (targetBar) {
            setReplay((prev) => ({
              ...prev,
              pickingStart: false,
              playing: false,
              cutoffTime: targetBar.time,
              slotId: prev.slotId || activeSlot.id,
            }));
          }
        }}
        onJumpRandom={() => {
          const bars = slotBarsRef.current[replay.slotId || activeSlot.id] || [];
          if (bars.length > 30) {
            const idx = 20 + Math.floor(Math.random() * (bars.length - 25));
            setReplay((prev) => ({
              ...prev,
              pickingStart: false,
              playing: false,
              cutoffTime: bars[idx].time,
              slotId: prev.slotId || activeSlot.id,
            }));
          }
        }}
        onToggleLowerTf={() =>
          setReplay((prev) => ({ ...prev, useLowerTimeframe: !prev.useLowerTimeframe }))
        }
        onExit={() =>
          setReplay({
            active: false,
            pickingStart: false,
            playing: false,
            speed: 1,
            cutoffTime: null,
            slotId: null,
            useLowerTimeframe: false,
          })
        }
      />

      {/* Modals */}
      <SymbolSearchModal
        open={symbolModal.open}
        mode={symbolModal.mode}
        watchlist={workspace.watchlist}
        onClose={() => setSymbolModal((s) => ({ ...s, open: false }))}
        onSelect={(sym) => {
          if (symbolModal.mode === 'compare') {
            const color = COMPARE_COLORS[activeSlot.compares.length % COMPARE_COLORS.length];
            updateSlot(activeSlot.id, {
              compares: [
                ...activeSlot.compares,
                {
                  id: `cmp_${Date.now()}`,
                  provider: sym.provider,
                  symbol: sym.symbol,
                  displayName: sym.displayName,
                  color,
                  visible: true,
                },
              ],
            });
          } else if (symbolModal.mode === 'watchlist') {
            setWorkspace((prev) => {
              const exists = prev.watchlist.some(
                (w) => w.provider === sym.provider && w.symbol === sym.symbol
              );
              if (exists) return prev;
              const nextItems = [
                {
                  provider: sym.provider,
                  symbol: sym.symbol,
                  displayName: sym.displayName,
                  category: sym.category,
                  precision: sym.precision,
                  section: sym.category === 'crypto' ? 'Crypto Spot' : 'Deriv Markets',
                },
                ...prev.watchlist,
              ];
              return {
                ...prev,
                watchlist: nextItems,
                watchlists: prev.watchlists.map((wl) =>
                  wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
                ),
              };
            });
          } else {
            handleSelectSymbol(sym);
          }
        }}
        onToggleWatchlist={(sym) =>
          setWorkspace((prev) => {
            const exists = prev.watchlist.some(
              (w) => w.provider === sym.provider && w.symbol === sym.symbol
            );
            const nextItems = exists
              ? prev.watchlist.filter((w) => !(w.provider === sym.provider && w.symbol === sym.symbol))
              : [
                  {
                    provider: sym.provider,
                    symbol: sym.symbol,
                    displayName: sym.displayName,
                    category: sym.category,
                    precision: sym.precision,
                    section: sym.category === 'crypto' ? 'Crypto Spot' : 'Deriv Markets',
                  },
                  ...prev.watchlist,
                ];
            return {
              ...prev,
              watchlist: nextItems,
              watchlists: prev.watchlists.map((wl) =>
                wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
              ),
            };
          })
        }
      />

      <IndicatorsModal
        open={indicatorsOpen}
        activeSlot={activeSlot}
        customScripts={workspace.customScripts}
        templates={workspace.indicatorTemplates}
        favoriteIndicators={workspace.favoriteIndicators || []}
        onClose={() => setIndicatorsOpen(false)}
        onAddIndicator={(ind: IndicatorInstance) =>
          updateSlot(activeSlot.id, { indicators: [...activeSlot.indicators, ind] })
        }
        onToggleFavoriteIndicator={handleToggleFavoriteIndicator}
        onToggleCustomScript={(scriptId) =>
          setWorkspace((prev) => ({
            ...prev,
            customScripts: prev.customScripts.map((sc) => {
              if (sc.id !== scriptId) return sc;
              const exists = sc.enabledOnSlots.includes(activeSlot.id);
              return {
                ...sc,
                enabledOnSlots: exists
                  ? sc.enabledOnSlots.filter((id) => id !== activeSlot.id)
                  : [...sc.enabledOnSlots, activeSlot.id],
              };
            }),
          }))
        }
        onSaveTemplate={(name) =>
          setWorkspace((prev) => ({
            ...prev,
            indicatorTemplates: [
              {
                id: `tpl_${Date.now()}`,
                name,
                indicators: activeSlot.indicators.map((i) => ({ ...i })),
              },
              ...prev.indicatorTemplates,
            ],
          }))
        }
        onApplyTemplate={(tpl) =>
          updateSlot(activeSlot.id, {
            indicators: tpl.indicators.map((i, idx) => ({
              ...i,
              id: `ind_${i.indicatorId}_${Date.now()}_${idx}`,
            })),
          })
        }
        onDeleteTemplate={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            indicatorTemplates: prev.indicatorTemplates.filter((t) => t.id !== id),
          }))
        }
      />

      <AlertModal
        open={alertModal.open}
        activeSlot={activeSlot}
        currentPrice={activeCurrentPrice}
        prefillPrice={alertModal.prefillPrice}
        editingAlert={alertModal.editingAlert}
        onClose={() => setAlertModal({ open: false, editingAlert: null })}
        onSaveAlert={(alertData, editingId) => {
          if (alertData.notification && typeof Notification !== 'undefined' && Notification.permission === 'default') {
            void Notification.requestPermission().catch(() => {});
          }
          if (editingId) {
            setWorkspace((prev) => ({
              ...prev,
              alerts: prev.alerts.map((a) => (a.id === editingId ? { ...a, ...alertData } : a)),
            }));
            pushToast('Alert Updated', `${alertData.name || alertData.displayName}`, 'info');
          } else {
            const newAlert: PriceAlert = {
              ...alertData,
              id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              createdAt: Date.now(),
              active: true,
            };
            setWorkspace((prev) => ({ ...prev, alerts: [newAlert, ...prev.alerts] }));
            pushToast(
              'Alert Created',
              `${newAlert.displayName} ${newAlert.condition.replace(/_/g, ' ')} @ ${formatPrice(
                newAlert.targetPrice,
                activeSlot.precision
              )}`,
              'info'
            );
          }
        }}
      />

      <ChartSettingsModal
        open={settingsOpen}
        settings={workspace.chartSettings}
        isDark={workspace.theme === 'dark'}
        onChange={(next) => setWorkspace((prev) => ({ ...prev, chartSettings: next }))}
        onClose={() => setSettingsOpen(false)}
      />

      <SymbolDetailModal
        open={detailModal.open}
        symbolInfo={detailModal.symbolInfo}
        initialBars={
          detailModal.symbolInfo.provider === activeSlot.provider &&
          detailModal.symbolInfo.symbol === activeSlot.symbol
            ? slotBarsRef.current[activeSlot.id]
            : undefined
        }
        livePrice={
          detailModal.livePrice ??
          latestPrices[`${detailModal.symbolInfo.provider}:${detailModal.symbolInfo.symbol}`]
        }
        isInWatchlist={workspace.watchlist.some(
          (w) =>
            w.provider === detailModal.symbolInfo.provider &&
            w.symbol === detailModal.symbolInfo.symbol
        )}
        initialTab={detailModal.initialTab}
        onClose={() => setDetailModal((d) => ({ ...d, open: false }))}
        onOpenChart={(sym) => {
          handleSelectSymbol(sym);
          setMobileTab('chart');
        }}
        onToggleWatchlist={(sym) =>
          setWorkspace((prev) => {
            const exists = prev.watchlist.some(
              (w) => w.provider === sym.provider && w.symbol === sym.symbol
            );
            const nextItems = exists
              ? prev.watchlist.filter(
                  (w) => !(w.provider === sym.provider && w.symbol === sym.symbol)
                )
              : [sym, ...prev.watchlist];
            return {
              ...prev,
              watchlist: nextItems,
              watchlists: prev.watchlists.map((wl) =>
                wl.id === prev.activeWatchlistId ? { ...wl, items: nextItems } : wl
              ),
            };
          })
        }
        onCreateAlert={(price) => setAlertModal({ open: true, prefillPrice: price })}
        onPaperTrade={() => {
          handleSelectSymbol(detailModal.symbolInfo);
          setMobileTab('chart');
          setBottomTab('paper');
          setBottomOpen(true);
        }}
      />

      <AnalysisHubSheet
        open={hubOpen}
        activeSlot={activeSlot}
        layout={workspace.layout}
        sync={workspace.sync}
        namedLayouts={workspace.namedLayouts}
        replayActive={replay.active}
        onClose={() => setHubOpen(false)}
        onChangeLayout={(layout) => setWorkspace((prev) => ({ ...prev, layout }))}
        onToggleSync={(key) =>
          setWorkspace((prev) => ({
            ...prev,
            sync: { ...prev.sync, [key]: !prev.sync[key] },
          }))
        }
        onSaveNamedLayout={(name) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: [
              {
                id: `nl_${Date.now()}`,
                name,
                savedAt: Date.now(),
                layout: prev.layout,
                slots: prev.slots,
              },
              ...prev.namedLayouts,
            ],
          }))
        }
        onLoadNamedLayout={(id) =>
          setWorkspace((prev) => {
            const found = prev.namedLayouts.find((n) => n.id === id);
            if (!found) return prev;
            return { ...prev, layout: found.layout, slots: found.slots };
          })
        }
        onDeleteNamedLayout={(id) =>
          setWorkspace((prev) => ({
            ...prev,
            namedLayouts: prev.namedLayouts.filter((n) => n.id !== id),
          }))
        }
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPaperBroker={() => {
          setBottomTab('paper');
          setBottomOpen(true);
        }}
        onOpenIndicators={() => setIndicatorsOpen(true)}
        onOpenCompare={() => setSymbolModal({ open: true, mode: 'compare' })}
        onOpenAlerts={() => setAlertModal({ open: true })}
        onToggleReplay={() =>
          setReplay((prev) =>
            prev.active
              ? {
                  active: false,
                  pickingStart: false,
                  playing: false,
                  speed: 1,
                  cutoffTime: null,
                  slotId: null,
                  useLowerTimeframe: false,
                }
              : {
                  active: true,
                  pickingStart: true,
                  playing: false,
                  speed: 1,
                  cutoffTime: null,
                  slotId: activeSlot.id,
                  useLowerTimeframe: false,
                }
          )
        }
        onChangeChartType={(ct) => updateSlot(activeSlot.id, { chartType: ct })}
        onOpenObjectTree={() => {
          setRequestedRightTab('objects');
          setRightCollapsed(false);
          setMobilePanelOpen(true);
        }}
        onOpenSymbolInfo={(tab) => openSymbolDetailForSlot(activeSlot, tab || 'overview')}
        onOpenPineEditor={() => {
          setBottomTab('script');
          setBottomOpen(true);
        }}
        onOpenScreener={() => {
          setBottomTab('screener');
          setBottomOpen(true);
        }}
        onOpenHeatmap={() => {
          setBottomTab('heatmap');
          setBottomOpen(true);
        }}
        onTakeSnapshot={handleTakeSnapshot}
        onExportCsv={handleExportCsv}
        onPublishIdea={() =>
          handlePublishIdea({
            title: `${activeSlot.displayName} (${activeSlot.timeframe}) Setup`,
            notes: `Saved ${activeSlot.drawings.length} drawings and ${activeSlot.indicators.length} indicators.`,
            bias: 'neutral',
            provider: activeSlot.provider,
            symbol: activeSlot.symbol,
            displayName: activeSlot.displayName,
            timeframe: activeSlot.timeframe,
            entryPrice: activeCurrentPrice,
            indicators: activeSlot.indicators.map((i) => i.name),
            drawingsCount: activeSlot.drawings.length,
            snapshotSlot: JSON.parse(JSON.stringify(activeSlot)),
          })
        }
      />

      {/* Non-blocking Toast Notifications */}
      <div className="fixed bottom-16 min-[600px]:bottom-12 right-3 min-[600px]:right-14 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto w-72 p-3 rounded-lg bg-white dark:bg-[#191F2D] border border-slate-200 dark:border-[#2A3447] shadow-xl flex items-start gap-2.5"
          >
            {t.tone === 'alert' ? (
              <Bell className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#089981] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">{t.title}</div>
              <div className="text-[11px] text-slate-500 dark:text-[#8A94A6] mt-0.5">{t.detail}</div>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
