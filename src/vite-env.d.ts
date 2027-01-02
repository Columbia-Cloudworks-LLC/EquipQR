/// <reference types="vite/client" />
/// <reference types="vitest/client" />

declare const __APP_VERSION__: string;
declare const __REPORT_COMMIT__: string;
declare const __ANIMATION_DEBUG__: boolean;
declare const __PUBLIC_RELEASES__: readonly import('@/features/releases/lib/publicReleaseTypes').PublicRelease[];

interface ImportMetaEnv {
  readonly VITE_PREVIEW_QUICK_LOGIN?: string;
  readonly VITE_CLARITY_PROJECT_ID?: string;
  readonly VITE_GA_MEASUREMENT_ID?: string;
  readonly VITE_GBP_REVIEW_URL?: string;
}
