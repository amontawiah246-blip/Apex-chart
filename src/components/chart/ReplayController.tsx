import React, { useState } from 'react';
import { Calendar, Crosshair, Layers, Pause, Play, Shuffle, SkipForward, X } from 'lucide-react';
import type { ChartTimezone, ReplayState } from '../../types/trading';
import { formatCurrency, formatFullTimestamp } from '../../utils/format';

interface ReplayControllerProps {
  replay: ReplayState;
  timezone: ChartTimezone;
  replayEquity: number;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onChangeSpeed: (speed: number) => void;
  onPickStart: () => void;
  onJumpToTime: (unixMs: number) => void;
  onJumpFirstBar: () => void;
  onJumpRandom: () => void;
  onToggleLowerTf: () => void;
  onExit: () => void;
}

export const ReplayController: React.FC<ReplayControllerProps> = ({
  replay,
  timezone,
  replayEquity,
  onTogglePlay,
  onStepForward,
  onChangeSpeed,
  onPickStart,
  onJumpToTime,
  onJumpFirstBar,
  onJumpRandom,
  onToggleLowerTf,
  onExit,
}) => {
  const [dateOpen, setDateOpen] = useState(false);
  const [dateInput, setDateInput] = useState('');

  if (!replay.active) return null;

  return (
    <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-40 max-w-[96vw] flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#191F2D] border border-[#2962FF]/50 shadow-xl select-none">
      <span className="px-1.5 py-0.5 rounded bg-[#2962FF] text-white text-[10px] font-display font-bold tracking-wide">
        REPLAY
      </span>

      <button
        type="button"
        onClick={onPickStart}
        title="Click a candle on the chart to jump"
        className={`flex items-center gap-1 px-2 py-1 text-xs rounded ${
          replay.pickingStart
            ? 'bg-[#2962FF] text-white'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#232B3D]'
        }`}
      >
        <Crosshair className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Pick Bar</span>
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setDateOpen((v) => !v)}
          title="Jump to Date / Time"
          className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#232B3D]"
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>
        {dateOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (dateInput) {
                onJumpToTime(new Date(dateInput).getTime());
                setDateOpen(false);
              }
            }}
            className="absolute bottom-9 left-0 p-2.5 rounded-lg bg-white dark:bg-[#131722] border border-slate-200 dark:border-[#2A3447] shadow-xl flex flex-col gap-2 w-60"
          >
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Jump Replay to Date
            </span>
            <input
              type="datetime-local"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#1E2634] bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white"
            />
            <div className="flex justify-between gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onJumpFirstBar();
                  setDateOpen(false);
                }}
                className="px-2 py-1 text-[11px] rounded bg-slate-100 dark:bg-[#191F2D] text-slate-700 dark:text-slate-200"
              >
                First Bar
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 text-[11px] rounded bg-[#2962FF] text-white font-semibold"
              >
                Jump
              </button>
            </div>
          </form>
        )}
      </div>

      <button
        type="button"
        onClick={onJumpRandom}
        title="Jump to Random Historical Bar"
        className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#232B3D]"
      >
        <Shuffle className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        disabled={replay.pickingStart}
        onClick={onTogglePlay}
        className="p-1.5 rounded bg-[#2962FF] text-white hover:bg-[#1E53E5] disabled:opacity-40"
        title={replay.playing ? 'Pause Replay' : 'Play Replay'}
      >
        {replay.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        disabled={replay.pickingStart}
        onClick={onStepForward}
        title="Step Forward 1 Candle (or sub-bar)"
        className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232B3D] disabled:opacity-40"
      >
        <SkipForward className="w-3.5 h-3.5" />
      </button>

      <select
        value={replay.speed}
        onChange={(e) => onChangeSpeed(Number(e.target.value))}
        className="px-1.5 py-1 text-xs font-mono-tabular rounded border border-slate-200 dark:border-[#2A3447] bg-slate-50 dark:bg-[#0B0E14] text-slate-800 dark:text-slate-200"
      >
        <option value={0.5}>0.5x</option>
        <option value={1}>1x</option>
        <option value={3}>3x</option>
        <option value={5}>5x</option>
        <option value={10}>10x</option>
      </select>

      <button
        type="button"
        onClick={onToggleLowerTf}
        title="Build forming bar step-by-step using lower timeframe sub-steps"
        className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded border transition-colors ${
          replay.useLowerTimeframe
            ? 'border-[#089981] bg-[#089981]/15 text-[#089981] font-semibold'
            : 'border-slate-200 dark:border-[#2A3447] text-slate-500 dark:text-[#8A94A6]'
        }`}
      >
        <Layers className="w-3 h-3" />
        <span className="hidden sm:inline">Lower TF</span>
      </button>

      {replay.cutoffTime && (
        <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-[#8A94A6] px-1 hidden md:inline">
          {formatFullTimestamp(replay.cutoffTime, timezone)}
        </span>
      )}

      <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold hidden sm:inline">
        REPLAY EQUITY: {formatCurrency(replayEquity)}
      </span>

      <button
        type="button"
        onClick={onExit}
        title="Exit Bar Replay"
        className="p-1 text-slate-400 hover:text-[#F23645]"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
