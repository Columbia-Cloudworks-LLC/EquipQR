import { useCallback, useState } from 'react';

/** One challenge per form. Remount the widget after every submission attempt. */
export function useTurnstileToken() {
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaAttempt, setCaptchaAttempt] = useState(0);
  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null);
    setCaptchaAttempt(attempt => attempt + 1);
  }, []);
  return { captchaToken, setCaptchaToken, captchaAttempt, resetCaptcha };
}
