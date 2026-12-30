interface AcousticWaveRibbonProps {
  playing?: boolean;
  accentColor?: string;
  className?: string;
}

export function AcousticWaveRibbon({
  playing = false,
  accentColor,
  className = 'h-8 w-full',
}: AcousticWaveRibbonProps) {
  return (
    <div aria-hidden="true" className={`pointer-events-none relative overflow-hidden ${className}`}>
      <div
        className={`flex h-full w-[200%] items-center transition-opacity duration-700 ${
          playing ? 'mono-wave-glide opacity-80' : 'mono-wave-glide-paused opacity-35'
        }`}
      >
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C120,10 240,50 360,30 C480,10 600,50 720,30 C840,10 960,50 1080,30 C1140,20 1170,25 1200,30"
            fill="none"
            stroke={accentColor || 'currentColor'}
            strokeWidth="1.2"
          />
        </svg>
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C120,10 240,50 360,30 C480,10 600,50 720,30 C840,10 960,50 1080,30 C1140,20 1170,25 1200,30"
            fill="none"
            stroke={accentColor || 'currentColor'}
            strokeWidth="1.2"
          />
        </svg>
      </div>

      <div
        className={`absolute inset-0 flex h-full w-[200%] items-center transition-opacity duration-700 ${
          playing ? 'mono-wave-glide-rev opacity-45' : 'mono-wave-glide-rev-paused opacity-20'
        }`}
      >
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C180,48 360,12 540,30 C720,48 900,12 1080,30 C1140,36 1170,32 1200,30"
            fill="none"
            className="stroke-[#09090B]/40 dark:stroke-white/45"
            strokeWidth="0.9"
          />
        </svg>
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C180,48 360,12 540,30 C720,48 900,12 1080,30 C1140,36 1170,32 1200,30"
            fill="none"
            className="stroke-[#09090B]/40 dark:stroke-white/45"
            strokeWidth="0.9"
          />
        </svg>
      </div>
    </div>
  );
}
