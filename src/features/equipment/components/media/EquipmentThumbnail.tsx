import { useState } from 'react';
import { ImageOff, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EquipmentThumbnailProps {
  src: string | null | undefined;
  retryLabel?: string;
  className?: string;
}

export function EquipmentThumbnail({ src, retryLabel, className }: EquipmentThumbnailProps) {
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) {
    return (
      <img
        src={src}
        alt=""
        className={cn('h-full w-full object-cover', className)}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(src)}
      />
    );
  }

  // A thumbnail inside the explorer is already part of a preview button.
  if (src && retryLabel) {
    return (
      <button
        type="button"
        className="grid size-full place-items-center rounded text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        aria-label={retryLabel}
        title="Photo unavailable. Retry photo"
        onClick={() => setFailed(null)}
      >
        <RefreshCw className="size-4" aria-hidden />
      </button>
    );
  }
  return (
    <span className="grid size-full place-items-center text-muted-foreground" role="img" aria-label="Photo unavailable">
      <ImageOff className="size-4" aria-hidden />
    </span>
  );
}
