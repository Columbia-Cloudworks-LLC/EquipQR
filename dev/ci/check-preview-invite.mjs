// Resend's dedicated success fixture does not send mail to a real recipient.
import { invitationSite } from '../../supabase/functions/_shared/invitation-sender.ts';

const key = process.env.RESEND_API_KEY;
if (!key) {
  console.warn('::warning::Preview sender check skipped. The preview environment has no Resend key.');
} else {
  const { from } = invitationSite('https://preview.equipqr.app', 'preview');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `preview-invitation-check/${process.env.GITHUB_RUN_ID}`,
    },
    body: JSON.stringify({
      from,
      to: ['delivered@resend.dev'],
      subject: 'EquipQR preview invitation sender check',
      text: 'Automated deployment check. No organization invitation was created.',
    }),
  });
  if (!response.ok || !(await response.json()).id) {
    throw new Error(`Preview invitation sender check failed (HTTP ${response.status}).`);
  }
  console.log('Resend accepted the preview invitation sender.');
}
