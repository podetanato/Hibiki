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
      className="fixed inset-x-0 bottom-0 z-30 flex h-[52px] items-center justify-around border-t border-white/[0.08] bg-[#0D0D10]/95 backdrop-blur-xl lg:hidden"
    >
      {ITEMS.map(({ id, label, icon: Icon }) => {
        const active = activeView === id || (id === 'library' && activeView === 'playlist');
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={active ? 'page' : undefined}
            className={`flex h-full min-w-[64px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              active ? 'text-white' : 'text-[#71717A] hover:text-[#D4D4D8]'
            }`}
          >
            <Icon size={18} strokeWidth={active ? 2.2 : 1.7} />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
