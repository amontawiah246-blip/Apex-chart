import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  BookmarkPlus,
  Camera,
  CandlestickChart,
  Code2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Gauge,
  GitCompare,
  Grid,
  Info,
  Layers,
  LayoutGrid,
  PlayCircle,
  Send,
  Settings,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { ChartSlotConfig, ChartType, LayoutMode, NamedLayout, SyncOptions } from '../../types/trading';

interface AnalysisHubSheetProps {
  open: boolean;
  activeSlot: ChartSlotConfig;
  layout: LayoutMode;
  sync: SyncOptions;
  namedLayouts: NamedLayout[];
  replayActive: boolean;
  onClose: () => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onToggleSync: (key: keyof SyncOptions) => void;
  onSaveNamedLayout: (name: string) => void;
  onLoadNamedLayout: (id: string) => void;
  onDeleteNamedLayout: (id: string) => void;
  onOpenSettings: () => void;
  onOpenPaperBroker: () => void;
  onOpenIndicators: () => void;
  onOpenCompare: () => void;
  onOpenAlerts: () => void;
  onToggleReplay: () => void;
  onChangeChartType: (ct: ChartType) => void;
  onOpenObjectTree: () => void;
  onOpenSymbolInfo: (tab?: 'overview' | 'technicals' | 'specs') => void;
  onOpenPineEditor: () => void;
  onOpenScreener: () => void;
  onOpenHeatmap: () => void;
  onTakeSnapshot: () => void;
  onExportCsv: () => void;
  onPublishIdea: () => void;
}

const CHART_TYPE_SHORT: { id: ChartType; label: string }[] = [
  { id: 'candles', label: 'Candles' },
  { id: 'hollow', label: 'Hollow Candles' },
  { id: 'heikin_ashi', label: 'Heikin Ashi' },
  { id: 'ohlc', label: 'Bars (OHLC)' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'baseline', label: 'Baseline' },
  { id: 'renko', label: 'Renko' },
  { id: 'kagi', label: 'Kagi' },
  { id: 'volume_footprint', label: 'Volume Footprint' },
  { id: 'session_vp', label: 'Session Volume Profile' },
  { id: 'tpo', label: 'TPO Profile' },
];

const LAYOUT_GRID_OPTIONS: LayoutMode[] = ['1x1', '1x2', '2x1', '1+2', '3x1', '2x2', '2x3', '4x2'];

