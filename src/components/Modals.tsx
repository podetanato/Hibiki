import { type FormEvent, useEffect, useState } from 'react';
import { Check, Plus, Sliders, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { validateGasProxyUrl } from '../utils/musicUtils';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#141418] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="playlist-modal-title" className="text-lg font-bold text-white">
            {mode === 'edit' ? 'プレイリストを編集' : '新規プレイリスト'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="playlist-name-input" className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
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
              className="h-10 w-full rounded-lg border border-white/[0.12] bg-[#0D0D10] px-3 text-sm text-white placeholder-[#52525B] focus:border-white/[0.3] focus:outline-none"
            />
            {error && <p className="mt-1.5 text-xs text-[#F87171]">{error}</p>}
          </div>

          <div>
            <label htmlFor="playlist-desc-input" className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
              説明（任意）
            </label>
            <textarea
              id="playlist-desc-input"
              rows={3}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="このプレイリストの雰囲気やメモ"
              className="w-full resize-none rounded-lg border border-white/[0.12] bg-[#0D0D10] p-3 text-sm text-white placeholder-[#52525B] focus:border-white/[0.3] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg px-4 text-xs font-medium text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="h-9 rounded-lg bg-white px-5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#E4E4E7]"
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
  onClose: () => void;
  onToggleTrack: (playlistId: string, track: Track) => void;
  onCreateNew: () => void;
}

export function AddToPlaylistModal({
  track,
  playlists,
  onClose,
  onToggleTrack,
  onCreateNew,
}: AddToPlaylistModalProps) {
  if (!track) return null;
  const userPlaylists = playlists.filter((p) => !p.isCurated);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-pl-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-white/[0.1] bg-[#141418] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="add-pl-title" className="text-base font-bold text-white">
              プレイリストに追加
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#8E8E98]">{track.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-60 space-y-1 overflow-y-auto">
          {userPlaylists.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#8E8E98]">
              まだマイプレイリストがありません。
            </p>
          ) : (
            userPlaylists.map((pl) => {
              const included = pl.trackIds.includes(track.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onToggleTrack(pl.id, track)}
                  className="flex h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm transition-colors hover:bg-white/[0.06]"
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate font-medium text-white">{pl.title}</div>
                    <div className="text-[11px] text-[#71717A] tabular">{pl.trackIds.length}曲</div>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      included
                        ? 'border-[#E83B3B] bg-[#E83B3B] text-white'
                        : 'border-white/[0.2] text-transparent'
                    }`}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-3">
          <button
            type="button"
            onClick={onCreateNew}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-white hover:bg-white/[0.06]"
          >
            <Plus size={14} />
            <span>新規作成</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg bg-white px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#E4E4E7]"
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#141418] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-lg font-bold text-white">
            キーボード操作
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {SHORTCUTS.map((s) => (
            <div key={s.key} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-[#D4D4D8]">{s.label}</span>
              <kbd className="rounded border border-white/[0.14] bg-[#0D0D10] px-2 py-0.5 font-mono text-xs text-[#E4E4E7]">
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
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-xs font-semibold text-white">
          {label}
        </label>
        <p className="mt-0.5 text-[11px] leading-relaxed text-[#8E8E98]">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked
            ? 'border-[#E83B3B] bg-[#E83B3B]'
            : 'border-white/[0.15] bg-[#0D0D10]'
        }`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/[0.1] bg-[#141418] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="playback-settings-title" className="text-lg font-bold text-white">
            再生設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-6">
          {/* Audio Engine Info Banner */}
          <div className="rounded-lg border border-white/[0.08] bg-[#0D0D10] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <span>再生方式: Direct 音声専用</span>
              <span className="rounded bg-white/[0.1] px-1.5 py-0.5 font-mono text-[11px] text-[#A1A1AA]">
                Audio Only
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
              YouTube分離配信から音声トラックのみ（AAC 128kbps / 48kbps）を直接取得して再生します。映像データの通信をゼロにし、5バンドEQやiOSバックグラウンド再生に最適化されています。
            </p>
          </div>

          {/* Playback & Search Options */}
          <div className="divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3">
            <SettingToggleRow
              id="setting-autoplay"
              label="自動再生"
              description="キューの最後の曲が終わったら関連する楽曲を自動で続けて再生します。"
              checked={autoPlayNext}
              onChange={onAutoPlayNextChange}
            />
            <SettingToggleRow
              id="setting-low-quality"
              label="省通信モード (48kbps AAC)"
              description="最低ビットレートの音声トラック (48kbps AAC) を優先取得し、モバイル通信量を最大限抑えます。"
              checked={lowQualityMode}
              onChange={onLowQualityModeChange}
            />
            <SettingToggleRow
              id="setting-bg-play"
              label="iPhone・バックグラウンド再生サポート"
              description="Media Session APIと音声セッション維持でロック画面操作・バックグラウンド再生に対応します。"
              checked={backgroundPlay}
              onChange={onBackgroundPlayChange}
            />
            <SettingToggleRow
              id="setting-music-only"
              label="検索で音楽のみを取得"
              description="YouTube Musicの楽曲のみを検索し、通常のYouTube動画（解説・vlog等）を除外します。"
              checked={musicOnlySearch}
              onChange={onMusicOnlySearchChange}
            />
          </div>

          {/* Custom Equalizer Shortcut */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
            <div>
              <div className="text-xs font-semibold text-white">カスタムイコライザ</div>
              <div className="text-[11px] text-[#8E8E98]">
                5バンドEQ・プリセット設定（現在: {eqEnabled ? 'ON' : 'OFF'}）
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEqualizer();
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.14] px-3 text-xs font-medium text-white hover:bg-white/[0.06]"
            >
              <Sliders size={13} />
              <span>イコライザを開く</span>
            </button>
          </div>

          {/* Optional GAS Proxy URL */}
          <form onSubmit={handleSaveGas} className="space-y-2 border-t border-white/[0.07] pt-4">
            <label htmlFor="gas-proxy-input" className="block text-xs font-semibold text-[#D4D4D8]">
              GASプロキシURL（任意・検索/メタデータ用）
            </label>
            <div className="flex gap-2">
              <input
                id="gas-proxy-input"
                type="url"
                value={gasInput}
                onChange={(e) => {
                  setGasInput(e.target.value);
                  if (gasError) setGasError('');
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="h-9 flex-1 rounded-lg border border-white/[0.12] bg-[#0D0D10] px-3 font-mono text-xs text-white placeholder-[#52525B] focus:border-white/[0.3] focus:outline-none"
              />
              <button
                type="submit"
                className="h-9 shrink-0 rounded-lg bg-white px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#E4E4E7]"
              >
                保存
              </button>
            </div>
            {gasError && <p className="text-xs text-[#F87171]">{gasError}</p>}
            {refreshMsg && <p className="text-xs text-[#A1A1AA]">{refreshMsg}</p>}
          </form>
        </div>
      </div>
    </div>
  );
}
