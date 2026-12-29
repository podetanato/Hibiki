interface AudioEqualizerBarsProps {
  playing?: boolean;
  className?: string;
  barClassName?: string;
}

export function AudioEqualizerBars({
  playing = true,
  className = 'h-3.5 w-4',
  barClassName = 'bg-[#E83B3B]',
}: AudioEqualizerBarsProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end justify-between gap-[2px] ${className}`}
    >
      <span
        className={`h-full w-[2.5px] rounded-full ${barClassName} ${
          playing ? 'hibiki-eq-bar-1' : 'scale-y-[0.3] opacity-60'
        }`}
      />
      <span
        className={`h-full w-[2.5px] rounded-full ${barClassName} ${
          playing ? 'hibiki-eq-bar-2' : 'scale-y-[0.55] opacity-60'
        }`}
      />
      <span
        className={`h-full w-[2.5px] rounded-full ${barClassName} ${
          playing ? 'hibiki-eq-bar-3' : 'scale-y-[0.38] opacity-60'
        }`}
      />
      <span
        className={`h-full w-[2.5px] rounded-full ${barClassName} ${
          playing ? 'hibiki-eq-bar-4' : 'scale-y-[0.65] opacity-60'
        }`}
      />
    </span>
  );
}