export const AnalysisHubSheet: React.FC<AnalysisHubSheetProps> = ({
  open,
  activeSlot,
  layout,
  sync,
  namedLayouts,
  replayActive,
  onClose,
  onChangeLayout,
  onToggleSync,
  onSaveNamedLayout,
  onLoadNamedLayout,
  onDeleteNamedLayout,
  onOpenSettings,
  onOpenPaperBroker,
  onOpenIndicators,
  onOpenCompare,
  onOpenAlerts,
  onToggleReplay,
  onChangeChartType,
  onOpenObjectTree,
  onOpenSymbolInfo,
  onOpenPineEditor,
  onOpenScreener,
  onOpenHeatmap,
  onTakeSnapshot,
  onExportCsv,
  onPublishIdea,
}) => {
  const [subPanel, setSubPanel] = useState<'main' | 'layouts' | 'chartTypes'>('main');
  const [layoutName, setLayoutName] = useState('');

  const closeAnd = (fn: () => void) => {
    onClose();
    fn();
  };

  const tileCls =
    'flex flex-col items-center justify-center gap-2 rounded-2xl p-3.5 min-h-[82px] bg-slate-100/90 dark:bg-white/[0.05] text-slate-800 dark:text-slate-100 hover:bg-slate-200/80 dark:hover:bg-white/[0.09] active:scale-[0.97] transition-all text-center';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col justify-end min-[600px]:items-center min-[600px]:justify-center bg-black/45 backdrop-blur-sm min-[600px]:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="flex flex-col w-full max-h-[84vh] rounded-t-[28px] min-[600px]:rounded-3xl min-[600px]:max-w-lg bg-white dark:bg-[#10141d] border-t min-[600px]:border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-white/[0.06]">
              <div className="flex items-center gap-2">
                {subPanel !== 'main' && (
                  <button
                    type="button"
                    onClick={() => setSubPanel('main')}
                    className="text-xs font-semibold text-[#2962FF] px-2 py-1 rounded-lg bg-[#2962FF]/10"
                  >
                    ← Back
                  </button>
                )}
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {subPanel === 'layouts'
                    ? 'Layouts & Sync'
                    : subPanel === 'chartTypes'
                    ? 'Chart Type'
                    : 'Chart Hub'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="rounded-full p-2 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {subPanel === 'main' && (
                <>
                  {/* Top Layout & Settings Strip */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSubPanel('layouts')}
                      className={tileCls}
                    >
                      <LayoutGrid className="w-5 h-5 text-[#2962FF]" />
                      <span className="text-[12px] font-medium">Layouts ({layout})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closeAnd(onOpenSettings)}
                      className={tileCls}
                    >
                      <Settings className="w-5 h-5 text-slate-600 dark:text-slate-300" />
                      <span className="text-[12px] font-medium">Chart settings</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closeAnd(onTakeSnapshot)}
                      className={tileCls}
                    >
                      <Camera className="w-5 h-5 text-[#089981]" />
                      <span className="text-[12px] font-medium">Save PNG</span>
                    </button>
                  </div>

                  {/* Primary Broker / Paper Trade CTA */}
                  <button
                    type="button"
                    onClick={() => closeAnd(onOpenPaperBroker)}
                    className="w-full py-3 px-4 rounded-2xl bg-[#2962FF] hover:bg-[#1E53E5] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-[#2962FF]/20"
                  >
                    <Wallet className="w-4 h-4" />
                    Trade on Paper Broker ({activeSlot.displayName})
                  </button>

                  {/* TOOLS Section */}
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-400 mb-2">
                      Tools
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <button type="button" onClick={() => closeAnd(onOpenIndicators)} className={tileCls}>
                        <Activity className="w-5 h-5 text-[#2962FF]" />
                        <span className="text-[12px] font-medium">Indicators</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenCompare)} className={tileCls}>
                        <GitCompare className="w-5 h-5 text-purple-500" />
                        <span className="text-[12px] font-medium">Compare</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenAlerts)} className={tileCls}>
                        <Bell className="w-5 h-5 text-amber-500" />
                        <span className="text-[12px] font-medium">Alerts</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onToggleReplay)} className={tileCls}>
                        <PlayCircle className={`w-5 h-5 ${replayActive ? 'text-[#089981]' : 'text-[#2962FF]'}`} />
                        <span className="text-[12px] font-medium">{replayActive ? 'Exit Replay' : 'Bar Replay'}</span>
                      </button>
                      <button type="button" onClick={() => setSubPanel('chartTypes')} className={tileCls}>
                        <CandlestickChart className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Chart type</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenObjectTree)} className={tileCls}>
                        <Layers className="w-5 h-5 text-cyan-500" />
                        <span className="text-[12px] font-medium">Object Tree</span>
                      </button>
                    </div>
                  </div>

                  {/* INFO Section */}
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-400 mb-2">
                      Info & Analysis
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button type="button" onClick={() => closeAnd(() => onOpenSymbolInfo('overview'))} className={tileCls}>
                        <Info className="w-5 h-5 text-[#2962FF]" />
                        <span className="text-[12px] font-medium">Symbol details</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(() => onOpenSymbolInfo('technicals'))} className={tileCls}>
                        <Gauge className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Technicals rating</span>
                      </button>
                    </div>
                  </div>

                  {/* MORE Section */}
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-400 mb-2">
                      More
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <button type="button" onClick={() => closeAnd(onOpenPineEditor)} className={tileCls}>
                        <Code2 className="w-5 h-5 text-purple-400" />
                        <span className="text-[12px] font-medium">Pine Editor</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenScreener)} className={tileCls}>
                        <BarChart3 className="w-5 h-5 text-[#2962FF]" />
                        <span className="text-[12px] font-medium">Screener</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onOpenHeatmap)} className={tileCls}>
                        <Grid className="w-5 h-5 text-[#089981]" />
                        <span className="text-[12px] font-medium">Heatmap</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onExportCsv)} className={tileCls}>
                        <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
                        <span className="text-[12px] font-medium">Export CSV</span>
                      </button>
                      <button type="button" onClick={() => closeAnd(onPublishIdea)} className={tileCls}>
                        <Send className="w-5 h-5 text-[#2962FF]" />
                        <span className="text-[12px] font-medium">Save Idea</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {subPanel === 'chartTypes' && (
                <div className="grid grid-cols-2 gap-2">
                  {CHART_TYPE_SHORT.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => {
                        onChangeChartType(ct.id);
                        onClose();
                      }}
                      className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                        activeSlot.chartType === ct.id
                          ? 'border-[#2962FF] bg-[#2962FF]/12 text-[#2962FF]'
                          : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {ct.label}
                    </button>
                  ))}
                </div>
              )}

              {subPanel === 'layouts' && (
                <div className="space-y-4">
                  <div>
                    <div className="text-xs font-semibold text-slate-500 mb-2">Multi-Chart Grid</div>
                    <div className="grid grid-cols-4 gap-2">
                      {LAYOUT_GRID_OPTIONS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeLayout(m)}
                          className={`py-2.5 rounded-xl border font-mono-tabular text-xs font-semibold ${
                            layout === m
                              ? 'border-[#2962FF] bg-[#2962FF]/15 text-[#2962FF]'
                              : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-500 mb-2">Sync Across Charts</div>
                    <div className="space-y-1">
                      {(
                        [
                          { key: 'symbol', label: 'Symbol' },
                          { key: 'interval', label: 'Interval (Timeframe)' },
                          { key: 'crosshair', label: 'Crosshair' },
                          { key: 'time', label: 'Time' },
                          { key: 'drawings', label: 'Drawings (Same Symbol)' },
                        ] as const
                      ).map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] text-xs font-medium cursor-pointer"
                        >
                          <span>{item.label}</span>
                          <input
                            type="checkbox"
                            checked={sync[item.key]}
                            onChange={() => onToggleSync(item.key)}
                            className="accent-[#2962FF] w-4 h-4"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-500 mb-2">Saved Named Layouts</div>
                    <div className="flex gap-2 mb-2">
                      <input
                        type="text"
                        value={layoutName}
                        onChange={(e) => setLayoutName(e.target.value)}
                        placeholder="Layout name..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-xs"
                      />
                      <button
                        type="button"
                        disabled={!layoutName.trim()}
                        onClick={() => {
                          onSaveNamedLayout(layoutName.trim());
                          setLayoutName('');
                        }}
                        className="px-3 py-2 rounded-xl bg-[#2962FF] text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" /> Save
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {namedLayouts.map((nl) => (
                        <div
                          key={nl.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onLoadNamedLayout(nl.id);
                              onClose();
                            }}
                            className="flex-1 text-left font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2"
                          >
                            <FolderOpen className="w-3.5 h-3.5 text-[#2962FF]" />
                            {nl.name} ({nl.layout})
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteNamedLayout(nl.id)}
                            className="p-1 text-slate-400 hover:text-[#F23645]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
