import { jsPDF } from 'jspdf';
import { z } from 'zod';
import { inspectionSummary, ratings } from '@/features/equipment/passport/inspectionRatings';
import type { Chapter } from '@/features/equipment/passport/servicePassport';

const titles = {
  'service-history': 'Machine service history',
  'work-order': 'Completed work order',
  'pm-checklist': 'Maintenance checklist',
};
const order = z.object({
  reference: z.string(),
  date: z.string().nullable(),
  opened: z.string().nullable(),
  priority: z.string(),
  labor: z.number().nullable(),
  pm: z.boolean().nullable(),
  inspected: z.boolean(),
  checkedAt: z.string().nullable(),
  shared: z.boolean(),
  hours: z.number().nullable(),
  parts: z.array(z.object({ sku: z.string(), quantity: z.number() })).nullable(),
  checklist: z.array(z.object({
    title: z.string().nullable(), section: z.string().nullable(), condition: z.string().nullable(),
  })).nullable(),
});
const machine = z.object({
  shop: z.string(), make: z.string().nullable(), model: z.string().nullable(), ending: z.string().nullable(),
  jobs: z.array(order),
});

const date = (value: string | null) => value ? new Date(value).toISOString().slice(0, 10) : 'Date unrecorded';
const meter = (value: number | null) => value == null ? 'Meter unavailable' : value.toLocaleString() + ' h';

export function servicePdf(kind: keyof typeof titles, data: unknown, chapters: Chapter[]) {
  const file = machine.parse(data);
  if (kind !== 'service-history' && file.jobs.length !== 1) throw new Error('Missing work order');
  if (kind === 'pm-checklist' && !file.jobs[0].inspected) throw new Error('Missing inspection');
  const doc = new jsPDF({ format: 'letter', unit: 'pt' });
  doc.setProperties({ title: titles[kind], author: 'EquipQR' });
  const generated = date(new Date().toISOString());
  const ink = '#172532';
  const muted = '#44586b';
  const machineId = [file.make, file.model].filter(Boolean).join(' ') || 'Equipment';
  let y = 0;

  function page() {
    if (y) doc.addPage();
    doc.setFillColor(ink).rect(0, 0, 612, 84, 'F');
    doc.setFillColor('#ffbf17').rect(42, 24, 5, 38, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor('#ffcf51').text('EquipQR', 60, 32);
    doc.setFontSize(21).setTextColor('#ffffff').text(titles[kind], 60, 59);
    doc.setFontSize(10).text('Serial ending   ' + (file.ending || 'Unknown'), 570, 34, { align: 'right' });
    doc.setFont('helvetica', 'normal').text('Issued   ' + generated, 570, 55, { align: 'right' });
    y = 112;
  }

  function space(height: number) {
    if (y + height > 730) page();
  }

  function line(value: string, size = 11, bold = false, indent = 0) {
    const font = bold ? 'bold' : 'normal';
    doc.setFont('helvetica', font).setFontSize(size);
    const lines: string[] = doc.splitTextToSize(value.replace(/\s+/g, ' ').trim(), 528 - indent);
    for (const text of lines) {
      space(size + 5);
      doc.setFont('helvetica', font).setFontSize(size).setTextColor(bold ? ink : muted);
      doc.text(text, 42 + indent, y);
      y += size + 5;
    }
  }

  function divider(title: string) {
    space(65);
    doc.setFillColor('#edf2f6').rect(42, y - 11, 528, 23, 'F');
    y += 4;
    line(title, 11, true, 8);
    y += 6;
  }

  page();
  line(machineId, 17, true);
  line(file.shop, 12);
  y += 9;
  if (!file.jobs.length) line('No completed work orders recorded at this shop.');
  for (const job of file.jobs) {
    const label = job.inspected || job.pm ? 'Preventive maintenance' : 'Service';
    divider(date(job.date) + '    /    ' + label + '    /    Order ' + job.reference.toUpperCase());
    line(meter(job.hours) + (job.inspected ? '     ·     Checklist completed ' + date(job.checkedAt) : ''), 11, false, 8);
    if (kind === 'work-order') {
      line('Opened ' + date(job.opened) + '     ·     Priority ' + job.priority + '     ·     Completed ' + date(job.date), 11, false, 8);
      if (job.labor != null) line('Total order labor    ' + meter(job.labor), 11, false, 8);
    }
    if (kind !== 'pm-checklist') {
      if (job.shared) line('Multi-machine order. Parts are recorded against the whole order.', 10, false, 8);
      for (const part of job.parts ?? []) line('Part ' + part.sku + '    ×    ' + part.quantity, 11, false, 8);
    }
    if (job.checklist) {
      if (!job.checklist.length) line('No checklist items recorded.', 11, false, 8);
      let group = '';
      for (const item of job.checklist) {
        if (item.section && item.section !== group) {
          group = item.section;
          space(42);
          y += 6;
          line(group, 11, true, 8);
        }
        const value = item.condition ?? '';
        const rating = Object.hasOwn(ratings, value) ? ratings[value] : 'Not rated';
        line((item.title || 'Inspection item') + '   -   ' + rating, 11, false, 16);
      }
    }
    y += 12;
  }
  if (kind === 'service-history') {
    for (const chapter of chapters) {
      divider('Released history    /    ' + date(chapter.since) + ' to ' + date(chapter.until));
      if (chapter.shop) line(chapter.shop, 11, true, 8);
      if (!chapter.events.length) line('No completed service recorded in this period.', 11, false, 8);
      for (const event of chapter.events) {
        line([date(event.date), event.category, meter(event.hours), ...event.parts].join('   ·   '), 11, false, 8);
        if (event.inspection) line('PM checklist    ' + inspectionSummary(event.inspection), 10, false, 8);
      }
      y += 12;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor('#c8d3dc').line(42, 740, 570, 740);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(muted)
      .text('Recorded service only. Dates in UTC. Customer details, notes and prices omitted.', 42, 759)
      .text('Page ' + i + ' of ' + pages, 570, 759, { align: 'right' });
  }
  return doc;
}
