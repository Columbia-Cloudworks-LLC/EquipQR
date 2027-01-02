import { useCallback, useState } from 'react';

export function useAttachedNoteImages(options?: {
  /** Only enable for new notes whose save path persists the image files. */
  allowOffline?: boolean;
  onAddWhileOffline?: () => void;
}) {
  const [attachedImages, setAttachedImages] = useState<File[]>([]);
  const { allowOffline = false, onAddWhileOffline } = options ?? {};

  const handleImagesAdd = useCallback(
    (files: File[]) => {
      if (!allowOffline && typeof navigator !== 'undefined' && !navigator.onLine) {
        onAddWhileOffline?.();
        return;
      }
      setAttachedImages((prev) => [...prev, ...files]);
    },
    [allowOffline, onAddWhileOffline],
  );

  const handleImageRemove = useCallback((index: number) => {
    setAttachedImages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearAttachedImages = useCallback(() => {
    setAttachedImages([]);
  }, []);

  return {
    attachedImages,
    setAttachedImages,
    handleImagesAdd,
    handleImageRemove,
    clearAttachedImages,
  };
}
