import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Calendar,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Move3d,
  PenLine,
  RotateCcw,
  ScrollText,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ChartSettings, ChartTimezone } from '../../types/trading';
import { DEFAULT_CHART_SETTINGS } from '../../utils/storage';

interface ChartSettingsModalProps {
  open: boolean;
  settings: ChartSettings;
  isDark: boolean;
  onChange: (next: ChartSettings) => void;
  onClose: () => void;
}

type Section = 'symbol' | 'status' | 'scales' | 'canvas' | 'trading' | 'alerts' | 'events';

const SECTIONS: { id: Section; label: string; hint: string; icon: React.ReactNode }[] = [
  { id: 'symbol', label: 'Symbol', hint: 'Candles, borders, wicks, precision, timezone', icon: <CandlestickChart className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'status', label: 'Status line', hint: 'Title, market status, OHLC, volume, indicators', icon: <ScrollText className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'scales', label: 'Scales and lines', hint: 'Scale labels, text size, colors, countdown', icon: <Move3d className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'canvas', label: 'Canvas', hint: 'Background, grid, crosshair, watermark, margins', icon: <PenLine className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'trading', label: 'Trading', hint: 'Buy/sell buttons, positions, orders, executions', icon: <TrendingUp className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'alerts', label: 'Alerts', hint: 'Alert lines, active filter, line color', icon: <Bell className="w-5 h-5" strokeWidth={1.6} /> },
  { id: 'events', label: 'Events', hint: 'Session breaks & global market sessions', icon: <Calendar className="w-5 h-5" strokeWidth={1.6} /> },
];

const field =
  'rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13.5px] text-slate-900 outline-none transition-shadow focus:ring-2 focus:ring-[#2962FF]/40 dark:border-white/10 dark:bg-white/[0.05] dark:text-white';

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mb-5">
    <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-400 dark:text-white/35">
      {title}
    </h3>
    <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">{children}</div>
  </section>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-[46px] items-center justify-between gap-4 py-1.5">
    <span className="text-[14px] text-slate-800 dark:text-white/90">{label}</span>
    <div className="shrink-0">{children}</div>
  </div>
);

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({ label, checked, onChange }) => (
  <Row label={label}>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 rounded-full transition-colors duration-200 ${checked ? 'bg-[#2962FF]' : 'bg-slate-300 dark:bg-white/15'}`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all duration-200 ${checked ? 'left-[22px]' : 'left-0.5'}`}
      />
    </button>
  </Row>
);

function Select<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Row label={props.label}>
      <select value={String(props.value)} onChange={(e) => props.onChange(e.target.value)} className={`${field} min-w-[148px]`}>
        {props.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

const Color: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <Row label={label}>
    <label className="relative block h-8 w-12 cursor-pointer overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
      <span className="absolute inset-0" style={{ background: value }} />
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  </Row>
);

const DualColorRow: React.FC<{
  label: string;
  checked: boolean;
  onToggle: (v: boolean) => void;
  bullColor: string;
  bearColor: string;
  onBullChange: (v: string) => void;
  onBearChange: (v: string) => void;
}> = ({ label, checked, onToggle, bullColor, bearColor, onBullChange, onBearChange }) => (
  <Row label={label}>
    <div className="flex items-center gap-2">
      <label className="relative block h-7 w-7 cursor-pointer overflow-hidden rounded-lg border border-slate-200 dark:border-white/15" title="Bullish Color">
        <span className="absolute inset-0" style={{ background: bullColor }} />
        <input type="color" value={bullColor} onChange={(e) => onBullChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
      <label className="relative block h-7 w-7 cursor-pointer overflow-hidden rounded-lg border border-slate-200 dark:border-white/15" title="Bearish Color">
        <span className="absolute inset-0" style={{ background: bearColor }} />
        <input type="color" value={bearColor} onChange={(e) => onBearChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onToggle(!checked)}
        className={`relative h-7 w-12 rounded-full transition-colors duration-200 ${checked ? 'bg-[#2962FF]' : 'bg-slate-300 dark:bg-white/15'}`}
      >
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all duration-200 ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  </Row>
);

const NumberField: React.FC<{ label: string; unit: string; value: number; min: number; max: number; onChange: (n: number) => void }> = ({
  label, unit, value, min, max, onChange,
}) => (
  <Row label={label}>
    <div className="flex items-center gap-2">
      <input
        type="number"
        inputMode="numeric"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || 0)))}
        className={`${field} w-20 text-right font-mono-tabular`}
      />
      <span className="w-9 text-[12.5px] text-slate-400 dark:text-white/40">{unit}</span>
    </div>
  </Row>
);

