import React from 'react';
import {
  Bookmark,
  CandlestickChart,
  Compass,
  Menu,
  Sparkles,
} from 'lucide-react';

export type MobilePrimaryTab = 'watchlist' | 'chart' | 'explore' | 'community' | 'menu';

interface MobileNavBarProps {
  activeTab: MobilePrimaryTab;
  onChangeTab: (tab: MobilePrimaryTab) => void;
}

const ITEMS: {
  id: MobilePrimaryTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
  { id: 'chart', label: 'Chart', icon: CandlestickChart },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'community', label: 'Ideas', icon: Sparkles },
  { id: 'menu', label: 'Menu', icon: Menu },
];

export const MobileNavBar: React.FC<MobileNavBarProps> = ({ activeTab, onChangeTab }) => {
  return (
    <nav className="min-[600px]:hidden shrink-0 h-14 pb-[env(safe-area-inset-bottom)] bg-white dark:bg-[#131722] border-t border-slate-200 dark:border-[#1E2634] grid grid-cols-5 items-center z-30 select-none">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeTab(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 h-full transition-colors ${
              active
                ? 'text-[#2962FF]'
                : 'text-slate-500 dark:text-[#8A94A6] active:text-slate-900 dark:active:text-white'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="text-[10.5px] font-medium leading-none">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
