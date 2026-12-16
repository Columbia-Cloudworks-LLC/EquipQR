import { inspectionSummary } from './inspectionRatings';
import { jsPDF } from 'jspdf';
import { type Chapter, hourLabel } from './servicePassport';

function utc(value: string) {
  return new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function passportPDF(chapters: Chapter[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 0;
  const page = () => {
    if (y) doc.addPage();
    doc.setFillColor(24, 38, 49).rect(0, 0, 210, 27, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(255)
      .text('EquipQR   /   Service passport', 16, 17);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(74, 84, 98);
    doc.text('Completed service during the tracking windows shown. Other maintenance may exist.', 16, 285);
    doc.text(String(doc.getNumberOfPages()), 194, 285, { align: 'right' });
    y = 39;
  };
  const line = (value: string, bold = false, size = 10) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    const lines: string[] = doc.splitTextToSize(value, 178);
    for (const text of lines) {
      if (y > 272) page();
      doc.setTextColor(24, 38, 49).setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size)
        .text(text, 16, y);
      y += size * 0.53;
    }
  };
  page();
  chapters.forEach((item, index) => {
    if (y > 236) page();
    line('Chapter ' + (index + 1) + '    /    ' + item.make + ' ' + item.model, true, 14);
    line('Serial ending in ' + item.serialEnding + (item.shop ? '     |     Serviced by ' + item.shop : ''));
    line('Tracked from ' + utc(item.since) + '   (' + hourLabel(item.startHours) + ')');
    line('Released on ' + utc(item.until) + '   (' + hourLabel(item.endHours) + ')');
    y += 3;
    if (!item.events.length) line('No completed service recorded in this window.');
    for (const event of item.events) {
      if (y > 261) page();
      doc.setDrawColor(213, 221, 228).line(16, y, 194, y);
      y += 6;
      line([event.date, event.category + ' completed', hourLabel(event.hours)].join('     /     '), true);
      if (event.inspection) line('PM checklist    ' + inspectionSummary(event.inspection));
      if (event.parts.length) line('Parts / fluids    ' + event.parts.join(', '));
      y += 2;
    }
    y += 8;
  });
  return doc;
}
