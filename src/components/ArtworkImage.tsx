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
  accentColor = '#3F3F46',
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
        className={`relative flex items-center justify-center overflow-hidden bg-[#18181C] ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 28% 24%, ${accentColor}55, transparent 68%), linear-gradient(145deg, #1E1E24 0%, #101014 100%)`,
        }}
        role="img"
        aria-label={alt}
      >
        <Disc3 size={iconSize} className="text-white/35" strokeWidth={1.5} />
      </div>
    );
  }

  const needsEdgeCrop =
    src.includes('cover_city_pop_') || src.includes('cover_ambient_rain_');

  return (
    <div className={`relative overflow-hidden bg-[#18181C] ${className}`}>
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
