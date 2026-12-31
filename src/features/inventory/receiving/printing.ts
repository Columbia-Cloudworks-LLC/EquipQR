import { generateQRDataUrl } from '@/utils/qr';
export const tagPath = (job: string, lot: string, revision: number) =>
  '/dashboard/inventory/receiving?job=' + job + '&view=Labels&lot=' + lot + '&copy=' + revision;
type Tag = { url: string; lines: string[]; copies: number };
export async function labelFile(tags: Tag[], sheet: boolean) {
  const { jsPDF } = await import('jspdf');
  const count = tags.reduce((a, t) => a + t.copies, 0);
  if (!count || count > 1000) throw Error('Choose 1 to 1,000 labels per PDF.');
  const format = sheet ? 'letter' : [288, 144];
  const doc = new jsPDF({
    unit: 'pt',
    compress: true,
    format,
    orientation: sheet ? 'portrait' : 'landscape',
  });
  let index = 0;
  for (const t of tags) {
    const image = await generateQRDataUrl(t.url);
    for (let c = 0; c < t.copies; c++, index++) {
      if (index && (!sheet || index % 10 === 0)) doc.addPage(format, sheet ? 'portrait' : 'landscape');
      const x = sheet ? 18 + 288 * (index % 2) : 0;
      const y = sheet ? 36 + 144 * Math.floor((index % 10) / 2) : 0;
      doc.setDrawColor(190).rect(x + 2, y + 2, 284, 140);
      doc.addImage(image, 'PNG', x + 8, y + 20, 104, 104);
      t.lines.forEach((s, i) => {
        doc.setFont('helvetica', i === 0 ? 'bold' : 'normal').setFontSize(i === 0 ? 12 : 10);
        doc.text(String(doc.splitTextToSize(s, 158)[0] || ''), x + 118, y + 26 + i * 17);
      });
    }
  }
  return doc;
}
