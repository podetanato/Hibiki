import { Compass, Home, Library, Search } from 'lucide-react';
import type { ViewId } from '../types/music';

interface MobileNavProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
}

const ITEMS: { id: ViewId; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'explore', label: '見つける', icon: Compass },
  { id: 'search', label: '検索', icon: Search },
  { id: 'library', label: 'ライブラリ', icon: Library },
];

/**
 * Unified Floating Brushed-Aluminum Navigation Capsule.
 * Desktop and Mobile share the exact same rounded-full hardware capsule
 * with a spring-sliding vivid accent active pill.
 */
export function MobileNav({ activeView, onNavigate }: MobileNavProps) {
  const effectiveIdx = Math.max(
    0,
    ITEMS.findIndex((item) => item.id === activeView || (activeView === 'playlist' && item.id === 'library'))
  );

  return (
    <nav
      aria-label="メインナビゲーション"
      className="alu-dock fixed bottom-2.5 inset-x-3 z-40 flex h-[54px] items-center rounded-full p-1 lg:inset-x-auto lg:bottom-5 lg:left-8 lg:h-[60px] lg:p-1.5"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="relative grid w-full grid-cols-4 items-center lg:w-auto">
        <span
          aria-hidden="true"
          className="alu-accent-btn pointer-events-none absolute inset-y-0 left-0 w-1/4 rounded-full transition-transform duration-350 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{ transform: `translate3d(${effectiveIdx * 100}%, 0, 0)` }}
        />
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            activeView === item.id || (activeView === 'playlist' && item.id === 'library');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className={`relative z-10 flex h-[44px] w-full flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-full text-[10px] font-semibold transition-colors duration-200 focus-visible:outline-none lg:h-12 lg:w-[74px] ${
                active
                  ? 'text-[var(--hibiki-accent-ink)]'
                  : 'text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
              }`}
            >
              <Icon size={15} strokeWidth={active ? 2.2 : 1.7} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
