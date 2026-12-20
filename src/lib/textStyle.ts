import { IText } from "fabric";
import type { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore, serializeCanvas } from "../store/annotationStore";
import { useToolStore, type TextStyle } from "../store/toolStore";

/** Convert our TextStyle into fabric IText properties */
export function textStyleToFabric(s: Partial<TextStyle>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (s.fontFamily !== undefined) out.fontFamily = s.fontFamily;
  if (s.fontSize !== undefined) out.fontSize = s.fontSize;
  if (s.bold !== undefined) out.fontWeight = s.bold ? "bold" : "normal";
  if (s.italic !== undefined) out.fontStyle = s.italic ? "italic" : "normal";
  if (s.underline !== undefined) out.underline = s.underline;
  if (s.color !== undefined) out.fill = s.color;
  if (s.bgColor !== undefined) out.textBackgroundColor = s.bgColor || "";
  return out;
}

/** Read a TextStyle back from a fabric text object (for toolbar sync) */
export function fabricToTextStyle(t: IText): Partial<TextStyle> {
  return {
    fontFamily: String(t.fontFamily ?? "Arial"),
    fontSize: Math.round(Number(t.fontSize ?? 18)),
    bold: t.fontWeight === "bold" || Number(t.fontWeight) >= 600,
    italic: t.fontStyle === "italic",
    underline: !!t.underline,
    color: typeof t.fill === "string" ? t.fill : "#1e1e2e",
    bgColor: (t.textBackgroundColor as string) || "",
  };
}

function findActiveText(): { page: number; canvas: FabricCanvas; text: IText } | null {
  for (const [page, canvas] of useAnnotationStore.getState().canvases) {
    const obj = canvas.getActiveObject();
    if (obj instanceof IText) return { page, canvas, text: obj };
  }
  return null;
}

/**
 * Called by the toolbar. Updates the default style for new text AND applies the
 * change to the selected text object. While editing with a character range
 * highlighted, only that range is restyled (rich text).
 */
export function updateTextStyle(patch: Partial<TextStyle>): void {
  useToolStore.getState().setTextStyle(patch);
  const hit = findActiveText();
  if (!hit) return;
  const { page, canvas, text } = hit;
  const props = textStyleToFabric(patch);

  // While editing, history is recorded once when editing ends; otherwise now.
  const before = text.isEditing ? null : serializeCanvas(canvas);

  const hasRange = text.isEditing && text.selectionStart !== text.selectionEnd;
  if (hasRange) {
    text.setSelectionStyles(props);
  } else {
    text.set(props);
    // Whole-object change: drop per-character overrides of the same keys
    if (text.styles && Object.keys(text.styles).length) {
      const keys = Object.keys(props);
      for (const line of Object.values(text.styles)) {
        for (const ch of Object.values(line as Record<string, Record<string, unknown>>)) {
          for (const k of keys) delete ch[k];
        }
      }
    }
  }
  text.initDimensions();
  text.setCoords();
  canvas.requestRenderAll();
  // Toolbar inputs may have stolen focus — give it back to the text being edited
  if (text.isEditing) text.hiddenTextarea?.focus();
  if (before) useAnnotationStore.getState().recordAction(page, before);
}
