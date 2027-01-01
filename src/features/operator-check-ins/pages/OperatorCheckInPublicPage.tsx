import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ExternalLink } from '@/components/ui/external-link';
import { OPERATOR_DAILY_CHECK_INS_DOCS_URL } from '@/lib/documentationUrl';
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
  loadOperatorCheckinForm,
  submitOperatorCheckin,
} from '@/features/operator-check-ins/services/operatorCheckinPublicService';
import type {
  CapturedFieldValue,
  OperatorChecklistAnswer,
  OperatorChecklistDataField,
  OperatorChecklistTemplateItem,
} from '@/features/operator-check-ins/types/operatorChecklist';
import {
  formatCapturedFieldValue,
  validateOperatorChecklistAnswers,
  validateOperatorInputFields,
} from '@/features/operator-check-ins/types/operatorChecklist';
import { groupChecklistItemsBySection } from '@/utils/pmChecklistHelpers';
import { OperatorCheckinChecklistItemRow } from '@/features/operator-check-ins/components/OperatorCheckinChecklistItemRow';

export default function OperatorCheckInPublicPage() {
  const { token = '' } = useParams<{ token: string }>();
  return token ? <OperatorForm key={token} token={token} /> : <PublicFormErrorState message="This link is missing a code." />;
}

function OperatorForm({ token }: { token: string }) {
  const [revision, setRevision] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [dataFields, setDataFields] = useState<OperatorChecklistDataField[]>([]);
  const [items, setItems] = useState<OperatorChecklistTemplateItem[]>([]);
  const [equipmentPreviewFields, setEquipmentPreviewFields] = useState<CapturedFieldValue[]>([]);
  const [alreadyRecorded, setAlreadyRecorded] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [locationCollectionEnabled, setLocationCollectionEnabled] = useState(false);
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [complianceNotice, setComplianceNotice] = useState('');
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [answers, setAnswers] = useState<Record<string, OperatorChecklistAnswer>>({});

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
    coords,
    requestLocation,
    clearLocation,
    locationForSubmit,
    gpsStatus,
  } = usePublicFormSubmission({
    captchaRequired,
    collectGps: locationCollectionEnabled,
  });

  const grouped = useMemo(() => groupChecklistItemsBySection(items), [items]);
  const operatorFields = useMemo(
    () => dataFields.filter((field) => field.source === 'operator_input'),
    [dataFields],
  );
  const readOnlyFields = useMemo(
    () => dataFields.filter((field) => field.source !== 'operator_input'),
    [dataFields],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await loadOperatorCheckinForm(token);
        if (cancelled) return;
        setRevision(data.revision);
        setTemplateName(data.template.name);
        setDataFields(data.template.dataFields);
        setItems(data.template.checklistItems);
        setEquipmentPreviewFields(data.equipmentPreviewFields);
        setLocationCollectionEnabled(data.locationCollectionEnabled && !data.alreadySubmittedToday);
        setCaptchaRequired(data.captchaRequired);
        setComplianceNotice(data.complianceNotice);
        if (data.alreadySubmittedToday) {
          setAlreadyRecorded(true);
          setSubmittedAt(data.lastSubmittedAt ?? null);
        }
      } catch (error) {
        if (!cancelled) setLoadError(describeFormLoadFailure(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const answerList = useMemo(() => Object.values(answers), [answers]);
  const checklistValidation = useMemo(
    () => validateOperatorChecklistAnswers(items, answerList),
    [items, answerList],
  );
  const operatorValues = useMemo(
    () => preparePublicAnswers(operatorFields, draft),
    [operatorFields, draft],
  );
  const fieldValidation = useMemo(
    () => validateOperatorInputFields(dataFields, operatorValues),
    [dataFields, operatorValues],
  );

  const canSubmit =
    gpsStatus !== 'pending' &&
    !captchaMisconfigured &&
    fieldValidation.isComplete &&
    checklistValidation.isComplete &&
    (!captchaRequired || captchaToken !== null);

  const validationMessages = useMemo(
    () => [...fieldValidation.errors, ...checklistValidation.errors],
    [fieldValidation.errors, checklistValidation.errors],
  );

  const hasFormProgress = useMemo(() => {
    const hasOperatorInput = Object.values(operatorValues).some(
      (value) => value !== undefined && value !== null && value !== '',
    );
    return Object.keys(answers).length > 0 || hasOperatorInput || captchaToken !== null;
  }, [answers, operatorValues, captchaToken]);

  function getReadOnlyValue(field: OperatorChecklistDataField): string {
    if (field.source === 'equipment_snapshot') {
      const preview = equipmentPreviewFields.find((item) => item.field_id === field.id);
      return formatCapturedFieldValue(preview?.value);
    }
    if (field.source === 'client_context' && field.clientKey === 'gps_location') {
      if (gpsStatus === 'pending') return 'Requesting location…';
      if (gpsStatus === 'granted' && coords) return `${coords.lat}, ${coords.lng}`;
      if (gpsStatus === 'denied') return 'Not provided';
      return 'Not requested';
    }
    if (field.source === 'client_context' && field.clientKey === 'browser_timezone') {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    if (field.source === 'client_context' && field.clientKey === 'submitted_timestamp') {
      return 'Recorded when you submit';
    }
    return '—';
  }

  async function handleSubmit() {
    if (!canSubmit || submitting) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const location = await locationForSubmit();
      const result = await submitOperatorCheckin({
        token,
        revision,
        operatorFieldValues: operatorValues,
        checklistAnswers: answerList,
        clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        latitude: location?.lat ?? null,
        longitude: location?.lng ?? null,
        captchaToken: captchaToken ?? undefined,
      });
      if ('alreadyRecorded' in result) {
        setAlreadyRecorded(true);
        return;
      }
      setSubmittedAt(result.submittedAt);
      setSubmitted(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to submit check-in.';
      setSubmitError(message);
      toast.error(message);
    } finally {
      resetCaptcha();
      setSubmitting(false);
    }
  }

  function toggleAnswer(itemId: string, passed: boolean) {
    if (submitting) return;
    setAnswers((prev) => ({
      ...prev,
      [itemId]: { item_id: itemId, passed },
    }));
  }

  function updateOperatorValue(fieldId: string, value: unknown) {
    setDraft((prev) => ({ ...prev, [fieldId]: value }));
  }

  function handleResetForm() {
    setSubmitError(null);
    clearLocation();
    setDraft({});
    setAnswers({});
    resetCaptcha();
  }

  if (loading) {
    return <PublicFormLoadingState message="Loading check-in form…" />;
  }

  if (loadError) {
    return <PublicFormErrorState message={loadError} />;
  }

  const checkInDay = 'The daily check-in period starts at midnight UTC.';
  if (alreadyRecorded) {
    return (
      <PublicFormSuccessCard title="Check-in already recorded">
        <p>A check-in for <strong>{templateName}</strong> was recorded
          {submittedAt ? ` at ${formatPublicSubmittedAt(submittedAt)}` : ' in this period'}.</p>
        <p>No new check-in was submitted. {checkInDay} Ask your supervisor if you need to record another inspection.</p>
        <p>{complianceNotice}</p>
      </PublicFormSuccessCard>
    );
  }

  if (submitted) {
    return (
      <PublicFormSuccessCard title="Check-in complete">
        <p>
          Your <strong className="text-foreground">{templateName}</strong> check-in was saved
          {submittedAt ? ` at ${formatPublicSubmittedAt(submittedAt)}` : ''}.
        </p>
        <p>{complianceNotice}</p>
        <p className="text-xs">{checkInDay} Use this QR code again in the next period.</p>
      </PublicFormSuccessCard>
    );
  }

  return (
    <PublicFormPanel submitting={submitting}>
      <p className="border-t-4 border-primary pt-4 text-sm font-semibold text-primary">EquipQR · Daily check-in</p>
      <div>
        <h1 className="text-2xl font-semibold">{templateName}</h1>
        <p className="text-sm text-muted-foreground mt-1">Daily operator check-in</p>
        <p className="text-sm mt-2">Operators can send the shop a record of today’s inspection.</p>
        <VideoGuideLink article="field-work/submit-an-operator-check-in">Watch how to check in</VideoGuideLink>
        <p className="text-sm mt-2">
          <ExternalLink href={OPERATOR_DAILY_CHECK_INS_DOCS_URL}>
            What is a daily operator check-in?
          </ExternalLink>
        </p>
      </div>

      <Alert>
        <AlertDescription>{complianceNotice}</AlertDescription>
      </Alert>

      {captchaMisconfigured && (
        <Alert variant="destructive">
          <AlertDescription>
            This check-in form cannot accept submissions right now because CAPTCHA is not configured for this environment.
          </AlertDescription>
        </Alert>
      )}

      {(operatorFields.length > 0 || readOnlyFields.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Check-in details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {operatorFields.map((field) => (
              <PublicFormFieldInput
                key={field.id}
                fieldId={`operator-field-${field.id}`}
                label={field.label}
                inputType={field.inputType ?? 'text'}
                required={field.required === true}
                helpText={field.helpText}
                value={draft[field.id]}
                onChange={(value) => updateOperatorValue(field.id, value)}
              />
            ))}
            {readOnlyFields.map((field) => (
              <div key={field.id} className="space-y-1">
                <p className="text-sm font-medium">{field.label}</p>
                {field.helpText && <p className="text-xs text-muted-foreground">{field.helpText}</p>}
                <p className="text-sm text-muted-foreground">{getReadOnlyValue(field)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {items.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Swipe right for Pass, left for Fail. You can also tap Pass or Fail.
        </p>
      )}

      {Object.entries(grouped).map(([section, sectionItems]) => (
        <Card key={section}>
          <CardHeader>
            <CardTitle className="text-base">{section}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {sectionItems.map((item) => (
              <OperatorCheckinChecklistItemRow
                key={item.id}
                item={item}
                answer={answers[item.id]}
                onAnswer={(passed) => toggleAnswer(item.id, passed)}
              />
            ))}
          </CardContent>
        </Card>
      ))}

      {locationCollectionEnabled && (
        <LocationChoice gpsStatus={gpsStatus} requestLocation={requestLocation} clearLocation={clearLocation} />
      )}

      {showCaptcha && (
        <TurnstileWidget
          key={captchaAttempt}
          action="operator_check_in"
          onSuccess={(token) => setCaptchaToken(token)}
          onExpire={() => setCaptchaToken(null)}
        />
      )}

      {validationMessages.length > 0 && (
        <Alert>
          <AlertDescription>
            <ul className="list-disc list-inside space-y-1">
              {validationMessages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {captchaRequired && !captchaToken && !captchaMisconfigured && (
        <p className="text-xs text-muted-foreground text-center">Complete verification to submit.</p>
      )}

      {hasFormProgress && (
        <Button
          type="button"
          variant="outline"
          className="w-full min-h-[44px] touch-manipulation"
          disabled={submitting}
          onClick={handleResetForm}
        >
          Reset form
        </Button>
      )}

      {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}
      <Button className="w-full" size="lg" disabled={!canSubmit || submitting} onClick={() => void handleSubmit()}>
        {submitting ? 'Submitting…' : 'Submit daily check-in'}
      </Button>
    </PublicFormPanel>
  );
}
