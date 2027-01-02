import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Camera, CircleDot, Loader2, Square, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useSimpleOrganizationSafe } from '@/hooks/useSimpleOrganization';
import { useSubmitTicket } from '../hooks/useSubmitTicket';
import { collectSessionDiagnostics } from '../utils/sessionDiagnostics';
import { recordSteps } from '../utils/capture';
import {
  MAX_DESCRIPTION,
  MAX_REPLAY_MS,
  redact,
  replaySvg,
  safeRoute,
  type Replay,
} from '../../../../supabase/functions/_shared/ticket-data';
import {
  DEFAULT_SUPPORT_ACCESS_HOURS,
  grantSupportAccess,
  useSupportOperators,
} from '@/features/organization/hooks/useSupportAccess';

interface SubmitTicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  image?: Promise<string | null>;
  path?: string;
}

function Recording({ onDone }: { onDone: (replay?: Replay) => void }) {
  const stop = useRef<(discard?: boolean) => void>(() => {});
  const [left, setLeft] = useState(MAX_REPLAY_MS / 1000);
  useEffect(() => {
    const timer = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    stop.current = recordSteps(onDone);
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') stop.current();
    }
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      clearInterval(timer);
      stop.current(true);
    };
  }, [onDone]);
  return (
    <div
      data-report-ui
      className="fixed left-1/2 top-3 z-[150] flex -translate-x-1/2 items-center gap-2 rounded-xl border bg-background p-2 text-sm shadow-lg"
    >
      <span role="status" className="flex items-center gap-1 whitespace-nowrap px-1">
        <CircleDot className="h-4 w-4 text-destructive" />
        Recording {left}s
      </span>
      <Button onClick={() => stop.current()} size="sm">
        <Square className="mr-1 h-3 w-3" />
        Stop
      </Button>
      <Button onClick={() => onDone()} variant="ghost" size="sm">
        Discard
      </Button>
    </div>
  );
}

