interface AcousticWaveRibbonProps {
  playing?: boolean;
  accentColor?: string;
  className?: string;
}

export function AcousticWaveRibbon({
  playing = false,
  accentColor = '#E83B3B',
  className = 'h-12 w-full',
}: AcousticWaveRibbonProps) {
  return (
    <div aria-hidden="true" className={`pointer-events-none relative overflow-hidden ${className}`}>
      {/* Primary harmonic wave */}
      <div
        className={`flex h-full w-[200%] items-center transition-opacity duration-500 ${
          playing ? 'hibiki-wave-glide opacity-75' : 'hibiki-wave-glide-paused opacity-25'
        }`}
      >
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C100,8 200,52 300,30 C400,8 500,52 600,30 C700,8 800,52 900,30 C1000,8 1100,52 1200,30"
            fill="none"
            stroke={accentColor}
            strokeWidth="1.6"
            strokeOpacity="0.8"
          />
        </svg>
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C100,8 200,52 300,30 C400,8 500,52 600,30 C700,8 800,52 900,30 C1000,8 1100,52 1200,30"
            fill="none"
            stroke={accentColor}
            strokeWidth="1.6"
            strokeOpacity="0.8"
          />
        </svg>
      </div>

      {/* Counter-phase secondary shimmer wave */}
      <div
        className={`absolute inset-0 flex h-full w-[200%] items-center transition-opacity duration-500 ${
          playing ? 'hibiki-wave-glide-rev opacity-45' : 'hibiki-wave-glide-rev-paused opacity-15'
        }`}
      >
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C150,50 300,10 450,30 C600,50 750,10 900,30 C1050,50 1125,20 1200,30"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1"
            strokeOpacity="0.45"
          />
        </svg>
        <svg viewBox="0 0 1200 60" preserveAspectRatio="none" className="h-full w-1/2">
          <path
            d="M0,30 C150,50 300,10 450,30 C600,50 750,10 900,30 C1050,50 1125,20 1200,30"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1"
            strokeOpacity="0.45"
          />
        </svg>
      </div>
    </div>
  );
}
