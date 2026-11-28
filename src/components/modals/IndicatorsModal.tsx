import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Code2,
  Layers,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChartSlotConfig,
  CustomScript,
  IndicatorId,
  IndicatorInstance,
  IndicatorSource,
  IndicatorTemplate,
} from '../../types/trading';
import { INDICATOR_CATALOG, type IndicatorCatalogItem } from '../../engine/indicators';

interface IndicatorsModalProps {
  open: boolean;
  activeSlot: ChartSlotConfig;
  customScripts: CustomScript[];
  templates: IndicatorTemplate[];
  favoriteIndicators: IndicatorId[];
  onClose: () => void;
  onAddIndicator: (ind: IndicatorInstance) => void;
  onToggleCustomScript: (scriptId: string) => void;
  onToggleFavoriteIndicator: (id: IndicatorId) => void;
  onSaveTemplate: (name: string) => void;
  onApplyTemplate: (tpl: IndicatorTemplate) => void;
  onDeleteTemplate: (id: string) => void;
}

const SOURCE_OPTIONS: { value: IndicatorSource; label: string }[] = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: '(H + L) / 2' },
  { value: 'hlc3', label: '(H + L + C) / 3' },
  { value: 'ohlc4', label: '(O + H + L + C) / 4' },
];

const TF_VISIBILITY_OPTIONS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

type PrimaryTab = 'Favorites' | 'My scripts' | 'Technicals' | 'Templates';

