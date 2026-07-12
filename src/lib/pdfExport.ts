import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, setStrokingColor, setFillingColor, setLineWidth, moveTo, lineTo, appendBezierCurve, stroke, fill, fillAndStroke } from "pdf-lib";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import type { Canvas as FabricCanvas, Path, Rect } from "fabric";

/**
 * Helper to convert a CSS color string to pdf-lib's rgb fraction (0-1).
 */
function hexToRgb(colorStr: string) {
  // Simple hex parser for #RRGGBB
  if (colorStr.startsWith("#")) {
    const cleanHex = colorStr.replace("#", "");
    const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
    const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
    const b = parseInt(cleanHex.substring(4, 6), 16) / 255;
    let a = 1;
    if (cleanHex.length === 8) {
      a = parseInt(cleanHex.substring(6, 8), 16) / 255;
    }
    return { r, g, b, a };
  }
  // Fallback to black if parsing fails or rgb() is used
  return { r: 0, g: 0, b: 0, a: 1 };
}

/**
 * Iterates through fabric canvases and bakes them into a new PDF file.
 * 
 * @param inputPath Path to the original PDF
 * @param outputPath Path to save the new PDF
 * @param canvases Registry of fabric.Canvas instances keyed by 1-based page number
 */
export async function bakeAnnotationsToPdf(
  inputPath: string,
  outputPath: string,
  canvases: Map<number, FabricCanvas>
): Promise<void> {
  const bytes = await readFile(inputPath);
  const pdfDoc = await PDFDocument.load(bytes);
  const pages = pdfDoc.getPages();
  for (const [pageNum, canvas] of canvases.entries()) {
    const pdfPage = pages[pageNum - 1];
    if (!pdfPage) continue;

    const { height: pdfHeight } = pdfPage.getSize();
    const objects = canvas.getObjects();

    for (const obj of objects) {
      
      const strokeStr = typeof obj.stroke === 'string' ? obj.stroke : "#000000";
      const { r, g, b, a } = hexToRgb(strokeStr);
      const pdfColor = rgb(r, g, b);
      const strokeWidth = (obj.strokeWidth || 1);
      
      // Calculate opacity
      const opacity = (obj.opacity ?? 1) * a;

      if (obj.type === "path") {
        const pathObj = obj as Path;
        let svgPathStr = "";
        
        const pathMatrix = pathObj.calcTransformMatrix();
        
        let prevPx = 0;
        let prevPy = 0;
        
        for (const segment of pathObj.path) {
          const cmd = segment[0];
          if (cmd === "M" || cmd === "L") {
            const x = segment[1];
            const y = segment[2];
            const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
            const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
            
            const pdfX = px;
            const pdfY = pdfHeight - py;
            
            svgPathStr += `${cmd} ${pdfX} ${pdfY} `;
            prevPx = px;
            prevPy = py;
          } else if (cmd === "Q") {
            const cx = segment[1], cy = segment[2];
            const x = segment[3], y = segment[4];
            
            const pcx = cx * pathMatrix[0] + cy * pathMatrix[2] + pathMatrix[4];
            const pcy = cx * pathMatrix[1] + cy * pathMatrix[3] + pathMatrix[5];
            
            const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
            const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
            
            // pdf-lib does not support Quadratic Bezier (Q) in drawSvgPath, 
            // so we convert it to Cubic Bezier (C).
            const cp1x = prevPx + (2/3) * (pcx - prevPx);
            const cp1y = prevPy + (2/3) * (pcy - prevPy);
            const cp2x = px + (2/3) * (pcx - px);
            const cp2y = py + (2/3) * (pcy - py);
            
            const pdfCp1x = cp1x;
            const pdfCp1y = pdfHeight - cp1y;
            const pdfCp2x = cp2x;
            const pdfCp2y = pdfHeight - cp2y;
            const pdfX = px;
            const pdfY = pdfHeight - py;
            
            svgPathStr += `C ${pdfCp1x} ${pdfCp1y} ${pdfCp2x} ${pdfCp2y} ${pdfX} ${pdfY} `;
            prevPx = px;
            prevPy = py;
          } else if (cmd === "C") {
             const cx1 = segment[1], cy1 = segment[2];
             const cx2 = segment[3], cy2 = segment[4];
             const x = segment[5], y = segment[6];
             
             const pcx1 = cx1 * pathMatrix[0] + cy1 * pathMatrix[2] + pathMatrix[4];
             const pcy1 = cx1 * pathMatrix[1] + cy1 * pathMatrix[3] + pathMatrix[5];
             
             const pcx2 = cx2 * pathMatrix[0] + cy2 * pathMatrix[2] + pathMatrix[4];
             const pcy2 = cx2 * pathMatrix[1] + cy2 * pathMatrix[3] + pathMatrix[5];
             
             const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
             const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
             
             const pdfCx1 = pcx1;
             const pdfCy1 = pdfHeight - pcy1;
             const pdfCx2 = pcx2;
             const pdfCy2 = pdfHeight - pcy2;
             const pdfX = px;
             const pdfY = pdfHeight - py;
             
             svgPathStr += `C ${pdfCx1} ${pdfCy1} ${pdfCx2} ${pdfCy2} ${pdfX} ${pdfY} `;
             prevPx = px;
             prevPy = py;
          }
        }
        let strokeRgb = undefined;
        let fillRgb = undefined;
        let finalBorderWidth = 0;

        if (typeof obj.stroke === 'string' && obj.stroke !== "transparent" && obj.stroke !== "") {
          const { r: sr, g: sg, b: sb } = hexToRgb(obj.stroke);
          strokeRgb = rgb(sr, sg, sb);
          finalBorderWidth = strokeWidth;
        }

        if (typeof obj.fill === 'string' && obj.fill !== "transparent" && obj.fill !== "") {
          const { r: fr, g: fg, b: fb } = hexToRgb(obj.fill);
          fillRgb = rgb(fr, fg, fb);
        }
        // MANUALLY PUSH PDF OPERATORS
        const ops = [];
        ops.push(pushGraphicsState());

        if (fillRgb) {
          ops.push(setFillingColor(fillRgb));
        }
        if (strokeRgb && finalBorderWidth > 0) {
          ops.push(setStrokingColor(strokeRgb));
          ops.push(setLineWidth(finalBorderWidth));
        }

        // We iterate over the path segments again to push operators directly
        let currentX = 0;
        let currentY = 0;
        const offsetX = pathObj.pathOffset?.x || 0;
        const offsetY = pathObj.pathOffset?.y || 0;

        for (const segment of pathObj.path) {
          const cmd = segment[0];
          if (cmd === "M" || cmd === "L") {
            const x = segment[1] - offsetX;
            const y = segment[2] - offsetY;
            const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
            const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
            
            const pdfX = px;
            const pdfY = pdfHeight - py;
            
            if (cmd === "M") {
              ops.push(moveTo(pdfX, pdfY));
            } else {
              ops.push(lineTo(pdfX, pdfY));
            }
            currentX = px;
            currentY = py;
          } else if (cmd === "Q") {
            const cx = segment[1] - offsetX, cy = segment[2] - offsetY;
            const x = segment[3] - offsetX, y = segment[4] - offsetY;
            
            const pcx = cx * pathMatrix[0] + cy * pathMatrix[2] + pathMatrix[4];
            const pcy = cx * pathMatrix[1] + cy * pathMatrix[3] + pathMatrix[5];
            const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
            const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
            
            const cp1x = currentX + (2/3) * (pcx - currentX);
            const cp1y = currentY + (2/3) * (pcy - currentY);
            const cp2x = px + (2/3) * (pcx - px);
            const cp2y = py + (2/3) * (pcy - py);
            
            ops.push(appendBezierCurve(
              cp1x, pdfHeight - cp1y,
              cp2x, pdfHeight - cp2y,
              px, pdfHeight - py
            ));
            
            currentX = px;
            currentY = py;
          } else if (cmd === "C") {
             const cx1 = segment[1] - offsetX, cy1 = segment[2] - offsetY;
             const cx2 = segment[3] - offsetX, cy2 = segment[4] - offsetY;
             const x = segment[5] - offsetX, y = segment[6] - offsetY;
             
             const pcx1 = cx1 * pathMatrix[0] + cy1 * pathMatrix[2] + pathMatrix[4];
             const pcy1 = cx1 * pathMatrix[1] + cy1 * pathMatrix[3] + pathMatrix[5];
             const pcx2 = cx2 * pathMatrix[0] + cy2 * pathMatrix[2] + pathMatrix[4];
             const pcy2 = cx2 * pathMatrix[1] + cy2 * pathMatrix[3] + pathMatrix[5];
             const px = x * pathMatrix[0] + y * pathMatrix[2] + pathMatrix[4];
             const py = x * pathMatrix[1] + y * pathMatrix[3] + pathMatrix[5];
             
             ops.push(appendBezierCurve(
               pcx1, pdfHeight - pcy1,
               pcx2, pdfHeight - pcy2,
               px, pdfHeight - py
             ));
             
             currentX = px;
             currentY = py;
          }
        }

        if (fillRgb && strokeRgb && finalBorderWidth > 0) {
          ops.push(fillAndStroke());
        } else if (fillRgb) {
          ops.push(fill());
        } else if (strokeRgb && finalBorderWidth > 0) {
          ops.push(stroke());
        }

        ops.push(popGraphicsState());
        pdfPage.pushOperators(...ops);
      } else if (obj.type === "rect") {
        const rectObj = obj as Rect;
        const width = (rectObj.width || 0) * (rectObj.scaleX || 1);
        const height = (rectObj.height || 0) * (rectObj.scaleY || 1);
        
        const br = rectObj.getBoundingRect();
        const x = br.left;
        const y = pdfHeight - br.top - height;

        const fillStr = typeof rectObj.fill === 'string' ? rectObj.fill : undefined;
        let fillRgb = undefined;
        let fillOp = opacity;
        if (fillStr && fillStr !== "transparent") {
          const { r: fr, g: fg, b: fb, a: fa } = hexToRgb(fillStr);
          fillRgb = rgb(fr, fg, fb);
          fillOp = fa * opacity;
        }
        pdfPage.drawRectangle({
          x,
          y,
          width,
          height,
          borderColor: pdfColor,
          borderWidth: strokeWidth,
          borderOpacity: opacity,
          color: fillRgb,
          opacity: fillOp,
        });
      }
    }
  }
  const newPdfBytes = await pdfDoc.save();
  await writeFile(outputPath, newPdfBytes);
}
