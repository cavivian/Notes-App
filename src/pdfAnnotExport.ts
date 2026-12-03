import { BlendMode, LineCapStyle, PDFDocument, PDFHexString, rgb } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Annot } from './pdfStore';

function hexToRgb(hex: string) {
  const m = hex.replace('#', '').match(/^([0-9a-f]{6})$/i);
  const n = m ? parseInt(m[1], 16) : 0xffd84d;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Crea una copia del PDF con le annotazioni disegnate sopra (l'originale resta intatto).
export async function exportAnnotatedPdf(original: ArrayBuffer, annotations: Annot[], viewer: PDFDocumentProxy): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original.slice(0), { ignoreEncryption: true });
  const pages = doc.getPages();
  for (let index = 0; index < pages.length; index += 1) {
    const mine = annotations.filter((a) => a.page === index + 1);
    if (!mine.length) continue;
    const page = pages[index];
    const proxy = await viewer.getPage(index + 1);
    const view = proxy.getViewport({ scale: 1 });
    const toPdf = (nx: number, ny: number) => view.convertToPdfPoint(nx * view.width, ny * view.height) as [number, number];

    for (const a of mine) {
      const color = hexToRgb(a.color);
      if ((a.type === 'highlight' || a.type === 'underline') && a.rects) {
        for (const r of a.rects) {
          const [x1, y1] = toPdf(r.x, r.y);
          const [x2, y2] = toPdf(r.x + r.w, r.y + r.h);
          const left = Math.min(x1, x2), right = Math.max(x1, x2), bottom = Math.min(y1, y2), top = Math.max(y1, y2);
          if (a.type === 'highlight') {
            page.drawRectangle({ x: left, y: bottom, width: right - left, height: top - bottom, color, opacity: 0.45, blendMode: BlendMode.Multiply });
          } else {
            page.drawLine({ start: { x: left, y: bottom + 1 }, end: { x: right, y: bottom + 1 }, thickness: 1.2, color });
          }
        }
      } else if (a.type === 'ink' && a.points && a.points.length > 1) {
        const thickness = Math.max(0.8, (a.width || 0.004) * view.width);
        for (let i = 1; i < a.points.length; i += 1) {
          const [sx, sy] = toPdf(a.points[i - 1].x, a.points[i - 1].y);
          const [ex, ey] = toPdf(a.points[i].x, a.points[i].y);
          page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness, color, lineCap: LineCapStyle.Round });
        }
      } else if (a.type === 'comment') {
        const [rawX, py] = toPdf(a.x || 0, a.y || 0);
        const px = a.quote ? Math.max(4, rawX - 22) : rawX; // il fumetto sta nel margine, senza coprire il testo
        const text = [a.quote ? `“${a.quote}”` : '', a.text || ''].filter(Boolean).join('\n\n');
        const annot = doc.context.obj({
          Type: 'Annot',
          Subtype: 'Text',
          Rect: [px, py - 18, px + 18, py],
          Contents: PDFHexString.fromText(text),
          T: PDFHexString.fromText('Blush Notes'),
          Name: 'Comment',
          C: [color.red, color.green, color.blue],
          F: 28,
        });
        page.node.addAnnot(doc.context.register(annot));
      }
    }
  }
  return doc.save();
}
