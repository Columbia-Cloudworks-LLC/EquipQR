import React, { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { cn } from '@/lib/utils';

export interface DemoVideoProps {
  /** Demo filename without extension. `landingVideo` appends mp4, webm, and jpg. */
  baseName: string;
  /**
   * Build a public URL for a demo file.
   * Injected so unit tests can pass a stub instead of {@link landingVideo}.
   */
  buildUrl: (filename: string) => string;
  /** Accessible label describing what the demo shows. Required for a11y. */
  alt: string;
  /**
   * Optional extra class names applied to the root frame. The frame already
   * provides a mobile-portrait aspect ratio (9:19.5, matching the 1080×2340
   * source captures) and a max-width, so callers usually only need to add
   * margin/alignment utilities.
   */
  className?: string;
}

/**
 * Renders an autoplaying, looping, muted demo video for the marketing pages.
 *
 * Why a video element (not a GIF):
 *  - The original mobile screen captures are 1080×2340 and run ~35–40s. As
 *    GIFs they were 19–37 MB each; encoded as H.264/VP9 at 720px width they
 *    drop to ~1.5–3.5 MB while remaining crisp on a phone-frame display.
 *
 * Accessibility:
 *  - Muted + playsInline + autoPlay + loop = browser-allowed mobile autoplay.
 *  - Native controls are always exposed so every user can pause, seek, or stop
 *    the looping motion without relying on a global reduced-motion setting.
 *  - When `prefers-reduced-motion: reduce` is set, autoplay is suppressed and
 *    the poster image is shown instead while controls remain available.
 *  - `aria-label` on the `<video>` provides a text alternative for the moving
 *    content.
 */
export const DemoVideo: React.FC<DemoVideoProps> = ({
  baseName,
  buildUrl,
  alt,
  className,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const mp4Src = buildUrl(`${baseName}.mp4`);
  const webmSrc = buildUrl(`${baseName}.webm`);
  const posterSrc = buildUrl(`${baseName}.jpg`);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (prefersReducedMotion) {
      video.pause();

      const resetToStart = () => {
        try {
          video.currentTime = 0;
        } catch {
          // Seeking can throw InvalidStateError before metadata is available.
        }
      };

      // HAVE_METADATA (1) is required before currentTime can be set safely.
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        resetToStart();
        return;
      }

      let cancelled = false;
      const onLoadedMetadata = () => {
        if (!cancelled) resetToStart();
      };
      video.addEventListener('loadedmetadata', onLoadedMetadata, { once: true });

      return () => {
        cancelled = true;
        video.removeEventListener('loadedmetadata', onLoadedMetadata);
      };
    }

    // Best-effort autoplay; some browsers reject the promise silently.
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => undefined);
    }
  }, [prefersReducedMotion, failed]);

  if (failed) {
    return (
      <div className="border-l-2 border-primary pl-5">
        <p className="font-semibold">Demo video unavailable</p>
        <p className="mt-2 text-muted-foreground">Follow the steps above or use the screenshots below.</p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'mx-auto w-full max-w-xs overflow-hidden bg-black',
        'aspect-1080/2340',
        className,
      )}
    >
      <video
        ref={videoRef}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
        poster={posterSrc}
        autoPlay={!prefersReducedMotion}
        loop
        muted
        playsInline
        preload="metadata"
        controls
        aria-label={alt}
      >
        <source src={webmSrc} type="video/webm" />
        <source src={mp4Src} type="video/mp4" onError={() => setFailed(true)} />
        {/* Browsers without <video> support fall through to this text. */}
        <p>
          Your browser does not support inline video.{' '}
          <a href={mp4Src}>Download the demo (MP4)</a>.
        </p>
      </video>
    </div>
  );
};
