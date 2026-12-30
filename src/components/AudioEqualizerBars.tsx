interface AudioEqualizerBarsProps {
  playing?: boolean;
  className?: string;
  barClassName?: string;
}

export function AudioEqualizerBars({
  playing = true,
  className = 'h-3.5 w-3.5',
  barClassName = 'bg-[#09090B] dark:bg-[#F4F4F6]',
}: AudioEqualizerBarsProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end justify-between gap-[2px] ${className}`}
    >
      <span
        className={`h-full w-[1.5px] rounded-full ${barClassName} ${
          playing ? 'mono-eq-1' : 'scale-y-[0.26] opacity-50'
        }`}
      />
      <span
        className={`h-full w-[1.5px] rounded-full ${barClassName} ${
          playing ? 'mono-eq-2' : 'scale-y-[0.5] opacity-50'
        }`}
      />
      <span
        className={`h-full w-[1.5px] rounded-full ${barClassName} ${
          playing ? 'mono-eq-3' : 'scale-y-[0.34] opacity-50'
        }`}
      />
      <span
        className={`h-full w-[1.5px] rounded-full ${barClassName} ${
          playing ? 'mono-eq-4' : 'scale-y-[0.6] opacity-50'
        }`}
      />
    </span>
  );
}
