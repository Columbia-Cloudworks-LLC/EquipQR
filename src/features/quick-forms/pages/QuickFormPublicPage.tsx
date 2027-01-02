import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import TurnstileWidget from '@/components/ui/TurnstileWidget';
import { describeFormLoadFailure } from '@/features/public-forms/publicFormLoadError';
import { preparePublicAnswers } from '@/features/public-forms/publicFormValidation';
import { PublicFormFieldInput } from '@/features/public-forms/PublicFormFieldInput';
import {
  LocationChoice,
  PublicFormErrorState,
  PublicFormPanel,
  PublicFormLoadingState,
  PublicFormSuccessCard,
} from '@/features/public-forms/PublicFormStates';
import {
  formatPublicSubmittedAt,
  usePublicFormSubmission,
} from '@/features/public-forms/usePublicFormClientContext';
import {
  loadQuickForm,
  submitQuickForm,
  type QuickFormPublicLoadResult,
} from '@/features/quick-forms/services/quickFormPublicService';
import {
  validateQuickFormValues,
} from '@/features/quick-forms/types/quickForm';

export default function QuickFormPublicPage() {
  const { token = '' } = useParams<{ token: string }>();
  return token ? <QuickForm key={token} token={token} /> : <PublicFormErrorState message="This link is missing a code." />;
}

function QuickForm({ token }: { token: string }) {
  const [snapshot, setSnapshot] = useState<QuickFormPublicLoadResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const captchaRequired = snapshot?.captchaRequired ?? false;
  const collectLocation = snapshot?.form.collectLocation ?? false;
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    submitting,
    setSubmitting,
    submitted,
    setSubmitted,
    submittedAt,
    setSubmittedAt,
    captchaToken,
    setCaptchaToken,
    captchaAttempt,
    resetCaptcha,
    showCaptcha,
    captchaMisconfigured,
    requestLocation,
    clearLocation,
    locationForSubmit,
    gpsStatus,
  } = usePublicFormSubmission({
    captchaRequired,
    collectGps: collectLocation,
  });

  useEffect(() => {
    let cancelled = false;
    void loadQuickForm(token).then(
      (data) => { if (!cancelled) setSnapshot(data); },
      (error) => { if (!cancelled) setLoadError(describeFormLoadFailure(error)); },
    );
    return () => { cancelled = true; };
  }, [token]);

  const values = useMemo(
    () => preparePublicAnswers(snapshot?.form.fields ?? [], draft),
    [snapshot, draft],
  );
  const validation = useMemo(
    () => validateQuickFormValues(snapshot?.form.fields ?? [], values),
    [snapshot, values],
  );

  const canSubmit =
    gpsStatus !== 'pending' &&
    !captchaMisconfigured &&
    validation.isComplete &&
    (!captchaRequired || captchaToken !== null);

  async function handleSubmit() {
    if (!snapshot || !canSubmit || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const location = await locationForSubmit();
      const result = await submitQuickForm({
        token,
        revision: snapshot.revision,
        fieldValues: values,
        clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        latitude: location?.lat ?? null,
        longitude: location?.lng ?? null,
        captchaToken: captchaToken ?? undefined,
      });
      setSubmittedAt(result.submittedAt);
      setSubmitted(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to submit the form.';
      setSubmitError(message);
      toast.error(message);
    } finally {
      resetCaptcha();
      setSubmitting(false);
    }
  }

  function updateValue(fieldId: string, value: unknown) {
    setDraft((prev) => ({ ...prev, [fieldId]: value }));
  }

  if (!snapshot && !loadError) {
    return <PublicFormLoadingState message="Loading form…" />;
  }

  if (!snapshot) {
    return <PublicFormErrorState message={loadError ?? 'The form could not load.'} />;
  }
  const { name: formName, description: formDescription, organizationName, fields } = snapshot.form;

  if (submitted) {
    return (
      <PublicFormSuccessCard title="Submission received">
        <p>
          Your <strong className="text-foreground">{formName}</strong> submission was saved
          {submittedAt ? ` at ${formatPublicSubmittedAt(submittedAt)}` : ''}.
        </p>
        <p className="text-xs">You can close this page. Please wait before submitting again. This link accepts one entry every 10 minutes.</p>
      </PublicFormSuccessCard>
    );
  }

  return (
    <PublicFormPanel submitting={submitting}>
      <p className="border-t-4 border-primary pt-4 text-sm font-semibold text-primary">EquipQR · Quick form</p>
      <div>
        <h1 className="text-2xl font-semibold">{formName}</h1>
        <p className="text-sm text-muted-foreground mt-1">{organizationName}</p>
        {formDescription && <p className="text-sm mt-2">{formDescription}</p>}
        <p className="text-sm text-muted-foreground mt-2">
          Anyone with this link can send an update to the shop’s owners and admins.
          Everyone using this link shares a limit of one entry every 10 minutes and five per hour.
        </p>
        <VideoGuideLink article="field-work/submit-a-quick-form">Watch how to send an update</VideoGuideLink>
      </div>

      {captchaMisconfigured && (
        <Alert variant="destructive">
          <AlertDescription>
            This form cannot accept submissions right now because CAPTCHA is not configured for this environment.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Form details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {fields.map((field) => (
            <PublicFormFieldInput
              key={field.id}
              fieldId={`quick-form-field-${field.id}`}
              label={field.label}
              inputType={field.inputType}
              required={field.required !== false}
              helpText={field.helpText}
              value={draft[field.id]}
              onChange={(value) => updateValue(field.id, value)}
            />
          ))}

          {collectLocation && (
            <LocationChoice gpsStatus={gpsStatus} requestLocation={requestLocation} clearLocation={clearLocation} />
          )}
        </CardContent>
      </Card>

      {showCaptcha && (
        <TurnstileWidget
          key={captchaAttempt}
          action="quick_form"
          onSuccess={(token) => setCaptchaToken(token)}
          onExpire={() => setCaptchaToken(null)}
        />
      )}

      {validation.errors.length > 0 && (
        <Alert>
          <AlertDescription>
            <ul className="list-disc list-inside space-y-1">
              {validation.errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {captchaRequired && !captchaToken && !captchaMisconfigured && (
        <p className="text-xs text-muted-foreground text-center">Complete verification to submit.</p>
      )}

      {submitError && (
        <Alert variant="destructive">
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      )}

      <Button className="w-full" size="lg" disabled={!canSubmit || submitting} onClick={() => void handleSubmit()}>
        {submitting ? 'Submitting…' : 'Submit'}
      </Button>
    </PublicFormPanel>
  );
}
