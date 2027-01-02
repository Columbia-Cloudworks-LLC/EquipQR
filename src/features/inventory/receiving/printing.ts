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
  // Only the description may be shortened. Measure the actual typeface,
  // including long unbroken identifiers, before any sticker is committed.
  function layout(lines: string[]) {
    const width = 160;
    for (const size of [10, 9, 8]) {
      const rows = lines.map((line, i) => {
        const bold = i === 0;
        let fontSize = bold ? size + 2 : size;
        doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(fontSize);
        // Keep variant suffixes on the number whenever a readable size fits.
        if (i === 1 || i === 5) {
          while (fontSize > 8 && doc.getTextWidth(line) > width - 1) {
            fontSize -= 0.5;
            doc.setFontSize(fontSize);
          }
        }
        const parts: string[] = doc.splitTextToSize(line, width);
        if (i === 2 && parts.length > 1) {
          let short = parts[0];
          while (short && doc.getTextWidth(short + '...') > width) short = short.slice(0, -1);
          return { bold, fontSize, parts: [short + '...'] };
        }
        return { bold, fontSize, parts };
      });
      const spacing = size + 2;
      const height = rows.reduce((total, r) => total + r.parts.length * spacing, 0) + (lines.length - 1) * 2;
      if (height <= 124) return { rows, spacing, height };
    }
    throw Error('Label for ' + lines[0] + ' is too long. Check identifiers and bin before printing.');
  }
  let index = 0;
  for (const t of tags) {
    const { rows, spacing, height } = layout(t.lines);
    const image = await generateQRDataUrl(t.url);
    for (let c = 0; c < t.copies; c++, index++) {
      if (index && (!sheet || index % 10 === 0)) doc.addPage(format, sheet ? 'portrait' : 'landscape');
      const x = sheet ? 18 + 288 * (index % 2) : 0;
      const y = sheet ? 36 + 144 * Math.floor((index % 10) / 2) : 0;
      doc.setDrawColor(190).rect(x + 2, y + 2, 284, 140);
      doc.addImage(image, 'PNG', x + 8, y + 20, 104, 104);
      let baseline = y + (144 - height) / 2 + spacing;
      for (const r of rows) {
        doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(r.fontSize);
        for (const text of r.parts) {
          doc.text(text, x + 118, baseline);
          baseline += spacing;
        }
        baseline += 2;
      }
    }
  }
  return doc;
}