function ReplayPreview({ replay }: { replay: Replay }) {
  const [url, setUrl] = useState('');
  const [count, setCount] = useState(0);
  useEffect(() => {
    const link = URL.createObjectURL(new Blob([replaySvg(replay)], { type: 'image/svg+xml' }));
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [replay, count]);
  return (
    <button type="button" className="w-full text-xs text-primary" onClick={() => setCount((n) => n + 1)}>
      {url && (
        <img
          alt="Masked replay of the controls you used"
          src={url}
          className="mx-auto max-h-36 rounded border"
        />
      )}
      Play again · {Math.ceil(replay.duration / 1000)}s
    </button>
  );
}

export default function SubmitTicketDialog({
  open,
  onOpenChange,
  image,
  path = window.location.pathname,
}: SubmitTicketDialogProps) {
  const { mutate, isPending } = useSubmitTicket();
  const client = useQueryClient();
  const org = useSimpleOrganizationSafe()?.currentOrganization;
  const isOwner = org?.userRole === 'owner';
  const [reviewAccess, setReviewAccess] = useState(false);
  const { data: operators, isError: operatorsFailed, refetch: retryOperators } = useSupportOperators(open && reviewAccess && isOwner ? org?.id : undefined);
  const [description, setDescription] = useState('');
  const [diagnostics, setDiagnostics] = useState(false);
  const [grant, setGrant] = useState(false);
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [attach, setAttach] = useState(false);
  const [recording, setRecording] = useState(false);
  const [replay, setReplay] = useState<Replay>();
  const finishRecording = useCallback((steps?: Replay) => {
    setRecording(false);
    setReplay(steps);
  }, []);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const submitting = useRef(false);
  useEffect(() => {
    let active = true;
    void image?.then((value) => {
      if (active) setPhoto(value);
    });
    return () => {
      active = false;
    };
  }, [image]);
  const text = redact(description);
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submitting.current || isPending) return;
    if (text.length < 10) {
      setError('Add a little more detail so we can help (at least 10 characters).');
      return;
    }
    submitting.current = true;
    setError('');
    mutate(
      {
        requestId,
        description: text,
        includeDiagnostics: diagnostics,
        metadata: collectSessionDiagnostics(org?.id, path, diagnostics, client),
        includeScreenshot: attach && !!photo,
        includeReplay: !!replay,
        evidence: { ...(attach && photo ? { screenshot: photo } : {}), ...(replay ? { replay } : {}) },
      },
      {
        onSuccess: ({ ticketId }) => {
          toast.success('Report received · ' + ticketId.slice(0, 8), {
            description: 'Track this report and replies in Support.',
          });
          if (grant && !operatorsFailed && isOwner && org && operators?.length) {
            void grantSupportAccess({
              organizationId: org.id,
              durationHours: DEFAULT_SUPPORT_ACCESS_HOURS,
              source: 'bug_report',
              ticketRef: ticketId,
              expectedOperators: operators,
            })
              .then(() => {
                toast.success('EquipQR Support can access your organization for 24 hours.');
                void client.invalidateQueries({ queryKey: ['support-access', org.id] });
              })
              .catch(() =>
                toast.error('Report received, but access was not granted. Try again in settings.'),
              );
          }
          onOpenChange(false);
        },
        onError: (err) => {
          submitting.current = false;
          setError(err.message);
        },
      },
    );
  };

  if (recording) return <Recording onDone={finishRecording} />;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!isPending) onOpenChange(value);
      }}
    >
      <DialogContent
        data-report-ui
        data-clarity-mask="true"
        data-sentry-block=""
        className="rr-block max-h-[92dvh] overflow-y-auto sm:max-w-lg"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Report an issue</DialogTitle>
          <DialogDescription>
            Send a private report to EquipQR Support. Nothing is sent until you submit.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={isPending} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ticket-description">What were you trying to do?</Label>
              <Textarea
                id="ticket-description"
                rows={4}
                maxLength={MAX_DESCRIPTION}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setError('');
                }}
                placeholder="I tried to save a work order. The button kept spinning and nothing saved."
              />
              <p className="text-xs text-muted-foreground">
                Tell us what happened instead. Leave out passwords and personal details.
              </p>
              {text !== description.trim() && (
                <p className="text-xs break-words">Redacted preview · {text}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={attach ? 'secondary' : 'outline'}
                aria-pressed={attach}
                disabled={!photo}
                onClick={() => {
                  setAttach(!attach);
                  setExpanded(false);
                }}
                className="px-2 text-xs sm:text-sm"
              >
                <Camera className="mr-1 h-4 w-4" />
                {attach ? 'Remove image' : 'Add screenshot'}
              </Button>
              {replay ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setReplay(undefined)}
                  className="px-2 text-xs sm:text-sm"
                >
                  <Trash2 className="mr-1 h-4 w-4" />
                  Remove replay
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="px-2 text-xs sm:text-sm"
                  onClick={() => setRecording(true)}
                >
                  <CircleDot className="mr-1 h-4 w-4" />
                  Record steps
                </Button>
              )}
            </div>
            {photo === null && (
              <p role="status" className="text-xs">
                Screenshot unavailable. You can still send a report.
              </p>
            )}
            {(attach || replay) && (
              <div className="flex flex-wrap items-start justify-center gap-2">
                {attach && photo && (
                  <button
                    type="button"
                    className="min-w-0 flex-1 basis-1/3 text-xs text-primary"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    <img
                      className={expanded ? 'w-full rounded border' : 'mx-auto max-h-36 rounded border'}
                      src={'data:image/jpeg;base64,' + photo}
                      alt="Masked screenshot to include"
                    />
                    {expanded ? 'Collapse image' : 'Review image'}
                  </button>
                )}
                {replay && (
                  <div className={expanded ? 'w-full' : 'min-w-0 flex-1 basis-1/3'}>
                    <ReplayPreview replay={replay} />
                  </div>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Record up to 30 seconds of controls and clicks. Typed values are hidden. Review attachments
              before sending. Links expire in 7 days.
            </p>
            <label htmlFor="ticket-logs" className="flex items-start gap-2 text-sm">
              <Checkbox
                id="ticket-logs"
                checked={diagnostics}
                onCheckedChange={(v) => setDiagnostics(v === true)}
              />
              Include recent error categories and my last 15 minutes of server activity
            </label>
            <details className="text-xs text-muted-foreground" onToggle={(event) => {
              if (event.currentTarget.open) setReviewAccess(true);
            }}>
              <summary className="cursor-pointer">What else is included?</summary>
              <p className="pt-2">
                Your report includes the page ({safeRoute(path)}), app version, branch, build,
                organization ID, browser, screen size and a reference for support. Only the team can see
                the private GitHub issue.
              </p>
              {org &&
                (isOwner && operatorsFailed ? (
                  <div role="alert" className="mt-3 space-y-2">
                    <p>Could not load support staff. You can still send your report without granting access.</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void retryOperators()}>Retry</Button>
                  </div>
                ) : isOwner ? (
                  <label htmlFor="ticket-support" className="mt-3 flex items-start gap-2">
                    <Checkbox
                      id="ticket-support"
                      checked={grant && !!operators?.length}
                      disabled={!operators?.length}
                      onCheckedChange={(v) => setGrant(v === true)}
                    />
                    <span>
                      Let EquipQR Support access my organization for 24 hours to look into this.
                      {operators
                        ? operators.length ? ' Operators — ' + operators.join(', ') : ' No operators are available.'
                        : ' Waiting for operator identities.'}
                    </span>
                  </label>
                ) : (
                  <p className="pt-2">Ask your organization owner to grant support access.</p>
                ))}
            </details>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending...
                </>
              ) : (
                'Submit Report'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
