import { type FormEvent, useEffect, useState } from 'react';
import { ArrowDownToLine, Check, Loader2, Moon, Plus, Sliders, Sun, Trash2, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { validateGasProxyUrl } from '../utils/musicUtils';
import type { OfflinePlaylistRecord } from '../utils/offlineCache';
import { formatBytesCompact } from '../utils/offlineMath';
import { PWAInstallButton } from './PWAInstallButton';

interface CreatePlaylistModalProps {
  open: boolean;
  initialTitle?: string;
  initialDescription?: string;
  mode?: 'create' | 'edit';
  onClose: () => void;
  onSave: (title: string, description: string) => void;
}

export function CreatePlaylistModal({
  open,
  initialTitle = '',
  initialDescription = '',
  mode = 'create',
  onClose,
  onSave,
}: CreatePlaylistModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTitle(initialTitle);
      setDescription(initialDescription);
      setError('');
    }
  }, [open, initialTitle, initialDescription]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('プレイリスト名を入力してください。');
      return;
    }
    onSave(trimmed, description.trim());
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className="mono-modal-panel mono-sheet w-full max-w-md rounded-2xl p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between border-b border-black/[0.08] pb-4 dark:border-white/[0.09]">
          <h2
            id="playlist-modal-title"
            className="font-display text-lg font-semibold text-[#09090B] dark:text-[#F4F4F6]"
          >
            {mode === 'edit' ? 'プレイリストを編集' : '新規プレイリスト'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-black/[0.05] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-white/[0.07] dark:hover:text-[#F4F4F6]"
          >
            <X size={17} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="playlist-name-input"
              className="font-gothic mb-2 block text-[11px] font-medium tracking-[0.06em] text-[#71717A]"
            >
              タイトル
            </label>
            <input
              id="playlist-name-input"
              type="text"
              autoFocus
              maxLength={80}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              placeholder="例：深夜ドライブ、朝の集中タイム"
              className="font-gothic h-10 w-full border-b border-black/[0.16] bg-transparent px-0 text-[14px] font-normal text-[#09090B] placeholder-[#71717A]/70 transition-colors focus:border-[#09090B] focus:outline-none dark:border-white/[0.18] dark:text-[#F4F4F6] dark:focus:border-[#F4F4F6]"
            />
            {error && <p className="font-gothic mt-2 text-[11px] font-medium text-[#09090B] dark:text-[#F4F4F6]">{error}</p>}
          </div>

          <div>
            <label
              htmlFor="playlist-desc-input"
              className="font-gothic mb-2 block text-[11px] font-medium tracking-[0.06em] text-[#71717A]"
            >
              説明（任意）
            </label>
            <textarea
              id="playlist-desc-input"
              rows={3}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="このプレイリストの雰囲気やメモ"
              className="font-gothic w-full resize-none rounded-xl border border-black/[0.12] bg-black/[0.02] p-3 text-[13px] font-normal text-[#09090B] placeholder-[#71717A]/70 transition-colors focus:border-[#09090B] focus:outline-none dark:border-white/[0.14] dark:bg-white/[0.02] dark:text-[#F4F4F6] dark:focus:border-[#F4F4F6]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full px-4 text-[12px] text-[#52525B] transition-colors hover:bg-black/[0.05] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-white/[0.06] dark:hover:text-[#F4F4F6]"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="alu-accent-btn alu-sheen h-9 rounded-full px-6 text-[12px] font-semibold tracking-[0.04em] transition-transform hover:scale-[1.03] active:scale-[0.97]"
            >
              {mode === 'edit' ? '保存する' : '作成する'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  offlineCachedPlaylists?: Record<string, OfflinePlaylistRecord>;
  isTrackOfflineCached?: boolean;
  downloadingPlaylistId?: string | null;
  onClose: () => void;
  onToggleTrack: (playlistId: string, track: Track) => void;
  onSaveTrackToOfflinePlaylist?: (playlist: Playlist, track: Track) => void;
  onCreateNew: () => void;
}

export function AddToPlaylistModal({
  track,
  playlists,
  offlineCachedPlaylists,
  isTrackOfflineCached = false,
  downloadingPlaylistId = null,
  onClose,
  onToggleTrack,
  onSaveTrackToOfflinePlaylist,
  onCreateNew,
}: AddToPlaylistModalProps) {
  if (!track) return null;
  const userPlaylists = playlists.filter((p) => !p.isCurated);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-pl-title"
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className="mono-modal-panel mono-sheet w-full max-w-sm rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-black/[0.08] pb-3.5 dark:border-white/[0.09]">
          <div className="min-w-0">
            <h2
              id="add-pl-title"
              className="font-display text-base font-semibold text-[#09090B] dark:text-[#F4F4F6]"
            >
              プレイリストに追加
            </h2>
            <p className="mt-0.5 truncate text-[12px] text-[#52525B] dark:text-[#A1A1AA]">
              {track.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-black/[0.05] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-white/[0.07] dark:hover:text-[#F4F4F6]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="max-h-60 divide-y divide-black/[0.06] overflow-y-auto dark:divide-white/[0.06]">
          {userPlaylists.length === 0 ? (
            <p className="py-8 text-center text-[12px] text-[#71717A]">
              まだマイプレイリストがありません。
            </p>
          ) : (
            userPlaylists.map((pl) => {
              const included = pl.trackIds.includes(track.id);
              const isOfflineSaved = Boolean(offlineCachedPlaylists?.[pl.id]);
              const isDownloading = downloadingPlaylistId === pl.id;
              const needsOfflineSync =
                included && isOfflineSaved && !isTrackOfflineCached && !track.isLive && Boolean(onSaveTrackToOfflinePlaylist);

              return (
                <div
                  key={pl.id}
                  className="flex min-h-12 items-center gap-2 rounded-lg px-2 py-1 transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTrack(pl.id, track)}
                    className="flex flex-1 min-w-0 items-center justify-between text-left"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="truncate text-[13px] font-medium text-[#09090B] dark:text-[#F4F4F6]">
                        {pl.title}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#71717A] tabular">
                        <span>{pl.trackIds.length} 曲</span>
                        {isOfflineSaved && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--hibiki-accent)]">
                              {included && isTrackOfflineCached ? '48k保存済' : 'オフライン'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        included
                          ? 'border-[var(--hibiki-accent)] bg-[var(--hibiki-accent)] text-[var(--hibiki-accent-ink)]'
                          : 'border-black/[0.22] text-transparent dark:border-white/[0.24]'
                      }`}
                    >
                      <Check size={11} strokeWidth={2.8} />
                    </span>
                  </button>

                  {needsOfflineSync && (
                    <button
                      type="button"
                      disabled={isDownloading}
                      onClick={() => onSaveTrackToOfflinePlaylist?.(pl, track)}
                      aria-label={`「${pl.title}」の追加曲を48kでオフライン保存`}
                      className="alu-accent-btn flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[10px] font-semibold transition-transform hover:scale-[1.04] active:scale-95 disabled:opacity-60"
                    >
                      {isDownloading ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <ArrowDownToLine size={11} strokeWidth={2.4} />
                      )}
                      <span>{isDownloading ? '保存中' : '48k保存'}</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-black/[0.08] pt-4 dark:border-white/[0.09]">
          <button
            type="button"
            onClick={onCreateNew}
            className="flex items-center gap-1.5 text-[12px] font-medium text-[#09090B] transition-opacity hover:opacity-70 dark:text-[#F4F4F6]"
          >
            <Plus size={13} strokeWidth={1.8} />
            <span>新規作成</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="alu-accent-btn h-8 rounded-full px-5 text-[11px] font-semibold tracking-[0.06em] transition-transform hover:scale-[1.03] active:scale-[0.97]"
          >
            完了
          </button>
        </div>
      </div>
    </div>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { key: 'Space', label: '再生 / 一時停止' },
  { key: '← / →', label: '10秒戻る / 10秒進む' },
  { key: 'Shift + N', label: '次の曲へスキップ' },
  { key: 'Shift + P', label: '前の曲へ戻る' },
  { key: 'M', label: 'ミュート切替' },
  { key: 'L', label: '現在の曲を高評価' },
  { key: 'R', label: 'ループ切替 (オフ / 全曲 / 1曲)' },
  { key: 'E', label: 'カスタムイコライザを開く' },
  { key: 'Q', label: '再生キューを開く' },
  { key: '/', label: '検索バーにフォーカス' },
  { key: 'Esc', label: 'モーダル / プレイヤーを閉じる' },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className="mono-modal-panel mono-sheet w-full max-w-md rounded-2xl p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-black/[0.08] pb-4 dark:border-white/[0.09]">
          <h2
            id="shortcuts-title"
            className="font-display text-lg font-semibold text-[#09090B] dark:text-[#F4F4F6]"
          >
            キーボード操作
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-black/[0.05] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-white/[0.07] dark:hover:text-[#F4F4F6]"
          >
            <X size={17} strokeWidth={1.5} />
          </button>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {SHORTCUTS.map((s) => (
            <div key={s.key} className="flex items-center justify-between py-2.5 text-[13px]">
              <span className="font-gothic font-normal text-[#52525B] dark:text-[#A1A1AA]">{s.label}</span>
              <kbd className="rounded-md border border-black/[0.12] bg-black/[0.03] px-2 py-0.5 font-mono text-[10px] font-medium text-[#09090B] dark:border-white/[0.14] dark:bg-white/[0.05] dark:text-[#F4F4F6]">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface PlaybackSettingsModalProps {
  open: boolean;
  gasProxyUrl: string;
  autoPlayNext: boolean;
  lowQualityMode: boolean;
  backgroundPlay: boolean;
  musicOnlySearch: boolean;
  eqEnabled: boolean;
  theme?: 'light' | 'dark';
  cachedPlaylistCount?: number;
  cachedTrackCount?: number;
  cachedAudioBytes?: number;
  cachedArtworkCount?: number;
  onToggleTheme?: () => void;
  onClearOfflineCache?: () => void;
  onClose: () => void;
  onGasProxyUrlChange: (url: string) => void;
  onAutoPlayNextChange: (val: boolean) => void;
  onLowQualityModeChange: (val: boolean) => void;
  onBackgroundPlayChange: (val: boolean) => void;
  onMusicOnlySearchChange: (val: boolean) => void;
  onOpenEqualizer: () => void;
}

function SettingToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-[12px] font-semibold text-[#09090B] dark:text-[#F4F4F6]">
          {label}
        </label>
        <p className="font-gothic mt-0.5 text-[11px] font-normal leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
          {description}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-10 shrink-0 rounded-full border transition-colors ${
          checked
            ? 'border-[var(--hibiki-accent)] bg-[var(--hibiki-accent)]'
            : 'border-black/[0.16] bg-black/[0.06] dark:border-white/[0.18] dark:bg-white/[0.06]'
        }`}
      >
        <span
          className={`block h-3.5 w-3.5 rounded-full shadow-xs transition-transform ${
            checked
              ? 'translate-x-[20px] bg-[var(--hibiki-accent-ink)]'
              : 'translate-x-[2px] bg-[#FFFFFF] dark:bg-[#A1A1AA]'
          }`}
        />
      </button>
    </div>
  );
}

export function PlaybackSettingsModal({
  open,
  gasProxyUrl,
  autoPlayNext,
  lowQualityMode,
  backgroundPlay,
  musicOnlySearch,
  eqEnabled,
  theme = 'dark',
  cachedPlaylistCount = 0,
  cachedTrackCount = 0,
  cachedAudioBytes = 0,
  cachedArtworkCount = 0,
  onToggleTheme,
  onClearOfflineCache,
  onClose,
  onGasProxyUrlChange,
  onAutoPlayNextChange,
  onLowQualityModeChange,
  onBackgroundPlayChange,
  onMusicOnlySearchChange,
  onOpenEqualizer,
}: PlaybackSettingsModalProps) {
  const [gasInput, setGasInput] = useState(gasProxyUrl);
  const [gasError, setGasError] = useState('');
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setGasInput(gasProxyUrl);
      setGasError('');
      setRefreshMsg(null);
    }
  }, [open, gasProxyUrl]);

  if (!open) return null;

  const handleSaveGas = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = gasInput.trim();
    if (!trimmed) {
      onGasProxyUrlChange('');
      setGasError('');
      setRefreshMsg('GASプロキシ設定をクリアしました');
      return;
    }
    const valid = validateGasProxyUrl(trimmed);
    if (!valid) {
      setGasError('https://script.google.com/... で始まる有効なURLを入力してください。');
      return;
    }
    onGasProxyUrlChange(valid);
    setGasError('');
    setRefreshMsg('GASプロキシURLを保存しました');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="playback-settings-title"
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className="mono-modal-panel mono-sheet max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between border-b border-black/[0.08] pb-4 dark:border-white/[0.09]">
          <h2
            id="playback-settings-title"
            className="font-display text-lg font-semibold text-[#09090B] dark:text-[#F4F4F6]"
          >
            再生設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-black/[0.05] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-white/[0.07] dark:hover:text-[#F4F4F6]"
          >
            <X size={17} strokeWidth={1.5} />
          </button>
        </div>

        <div className="space-y-6">
          {/* Dual-Theme Switcher */}
          {onToggleTheme && (
            <div className="flex items-center justify-between gap-4 border-b border-black/[0.07] pb-5 dark:border-white/[0.08]">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-[#09090B] dark:text-[#F4F4F6]">
                  外観テーマ
                </div>
                <p className="font-gothic mt-0.5 text-[11px] font-normal leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  {theme === 'light'
                    ? 'ポーセリンギャラリー（ライトモード）'
                    : 'オブシディアンスタジオ（ダークモード）'}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'ライトモードに切替' : 'ダークモードに切替'}
                className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-black/[0.14] px-4 text-[11px] font-medium text-[#09090B] transition-colors hover:border-[#09090B] hover:bg-black/[0.04] dark:border-white/[0.16] dark:text-[#F4F4F6] dark:hover:border-[#F4F4F6] dark:hover:bg-white/[0.06]"
              >
                {theme === 'dark' ? (
                  <Sun size={13} strokeWidth={1.6} />
                ) : (
                  <Moon size={13} strokeWidth={1.6} />
                )}
                <span>{theme === 'dark' ? 'ライト' : 'ダーク'}</span>
              </button>
            </div>
          )}

          {/* Playback & Search Options */}
          <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            <SettingToggleRow
              id="setting-autoplay"
              label="自動再生"
              description="キューの最後の曲が終わったら関連する楽曲を自動で続けて再生します。"
              checked={autoPlayNext}
              onChange={onAutoPlayNextChange}
            />
            <SettingToggleRow
              id="setting-low-quality"
              label="省データ音質 (48kbps)"
              description="低ビットレートの音声トラックを優先し、モバイル通信量を抑えます。"
              checked={lowQualityMode}
              onChange={onLowQualityModeChange}
            />
            <SettingToggleRow
              id="setting-bg-play"
              label="バックグラウンド再生サポート"
              description="ロック画面操作とバックグラウンド再生に対応します。"
              checked={backgroundPlay}
              onChange={onBackgroundPlayChange}
            />
            <SettingToggleRow
              id="setting-music-only"
              label="公式トラックのみ検索"
              description="音楽リリースや公式トラックのみを優先して検索します。"
              checked={musicOnlySearch}
              onChange={onMusicOnlySearchChange}
            />
          </div>

          {/* Custom Equalizer Shortcut */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.07] pt-5 dark:border-white/[0.08]">
            <div>
              <div className="text-[12px] font-medium text-[#09090B] dark:text-[#F4F4F6]">カスタムイコライザ</div>
              <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                5バンドEQ・プリセット設定（現在: {eqEnabled ? 'ON' : 'OFF'}）
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEqualizer();
              }}
              className="flex h-9 items-center gap-2 rounded-full border border-black/[0.14] px-4 text-[11px] font-medium text-[#09090B] transition-colors hover:border-[#09090B] hover:bg-black/[0.04] dark:border-white/[0.16] dark:text-[#F4F4F6] dark:hover:border-[#F4F4F6] dark:hover:bg-white/[0.06]"
            >
              <Sliders size={12} strokeWidth={1.6} />
              <span>イコライザを開く</span>
            </button>
          </div>

          {/* PWA & Offline Cache Storage Management */}
          <div className="space-y-4 border-t border-black/[0.07] pt-5 dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12px] font-medium text-[#09090B] dark:text-[#F4F4F6]">
                  オフラインキャッシュ (48k音声・ジャケ写)
                </div>
                <div className="font-mono text-[11px] text-[#52525B] tabular dark:text-[#A1A1AA]">
                  プレイリスト {cachedPlaylistCount}件 · 音声 {cachedTrackCount}曲 ({formatBytesCompact(cachedAudioBytes)}) · ジャケ写 {cachedArtworkCount}枚
                </div>
              </div>
              {onClearOfflineCache && (
                <button
                  type="button"
                  disabled={cachedPlaylistCount === 0 && cachedTrackCount === 0 && cachedArtworkCount === 0}
                  onClick={onClearOfflineCache}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-black/[0.14] px-3.5 text-[11px] font-medium text-[#09090B] transition-colors hover:border-[#09090B] hover:bg-black/[0.04] disabled:opacity-40 dark:border-white/[0.16] dark:text-[#F4F4F6] dark:hover:border-[#F4F4F6] dark:hover:bg-white/[0.06]"
                >
                  <Trash2 size={12} strokeWidth={1.7} />
                  <span>キャッシュ消去</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#09090B] dark:text-[#F4F4F6]">
                  アプリインストール (PWA)
                </div>
                <div className="font-gothic text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                  ホーム画面やデスクトップから独立アプリとして起動できます
                </div>
              </div>
              <PWAInstallButton variant="settings" />
            </div>
          </div>

          {/* Optional GAS Proxy URL */}
          <form onSubmit={handleSaveGas} className="space-y-2.5 border-t border-black/[0.07] pt-5 dark:border-white/[0.08]">
            <label htmlFor="gas-proxy-input" className="block text-[11px] font-medium tracking-[0.04em] text-[#52525B] dark:text-[#A1A1AA]">
              GASプロキシURL（任意・検索/メタデータ用）
            </label>
            <div className="flex gap-3">
              <input
                id="gas-proxy-input"
                type="url"
                value={gasInput}
                onChange={(e) => {
                  setGasInput(e.target.value);
                  if (gasError) setGasError('');
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="h-9 flex-1 border-b border-black/[0.16] bg-transparent px-0 font-mono text-[11px] text-[#09090B] placeholder-[#71717A]/65 focus:border-[#09090B] focus:outline-none dark:border-white/[0.18] dark:text-[#F4F4F6] dark:focus:border-[#F4F4F6]"
              />
              <button
                type="submit"
                className="alu-accent-btn h-9 shrink-0 rounded-full px-5 text-[11px] font-semibold tracking-[0.06em] transition-transform hover:scale-[1.03] active:scale-[0.97]"
              >
                保存
              </button>
            </div>
            {gasError && <p className="text-[11px] font-medium text-[#09090B] dark:text-[#F4F4F6]">{gasError}</p>}
            {refreshMsg && <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">{refreshMsg}</p>}
          </form>
        </div>
      </div>
    </div>
  );
}
