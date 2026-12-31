import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface DsrLifecycleActionsProps {
  canManageDsr: boolean;
  canVerify: boolean;
  isProcessing: boolean;
  pending: boolean;
  extended: boolean;
  onVerify: (verificationMethod: string) => void;
  onComplete: () => void;
  onDeny: (reason: string) => void;
  onExtend: (reason: string) => void;
}

export function DsrLifecycleActions({
  canManageDsr,
  canVerify,
  isProcessing,
  pending,
  extended,
  onVerify,
  onComplete,
  onDeny,
  onExtend,
}: DsrLifecycleActionsProps) {
  const [verificationMethod, setVerificationMethod] = useState('');
  const [denyReason, setDenyReason] = useState('');
  const [extendReason, setExtendReason] = useState('');

  if (!canManageDsr) {
    return null;
  }

  return (
    <fieldset disabled={pending} className="min-w-0 space-y-3 rounded-md border p-3">
      <h3 className="text-sm font-medium">Case actions</h3>
      <p className="text-sm text-muted-foreground">Completing, denying or extending a request sends a status notice when email is enabled.</p>
      {canVerify && (
        <div className="space-y-2">
          <Select value={verificationMethod} onValueChange={setVerificationMethod} disabled={!canVerify}>
            <SelectTrigger aria-label="Verification method">
              <SelectValue placeholder="Select verification method" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="authenticated_match">Authenticated Match</SelectItem>
              <SelectItem value="email_challenge">Email Challenge</SelectItem>
              <SelectItem value="manual_review">Manual Review</SelectItem>
              <SelectItem value="authorized_agent">Authorized Agent</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onVerify(verificationMethod)}
            disabled={!canVerify || !verificationMethod}
          >
            Verify & Start Processing
          </Button>
        </div>
      )}
      {!isProcessing && (
        <p className="text-sm text-muted-foreground" id="privacy-completion-steps">
          {canVerify ? 'Verify the request, then finish the checklist to complete it.' : 'Finish the checklist below to complete this request.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => { if (window.confirm('Complete and close this privacy request?')) onComplete(); }} aria-describedby={isProcessing ? undefined : 'privacy-completion-steps'} disabled={!isProcessing}>
          Complete
        </Button>
      </div>

      <div className="space-y-2">
        <Input
          value={denyReason}
          onChange={(event) => setDenyReason(event.target.value)}
          placeholder="Denial reason"
          aria-label="Denial reason"
        />
        <Button
          size="sm"
          variant="destructive"
          onClick={() => { if (window.confirm('Deny and close this privacy request?')) onDeny(denyReason); }}
          disabled={!denyReason.trim()}
        >
          Deny Request
        </Button>
      </div>

      <div className="space-y-2">
        <Input
          value={extendReason}
          onChange={(event) => setExtendReason(event.target.value)}
          placeholder="Extension reason"
          aria-label="Extension reason"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => onExtend(extendReason)}
          disabled={extended || !extendReason.trim()}
        >
          {extended ? 'Deadline extended' : 'Extend Deadline'}
        </Button>
      </div>
    </fieldset>
  );
}
