/**
 * Shared client-context hooks for public token-gated forms: optional GPS
 * capture with consent status and Cloudflare Turnstile wiring.
 */

import { useTurnstileToken } from '@/hooks/useTurnstileToken';
import { useEffect, useRef, useState } from 'react';
import { userLimitsSensitivePi } from '@/features/equipment/services/equipmentQRPermissions';
import { supabase } from '@/integrations/supabase/client';

export type PublicFormGpsStatus = 'idle' | 'pending' | 'granted' | 'denied';

type Coords = { lat: number; lng: number };

export interface PublicFormGeolocation {
  coords: Coords | null;
  gpsStatus: PublicFormGpsStatus;
  requestLocation: () => Promise<void>;
  clearLocation: () => void;
  locationForSubmit: () => Promise<Coords | null>;
}

// Anonymous visitors can opt in per form. A browser permission grant never
// overrides the signed-in account's privacy setting or a failed profile lookup.
async function locationParticipant(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    if (!data.session) return 'anonymous';
    const id = data.session.user.id;
    return (await userLimitsSensitivePi(id)) ? null : id;
  } catch {
    return null;
  }
}

export function usePublicFormGeolocation(enabled: boolean): PublicFormGeolocation {
  const [capture, setCapture] = useState<{ coords: Coords; participant: string } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<PublicFormGpsStatus>('idle');
  const attempt = useRef(0);

  function clearLocation() {
    attempt.current++;
    setCapture(null);
    setGpsStatus('idle');
  }

  useEffect(() => {
    if (!enabled) clearLocation();
    return () => { attempt.current++; };
  }, [enabled]);

  async function requestLocation() {
    if (!enabled) return;
    const current = ++attempt.current;
    setGpsStatus('pending');
    const participant = await locationParticipant();
    if (current !== attempt.current) return;
    if (!participant || !navigator.geolocation) {
      setGpsStatus('denied');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (current !== attempt.current) return;
        setCapture({ coords: { lat: coords.latitude, lng: coords.longitude }, participant });
        setGpsStatus('granted');
      },
      () => {
        if (current === attempt.current) setGpsStatus('denied');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  async function locationForSubmit() {
    if (!enabled || !capture) return null;
    const current = attempt.current;
    const participant = await locationParticipant();
    return current === attempt.current && participant === capture.participant ? capture.coords : null;
  }

  return { coords: capture?.coords ?? null, gpsStatus, requestLocation, clearLocation, locationForSubmit };
}

export interface PublicFormCaptchaState {
  captchaAttempt: number;
  resetCaptcha: () => void;
  captchaToken: string | null;
  setCaptchaToken: (token: string | null) => void;
  /** Render the CAPTCHA widget (required + site key configured). */
  showCaptcha: boolean;
  /** Required by the server but no site key in this build — block submits. */
  captchaMisconfigured: boolean;
}

/** Cloudflare Turnstile visibility/misconfiguration state shared by public form pages. */
export function usePublicFormCaptcha(captchaRequired: boolean): PublicFormCaptchaState {
  const { captchaToken, setCaptchaToken, captchaAttempt, resetCaptcha } = useTurnstileToken();
  const captchaSiteKey = import.meta.env.VITE_TURNSTILE_SITEKEY as string | undefined;

  return {
    captchaToken,
    setCaptchaToken,
    captchaAttempt,
    resetCaptcha,
    showCaptcha: captchaRequired && Boolean(captchaSiteKey),
    captchaMisconfigured: captchaRequired && !captchaSiteKey,
  };
}

export interface PublicFormSubmissionState extends PublicFormCaptchaState, PublicFormGeolocation {
  submitting: boolean;
  setSubmitting: (value: boolean) => void;
  submitted: boolean;
  setSubmitted: (value: boolean) => void;
  submittedAt: string | null;
  setSubmittedAt: (value: string | null) => void;
}

/**
 * Bundled submit-lifecycle state for public token-gated form pages:
 * submitting/submitted flags plus the CAPTCHA and optional GPS context.
 */
export function usePublicFormSubmission(options: {
  captchaRequired: boolean;
  collectGps: boolean;
}): PublicFormSubmissionState {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const captcha = usePublicFormCaptcha(options.captchaRequired);
  const geolocation = usePublicFormGeolocation(options.collectGps);

  return {
    submitting,
    setSubmitting,
    submitted,
    setSubmitted,
    submittedAt,
    setSubmittedAt,
    ...captcha,
    ...geolocation,
  };
}

/** Format a submission timestamp in the submitter's locale. */
export function formatPublicSubmittedAt(value: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return value;
  }
}
