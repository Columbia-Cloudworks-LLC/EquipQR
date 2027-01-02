import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface DsrEvidencePanelProps {
  canManageDsr: boolean;
  exportArtifacts: Record<string, unknown> | null;
  onGenerate: () => void;
  onRetry: () => void;
  disabled?: boolean;
}

export function DsrEvidencePanel({
  canManageDsr,
  exportArtifacts,
  onGenerate,
  onRetry,
  disabled,
}: DsrEvidencePanelProps) {
  const reported = exportArtifacts?.status ?? 'none';
  const version = exportArtifacts?.version as number | undefined;
  const checksum = exportArtifacts?.checksum_sha256 as string | undefined;
  const validDigest = typeof checksum === 'string' && /^[0-9a-f]{64}$/i.test(checksum);
  const status = reported === 'ready' && !validDigest ? 'regenerate required' : String(reported);
  const actionsDisabled = disabled || !canManageDsr;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Evidence Export</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Status:</span>
          <Badge variant={status === 'failed' ? 'destructive' : 'outline'}>{status}</Badge>
        </div>
        {version ? <p className="text-xs text-muted-foreground">Version: {version}</p> : null}
        <p className="text-sm text-muted-foreground">Download a private JSON snapshot of this case, checklist and timeline. Keep it in a secure location.</p>
        {validDigest ? <p className="text-xs text-muted-foreground break-all">Checksum: {checksum}</p> : null}
        {canManageDsr ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onGenerate} disabled={actionsDisabled}>
              Generate and download
            </Button>
            <Button size="sm" variant="secondary" onClick={onRetry} disabled={actionsDisabled || status !== 'failed' || Number(exportArtifacts?.retry_count) >= 3}>
              Retry
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
