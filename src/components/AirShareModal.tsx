import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Check,
  Copy,
  Download,
  ImageUp,
  ListMusic,
  Play,
  Plus,
  QrCode,
  Radio,
  Share2,
  X,
} from 'lucide-react';
import type { Track } from '../types/music';
import {
  type AirSharePayload,
  buildAirShareUrl,
  decodeAirSharePayload,
  isPlaceholderTrack,
} from '../utils/airShare';
import { formatDuration } from '../utils/musicUtils';
import { ArtworkImage } from './ArtworkImage';

export type AirShareMode = 'share' | 'scan';

interface AirShareModalProps {
  open: boolean;
  initialMode?: AirShareMode;
  target: AirSharePayload | null;
  onClose: () => void;
  onDecoded: (payload: AirSharePayload) => void;
  onNotify: (message: string) => void;
}

export function AirShareModal({
  open,
  initialMode,
  target,
  onClose,
  onDecoded,
  onNotify,
}: AirShareModalProps) {
  const [mode, setMode] = useState<AirShareMode>(initialMode || (target ? 'share' : 'scan'));
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [savingImage, setSavingImage] = useState(false);

  // Scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pasteValue, setPasteValue] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [imageScanError, setImageScanError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset modal tab and errors whenever opened or target changes
  useEffect(() => {
    if (!open) return;
    setMode(initialMode || (target ? 'share' : 'scan'));
    setCopied(false);
    setCameraError(null);
    setPasteError(null);
    setImageScanError(null);
    setPasteValue('');
  }, [open, initialMode, target]);

  const encoded = useMemo(() => {
    if (!open || !target) return null;
    const origin =
      typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://hibiki.app/';
    return buildAirShareUrl(target, origin);
  }, [open, target]);

  // Generate crisp QR data URL for sharing
  useEffect(() => {
    if (!open || !encoded || mode !== 'share') return;
    let cancelled = false;
    void QRCode.toDataURL(encoded.url, {
      errorCorrectionLevel: encoded.url.length > 420 ? 'L' : 'M',
      margin: 2,
      width: 640,
      color: {
        dark: '#050608',
        light: '#FFFFFF',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, encoded, mode]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Ensure camera always releases when modal closes or user switches away from scan tab
  useEffect(() => {
    if (!open || mode !== 'scan') {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, mode, stopCamera]);

  const handleDecodedRaw = useCallback(
    (raw: string): boolean => {
      const parsed = decodeAirSharePayload(raw);
      if (!parsed) return false;
      stopCamera();
      try {
        navigator.vibrate?.(35);
      } catch {
        // Ignore unsupported vibration API
      }
      onDecoded(parsed);
      return true;
    },
    [onDecoded, stopCamera]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setImageScanError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('この環境ではカメラを利用できません。下の画像読込またはリンク貼り付けをご利用ください。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const attachAndScan = () => {
        const video = videoRef.current;
        if (!video) {
          rafRef.current = window.requestAnimationFrame(attachAndScan);
          return;
        }
        video.srcObject = stream;
        void video.play().catch(() => {});

        const tick = () => {
          if (!streamRef.current || !videoRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            const canvas = scanCanvasRef.current || document.createElement('canvas');
            scanCanvasRef.current = canvas;
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
            canvas.width = Math.round(v.videoWidth * scale);
            canvas.height = Math.round(v.videoHeight * scale);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const result = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (result?.data && handleDecodedRaw(result.data)) {
                return;
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      };
      attachAndScan();
    } catch {
      setCameraActive(false);
      setCameraError('カメラへのアクセスが許可されていません。画像読込またはリンク貼り付けをご利用ください。');
    }
  }, [handleDecodedRaw]);

  const handleImagePick = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImageScanError(null);
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setImageScanError('画像の読み込みに失敗しました。');
          return;
        }
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const result = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (result?.data && handleDecodedRaw(result.data)) {
          return;
        }
        setImageScanError('有効なAir shareのQRコードが見つかりませんでした。');
      } catch {
        setImageScanError('画像を解析できませんでした。別の画像でお試しください。');
      }
    },
    [handleDecodedRaw]
  );

  const handleCopyLink = useCallback(async () => {
    if (!encoded) return;
    try {
      await navigator.clipboard.writeText(encoded.url);
      setCopied(true);
      onNotify('Air share リンクをコピーしました');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('リンクのコピーに失敗しました');
    }
  }, [encoded, onNotify]);

  const handleNativeShare = useCallback(async () => {
    if (!encoded || !target || typeof navigator.share !== 'function') return;
    const shareTitle =
      target.kind === 'track' ? target.track.title : target.playlist.title;
    const shareText =
      target.kind === 'track'
        ? `${target.track.title} — ${target.track.artist} | Hibiki Air share`
        : `${target.playlist.title}（${encoded.includedTrackCount}曲） | Hibiki Air share`;
    try {
      await navigator.share({
        title: shareTitle,
        text: shareText,
        url: encoded.url,
      });
    } catch {
      // User dismissed native share sheet
    }
  }, [encoded, target]);

  const handleSaveQrCard = useCallback(async () => {
    if (!encoded || !target || !qrDataUrl || savingImage) return;
    setSavingImage(true);
    try {
      const qrImg = new Image();
      qrImg.src = qrDataUrl;
      await new Promise<void>((resolve, reject) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => reject(new Error('QR load failed'));
      });

      const W = 720;
      const H = 940;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Deep near-black card backdrop
      ctx.fillStyle = '#050608';
      ctx.fillRect(0, 0, W, H);

      // Subtle top electric blue glow
      const glow = ctx.createRadialGradient(W / 2, 120, 20, W / 2, 120, 420);
      glow.addColorStop(0, 'rgba(20, 130, 255, 0.22)');
      glow.addColorStop(1, 'rgba(5, 6, 8, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, 520);

      // Brand header: Hibiki. | Air share
      ctx.textBaseline = 'alphabetic';
      ctx.font = 'italic 800 44px "Kanit", "Barlow", sans-serif';
      const wHibiki = ctx.measureText('Hibiki').width;
      const wDot = ctx.measureText('.').width;
      const startX = (W - (wHibiki + wDot)) / 2;
      ctx.fillStyle = '#1482FF';
      ctx.fillText('Hibiki', startX, 88);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('.', startX + wHibiki, 88);

      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillStyle = '#8E97A8';
      ctx.textAlign = 'center';
      ctx.fillText('AIR SHARE', W / 2, 126);

      // Pure white rounded QR stage
      const qrBox = 520;
      const qrX = (W - qrBox) / 2;
      const qrY = 164;
      const radius = 32;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(qrX, qrY, qrBox, qrBox, radius);
      ctx.fill();

      const qrPad = 24;
      ctx.drawImage(qrImg, qrX + qrPad, qrY + qrPad, qrBox - qrPad * 2, qrBox - qrPad * 2);

      // Metadata footer
      const title =
        target.kind === 'track' ? target.track.title : target.playlist.title;
      const subtitle =
        target.kind === 'track'
          ? target.track.artist
          : `プレイリスト · ${encoded.includedTrackCount}曲`;
      const clipText = (text: string, maxWidth: number) => {
        if (ctx.measureText(text).width <= maxWidth) return text;
        let out = text;
        while (out.length > 0 && ctx.measureText(`${out}…`).width > maxWidth) {
          out = out.slice(0, -1);
        }
        return `${out}…`;
      };

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 32px "Barlow", "IBM Plex Sans JP", sans-serif';
      ctx.fillText(clipText(title, W - 96), W / 2, 760);

      ctx.fillStyle = '#A6ADBB';
      ctx.font = '500 22px "IBM Plex Sans JP", "Barlow", sans-serif';
      ctx.fillText(clipText(subtitle, W - 96), W / 2, 804);

      ctx.fillStyle = '#1482FF';
      ctx.font = '600 16px "JetBrains Mono", monospace';
      ctx.fillText('Hibiki のカメラまたはスマホ標準カメラで読み取り', W / 2, 872);

      const safeName = title.replace(/[^a-zA-Z0-9\u3040-\u30ff\u4e00-\u9faf_-]+/g, '-').slice(0, 32) || 'share';
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `hibiki-airshare-${safeName}.png`;
      link.click();
      onNotify('Air share のQR画像を保存しました');
    } catch {
      onNotify('QR画像の保存に失敗しました');
    } finally {
      setSavingImage(false);
    }
  }, [encoded, target, qrDataUrl, savingImage, onNotify]);

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasteError(null);
    if (!handleDecodedRaw(pasteValue)) {
      setPasteError('有効なAir shareリンクまたはコードを入力してください。');
    }
  };

  if (!open) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const coverSrc =
    target?.kind === 'track'
      ? target.track.thumbnail
      : target?.tracks[0]?.thumbnail;
  const targetTitle =
    target?.kind === 'track' ? target.track.title : target?.playlist.title || '';
  const targetSubtitle =
    target?.kind === 'track'
      ? `${target.track.artist} · ${formatDuration(target.track.durationSec, target.track.isLive)}`
      : target
        ? `プレイリスト · ${encoded?.includedTrackCount ?? target.tracks.length}曲`
        : '';

  return (
    <div
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Air share"
    >
      <div
        className="mono-modal-panel alu-sheet relative w-full max-w-[440px] max-h-[92vh] overflow-y-auto rounded-[28px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="alu-accent-btn flex h-9 w-9 items-center justify-center rounded-full">
              <Radio size={17} strokeWidth={2.2} />
            </span>
            <div>
              <h2 className="font-brand text-[20px] font-extrabold italic leading-none text-[#101216] dark:text-white">
                Air share<span className="ml-0.5 text-[var(--hibiki-accent)]">.</span>
              </h2>
              <p className="font-gothic mt-0.5 text-[11px] font-normal text-[#6C7380] dark:text-[#8E97A8]">
                QRコードで曲・プレイリストを即シェア
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Air shareを閉じる"
            className="alu-circle-btn flex h-9 w-9 items-center justify-center rounded-full text-[#4E5460] transition-transform hover:scale-105 hover:text-[#101216] active:scale-95 dark:text-[#A6ADBB] dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] p-1 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <button
            type="button"
            disabled={!target}
            onClick={() => setMode('share')}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-all disabled:opacity-40 ${
              mode === 'share'
                ? 'alu-accent-btn'
                : 'text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
            }`}
          >
            <QrCode size={14} />
            <span>QRを表示</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('scan')}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-all ${
              mode === 'scan'
                ? 'alu-accent-btn'
                : 'text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
            }`}
          >
            <Camera size={14} />
            <span>読み取る</span>
          </button>
        </div>

        {/* SHARE TAB */}
        {mode === 'share' && target && encoded && (
          <div className="mt-5">
            {/* Shared Item Preview */}
            <div className="flex items-center gap-3 rounded-2xl border border-black/[0.08] bg-black/[0.03] p-2.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
              <ArtworkImage
                src={coverSrc}
                alt={targetTitle}
                accentColor={
                  target.kind === 'track' ? target.track.accentColor : target.playlist.accentColor
                }
                className="h-12 w-12 shrink-0 rounded-xl"
                iconSize={18}
              />
              <div className="min-w-0 flex-1">
                <div className="font-display truncate text-[14px] font-bold text-[#101216] dark:text-white">
                  {targetTitle}
                </div>
                <div className="font-gothic truncate text-[12px] text-[#6C7380] dark:text-[#8E97A8]">
                  {targetSubtitle}
                </div>
              </div>
            </div>

            {/* Crisp High-Contrast QR Stage */}
            <div className="mt-4 flex flex-col items-center">
              <div className="flex h-[248px] w-[248px] items-center justify-center rounded-[24px] bg-white p-3 shadow-[0_18px_42px_-12px_rgba(0,0,0,0.45)] ring-1 ring-black/[0.06]">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`${targetTitle} のAir share QRコード`}
                    className="h-full w-full rounded-xl object-contain"
                  />
                ) : (
                  <QrCode size={42} className="animate-pulse text-[#94A3B8]" />
                )}
              </div>
              <p className="font-gothic mt-3 text-center text-[11px] leading-relaxed text-[#6C7380] dark:text-[#8E97A8]">
                相手のスマホカメラ、またはHibikiの「読み取る」からスキャンできます
              </p>
              {encoded.truncatedCount > 0 && (
                <p className="font-gothic mt-1.5 rounded-xl bg-[rgba(var(--hibiki-accent-rgb),0.12)] px-3 py-1.5 text-center text-[11px] text-[#101216] dark:text-[#E6E9EF]">
                  QRの読み取り精度を保つため、先頭 {encoded.includedTrackCount} 曲を含めています（全 {encoded.includedTrackCount + encoded.truncatedCount} 曲）。
                </p>
              )}
            </div>

            {/* Action Buttons */}
            <div className={`mt-5 grid gap-2 ${canNativeShare ? 'grid-cols-3' : 'grid-cols-2'}`}>
              <button
                type="button"
                onClick={handleCopyLink}
                className="alu-circle-btn flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-[#101216] transition-transform hover:scale-[1.02] active:scale-95 dark:text-white"
              >
                {copied ? <Check size={14} className="text-[var(--hibiki-accent)]" /> : <Copy size={14} />}
                <span>{copied ? 'コピー済' : 'リンク'}</span>
              </button>
              <button
                type="button"
                disabled={!qrDataUrl || savingImage}
                onClick={handleSaveQrCard}
                className="alu-accent-btn alu-sheen flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-50"
              >
                <Download size={14} />
                <span>画像保存</span>
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="alu-circle-btn flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-[#101216] transition-transform hover:scale-[1.02] active:scale-95 dark:text-white"
                >
                  <Share2 size={14} />
                  <span>共有</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* SCAN TAB */}
        {mode === 'scan' && (
          <div className="mt-5 space-y-4">
            {/* Live Camera Viewfinder */}
            <div className="relative overflow-hidden rounded-[22px] border border-black/[0.1] bg-[#07090D] aspect-square max-h-[260px] w-full flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                  {/* Minimal viewfinder corner frame */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/25"
                  >
                    <span className="absolute -top-0.5 -left-0.5 h-6 w-6 rounded-tl-xl border-t-[3px] border-l-[3px] border-[#1482FF]" />
                    <span className="absolute -top-0.5 -right-0.5 h-6 w-6 rounded-tr-xl border-t-[3px] border-r-[3px] border-[#1482FF]" />
                    <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-[3px] border-l-[3px] border-[#1482FF]" />
                    <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-[3px] border-r-[3px] border-[#1482FF]" />
                  </div>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="absolute right-3 bottom-3 flex h-8 items-center gap-1.5 rounded-full bg-black/70 px-3 text-[11px] font-semibold text-white backdrop-blur-sm"
                  >
                    <CameraOff size={13} />
                    <span>停止</span>
                  </button>
                </>
              ) : (
                <div className="flex flex-col items-center gap-3 px-6 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.08] text-[#1482FF]">
                    <QrCode size={24} />
                  </div>
                  <p className="font-gothic text-[12px] leading-relaxed text-[#B4BBC9]">
                    {cameraError || 'カメラでQRコードをスキャンするか、画像から読み取れます。'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="alu-accent-btn flex h-9 items-center gap-1.5 rounded-full px-4 text-[12px] font-semibold transition-transform hover:scale-[1.03] active:scale-95"
                    >
                      <Camera size={14} />
                      <span>カメラ起動</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.06] px-4 text-[12px] font-semibold text-white transition-colors hover:bg-white/[0.12]"
                    >
                      <ImageUp size={14} />
                      <span>画像を選択</span>
                    </button>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImagePick}
                  />
                </div>
              )}
            </div>

            {imageScanError && (
              <p className="font-gothic text-center text-[12px] text-[#E11D48] dark:text-[#FB7185]">
                {imageScanError}
              </p>
            )}

            {/* Paste Air share URL or Code */}
            <form onSubmit={handlePasteSubmit} className="space-y-2">
              <label
                htmlFor="airshare-paste-input"
                className="font-gothic block text-[11px] font-medium text-[#6C7380] dark:text-[#8E97A8]"
              >
                Air share リンク / コードを貼り付け
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="airshare-paste-input"
                  type="text"
                  value={pasteValue}
                  onChange={(e) => {
                    setPasteValue(e.target.value);
                    if (pasteError) setPasteError(null);
                  }}
                  placeholder="https://.../?airshare=as2...."
                  className="font-mono h-10 min-w-0 flex-1 rounded-full border border-black/[0.12] bg-black/[0.03] px-4 text-[11px] text-[#101216] placeholder-[#6C7380] focus:border-[var(--hibiki-accent)] focus:outline-none dark:border-white/[0.14] dark:bg-white/[0.05] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={!pasteValue.trim()}
                  className="alu-accent-btn h-10 shrink-0 rounded-full px-5 text-[12px] font-semibold transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-40"
                >
                  開く
                </button>
              </div>
              {pasteError && (
                <p className="font-gothic text-[11px] text-[#E11D48] dark:text-[#FB7185]">
                  {pasteError}
                </p>
              )}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

interface AirShareReceiveModalProps {
  payload: AirSharePayload | null;
  onClose: () => void;
  onPlayTrack: (track: Track) => void;
  onAddTrackToQueue: (track: Track) => void;
  onAddTrackToPlaylist: (track: Track) => void;
  onSavePlaylist: (playlist: Extract<AirSharePayload, { kind: 'playlist' }>) => void;
  onPlayPlaylist: (tracks: Track[]) => void;
}

export function AirShareReceiveModal({
  payload,
  onClose,
  onPlayTrack,
  onAddTrackToQueue,
  onAddTrackToPlaylist,
  onSavePlaylist,
  onPlayPlaylist,
}: AirShareReceiveModalProps) {
  if (!payload) return null;

  const isTrack = payload.kind === 'track';
  const coverSrc = isTrack ? payload.track.thumbnail : payload.tracks[0]?.thumbnail;
  const accent = isTrack ? payload.track.accentColor : payload.playlist.accentColor;
  const pendingCount = isTrack
    ? (isPlaceholderTrack(payload.track) ? 1 : 0)
    : payload.tracks.filter(isPlaceholderTrack).length;
  const totalCount = isTrack ? 1 : payload.tracks.length;

  return (
    <div
      className="mono-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Air share 受信"
    >
      <div
        className="mono-modal-panel alu-sheet relative w-full max-w-[440px] max-h-[88vh] overflow-y-auto rounded-[28px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="alu-accent-btn flex h-8 w-8 items-center justify-center rounded-full">
              <Radio size={15} strokeWidth={2.2} />
            </span>
            <span className="font-brand text-[18px] font-extrabold italic text-[#101216] dark:text-white">
              Air share<span className="ml-0.5 text-[var(--hibiki-accent)]">.</span>
            </span>
            <span className="font-gothic text-[11px] text-[#6C7380] dark:text-[#8E97A8]">
              {isTrack ? '曲を受信' : 'プレイリストを受信'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="alu-circle-btn flex h-8 w-8 items-center justify-center rounded-full text-[#4E5460] dark:text-[#A6ADBB]"
          >
            <X size={15} />
          </button>
        </div>

        {/* Item Header */}
        <div className="mt-5 flex items-center gap-4">
          <ArtworkImage
            src={coverSrc}
            alt={isTrack ? payload.track.title : payload.playlist.title}
            accentColor={accent}
            className="h-20 w-20 shrink-0 rounded-2xl ring-1 ring-black/[0.08] dark:ring-white/[0.12]"
            iconSize={28}
          />
          <div className="min-w-0 flex-1">
            <h3 className="font-display line-clamp-2 text-[20px] font-bold leading-tight text-[#101216] dark:text-white">
              {isTrack ? payload.track.title : payload.playlist.title}
            </h3>
            <p className="font-gothic mt-1 truncate text-[13px] text-[#4E5460] dark:text-[#A6ADBB]">
              {isTrack
                ? payload.track.artist
                : `${payload.tracks.length}曲`}
              {pendingCount > 0 && (
                <span className="font-mono ml-2 text-[11px] text-[var(--hibiki-accent)] tabular">
                  情報取得中 {totalCount - pendingCount}/{totalCount}
                </span>
              )}
            </p>
            {isTrack && (
              <p className="font-mono mt-0.5 text-[11px] text-[#6C7380] tabular dark:text-[#8E97A8]">
                {formatDuration(payload.track.durationSec, payload.track.isLive)}
                {payload.track.album ? ` · ${payload.track.album}` : ''}
              </p>
            )}
            {!isTrack && payload.playlist.description && (
              <p className="font-gothic mt-1 line-clamp-2 text-[12px] text-[#6C7380] dark:text-[#8E97A8]">
                {payload.playlist.description}
              </p>
            )}
          </div>
        </div>

        {/* Playlist Track Preview */}
        {!isTrack && payload.tracks.length > 0 && (
          <div className="mt-4 max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-black/[0.08] bg-black/[0.03] p-2 dark:border-white/[0.08] dark:bg-white/[0.03]">
            {payload.tracks.map((t, i) => (
              <div
                key={`${t.videoId}-${i}`}
                className="flex items-center gap-2.5 rounded-xl px-2 py-1.5"
              >
                <span className="font-mono w-5 text-right text-[10px] text-[#6C7380] tabular dark:text-[#8E97A8]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-display truncate text-[13px] font-semibold text-[#101216] dark:text-[#F4F6F9]">
                    {t.title}
                  </div>
                  <div className="font-gothic truncate text-[11px] text-[#6C7380] dark:text-[#8E97A8]">
                    {t.artist}
                  </div>
                </div>
                <span className="font-mono text-[10px] text-[#6C7380] tabular dark:text-[#8E97A8]">
                  {formatDuration(t.durationSec, t.isLive)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-5 flex flex-col gap-2">
          {isTrack ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onPlayTrack(payload.track);
                  onClose();
                }}
                className="alu-accent-btn alu-sheen flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13px] font-semibold transition-transform hover:scale-[1.02] active:scale-95"
              >
                <Play size={14} className="fill-current" />
                <span>今すぐ再生</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onAddTrackToQueue(payload.track);
                    onClose();
                  }}
                  className="alu-circle-btn flex h-10 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold text-[#101216] dark:text-white"
                >
                  <ListMusic size={14} />
                  <span>キューに追加</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAddTrackToPlaylist(payload.track);
                  }}
                  className="alu-circle-btn flex h-10 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold text-[#101216] dark:text-white"
                >
                  <Plus size={14} />
                  <span>プレイリストに追加</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={payload.tracks.length === 0}
                onClick={() => {
                  onSavePlaylist(payload);
                  onClose();
                }}
                className="alu-accent-btn alu-sheen flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13px] font-semibold transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-40"
              >
                <Plus size={15} />
                <span>ライブラリに保存して開く</span>
              </button>
              <button
                type="button"
                disabled={payload.tracks.length === 0}
                onClick={() => {
                  onPlayPlaylist(payload.tracks);
                  onClose();
                }}
                className="alu-circle-btn flex h-10 w-full items-center justify-center gap-2 rounded-full text-[12px] font-semibold text-[#101216] disabled:opacity-40 dark:text-white"
              >
                <Play size={13} className="fill-current" />
                <span>保存せず今すぐ再生</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
