import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { PublicDocument } from '@/components/legal/PublicDocument';
import { useTurnstileToken } from '@/hooks/useTurnstileToken';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '@/hooks/useSession';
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
  const { getCurrentOrganization } = useSession();
  const activeShop = getCurrentOrganization();
  const shop = activeShop?.userStatus === 'active' && !activeShop.isSupportAccess ? activeShop : null;
  const [shareWith, setShareWith] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const submitted = receipt !== null;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { captchaToken, setCaptchaToken, captchaAttempt, resetCaptcha } = useTurnstileToken();
  const confirmation = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const restarting = useRef(false);

  useEffect(() => {
    if (submitted) {
      confirmation.current?.focus({ preventScroll: true });
      confirmation.current?.scrollIntoView({ block: 'center' });
    } else if (restarting.current) {
      restarting.current = false;
      firstField.current?.focus();
    }
  }, [submitted]);

  // Never transfer a previous choice to a different active shop.
  useEffect(() => { setShareWith(null); }, [shop?.id]);

  const captchaEnabled = Boolean(import.meta.env.VITE_TURNSTILE_SITEKEY);

  const isValid =
    fullName.trim().length > 0 &&
    EMAIL_PATTERN.test(email.trim()) &&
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
            organizationId: shop && shareWith === shop.id ? shop.id : null,
            details: details.trim() || undefined,
            captchaToken,
          }),
        },
      );

      if (!res.ok) {
        const message = res.status === 429 ? 'A similar request was received recently or the daily limit was reached. Wait before trying again.'
          : res.status === 403 ? 'Shop access changed. Check your membership or submit without sharing with a shop.'
          : res.status === 400 ? 'Check the form fields and complete verification again.'
          : 'We could not confirm receipt. Contact privacy@equipqr.app before submitting again.';
        setSubmitError(message);
        return;
      }
      const data = await res.json();
      if (data?.success !== true || typeof data.requestId !== 'string' || !data.requestId.trim()) {
        setSubmitError('No receipt was returned. Email privacy@equipqr.app before submitting again.');
        return;
      }
      setReceipt(data.requestId);
    } catch {
      setSubmitError('We could not confirm receipt. Check your connection or contact privacy@equipqr.app.');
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
            Request a copy, correction or deletion of personal information, opt out of sale or sharing,
            or limit the use of sensitive information. You can submit without signing in.
          </p>
          <VideoGuideLink article="privacy-and-support/submit-privacy-request">Watch how to send a request</VideoGuideLink>
        </div>
      </div>

      <div className="space-y-8">
        <Card>
          <CardHeader>
            <CardTitle as="h2">{submitted ? 'Request received' : 'Submit a Request'}</CardTitle>
          </CardHeader>
          <CardContent>
            {submitted ? (
              <div ref={confirmation} tabIndex={-1} role="status" className="space-y-4 py-5 text-center">
                <p className="text-lg font-medium">
                  We received your request for “{REQUEST_TYPES.find(type => type.value === requestType)?.label}”.
                </p>
                <p className="text-muted-foreground">
                  Keep this reference for follow-up with the privacy team.
                </p>
                <p className="font-mono text-sm select-all">{receipt}</p>
                <p className="text-muted-foreground">
                  The privacy team reviews requests manually and can contact you at <strong>{email.trim()}</strong> to verify your identity.
                  For help, email <a className="text-primary underline" href="mailto:privacy@equipqr.app">privacy@equipqr.app</a> with the reference.
                </p>
                <div className="flex flex-wrap justify-center gap-4 pt-4">
                  <Button variant="outline" asChild>
                    <Link to="/privacy-policy">View Privacy Policy</Link>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      restarting.current = true;
                      setFullName('');
                      setEmail('');
                      setRequestType('');
                      setDetails('');
                      resetCaptcha();
                      setShareWith(null);
                      setReceipt(null);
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
                      ref={firstField}
                      autoComplete="name"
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
                      autoComplete="email"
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

                <div className="space-y-3 text-sm leading-relaxed">
                  <p>
                    This request goes to EquipQR for review. You can also email{' '}
                    <a className="text-primary underline" href="mailto:privacy@equipqr.app">privacy@equipqr.app</a>.
                    Leave out passwords, access codes and identity documents.
                  </p>
                  {shop && (
                    <label className="flex items-start gap-3 rounded-md border p-3">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-primary"
                        checked={shareWith === shop.id}
                        disabled={isSubmitting}
                        onChange={event => setShareWith(event.target.checked ? shop.id : null)}
                      />
                      <span>Also share my name, email and full request with the owners and admins of <strong>{shop.name}</strong>.</span>
                    </label>
                  )}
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
            <CardTitle as="h2">Your Privacy Rights</CardTitle>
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