export const IndicatorsModal: React.FC<IndicatorsModalProps> = ({
  open,
  activeSlot,
  customScripts,
  templates,
  favoriteIndicators,
  onClose,
  onAddIndicator,
  onToggleCustomScript,
  onToggleFavoriteIndicator,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}) => {
  const [query, setQuery] = useState('');
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('Technicals');
  const [subCat, setSubCat] = useState<'All' | 'Trend' | 'Momentum' | 'Volatility' | 'Volume'>('All');
  const [configuring, setConfiguring] = useState<IndicatorCatalogItem | null>(null);
  const [paramDraft, setParamDraft] = useState<Record<string, number>>({});
  const [colorDraft, setColorDraft] = useState('#2962FF');
  const [secondaryColorDraft, setSecondaryColorDraft] = useState('#60A5FA');
  const [lineWidthDraft, setLineWidthDraft] = useState(1.6);
  const [sourceDraft, setSourceDraft] = useState<IndicatorSource>('close');
  const [commitOnCloseDraft, setCommitOnCloseDraft] = useState(false);
  const [tfVisibilityDraft, setTfVisibilityDraft] = useState<string[] | 'all'>('all');
  const [templateNameDraft, setTemplateNameDraft] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDICATOR_CATALOG.filter((item) => {
      if (primaryTab === 'Favorites' && !favoriteIndicators.includes(item.id)) return false;
      if (primaryTab === 'Technicals' && subCat !== 'All' && item.category !== subCat) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [query, primaryTab, subCat, favoriteIndicators]);

  if (!open) return null;

  const handleQuickAdd = (
    item: IndicatorCatalogItem,
    custom?: {
      params: Record<string, number>;
      color: string;
      secondaryColor?: string;
      lineWidth: number;
      source: IndicatorSource;
      commitOnClose: boolean;
      visibleTimeframes: string[] | 'all';
    }
  ) => {
    onAddIndicator({
      id: `ind_${item.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      indicatorId: item.id,
      name: item.shortName,
      pane: item.pane,
      visible: true,
      params: custom?.params || { ...item.defaultParams },
      color: custom?.color || item.defaultColor,
      secondaryColor: custom?.secondaryColor ?? item.secondaryColor,
      lineWidth: custom?.lineWidth ?? 1.6,
      source: custom?.source ?? 'close',
      commitOnClose: custom?.commitOnClose ?? false,
      visibleTimeframes: custom?.visibleTimeframes ?? 'all',
    });
    setConfiguring(null);
  };

  const showCatalog = primaryTab === 'Technicals' || primaryTab === 'Favorites' || query.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center min-[600px]:items-start min-[600px]:pt-12 bg-black/55 backdrop-blur-[1px] min-[600px]:p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full min-[600px]:max-w-2xl min-[600px]:rounded-2xl bg-white dark:bg-[#131722] min-[600px]:border border-slate-200 dark:border-[#2A3447] shadow-2xl overflow-hidden flex flex-col min-[600px]:max-h-[82vh]"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#1E2634]">
          <span className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Indicators, metrics & strategies
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-[#1E2634] flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search RSI, EMA, MACD, Bollinger, Ichimoku, Supertrend, OBV..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="text-slate-400 hover:text-slate-600">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Primary Tabs: Personal & Built-in groups */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-200 dark:border-[#1E2634] overflow-x-auto no-scrollbar">
          {(['Favorites', 'My scripts', 'Technicals', 'Templates'] as PrimaryTab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setPrimaryTab(tab);
                setConfiguring(null);
              }}
              className={`px-3 py-1.5 text-xs rounded-full whitespace-nowrap transition-colors ${
                primaryTab === tab
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                  : 'text-slate-600 dark:text-[#8A94A6] hover:bg-slate-100 dark:hover:bg-[#191F2D]'
              }`}
            >
              {tab}
              {tab === 'Favorites' && favoriteIndicators.length > 0 ? ` (${favoriteIndicators.length})` : ''}
            </button>
          ))}
        </div>

        {/* Technicals Sub-Filter Chips */}
        {primaryTab === 'Technicals' && !configuring && (
          <div className="flex items-center gap-1.5 px-4 py-1.5 border-b border-slate-100 dark:border-[#1E2634]/60 bg-slate-50/70 dark:bg-[#0B0E14]/50 overflow-x-auto no-scrollbar">
            {(['All', 'Trend', 'Momentum', 'Volatility', 'Volume'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSubCat(cat)}
                className={`px-2.5 py-1 text-[11px] rounded whitespace-nowrap ${
                  subCat === cat
                    ? 'bg-[#2962FF] text-white font-medium'
                    : 'text-slate-500 dark:text-[#8A94A6] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {configuring ? (
          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {configuring.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#8A94A6]">
                  {configuring.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfiguring(null)}
                className="text-xs text-[#2962FF] hover:underline"
              >
                Back to list
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {Object.entries(paramDraft).map(([k, v]) => (
                <label key={k} className="text-slate-600 dark:text-[#8A94A6] capitalize">
                  {k}
                  <input
                    type="number"
                    step="any"
                    value={v}
                    onChange={(e) =>
                      setParamDraft((prev) => ({
                        ...prev,
                        [k]: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                  />
                </label>
              ))}

              <label className="text-slate-600 dark:text-[#8A94A6]">
                Input Source (or Indicator-on-Indicator)
                <select
                  value={sourceDraft}
                  onChange={(e) => setSourceDraft(e.target.value as IndicatorSource)}
                  className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                >
                  {SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  {activeSlot.indicators.length > 0 && (
                    <optgroup label="Active Chart Indicators">
                      {activeSlot.indicators.map((existing) => (
                        <option key={existing.id} value={existing.id}>
                          {existing.name} ({Object.values(existing.params).join(', ') || 'series'})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              <label className="text-slate-600 dark:text-[#8A94A6]">
                Line Width
                <select
                  value={lineWidthDraft}
                  onChange={(e) => setLineWidthDraft(Number(e.target.value))}
                  className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                >
                  {[1, 1.5, 2, 3, 4].map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-slate-600 dark:text-[#8A94A6]">
                Primary Color
                <input
                  type="color"
                  value={colorDraft}
                  onChange={(e) => setColorDraft(e.target.value)}
                  className="mt-1 block w-full h-8 rounded border border-slate-200 dark:border-[#1E2634] bg-transparent cursor-pointer"
                />
              </label>

              {configuring.secondaryColor && (
                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Secondary Color
                  <input
                    type="color"
                    value={secondaryColorDraft}
                    onChange={(e) => setSecondaryColorDraft(e.target.value)}
                    className="mt-1 block w-full h-8 rounded border border-slate-200 dark:border-[#1E2634] bg-transparent cursor-pointer"
                  />
                </label>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={commitOnCloseDraft}
                onChange={(e) => setCommitOnCloseDraft(e.target.checked)}
                className="accent-[#2962FF]"
              />
              Commit on Bar Close only (avoid intra-bar flicker on live ticks)
            </label>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#8A94A6]">Timeframe Visibility</span>
                <button
                  type="button"
                  onClick={() =>
                    setTfVisibilityDraft((prev) =>
                      prev === 'all' ? [activeSlot.timeframe] : 'all'
                    )
                  }
                  className="text-[#2962FF] hover:underline"
                >
                  {tfVisibilityDraft === 'all' ? 'All Timeframes' : 'Custom Selection'}
                </button>
              </div>
              {tfVisibilityDraft !== 'all' && (
                <div className="flex flex-wrap gap-1.5">
                  {TF_VISIBILITY_OPTIONS.map((tf) => {
                    const checked = tfVisibilityDraft.includes(tf);
                    return (
                      <button
                        key={tf}
                        type="button"
                        onClick={() =>
                          setTfVisibilityDraft((prev) => {
                            const arr = Array.isArray(prev) ? prev : [];
                            return checked
                              ? arr.filter((t) => t !== tf)
                              : [...arr, tf];
                          })
                        }
                        className={`px-2 py-1 rounded text-[11px] font-mono-tabular border ${
                          checked
                            ? 'bg-[#2962FF] text-white border-[#2962FF]'
                            : 'border-slate-200 dark:border-[#2A3447] text-slate-500'
                        }`}
                      >
                        {tf}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#1E2634]">
              <button
                type="button"
                onClick={() => setConfiguring(null)}
                className="px-3 py-1.5 text-xs text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  handleQuickAdd(configuring, {
                    params: paramDraft,
                    color: colorDraft,
                    secondaryColor: configuring.secondaryColor ? secondaryColorDraft : undefined,
                    lineWidth: lineWidthDraft,
                    source: sourceDraft,
                    commitOnClose: commitOnCloseDraft,
                    visibleTimeframes: tfVisibilityDraft,
                  })
                }
                className="px-4 py-1.5 rounded bg-[#2962FF] text-white text-xs font-semibold hover:bg-[#1E53E5]"
              >
                Apply to Chart
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2634]/70">
            {primaryTab === 'Templates' && (
              <div className="p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={templateNameDraft}
                    onChange={(e) => setTemplateNameDraft(e.target.value)}
                    placeholder="Save active chart indicators as template..."
                    className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={!templateNameDraft.trim() || activeSlot.indicators.length === 0}
                    onClick={() => {
                      onSaveTemplate(templateNameDraft.trim());
                      setTemplateNameDraft('');
                    }}
                    className="flex items-center gap-1 px-3 py-2 rounded-lg bg-[#2962FF] text-white text-xs font-semibold disabled:opacity-40"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save Current
                  </button>
                </div>

                <div className="space-y-1.5">
                  {templates.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      Add indicators to your chart, then save them as a reusable template here.
                    </div>
                  ) : (
                    templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-[#2962FF]" />
                            {tpl.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-[#8A94A6] truncate">
                            {tpl.indicators.map((i) => i.name).join(' · ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onApplyTemplate(tpl);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded bg-[#2962FF]/15 text-[#2962FF] text-xs font-semibold hover:bg-[#2962FF] hover:text-white"
                          >
                            Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTemplate(tpl.id)}
                            className="p-1 text-slate-400 hover:text-[#F23645]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {primaryTab === 'My scripts' &&
              customScripts.map((sc) => {
                const enabled = sc.enabledOnSlots.includes(activeSlot.id);
                return (
                  <div
                    key={sc.id}
                    onClick={() => onToggleCustomScript(sc.id)}
                    className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#191F2D]"
                  >
                    <div className="flex items-center gap-2.5">
                      <Code2 className="w-4 h-4 text-purple-400 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          {sc.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#8A94A6]">
                          Custom Pine Script
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded ${
                        enabled ? 'bg-[#089981]/15 text-[#089981]' : 'bg-[#2962FF]/10 text-[#2962FF]'
                      }`}
                    >
                      {enabled ? 'Active' : 'Apply'}
                    </span>
                  </div>
                );
              })}

            {showCatalog &&
              (filtered.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  {primaryTab === 'Favorites'
                    ? 'Tap the star icon on any Technical indicator to pin it to Favorites.'
                    : 'No matching indicators found.'}
                </div>
              ) : (
                filtered.map((item) => {
                  const isFav = favoriteIndicators.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-[#191F2D]"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleFavoriteIndicator(item.id)}
                        title={isFav ? 'Remove from Favorites' : 'Add to Favorites'}
                        className="p-1 mr-2 text-slate-300 dark:text-white/20 hover:text-amber-400"
                      >
                        <Star
                          className={`w-4 h-4 ${isFav ? 'text-amber-400' : ''}`}
                          fill={isFav ? 'currentColor' : 'none'}
                        />
                      </button>
                      <div
                        onClick={() => handleQuickAdd(item)}
                        className="flex-1 flex items-center gap-2.5 cursor-pointer min-w-0 pr-3"
                      >
                        <Activity className="w-4 h-4 text-[#2962FF] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-[#8A94A6] truncate">
                            {item.category} · {item.pane === 'main' ? 'Overlay' : 'Sub-pane'} —{' '}
                            {item.description}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setConfiguring(item);
                            setParamDraft({ ...item.defaultParams });
                            setColorDraft(item.defaultColor);
                            setSecondaryColorDraft(item.secondaryColor || '#60A5FA');
                            setLineWidthDraft(1.6);
                            setSourceDraft('close');
                            setCommitOnCloseDraft(false);
                            setTfVisibilityDraft('all');
                          }}
                          className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-[#2A3447] text-slate-600 dark:text-slate-300 hover:border-[#2962FF]"
                        >
                          Config
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(item)}
                          className="p-1.5 rounded bg-[#2962FF]/10 text-[#2962FF] hover:bg-[#2962FF] hover:text-white transition-colors"
                          title="Add Indicator"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
