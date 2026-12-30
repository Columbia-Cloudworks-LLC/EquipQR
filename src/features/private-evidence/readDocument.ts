import type { PDFDocumentProxy } from 'pdfjs-dist';

const root = location.origin + '/document-ocr';
const limit = 2200;
async function open(file: Blob) {
  const url = root + '/pdf.min.mjs';
  const { getDocument, GlobalWorkerOptions }: typeof import('pdfjs-dist') = await import(/* @vite-ignore */ url);
  GlobalWorkerOptions.workerSrc = root + '/pdf.worker.min.mjs';
  return getDocument({ data: new Uint8Array(await file.arrayBuffer()),
    maxImageSize: 24000000, useSystemFonts: true, useWasm: false });
}
async function paint(pdf: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement) {
  const page = await pdf.getPage(number);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2.5, limit / Math.max(width,height)) });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
}
export async function renderPage(file: Blob, number: number, canvas: HTMLCanvasElement) {
  const task = await open(file);
  try {
    const pdf = await task.promise;
    await paint(pdf,number,canvas);
    return pdf.numPages;
  } finally { await task.destroy(); }
}

// Bound work for large scans. Reviewers can still inspect every page.
export async function extractText(file: File) {
  const { createWorker, OEM } = await import('tesseract.js');
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const task = file.type === 'application/pdf' ? await open(file) : null;
  const canvas = document.createElement('canvas');
  const parts: string[] = [];
  try {
    const pdf = await task?.promise;
    for (let i = 1; i <= Math.min(pdf?.numPages ?? 1, 5); i++) {
      if (pdf) {
        const data = await (await pdf.getPage(i)).getTextContent();
        const text = data.items.map(item => 'str' in item ? item.str : '').join(' ').trim();
        if (text.length > 25) { parts.push(text); continue; }
        await paint(pdf,i,canvas);
      } else {
        const image = await createImageBitmap(file);
        const ratio = Math.min(1,limit / Math.max(image.width,image.height));
        canvas.width = image.width * ratio;
        canvas.height = image.height * ratio;
        canvas.getContext('2d')?.drawImage(image,0,0,canvas.width,canvas.height);
        image.close();
      }
      worker ??= await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: root + '/worker.min.js', corePath: root, langPath: root,
        workerBlobURL: false, cacheMethod: 'none',
      });
      parts.push((await worker.recognize(canvas)).data.text);
    }
    return parts.join(' ').slice(0,100000);
  } finally {
    await worker?.terminate();
    await task?.destroy();
    canvas.width = canvas.height = 0;
  }
}
