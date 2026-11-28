import React, { useState } from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import type { ChartSettings, ChartTimezone } from '../../types/trading';
import { DEFAULT_CHART_SETTINGS } from '../../utils/storage';

interface ChartSettingsModalProps {
  open: boolean;
  settings: ChartSettings;
  isDark: boolean;
  onChange: (next: ChartSettings) => void;
  onClose: () => void;
}

type SettingsTab = 'symbol' | 'status' | 'scales' | 'canvas';

export const ChartSettingsModal: React.FC<ChartSettingsModalProps> = ({
  open,
  settings,
  isDark,
  onChange,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('symbol');

  if (!open) return null;

  const update = (patch: Partial<ChartSettings>) => onChange({ ...settings, ...patch });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-3"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#1E2634]">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#2962FF]" />
            <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              Chart Settings
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 py-2 border-b border-slate-200 dark:border-[#1E2634] overflow-x-auto">
          {(
            [
              { id: 'symbol', label: 'Symbol' },
              { id: 'status', label: 'Status Line' },
              { id: 'scales', label: 'Scales' },
              { id: 'canvas', label: 'Canvas' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1 text-xs rounded whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-[#2962FF] text-white font-semibold'
                  : 'text-slate-600 dark:text-[#8A94A6] hover:bg-slate-100 dark:hover:bg-[#191F2D]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {tab === 'symbol' && (
            <>
              <div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-[#8A94A6] mb-2">
                  Candle Colors
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2 p-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]">
                    <div className="font-semibold text-[#089981]">Bullish</div>
                    {(
                      [
                        { key: 'bullBody', label: 'Body' },
                        { key: 'bullBorder', label: 'Border' },
                        { key: 'bullWick', label: 'Wick' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key} className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                        <span>{item.label}</span>
                        <input
                          type="color"
                          value={settings[item.key]}
                          onChange={(e) => update({ [item.key]: e.target.value })}
                          className="w-7 h-5 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="space-y-2 p-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]">
                    <div className="font-semibold text-[#F23645]">Bearish</div>
                    {(
                      [
                        { key: 'bearBody', label: 'Body' },
                        { key: 'bearBorder', label: 'Border' },
                        { key: 'bearWick', label: 'Wick' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key} className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                        <span>{item.label}</span>
                        <input
                          type="color"
                          value={settings[item.key]}
                          onChange={(e) => update({ [item.key]: e.target.value })}
                          className="w-7 h-5 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Precision
                  <select
                    value={String(settings.precisionMode)}
                    onChange={(e) =>
                      update({
                        precisionMode: e.target.value === 'auto' ? 'auto' : Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                  >
                    <option value="auto">Default (Exchange Precision)</option>
                    {[0, 1, 2, 3, 4, 5, 6, 8].map((p) => (
                      <option key={p} value={p}>
                        {p} decimals
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Timezone
                  <select
                    value={settings.timezone}
                    onChange={(e) => update({ timezone: e.target.value as ChartTimezone })}
                    className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                  >
                    <option value="local">Local Browser Time</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">New York (ET)</option>
                    <option value="Europe/London">London (GMT/BST)</option>
                    <option value="Asia/Tokyo">Tokyo (JST)</option>
                  </select>
                </label>
              </div>
            </>
          )}

          {tab === 'status' && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-[#8A94A6]">
                Top-Left Legend Elements
              </div>
              {(
                [
                  { key: 'showSymbol', label: 'Symbol Title & Exchange Status' },
                  { key: 'showOHLC', label: 'Open / High / Low / Close Values' },
                  { key: 'showChange', label: 'Bar Change Value & Percentage' },
                  { key: 'showVolume', label: 'Bar Volume / Ticks' },
                  { key: 'showIndicators', label: 'Indicator Titles & Values' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between py-1.5 px-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] cursor-pointer text-slate-800 dark:text-slate-200"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={settings.statusLine[item.key]}
                    onChange={() =>
                      update({
                        statusLine: {
                          ...settings.statusLine,
                          [item.key]: !settings.statusLine[item.key],
                        },
                      })
                    }
                    className="accent-[#2962FF]"
                  />
                </label>
              ))}
            </div>
          )}

          {tab === 'scales' && (
            <div className="space-y-3">
              <label className="block text-slate-600 dark:text-[#8A94A6]">
                Price Scale Position
                <select
                  value={settings.scales.side}
                  onChange={(e) =>
                    update({
                      scales: { ...settings.scales, side: e.target.value as 'right' | 'left' },
                    })
                  }
                  className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                >
                  <option value="right">Right Axis (Standard)</option>
                  <option value="left">Left Axis</option>
                </select>
              </label>

              {(
                [
                  { key: 'invert', label: 'Invert Price Scale' },
                  { key: 'showLastPriceLine', label: 'Show Last Price Horizontal Line' },
                  { key: 'showLastPriceLabel', label: 'Show Last Price Label on Axis' },
                  { key: 'showCountdown', label: 'Show Countdown to Bar Close' },
                  { key: 'showHighLow', label: 'Show Visible High / Low Price Markers' },
                  { key: 'showIndicatorLabels', label: 'Show Indicator Last Value Labels on Axis' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between py-1.5 px-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] cursor-pointer text-slate-800 dark:text-slate-200"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={settings.scales[item.key]}
                    onChange={() =>
                      update({
                        scales: { ...settings.scales, [item.key]: !settings.scales[item.key] },
                      })
                    }
                    className="accent-[#2962FF]"
                  />
                </label>
              ))}
            </div>
          )}

          {tab === 'canvas' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Grid Lines
                  <select
                    value={settings.canvas.gridStyle}
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          gridStyle: e.target.value as ChartSettings['canvas']['gridStyle'],
                        },
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                  >
                    <option value="both">Vertical & Horizontal</option>
                    <option value="vert">Vertical Only</option>
                    <option value="horiz">Horizontal Only</option>
                    <option value="none">None</option>
                  </select>
                </label>

                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Crosshair Line Style
                  <select
                    value={settings.canvas.crosshairStyle}
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          crosshairStyle: e.target.value as 'dashed' | 'solid' | 'dotted',
                        },
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
                  >
                    <option value="dashed">Dashed</option>
                    <option value="solid">Solid</option>
                    <option value="dotted">Dotted</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Top Margin (%)
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={settings.canvas.topMarginPct}
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          topMarginPct: Math.max(0, Math.min(40, Number(e.target.value) || 0)),
                        },
                      })
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                  />
                </label>

                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Bottom Margin (%)
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={settings.canvas.bottomMarginPct}
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          bottomMarginPct: Math.max(0, Math.min(40, Number(e.target.value) || 0)),
                        },
                      })
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                  />
                </label>

                <label className="text-slate-600 dark:text-[#8A94A6]">
                  Right Offset (Bars)
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={settings.canvas.rightOffsetBars}
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          rightOffsetBars: Math.max(0, Math.min(40, Number(e.target.value) || 0)),
                        },
                      })
                    }
                    className="mt-1 w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white font-mono-tabular"
                  />
                </label>
              </div>

              <label className="flex items-center justify-between py-1.5 px-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] cursor-pointer text-slate-800 dark:text-slate-200">
                <span>Show Symbol Watermark</span>
                <input
                  type="checkbox"
                  checked={settings.canvas.showWatermark}
                  onChange={() =>
                    update({
                      canvas: { ...settings.canvas, showWatermark: !settings.canvas.showWatermark },
                    })
                  }
                  className="accent-[#2962FF]"
                />
              </label>

              <div className="flex items-center justify-between py-1.5 px-2.5 rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14]">
                <span className="text-slate-800 dark:text-slate-200">
                  {isDark ? 'Custom Dark Canvas Background' : 'Custom Light Canvas Background'}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      isDark
                        ? settings.canvas.customBgDark || '#0B0E14'
                        : settings.canvas.customBgLight || '#FFFFFF'
                    }
                    onChange={(e) =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          [isDark ? 'customBgDark' : 'customBgLight']: e.target.value,
                        },
                      })
                    }
                    className="w-7 h-5 rounded cursor-pointer bg-transparent border-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        canvas: {
                          ...settings.canvas,
                          customBgDark: undefined,
                          customBgLight: undefined,
                        },
                      })
                    }
                    className="text-[11px] text-[#2962FF] hover:underline"
                  >
                    Default
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-[#1E2634] flex items-center justify-between">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CHART_SETTINGS)}
            className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-[#F23645]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#2962FF] text-white text-xs font-semibold hover:bg-[#1E53E5]"
          >
            Apply & Close
          </button>
        </div>
      </div>
    </div>
  );
};
