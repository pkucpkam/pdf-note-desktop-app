/**
 * cursors.ts
 *
 * SVG-based custom cursors for each annotation tool.
 * Each cursor is an inline SVG encoded as a CSS cursor data-URI string.
 *
 * Design principles:
 *  - Each SVG is 32×32 px with a clearly defined hotspot.
 *  - All icons are rotated 45° clockwise (transform="rotate(45 16 16)") so
 *    they lean to the right — matching the natural right-hand writing posture.
 *  - Hotspots are pre-calculated after the 45° rotation:
 *      Pen       original tip (16,31) → rotated (5,27)
 *      Highlight original tip (10,30) → rotated (2,22)
 *      Eraser    original top-left (2,8) → rotated (12,1)
 *  - Colours use a restrained palette that reads well on both light and dark pages.
 */

function svgToCursor(svg: string, hotX: number, hotY: number): string {
  // Escape the minimum characters needed for a valid data-URI
  const encoded = svg
    .replace(/"/g, "'")
    .replace(/#/g, "%23")
    .replace(/\n/g, " ")
    .replace(/\s{2,}/g, " ");
  return `url("data:image/svg+xml,${encoded}") ${hotX} ${hotY}, crosshair`;
}

// ── Pen cursor — fountain-pen nib, rotated 45° right ─────────────────────
const PEN_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g transform="rotate(45 16 16)">
    <!-- Pen barrel -->
    <rect x="12" y="2" width="8" height="18" rx="2"
          fill="#7c8aff" stroke="#4c59d4" stroke-width="1"/>
    <!-- Metal ferrule band -->
    <rect x="11" y="17" width="10" height="4" rx="1"
          fill="#b0b8ff" stroke="#4c59d4" stroke-width="0.8"/>
    <!-- Nib body -->
    <polygon points="12,21 20,21 16,31"
             fill="#e2e4ff" stroke="#4c59d4" stroke-width="0.8"/>
    <!-- Nib centre slit -->
    <line x1="16" y1="22" x2="16" y2="30"
          stroke="#4c59d4" stroke-width="0.6"/>
    <!-- Ink drop at tip -->
    <circle cx="16" cy="30.5" r="1.2"
            fill="#4c59d4" opacity="0.95"/>
    <!-- Barrel shine highlight -->
    <rect x="15" y="3" width="2" height="12" rx="1"
          fill="white" opacity="0.35"/>
  </g>
</svg>`;

// ── Highlight cursor — chisel marker, rotated 45° right ───────────────────
const HIGHLIGHT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g transform="rotate(45 16 16)">
    <!-- Marker body -->
    <rect x="7" y="1" width="14" height="20" rx="3"
          fill="#fde68a" stroke="#d97706" stroke-width="1"/>
    <!-- Body shine -->
    <rect x="9" y="2" width="3" height="14" rx="1.5"
          fill="white" opacity="0.4"/>
    <!-- Cap band -->
    <rect x="6" y="18" width="16" height="4" rx="1"
          fill="#fcd34d" stroke="#d97706" stroke-width="0.8"/>
    <!-- Chisel tip -->
    <polygon points="8,22 22,22 20,30 10,30"
             fill="#fbbf24" stroke="#d97706" stroke-width="0.8"/>
    <!-- Ink mark at the drawing surface -->
    <rect x="10" y="29" width="10" height="2" rx="1"
          fill="#f59e0b" opacity="0.9"/>
  </g>
</svg>`;

// ── Eraser cursor — rubber block, rotated 45° right ───────────────────────
const ERASER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g transform="rotate(45 16 16)">
    <!-- Eraser body -->
    <rect x="2" y="8" width="26" height="16" rx="3"
          fill="#f9a8d4" stroke="#be185d" stroke-width="1"/>
    <!-- Eraser top face (3-D illusion) -->
    <rect x="2" y="8" width="26" height="7" rx="3"
          fill="#fbcfe8" stroke="#be185d" stroke-width="1"/>
    <!-- Metal band -->
    <rect x="2" y="20" width="26" height="4" rx="1"
          fill="#e879a0" stroke="#be185d" stroke-width="0.8"/>
    <!-- Smear trail (erased marks) -->
    <rect x="4" y="24" width="22" height="2" rx="1"
          fill="#f3f4f6" opacity="0.7"/>
    <!-- Shine highlight -->
    <rect x="4" y="9" width="8" height="4" rx="1.5"
          fill="white" opacity="0.4"/>
  </g>
</svg>`;

// ── Exported cursor strings ───────────────────────────────────────────────
/** Fountain-pen cursor — leaning right 45°, hotspot at rotated ink tip */
export const CURSOR_PEN = svgToCursor(PEN_SVG, 5, 27);

/** Chisel-marker cursor — leaning right 45°, hotspot at rotated tip */
export const CURSOR_HIGHLIGHT = svgToCursor(HIGHLIGHT_SVG, 2, 22);

/** Eraser block cursor — tilted right 45°, hotspot at rotated erasing corner */
export const CURSOR_ERASER = svgToCursor(ERASER_SVG, 12, 1);
