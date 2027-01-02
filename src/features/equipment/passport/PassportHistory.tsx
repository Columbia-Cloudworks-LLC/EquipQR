import { inspectionSummary } from './inspectionRatings';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type Chapter, displayTime, hourLabel } from './servicePassport';

export function PassportHistory({ chapters, preview = false }: { chapters: Chapter[]; preview?: boolean }) {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = chapters.at(-1);
  if (!latest) return null;

  async function download() {
    setLoading(true);
    setFailed(false);
    try {
      const { passportPDF } = await import('./passportPDF');
      passportPDF(chapters).save('EquipQR-service-history.pdf');
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label={preview ? 'Buyer preview' : 'Released service history'} className="space-y-4 break-words">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{latest.make} {latest.model}</h2>
          <p className="text-sm text-muted-foreground">Serial ending in {latest.serialEnding}</p>
        </div>
        {!preview && <Button variant="outline" disabled={loading} onClick={download}>
          <Download className="mr-2 h-4 w-4" />{loading ? 'Preparing PDF…' : 'Download PDF'}
        </Button>}
      </div>
      {failed && <p role="alert">Could not create the PDF. Please try again.</p>}
      <p className="text-sm text-muted-foreground">
        Only completed work during these tracking periods appears here. Other maintenance may exist.
      </p>
      {chapters.map((item, index) => (
        <article key={item.until} className="overflow-hidden rounded-lg border">
          <div className="space-y-2 bg-muted/60 p-4">
            <h3 className="font-semibold">Chapter {index + 1}{item.shop && ' · Serviced by ' + item.shop}</h3>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div><p className="text-muted-foreground">Tracked since</p>
                <time dateTime={item.since}>{displayTime(item.since)}</time>
                <p className="font-medium">{hourLabel(item.startHours)}</p></div>
              <div><p className="text-muted-foreground">{preview && item === latest ? 'As of now' : 'Released'}</p>
                <time dateTime={item.until}>{displayTime(item.until)}</time>
                <p className="font-medium">{hourLabel(item.endHours)}</p></div>
            </div>
          </div>
          {!item.events.length && <p className="p-4 text-sm">No completed service in this period.</p>}
          <ol className="divide-y">
            {item.events.map((event, i) => (
              <li key={event.date + '-' + i} className="space-y-1 p-4 text-sm">
                <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
                  <time dateTime={event.date}>{event.date}</time>
                  <span>{hourLabel(event.hours)}</span>
                </div>
                <p className="font-medium">{event.category} completed</p>
                {event.inspection && <p>PM checklist · {inspectionSummary(event.inspection)}</p>}
                {event.parts.length > 0 && <p>Parts and fluids · {event.parts.join(', ')}</p>}
              </li>
            ))}
          </ol>
        </article>
      ))}
    </section>
  );
}
