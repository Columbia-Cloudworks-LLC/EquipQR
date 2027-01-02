import { Button } from '@/components/ui/button';

type Props = {
  subject: 'office review' | 'payment follow-up';
  online: boolean;
  query: { isError: boolean; refetch: () => void };
};

export function OfficeReadStatus({ subject, online, query }: Props) {
  const review = subject === 'office review';
  if (!online) return <p role="status">{review ? 'Reconnect to review this job.' : 'Reconnect to check payment.'}</p>;
  if (query.isError) return (
    <div role="alert">
      <p>{review ? 'Could not load the office review.' : 'Could not load payment follow-up.'}</p>
      <Button type="button" variant="outline" onClick={() => void query.refetch()}>Retry {subject}</Button>
    </div>
  );
  return <p role="status">Loading {subject}…</p>;
}
