import { usePdfStore } from "../store/pdfStore";
import { insertTemplatePages, deletePdfPage, type TemplateOptions } from "./notebookTemplates";

/** Insert `count` template pages after 1-based page `afterPage` (0 = at the start) */
export async function insertPagesAfter(afterPage: number, opts: TemplateOptions, count = 1): Promise<void> {
  const { baseBytes, replaceBase } = usePdfStore.getState();
  if (!baseBytes) return;
  const bytes = await insertTemplatePages(baseBytes, afterPage, opts, count);
  await replaceBase(bytes, (p) => (p > afterPage ? p + count : p));
}

/** Delete 1-based page `page` together with its annotations */
export async function deletePage(page: number): Promise<void> {
  const { baseBytes, replaceBase } = usePdfStore.getState();
  if (!baseBytes) return;
  const bytes = await deletePdfPage(baseBytes, page - 1);
  await replaceBase(bytes, (p) => (p === page ? null : p > page ? p - 1 : p));
}
