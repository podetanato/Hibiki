import { useState } from 'react';
import { Check, Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'topbar' | 'settings' }> = ({
  variant = 'topbar',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hibiki-accent)]/40 bg-[rgba(var(--hibiki-accent-rgb),0.12)] px-3 py-1 text-[11px] font-medium text-[var(--hibiki-accent)]">
          <Check size={12} strokeWidth={2.4} />
          <span>インストール済み</span>
        </span>
      );
    }
    return null;
  }

  const iosModal = showIOSGuide && (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-pwa-install-title"
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-md dark:bg-black/75"
      onClick={() => setShowIOSGuide(false)}
    >
      <div
        className="mono-modal-panel mono-sheet w-full max-w-sm rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-black/[0.08] pb-3.5 dark:border-white/[0.09]">
          <h3
            id="ios-pwa-install-title"
            className="font-display text-base font-semibold text-[#101216] dark:text-[#F4F6F9]"
          >
            ホーム画面に追加 (iOS)
          </h3>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] hover:bg-black/[0.05] dark:text-[#A1A1AA] dark:hover:bg-white/[0.07]"
          >
            <X size={16} />
          </button>
        </div>
        <ol className="font-gothic space-y-2.5 text-[13px] leading-relaxed text-[#4E5460] dark:text-[#A6ADBB]">
          <li className="flex items-start gap-2">
            <span className="font-mono text-[11px] font-semibold text-[var(--hibiki-accent)]">01</span>
            <span>
              Safari下部の <Share size={13} className="inline align-text-bottom" />{' '}
              <strong className="font-semibold text-[#101216] dark:text-white">共有</strong> ボタンをタップします。
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono text-[11px] font-semibold text-[var(--hibiki-accent)]">02</span>
            <span>
              下にスクロールして{' '}
              <strong className="font-semibold text-[#101216] dark:text-white">ホーム画面に追加</strong> を選択します。
            </span>
          </li>
        </ol>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="alu-accent-btn mt-5 h-10 w-full rounded-full text-[12px] font-semibold"
        >
          閉じる
        </button>
      </div>
    </div>
  );

  if (isInstallable) {
    if (variant === 'settings') {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className="alu-accent-btn alu-sheen flex h-9 items-center gap-1.5 rounded-full px-4 text-[11px] font-semibold transition-transform hover:scale-[1.03] active:scale-95"
        >
          <Download size={13} strokeWidth={2.2} />
          <span>アプリをインストール</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Hibikiアプリをインストール"
        title="Hibikiアプリをインストール"
        className="alu-circle-btn flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold text-[#101216] transition-transform duration-200 hover:scale-105 active:scale-95 dark:text-[#F4F6F9] sm:px-3"
      >
        <Download size={14} strokeWidth={2} className="text-[var(--hibiki-accent)]" />
        <span className="hidden md:inline">インストール</span>
      </button>
    );
  }

  if (isIOS) {
    if (variant === 'settings') {
      return (
        <>
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="alu-circle-btn flex h-9 items-center gap-1.5 rounded-full px-4 text-[11px] font-medium text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 dark:text-[#F4F6F9]"
          >
            <Smartphone size={13} />
            <span>ホーム画面に追加</span>
          </button>
          {iosModal}
        </>
      );
    }
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="iOSホーム画面に追加"
          title="ホーム画面に追加"
          className="alu-circle-btn flex h-9 w-9 items-center justify-center rounded-full text-[#4E5460] transition-transform duration-200 hover:scale-105 hover:text-[#101216] active:scale-92 dark:text-[#A6ADBB] dark:hover:text-white"
        >
          <Smartphone size={14} strokeWidth={1.8} />
        </button>
        {iosModal}
      </>
    );
  }

  if (variant === 'settings') {
    return (
      <span className="font-gothic shrink-0 rounded-full border border-black/[0.10] px-3 py-1 text-[11px] text-[#6C7380] dark:border-white/[0.12] dark:text-[#7C8494]">
        ブラウザからインストール可
      </span>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="alu-sheet fixed top-[68px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/35 px-4 py-1.5 text-[11px] font-medium text-[#101216] shadow-lg dark:text-[#F4F6F9] lg:top-[76px]"
    >
      <WifiOff size={13} className="shrink-0 text-amber-500" />
      <span className="whitespace-nowrap">オフライン — キャッシュ済みコンテンツを使用中</span>
    </div>
  );
};
