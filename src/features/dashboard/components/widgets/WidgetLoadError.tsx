import { Button } from '@/components/ui/button';

export function WidgetLoadError({ label, retry }: { label: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
      <span>Couldn’t load {label}.</span>
      <Button variant="outline" className="min-h-11" onClick={() => retry()}>Try again</Button>
    </div>
  );
}
