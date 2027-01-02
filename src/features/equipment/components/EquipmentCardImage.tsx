import { useState } from 'react';
import { Forklift } from 'lucide-react';
import { displayableImageSrc } from '@/services/imageUploadService';

interface EquipmentCardImageProps {
  url?: string | null;
  alt: string;
  loading?: 'eager' | 'lazy';
}

export function EquipmentCardImage({ url, alt, loading }: EquipmentCardImageProps) {
  const src = displayableImageSrc(url);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Forklift aria-hidden className="size-[45%] max-h-12 max-w-12 text-muted-foreground/50" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className="absolute inset-0 h-full w-full object-cover"
      loading={loading}
      decoding="async"
      onError={() => setFailedSrc(src)}
    />
  );
}
