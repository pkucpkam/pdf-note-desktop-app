/**
 * Configure pdfjs-dist to use its bundled worker.
 * This must be imported once before any PDF rendering occurs.
 *
 * We use the legacy build (no native ES module worker) for Vite compatibility.
 */
import * as pdfjsLib from "pdfjs-dist";

// Point to the worker bundled with pdfjs-dist.
// Vite will copy this file to the output directory automatically
// because we reference it as a URL with the `?url` suffix.
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };
