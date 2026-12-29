import { Compass, Home, Library, Search } from 'lucide-react';
import type { ViewId } from '../types/music';

interface MobileNavProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
}

const ITEMS: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'explore', label: '見つける', icon: Compass },
  { id: 'search', label: '検索', icon: Search },
  { id: 'library', label: 'ライブラリ', icon: Library },
];

export function MobileNav({ activeView, onNavigate }: MobileNavProps) {
  return (
    <nav
      aria-label="モバイルナビゲーション"
      className="fixed inset-x-0 bottom-0 z-30 flex h-[52px] items-center justify-around border-t border-white/[0.08] bg-[#09090D]/92 backdrop-blur-2xl lg:hidden"
    >
      {ITEMS.map(({ id, label, icon: Icon }) => {
        const active = activeView === id || (id === 'library' && activeView === 'playlist');
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={active ? 'page' : undefined}
            className={`relative flex h-full min-w-[64px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-all duration-150 active:scale-95 ${
              active ? 'text-white' : 'text-[#72727E] hover:text-[#D4D4DC]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-[2px] w-7 rounded-full bg-[#E83B3B] transition-all duration-200 ${
                active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
              }`}
            />
            <Icon
              size={18}
              strokeWidth={active ? 2.25 : 1.75}
              className={`transition-transform duration-150 ${active ? 'scale-105 text-white' : ''}`}
            />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
