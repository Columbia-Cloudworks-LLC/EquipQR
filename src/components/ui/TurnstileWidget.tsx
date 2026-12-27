import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import { Button } from '@/components/ui/button';

interface TurnstileWidgetProps {
  action: 'signup' | 'login' | 'password_reset' | 'privacy_request' | 'operator_check_in' | 'quick_form';
  onSuccess: (token: string) => void;
  onError?: () => void;
  onExpire: () => void;
}

export default function TurnstileWidget({ action, onSuccess, onExpire, onError }: TurnstileWidgetProps) {
  const ref = useRef<TurnstileInstance>(null);
  const [failure, setFailure] = useState<'challenge' | 'load' | null>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITEKEY;
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<'compact' | 'flexible' | null>(null);

  // Flexible Turnstile frames have a 300px minimum. Card padding varies by form.
  const measure = useEffectEvent((width: number) => {
    const next = width < 300 ? 'compact' : 'flexible';
    if (next === size) return;
    if (size !== null) {
      onExpire();
      setFailure(null);
    }
    setSize(next);
  });

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    measure(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (!siteKey) return null;

  const invalidate = (reason: 'challenge' | 'load') => {
    setFailure(reason);
    (onError ?? onExpire)();
  };

  return (
    <div ref={container} className="mx-auto my-4 w-full min-w-0 max-w-sm" data-turnstile-action={action} data-sitekey={siteKey}>
      {size && (
        <Turnstile
          key={size}
          className="mx-auto"
          ref={ref}
          siteKey={siteKey}
          options={{ action, size, refreshExpired: 'auto', responseField: false, retry: 'never' }}
          onSuccess={(token) => {
            setFailure(null);
            onSuccess(token);
          }}
          onExpire={onExpire}
          onError={() => invalidate('challenge')}
          onTimeout={() => invalidate('challenge')}
          onUnsupported={() => invalidate('load')}
          scriptOptions={{ onError: () => invalidate('load') }}
        />
      )}
      {failure === 'load' && (
        <p role="alert" className="text-sm text-destructive">
          Verification is unavailable. Check that your browser can load challenges.cloudflare.com.
        </p>
      )}
      {failure === 'challenge' && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          Verification did not complete.
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setFailure(null);
            ref.current?.reset();
          }}>
            Retry verification
          </Button>
        </div>
      )}
    </div>
  );
}
