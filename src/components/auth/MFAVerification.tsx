import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useMFA } from '@/hooks/useMFA';
import { Loader2, ShieldCheck } from 'lucide-react';

interface MFAVerificationProps {
  onSuccess: () => void;
  onError?: (error: string) => void;
}

const MFAVerification: React.FC<MFAVerificationProps> = ({ onSuccess, onError }) => {
  const { challengeAndVerify } = useMFA();
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<{ message: string; invalidCode: boolean } | null>(null);
  const otpContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const firstInput = otpContainerRef.current?.querySelector('input');
    firstInput?.focus();
  }, []);

  const handleVerify = useCallback(async (verifyCode: string) => {
    if (isLoading || verifyCode.length !== 6) return;

    setIsLoading(true);
    setError(null);

    try {
      const { error: verifyError } = await challengeAndVerify(verifyCode);
      if (verifyError) throw verifyError;
    } catch (cause) {
      const reason = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
      const expired = reason === 'mfa_challenge_expired';
      const invalidCode = expired || reason === 'mfa_verification_failed';
      const message = expired
        ? 'Verification expired. Enter a new code from your authenticator app.'
        : invalidCode
          ? 'Invalid verification code. Please try again.'
          : 'Could not verify your code. Check your connection and try again.';
      setError({ message, invalidCode });
      if (invalidCode) setCode('');
      onError?.(message);
      return;
    } finally {
      setIsLoading(false);
    }
    onSuccess();
  }, [challengeAndVerify, isLoading, onSuccess, onError]);

  const handleCodeChange = useCallback((value: string) => {
    setError(null);
    setCode(value);
    // Auto-submit when 6 digits are entered
    if (value.length === 6) {
      handleVerify(value);
    }
  }, [handleVerify]);

  return (
    <div className="flex flex-col items-center space-y-6 p-6">
      <div className="flex flex-col items-center space-y-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <ShieldCheck className="h-6 w-6 text-primary" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight">
          Two-Factor Authentication
        </h2>
        <p className="text-sm text-muted-foreground">
          Enter the 6-digit code from your authenticator app
        </p>
      </div>

      <div ref={otpContainerRef} className="flex flex-col items-center space-y-4">
        <InputOTP
          maxLength={6}
          value={code}
          onChange={handleCodeChange}
          disabled={isLoading}
          aria-label="Verification code"
          aria-invalid={error?.invalidCode ? 'true' : 'false'}
          aria-describedby={error ? 'mfa-verify-error' : undefined}
        >
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
            <InputOTPSlot index={3} />
            <InputOTPSlot index={4} />
            <InputOTPSlot index={5} />
          </InputOTPGroup>
        </InputOTP>

        {error ? (
          <p
            id="mfa-verify-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {error.message}
          </p>
        ) : null}
      </div>

      <Button
        onClick={() => handleVerify(code)}
        disabled={isLoading || code.length !== 6}
        className="w-full max-w-65"
      >
        {isLoading ? (
          <div role="status" aria-label="Verifying code">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          </div>
        ) : null}
        Verify
      </Button>
    </div>
  );
};

export default MFAVerification;
