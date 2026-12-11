import { copyFileSync } from 'node:fs';
copyFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), new URL('../public/pdf.worker.min.mjs', import.meta.url));
copyFileSync(new URL('../node_modules/pdfjs-dist/build/pdf.min.mjs', import.meta.url), new URL('../public/pdf.min.mjs', import.meta.url));