export const ChartSettingsModal: React.FC<ChartSettingsModalProps> = ({ open, settings, isDark, onChange, onClose }) => {
  const [draft, setDraft] = useState<ChartSettings>(settings);
  const [section, setSection] = useState<Section | null>(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setSection(null);
      setMenu(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (patch: Partial<ChartSettings>) => setDraft((d) => ({ ...d, ...patch }));
  const setScales = (patch: Partial<ChartSettings['scales']>) => setDraft((d) => ({ ...d, scales: { ...d.scales, ...patch } }));
  const setCanvas = (patch: Partial<ChartSettings['canvas']>) => setDraft((d) => ({ ...d, canvas: { ...d.canvas, ...patch } }));
  const setStatus = (patch: Partial<ChartSettings['statusLine']>) => setDraft((d) => ({ ...d, statusLine: { ...d.statusLine, ...patch } }));
  const setTrading = (patch: Partial<NonNullable<ChartSettings['trading']>>) =>
    setDraft((d) => ({
      ...d,
      trading: { ...(DEFAULT_CHART_SETTINGS.trading!), ...(d.trading || {}), ...patch },
    }));
  const setAlerts = (patch: Partial<NonNullable<ChartSettings['alertsSettings']>>) =>
    setDraft((d) => ({
      ...d,
      alertsSettings: { ...(DEFAULT_CHART_SETTINGS.alertsSettings!), ...(d.alertsSettings || {}), ...patch },
    }));
  const setEvents = (patch: Partial<NonNullable<ChartSettings['events']>>) =>
    setDraft((d) => ({
      ...d,
      events: { ...(DEFAULT_CHART_SETTINGS.events!), ...(d.events || {}), ...patch },
    }));

  const apply = () => {
    onChange(draft);
    onClose();
  };

  const current = SECTIONS.find((s) => s.id === section);
  const trading = draft.trading || DEFAULT_CHART_SETTINGS.trading!;
  const alertsCfg = draft.alertsSettings || DEFAULT_CHART_SETTINGS.alertsSettings!;
  const eventsCfg = draft.events || DEFAULT_CHART_SETTINGS.events!;

  const watermarkVal = draft.canvas.watermarkMode ?? (draft.canvas.showWatermark ? 'always' : 'off');

  const body = () => {
    if (section === 'symbol')
      return (
        <>
          <Group title="Candles">
            <DualColorRow
              label="Body"
              checked={draft.showBody !== false}
              onToggle={(v) => set({ showBody: v })}
              bullColor={draft.bullBody}
              bearColor={draft.bearBody}
              onBullChange={(v) => set({ bullBody: v })}
              onBearChange={(v) => set({ bearBody: v })}
            />
            <DualColorRow
              label="Borders"
              checked={draft.showBorders !== false}
              onToggle={(v) => set({ showBorders: v })}
              bullColor={draft.bullBorder}
              bearColor={draft.bearBorder}
              onBullChange={(v) => set({ bullBorder: v })}
              onBearChange={(v) => set({ bearBorder: v })}
            />
            <DualColorRow
              label="Wicks"
              checked={draft.showWicks !== false}
              onToggle={(v) => set({ showWicks: v })}
              bullColor={draft.bullWick}
              bearColor={draft.bearWick}
              onBullChange={(v) => set({ bullWick: v })}
              onBearChange={(v) => set({ bearWick: v })}
            />
            <Toggle
              label="Color bars based on previous close"
              checked={Boolean(draft.colorBarsBasedOnPrevClose)}
              onChange={(v) => set({ colorBarsBasedOnPrevClose: v })}
            />
          </Group>
          <Group title="Data & time">
            <Select
              label="Precision"
              value={String(draft.precisionMode)}
              options={[{ value: 'auto', label: 'Default' }, ...[0, 1, 2, 3, 4, 5, 6, 8].map((p) => ({ value: String(p), label: `${p} decimals` }))]}
              onChange={(v) => set({ precisionMode: v === 'auto' ? 'auto' : Number(v) })}
            />
            <Select
              label="Time zone"
              value={draft.timezone}
              options={[
                { value: 'local', label: 'Local time' },
                { value: 'UTC', label: 'UTC' },
                { value: 'America/New_York', label: 'New York (EST/EDT)' },
                { value: 'Europe/London', label: 'London (GMT/BST)' },
                { value: 'Asia/Tokyo', label: 'Tokyo (JST)' },
              ]}
              onChange={(v) => set({ timezone: v as ChartTimezone })}
            />
          </Group>
        </>
      );
    if (section === 'status')
      return (
        <>
          <Group title="Symbol">
            <Toggle label="Title" checked={draft.statusLine.showSymbol} onChange={(v) => setStatus({ showSymbol: v })} />
            <Select
              label="Title display"
              value={draft.statusLine.showTitleMode || 'description'}
              options={[
                { value: 'description', label: 'Description' },
                { value: 'ticker', label: 'Ticker' },
              ]}
              onChange={(v) => setStatus({ showTitleMode: v as 'description' | 'ticker' })}
            />
            <Toggle
              label="Open market status"
              checked={draft.statusLine.showMarketStatus !== false}
              onChange={(v) => setStatus({ showMarketStatus: v })}
            />
          </Group>
          <Group title="Values & studies">
            <Toggle label="OHLC values" checked={draft.statusLine.showOHLC} onChange={(v) => setStatus({ showOHLC: v })} />
            <Toggle label="Bar change values" checked={draft.statusLine.showChange} onChange={(v) => setStatus({ showChange: v })} />
            <Toggle label="Volume" checked={draft.statusLine.showVolume} onChange={(v) => setStatus({ showVolume: v })} />
            <Toggle label="Indicator titles & values" checked={draft.statusLine.showIndicators} onChange={(v) => setStatus({ showIndicators: v })} />
          </Group>
        </>
      );
    if (section === 'scales')
      return (
        <>
          <Group title="Price scale">
            <Select
              label="Scales placement"
              value={draft.scales.side}
              options={[{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }]}
              onChange={(v) => setScales({ side: v as 'left' | 'right' })}
            />
            <Toggle label="Invert scale" checked={draft.scales.invert} onChange={(v) => setScales({ invert: v })} />
            <Select
              label="Text size"
              value={String(draft.scales.textSize ?? 11)}
              options={[
                { value: '10', label: '10px (Compact)' },
                { value: '11', label: '11px (Default)' },
                { value: '12', label: '12px (Medium)' },
                { value: '13', label: '13px (Large)' },
              ]}
              onChange={(v) => setScales({ textSize: Number(v) })}
            />
            <Color
              label="Scale lines"
              value={draft.scales.scaleLineColor || (isDark ? '#1e2634' : '#e2e8f0')}
              onChange={(v) => setScales({ scaleLineColor: v })}
            />
            <Color
              label="Scale text"
              value={draft.scales.scaleTextColor || (isDark ? '#8a94a6' : '#64748b')}
              onChange={(v) => setScales({ scaleTextColor: v })}
            />
          </Group>
          <Group title="Price labels & lines">
            <Toggle label="Last price line" checked={draft.scales.showLastPriceLine} onChange={(v) => setScales({ showLastPriceLine: v })} />
            <Toggle label="Last price label" checked={draft.scales.showLastPriceLabel} onChange={(v) => setScales({ showLastPriceLabel: v })} />
            <Toggle label="Symbol name label" checked={Boolean(draft.scales.showSymbolNameLabel)} onChange={(v) => setScales({ showSymbolNameLabel: v })} />
            <Toggle label="High and low labels" checked={draft.scales.showHighLow} onChange={(v) => setScales({ showHighLow: v })} />
            <Toggle label="Indicator name & value labels" checked={draft.scales.showIndicatorLabels} onChange={(v) => setScales({ showIndicatorLabels: v })} />
            <Toggle label="Countdown to bar close" checked={draft.scales.showCountdown} onChange={(v) => setScales({ showCountdown: v })} />
            <Toggle label="Plus (+) quick alert button" checked={draft.scales.showPlusButton !== false} onChange={(v) => setScales({ showPlusButton: v })} />
          </Group>
        </>
      );
    if (section === 'canvas')
      return (
        <>
          <Group title="Chart basic styles">
            <Color
              label="Background"
              value={(isDark ? draft.canvas.customBgDark : draft.canvas.customBgLight) ?? (isDark ? '#0b0e14' : '#ffffff')}
              onChange={(v) => setCanvas(isDark ? { customBgDark: v } : { customBgLight: v })}
            />
            <Select
              label="Grid lines"
              value={draft.canvas.gridStyle}
              options={[
                { value: 'both', label: 'Vertical & horizontal' },
                { value: 'vert', label: 'Vertical only' },
                { value: 'horiz', label: 'Horizontal only' },
                { value: 'none', label: 'Hidden' },
              ]}
              onChange={(v) => setCanvas({ gridStyle: v as ChartSettings['canvas']['gridStyle'] })}
            />
            <Select
              label="Crosshair"
              value={draft.canvas.crosshairStyle}
              options={[
                { value: 'dashed', label: 'Dashed' },
                { value: 'solid', label: 'Solid' },
                { value: 'dotted', label: 'Dotted' },
              ]}
              onChange={(v) => setCanvas({ crosshairStyle: v as ChartSettings['canvas']['crosshairStyle'] })}
            />
            <Select
              label="Watermark"
              value={watermarkVal}
              options={[
                { value: 'always', label: 'Always visible' },
                { value: 'replay', label: 'Replay mode only' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(v) =>
                setCanvas({
                  watermarkMode: v as 'replay' | 'always' | 'off',
                  showWatermark: v !== 'off',
                })
              }
            />
            {watermarkVal !== 'off' && (
              <>
                <Color
                  label="Watermark color"
                  value={draft.canvas.watermarkColor || (isDark ? '#94a3b8' : '#0f172a')}
                  onChange={(v) => setCanvas({ watermarkColor: v })}
                />
                <NumberField
                  label="Watermark opacity"
                  unit="%"
                  min={2}
                  max={35}
                  value={Math.round((draft.canvas.watermarkOpacity ?? 0.08) * 100)}
                  onChange={(n) => setCanvas({ watermarkOpacity: n / 100 })}
                />
              </>
            )}
          </Group>
          <Group title="Scales & margins">
            <Select
              label="Navigation buttons"
              value={draft.canvas.navButtonsMode || 'hover'}
              options={[
                { value: 'hover', label: 'Visible on mouse over' },
                { value: 'always', label: 'Always visible' },
                { value: 'never', label: 'Always invisible' },
              ]}
              onChange={(v) => setCanvas({ navButtonsMode: v as 'hover' | 'always' | 'never' })}
            />
            <NumberField label="Top margin" unit="%" min={0} max={40} value={draft.canvas.topMarginPct} onChange={(n) => setCanvas({ topMarginPct: n })} />
            <NumberField label="Bottom margin" unit="%" min={0} max={40} value={draft.canvas.bottomMarginPct} onChange={(n) => setCanvas({ bottomMarginPct: n })} />
            <NumberField label="Right margin" unit="bars" min={0} max={200} value={draft.canvas.rightOffsetBars} onChange={(n) => setCanvas({ rightOffsetBars: n })} />
          </Group>
        </>
      );
    if (section === 'trading')
      return (
        <Group title="General & appearance">
          <Toggle
            label="Buy/sell quick buttons"
            checked={trading.showBuySellButtons}
            onChange={(v) => setTrading({ showBuySellButtons: v })}
          />
          <Toggle
            label="Instant orders placement"
            checked={trading.instantOrderPlacement}
            onChange={(v) => setTrading({ instantOrderPlacement: v })}
          />
          <Toggle
            label="Positions on chart"
            checked={trading.showPositions}
            onChange={(v) => setTrading({ showPositions: v })}
          />
          <Toggle
            label="Orders on chart"
            checked={trading.showOrders}
            onChange={(v) => setTrading({ showOrders: v })}
          />
          <Toggle
            label="Executions markers"
            checked={trading.showExecutions}
            onChange={(v) => setTrading({ showExecutions: v })}
          />
          <Toggle
            label="Extend order & position lines"
            checked={trading.extendOrderLines}
            onChange={(v) => setTrading({ extendOrderLines: v })}
          />
        </Group>
      );
    if (section === 'alerts')
      return (
        <Group title="Chart alerts display">
          <Toggle
            label="Alert lines"
            checked={alertsCfg.showAlertLines}
            onChange={(v) => setAlerts({ showAlertLines: v })}
          />
          <Toggle
            label="Only active alerts"
            checked={alertsCfg.onlyActiveAlerts}
            onChange={(v) => setAlerts({ onlyActiveAlerts: v })}
          />
          <Color
            label="Alert line color"
            value={alertsCfg.alertLineColor || '#D97706'}
            onChange={(v) => setAlerts({ alertLineColor: v })}
          />
        </Group>
      );
    if (section === 'events')
      return (
        <Group title="Sessions & calendar">
          <Toggle
            label="Daily session breaks"
            checked={eventsCfg.showSessionBreaks}
            onChange={(v) => setEvents({ showSessionBreaks: v })}
          />
          <Toggle
            label="Global market sessions tracker"
            checked={eventsCfg.showEconomicSessions}
            onChange={(v) => setEvents({ showEconomicSessions: v })}
          />
        </Group>
      );
    return (
      <div className="space-y-1">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className="flex w-full items-center gap-4 rounded-2xl px-3 py-3.5 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-white/[0.04] dark:active:bg-white/[0.06]"
          >
            <span className="text-slate-700 dark:text-white/80">{s.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15.5px] font-medium text-slate-900 dark:text-white">{s.label}</span>
              <span className="block text-[12px] text-slate-400 dark:text-white/40 truncate">{s.hint}</span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-300 dark:text-white/25 shrink-0" />
          </button>
        ))}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/45 backdrop-blur-sm min-[600px]:items-center min-[600px]:p-4"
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
            className="relative flex w-full flex-col bg-white dark:bg-[#0f131b] min-[600px]:max-h-[88vh] min-[600px]:max-w-lg min-[600px]:rounded-3xl min-[600px]:border min-[600px]:border-slate-200 min-[600px]:shadow-2xl dark:min-[600px]:border-white/10"
          >
            <header className="flex items-center gap-2 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] border-b border-slate-100 dark:border-white/[0.06]">
              {section && (
                <button type="button" onClick={() => setSection(null)} aria-label="Back" className="-ml-1 rounded-full p-2 text-slate-700 active:scale-90 transition-transform dark:text-white/80">
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}
              <h2 className="flex-1 font-display text-[21px] font-bold tracking-tight text-slate-900 dark:text-white">
                {current ? current.label : 'Chart Settings'}
              </h2>
              <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-slate-500 active:scale-90 transition-transform dark:text-white/50">
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-3">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={section ?? 'root'}
                  initial={{ opacity: 0, x: section ? 16 : -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  {body()}
                </motion.div>
              </AnimatePresence>
            </div>

            <footer className="relative flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] dark:border-white/[0.07]">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenu((v) => !v)}
                  aria-label="Templates"
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 active:scale-95 transition-all dark:border-white/10 dark:text-white/70 dark:hover:bg-white/[0.05]"
                >
                  Template •••
                </button>
                {menu && (
                  <div className="absolute bottom-12 left-0 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-white/10 dark:bg-[#171c27] z-10">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({
                          ...DEFAULT_CHART_SETTINGS,
                          canvas: { ...DEFAULT_CHART_SETTINGS.canvas, customBgDark: '#0b0e14' },
                        });
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-slate-800 hover:bg-slate-50 dark:text-white/90 dark:hover:bg-white/[0.06]"
                    >
                      <Monitor className="w-4 h-4 text-[#2962FF]" /> TradingView Dark
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({
                          ...DEFAULT_CHART_SETTINGS,
                          canvas: { ...DEFAULT_CHART_SETTINGS.canvas, customBgLight: '#ffffff' },
                        });
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-slate-800 hover:bg-slate-50 dark:text-white/90 dark:hover:bg-white/[0.06]"
                    >
                      <Monitor className="w-4 h-4 text-amber-500" /> TradingView Light
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(DEFAULT_CHART_SETTINGS);
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-slate-800 hover:bg-slate-50 border-t border-slate-100 dark:border-white/[0.06] dark:text-white/90 dark:hover:bg-white/[0.06]"
                    >
                      <RotateCcw className="w-4 h-4" /> Apply defaults
                    </button>
                  </div>
                )}
              </div>
              <div className="flex gap-2.5">
                <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-5 py-2 text-[14px] font-medium text-slate-800 active:scale-95 transition-transform dark:border-white/20 dark:text-white">
                  Cancel
                </button>
                <button type="button" onClick={apply} className="rounded-xl bg-[#2962FF] px-6 py-2 text-[14px] font-semibold text-white active:scale-95 transition-transform hover:bg-[#1E53E5]">
                  Ok
                </button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
