import { PublicDocument } from '@/components/legal/PublicDocument';
import { useTurnstileToken } from '@/hooks/useTurnstileToken';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PageBackButton } from '@/components/layout/PageBackButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CcpaRightsList } from '@/components/legal/CcpaRightsList';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageSEO } from '@/components/seo/PageSEO';
import { supabase } from '@/integrations/supabase/client';
import {
  PRIVACY_REQUEST_DETAILS_MAX_LENGTH,
  PRIVACY_REQUEST_NAME_MAX_LENGTH,
} from '@/features/legal/privacyRequestLimits';
import TurnstileWidget from '@/components/ui/TurnstileWidget';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REQUEST_TYPES = [
  { value: 'access', label: 'Access My Data' },
  { value: 'deletion', label: 'Delete My Data' },
  { value: 'correction', label: 'Correct My Data' },
  { value: 'opt_out', label: 'Do Not Sell or Share My Personal Information' },
  { value: 'limit_use', label: 'Limit Use of Sensitive Personal Information' },
] as const;

export default function PrivacyRequest() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [requestType, setRequestType] = useState('');
  const [details, setDetails] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { captchaToken, setCaptchaToken, captchaAttempt, resetCaptcha } = useTurnstileToken();

  const captchaEnabled = Boolean(import.meta.env.VITE_TURNSTILE_SITEKEY);

  const isValid =
    fullName.trim().length > 0 &&
    EMAIL_PATTERN.test(email) &&
    requestType.length > 0 &&
    (!captchaEnabled || captchaToken !== null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValid || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (sessionData?.session?.access_token) {
        headers['Authorization'] = `Bearer ${sessionData.session.access_token}`;
      }

      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/submit-privacy-request`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: fullName.trim(),
            email: email.trim(),
            requestType,
            details: details.trim() || undefined,
            captchaToken,
          }),
        },
      );

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to submit request');
      }

      toast.success(
        'Your privacy request has been submitted. We will respond within 45 days.',
      );
      setSubmitted(true);
    } catch (err) {
      const fallbackMessage = 'Failed to submit privacy request. Please try again.';
      const baseMessage = err instanceof Error ? err.message : fallbackMessage;
      const userMessage =
        baseMessage === 'Failed to submit request'
          ? 'Unable to reach the privacy request service right now. Please try again in a moment.'
          : baseMessage;
      setSubmitError(userMessage);
      toast.error(userMessage);
    } finally {
      resetCaptcha();
      setIsSubmitting(false);
    }
  }

  return (
    <PublicDocument>
      <PageSEO
        title="Privacy Request"
        description="Submit a data subject request to EquipQR. Access, delete, correct your personal data, or limit use of sensitive personal information under CCPA/CPRA."
        path="/privacy-request"
      />

      <div className="mb-8">
        <PageBackButton className="mb-4" />
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-4">Privacy Request</h1>
          <p className="text-muted-foreground max-w-2xl mx-auto">
            Use this form to exercise your data privacy rights under the California Consumer
            Privacy Act (CCPA) and the California Privacy Rights Act (CPRA). You may request
            access to, deletion of, or correction of your personal information, opt out of
            the sale or sharing of your personal information, or ask us to limit the use of
            your sensitive personal information.
          </p>
        </div>
      </div>

      <div className="space-y-8">
        <Card>
          <CardHeader>
            <CardTitle>Submit a Request</CardTitle>
          </CardHeader>
          <CardContent>
            {submitted ? (
              <div role="status" className="text-center py-8 space-y-4">
                <p className="text-lg font-medium">
                  We received your request for “{REQUEST_TYPES.find(type => type.value === requestType)?.label}”.
                </p>
                <p className="text-muted-foreground">
                  We’ll contact you at <strong>{email.trim()}</strong> to verify your identity.
                  We’ll respond within 45 calendar days and let you know if we need more time.
                </p>
                <div className="flex flex-wrap justify-center gap-4 pt-4">
                  <Button variant="outline" asChild>
                    <Link to="/privacy-policy">View Privacy Policy</Link>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setFullName('');
                      setEmail('');
                      setRequestType('');
                      setDetails('');
                      resetCaptcha();
                      setSubmitted(false);
                    }}
                  >
                    Submit Another Request
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6" aria-busy={isSubmitting}>
                <div className="grid gap-6 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="fullName">
                      Full Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="fullName"
                      type="text"
                      required
                      maxLength={PRIVACY_REQUEST_NAME_MAX_LENGTH}
                      placeholder="Jane Doe"
                      disabled={isSubmitting}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="email">
                      Email Address <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      required
                      placeholder="jane@example.com"
                      disabled={isSubmitting}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="requestType">
                    Request Type <span className="text-destructive">*</span>
                  </Label>
                  <Select disabled={isSubmitting} value={requestType} onValueChange={setRequestType} required>
                    <SelectTrigger id="requestType" className="min-h-11 h-auto whitespace-normal text-left [&>span]:line-clamp-none">
                      <SelectValue placeholder="Select a request type" />
                    </SelectTrigger>
                    <SelectContent>
                      {REQUEST_TYPES.map((type) => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="details">Additional Details</Label>
                  <Textarea
                    id="details"
                    placeholder="Provide any additional context that may help us process your request (optional)."
                    rows={4}
                    maxLength={PRIVACY_REQUEST_DETAILS_MAX_LENGTH}
                    disabled={isSubmitting}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                  />
                </div>

                {captchaEnabled && (
                  <TurnstileWidget
                    key={captchaAttempt}
                    action="privacy_request"
                    onSuccess={(token) => setCaptchaToken(token)}
                    onError={() => setCaptchaToken(null)}
                    onExpire={() => setCaptchaToken(null)}
                  />
                )}

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2">
                  <p className="text-sm text-muted-foreground">
                    <span className="text-destructive">*</span> Required fields
                  </p>
                  <Button type="submit" disabled={!isValid || isSubmitting}>
                    {isSubmitting ? 'Submitting...' : 'Submit Request'}
                  </Button>
                </div>
                {submitError ? (
                  <p role="alert" aria-live="polite" className="text-sm text-destructive">
                    {submitError}
                  </p>
                ) : null}
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your Privacy Rights</CardTitle>
          </CardHeader>
          <CardContent className="prose prose-sm max-w-none dark:prose-invert">
            <p>
              Under the CCPA/CPRA, California residents have the right to:
            </p>
            <CcpaRightsList variant="summary" />
            <p>
              We do not sell or share personal information for cross-context behavioral
              advertising. For full details about our data practices, see our{' '}
              <Link to="/privacy-policy" className="underline">
                Privacy Policy
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </PublicDocument>
  );
}
