/**
 * Font catalog for the text tool.
 *
 * Every candidate is a common system font with full Vietnamese coverage on
 * Windows/macOS. At startup we detect which ones are actually installed (canvas
 * width probing — `document.fonts.check` is unreliable for local fonts) and
 * only offer those.
 */
export interface FontOption {
  family: string;
  label: string;
  group: "Không chân" | "Có chân" | "Viết tay" | "Đơn cách";
}

const CANDIDATES: FontOption[] = [
  { family: "Arial", label: "Arial", group: "Không chân" },
  { family: "Segoe UI", label: "Segoe UI", group: "Không chân" },
  { family: "Calibri", label: "Calibri", group: "Không chân" },
  { family: "Tahoma", label: "Tahoma", group: "Không chân" },
  { family: "Verdana", label: "Verdana", group: "Không chân" },
  { family: "Helvetica Neue", label: "Helvetica Neue", group: "Không chân" },
  { family: "Roboto", label: "Roboto", group: "Không chân" },
  { family: "Times New Roman", label: "Times New Roman", group: "Có chân" },
  { family: "Georgia", label: "Georgia", group: "Có chân" },
  { family: "Cambria", label: "Cambria", group: "Có chân" },
  { family: "Palatino Linotype", label: "Palatino", group: "Có chân" },
  { family: "Segoe Print", label: "Segoe Print", group: "Viết tay" },
  { family: "Segoe Script", label: "Segoe Script", group: "Viết tay" },
  { family: "Comic Sans MS", label: "Comic Sans", group: "Viết tay" },
  { family: "Ink Free", label: "Ink Free", group: "Viết tay" },
  { family: "Bradley Hand", label: "Bradley Hand", group: "Viết tay" },
  { family: "Consolas", label: "Consolas", group: "Đơn cách" },
  { family: "Courier New", label: "Courier New", group: "Đơn cách" },
  { family: "Cascadia Code", label: "Cascadia Code", group: "Đơn cách" },
  { family: "Menlo", label: "Menlo", group: "Đơn cách" },
];

const PROBE = "mmmmmmmmmmlli Ặặ Ưư Ơơ 1234567890";

export function isInstalled(family: string, ctx: CanvasRenderingContext2D): boolean {
  const bases = ["monospace", "serif", "sans-serif"];
  return bases.some((base) => {
    ctx.font = `72px ${base}`;
    const baseW = ctx.measureText(PROBE).width;
    ctx.font = `72px "${family}", ${base}`;
    return Math.abs(ctx.measureText(PROBE).width - baseW) > 0.5;
  });
}

let cached: FontOption[] | null = null;

export function getAvailableFonts(): FontOption[] {
  if (cached) return cached;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return (cached = CANDIDATES.slice(0, 1));
  const found = CANDIDATES.filter((f) => isInstalled(f.family, ctx));
  cached = found.length ? found : [CANDIDATES[0]];
  return cached;
}

/** CSS font-family value with a safe fallback chain */
export function cssFontFamily(family: string): string {
  return `"${family}", "Segoe UI", Arial, sans-serif`;
}
