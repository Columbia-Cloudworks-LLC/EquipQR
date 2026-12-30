import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import type { Plugin } from 'vite';

// Load only on explicit OCR requests. Never send document pixels to a CDN.
export function documentOcrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const english: { langPath: string } = require('@tesseract.js-data/eng');
  const files = new Map<string,string>([
    ['worker.min.js','tesseract.js/dist/worker.min.js'],
    ['eng.traineddata.gz',path.resolve(english.langPath,'..','4.0.0_best_int','eng.traineddata.gz')],
    ...['','-simd','-relaxedsimd'].map((variant): [string,string] => {
      const name = 'tesseract-core' + variant + '-lstm.wasm.js';
      return [name,'tesseract.js-core/' + name];
    }),
  ]);
  const resolve = (file: string) => path.resolve('node_modules',file);
  return {
    name: 'local-document-ocr',
    configureServer(server) {
      server.middlewares.use('/document-ocr', (req, res, next) => {
        const name = req.url?.split('?')[0].slice(1) ?? '';
        const file = files.get(name);
        if (!file) return next();
        res.setHeader('Content-Type',name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        fs.createReadStream(resolve(file)).pipe(res);
      });
    },
    generateBundle() {
      for (const [name,file] of files) this.emitFile({
        type: 'asset', fileName: 'document-ocr/' + name, source: fs.readFileSync(resolve(file)),
      });
    },
  };
}
