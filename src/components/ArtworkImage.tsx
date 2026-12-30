import { useState, useEffect } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  accentColor?: string;
  className?: string;
  imgClassName?: string;
  iconSize?: number;
}

export function ArtworkImage({
  src,
  alt,
  accentColor = '#71717A',
  className = '',
  imgClassName = '',
  iconSize = 24,
}: ArtworkImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-[#EBEBEF] dark:bg-[#141418] ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 30% 25%, ${accentColor}30, transparent 70%)`,
        }}
        role="img"
        aria-label={alt}
      >
        <Disc3 size={iconSize} className="text-[#09090B]/25 dark:text-white/25" strokeWidth={1.25} />
      </div>
    );
  }

  const needsEdgeCrop =
    src.includes('cover_city_pop_') || src.includes('cover_ambient_rain_');

  return (
    <div className={`relative overflow-hidden bg-[#EBEBEF] dark:bg-[#141418] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${needsEdgeCrop ? 'scale-[1.06]' : ''} ${imgClassName}`}
      />
    </div>
  );
}
