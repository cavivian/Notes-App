import { PDFDocument, PDFFont, PDFImage, PDFPage, rgb, RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import sans400 from './fonts/dm-sans-latin-400-normal.woff?url';
import sans700 from './fonts/dm-sans-latin-700-normal.woff?url';
import sans400i from './fonts/dm-sans-latin-400-italic.woff?url';
import sans700i from './fonts/dm-sans-latin-700-italic.woff?url';
import serif400 from './fonts/fraunces-latin-400-normal.woff?url';
import serif700 from './fonts/fraunces-latin-700-normal.woff?url';
import serif400i from './fonts/fraunces-latin-400-italic.woff?url';
import serif700i from './fonts/fraunces-latin-700-italic.woff?url';
import mono400 from './fonts/dm-mono-latin-400-normal.woff?url';
import mono500 from './fonts/dm-mono-latin-500-normal.woff?url';
import symbolTtf from './fonts/DejaVuSans.ttf?url';

export type PdfNote = { title: string; html: string; tags: string[]; updatedAt: number };
export type PdfOptions = { fontFamily?: string };

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 56;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 64;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BASE_PT = 11;
const LH = 1.5;
const TAB_W = 28;

type Family = 'sans' | 'serif' | 'mono';
type TextStyle = { family: Family; bold: boolean; italic: boolean; size: number; color: RGB; underline: boolean; strike: boolean; bg: RGB | null };
type Seg = { text: string; font: PDFFont };
type Word = { kind: 'word'; segs: Seg[]; width: number; style: TextStyle };
type Space = { kind: 'space'; width: number; style: TextStyle };
type Item = Word | Space | { kind: 'br' } | { kind: 'tab'; style: TextStyle } | { kind: 'image'; el: HTMLImageElement };
type Piece = Word | Space;
type Line = { pieces: Piece[]; width: number; size: number };
type Fonts = Record<string, PDFFont> & { symbol: PDFFont };

const textColor = rgb(0.349, 0.271, 0.294);

function parseColor(value: string): RGB | null {
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  if (parts.length >= 4 && parts[3] === 0) return null;
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
  return rgb(parts[0] / 255, parts[1] / 255, parts[2] / 255);
}

async function loadBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return response.arrayBuffer();
}

async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const files: Record<string, string> = {
    sans: sans400, sansB: sans700, sansI: sans400i, sansBI: sans700i,
    serif: serif400, serifB: serif700, serifI: serif400i, serifBI: serif700i,
    mono: mono400, monoB: mono500, symbol: symbolTtf,
  };
  const entries = await Promise.all(Object.entries(files).map(async ([key, url]) => [key, await doc.embedFont(await loadBytes(url), { subset: true })] as const));
  return Object.fromEntries(entries) as Fonts;
}

class Builder {
  doc: PDFDocument;
  fonts: Fonts;
  charsets = new Map<PDFFont, Set<number>>();
  page!: PDFPage;
  y = 0;
  gap = 0;
  baseSize = 16;
  root!: HTMLElement;
  bpNumbers = new Map<Element, number>();
  glosses: { n: number; word: string; text: string }[] = [];

  constructor(doc: PDFDocument, fonts: Fonts) {
    this.doc = doc;
    this.fonts = fonts;
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN_TOP;
    this.gap = 0;
  }

  ensure(height: number) {
    if (this.y - height < MARGIN_BOTTOM) this.newPage();
  }

  has(font: PDFFont, cp: number) {
    let set = this.charsets.get(font);
    if (!set) { set = new Set(font.getCharacterSet()); this.charsets.set(font, set); }
    return set.has(cp);
  }

  fontFor(style: TextStyle): PDFFont {
    const suffix = style.family === 'mono' ? (style.bold ? 'B' : '') : `${style.bold ? 'B' : ''}${style.italic ? 'I' : ''}`;
    return this.fonts[`${style.family}${suffix}`] || this.fonts.sans;
  }

  segments(text: string, style: TextStyle): Seg[] {
    const primary = this.fontFor(style);
    const segs: Seg[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0) || 0;
      let font: PDFFont | null = null;
      if (this.has(primary, cp)) font = primary;
      else if (this.has(this.fonts.symbol, cp)) font = this.fonts.symbol;
      if (!font) continue;
      const last = segs[segs.length - 1];
      if (last && last.font === font) last.text += ch; else segs.push({ text: ch, font });
    }
    return segs;
  }

  makeWord(text: string, style: TextStyle): Word | null {
    const segs = this.segments(text, style);
    if (!segs.length) return null;
    const width = segs.reduce((sum, seg) => sum + seg.font.widthOfTextAtSize(seg.text, style.size), 0);
    return { kind: 'word', segs, width, style };
  }

  makeSpace(style: TextStyle): Space {
    return { kind: 'space', width: this.fontFor(style).widthOfTextAtSize(' ', style.size), style };
  }

  // ---------- stili ----------
  styleOf(el: Element, parent: TextStyle | null): TextStyle {
    const cs = getComputedStyle(el);
    const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
    let family: Family = 'sans';
    if (/(mono|courier|consolas)/.test(first)) family = 'mono';
    else if (/(fraunces|georgia|times|serif)/.test(first) && first !== 'sans-serif') family = 'serif';
    const tag = el.tagName;
    const deco = cs.textDecorationLine || '';
    const bg = parseColor(cs.backgroundColor);
    return {
      family,
      bold: (parseInt(cs.fontWeight, 10) || 400) >= 600,
      italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique',
      size: Math.max(5, (parseFloat(cs.fontSize) / this.baseSize) * BASE_PT),
      color: parseColor(cs.color) || textColor,
      underline: Boolean(parent?.underline) || deco.includes('underline') || tag === 'U' || tag === 'A',
      strike: Boolean(parent?.strike) || deco.includes('line-through') || tag === 'S' || tag === 'STRIKE' || tag === 'DEL',
      bg: bg || parent?.bg || null,
    };
  }

  // ---------- raccolta del testo in parole ----------
  collectInline(node: Node, parent: TextStyle, out: Item[]) {
    if (node.nodeType === Node.TEXT_NODE) {
      const holder = node.parentElement;
      const ws = holder ? getComputedStyle(holder).whiteSpace : 'normal';
      this.pushText(node.textContent || '', parent, out, ws.startsWith('pre'));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (['BUTTON', 'SCRIPT', 'STYLE', 'SELECT', 'TEXTAREA'].includes(tag)) return;
    if (el.classList.contains('code-line-controls')) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    if (tag === 'BR') { out.push({ kind: 'br' }); return; }
    if (tag === 'IMG') { out.push({ kind: 'image', el: el as HTMLImageElement }); return; }
    if (tag === 'INPUT') {
      const input = el as HTMLInputElement;
      if (input.type === 'checkbox') {
        const word = this.makeWord(input.checked || input.hasAttribute('checked') ? '\u2611' : '\u2610', { ...parent, family: 'sans' });
        if (word) out.push(word);
      }
      return;
    }
    const style = this.styleOf(el, parent);
    const blockLike = ['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TR'].includes(tag);
    if (blockLike && out.length && out[out.length - 1].kind !== 'br') out.push({ kind: 'br' });
    if (el.dataset.bp !== undefined) {
      const label = `\u2691${this.bpNumbers.get(el) ?? ''}`;
      const word = this.makeWord(label, { ...style, bold: true, color: rgb(0.788, 0.478, 0.553) });
      if (word) out.push(word);
      return;
    }
    el.childNodes.forEach((child) => this.collectInline(child, style, out));
    if (el.dataset.gloss !== undefined) {
      const n = this.glosses.length + 1;
      this.glosses.push({ n, word: (el.textContent || '').replace(/[\u200b\s]+/g, ' ').trim(), text: el.dataset.gloss || '' });
      const mark = this.makeWord(`[${n}]`, { ...style, bold: true, size: Math.max(6, style.size * 0.72), color: rgb(0.788, 0.478, 0.553) });
      if (mark) out.push(mark);
    }
    if (blockLike && out.length && out[out.length - 1].kind !== 'br') out.push({ kind: 'br' });
  }

  pushText(raw: string, style: TextStyle, out: Item[], preserve: boolean) {
    const text = raw.replace(/\u200b/g, '');
    if (preserve) {
      let buffer = '';
      const flush = () => { if (buffer) { const w = this.makeWord(buffer, style); if (w) out.push(w); buffer = ''; } };
      for (const ch of text) {
        if (ch === '\n') { flush(); out.push({ kind: 'br' }); }
        else if (ch === '\t') { flush(); out.push({ kind: 'tab', style }); }
        else if (ch === ' ' || ch === '\u00a0') { flush(); out.push(this.makeSpace(style)); }
        else buffer += ch;
      }
      flush();
      return;
    }
    const parts = text.replace(/[\n\r\t]+/g, ' ').split(/( +)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^ +$/.test(part)) { out.push(this.makeSpace(style)); continue; }
      // gli spazi non separabili restano dentro la parola
      const w = this.makeWord(part.replace(/\u00a0/g, '\u00a0'), style);
      if (w) out.push(w);
    }
  }

  // ---------- impaginazione delle righe ----------
  splitLong(word: Word, max: number): Word[] {
    const pieces: Word[] = [];
    let current: Seg[] = [];
    let width = 0;
    for (const seg of word.segs) {
      for (const ch of seg.text) {
        const cw = seg.font.widthOfTextAtSize(ch, word.style.size);
        if (width + cw > max && current.length) {
          pieces.push({ kind: 'word', segs: current, width, style: word.style });
          current = []; width = 0;
        }
        const last = current[current.length - 1];
        if (last && last.font === seg.font) last.text += ch; else current.push({ text: ch, font: seg.font });
        width += cw;
      }
    }
    if (current.length) pieces.push({ kind: 'word', segs: current, width, style: word.style });
    return pieces;
  }

  layout(items: Item[], maxWidth: number, preserve: boolean, defaultSize: number): Line[] {
    const lines: Line[] = [];
    let cur: Piece[] = [];
    let width = 0;
    let size = 0;
    const flush = () => {
      while (cur.length && cur[cur.length - 1].kind === 'space') { width -= (cur[cur.length - 1] as Space).width; cur.pop(); }
      lines.push({ pieces: cur, width: Math.max(0, width), size: size || defaultSize });
      cur = []; width = 0; size = 0;
    };
    const place = (word: Word) => {
      if (width + word.width > maxWidth + 0.01 && cur.some((p) => p.kind === 'word')) flush();
      cur.push(word); width += word.width; size = Math.max(size, word.style.size);
    };
    for (const item of items) {
      if (item.kind === 'image') continue;
      if (item.kind === 'br') { flush(); continue; }
      if (item.kind === 'tab') {
        const stop = TAB_W - (width % TAB_W);
        cur.push({ kind: 'space', width: stop, style: item.style }); width += stop; size = Math.max(size, item.style.size);
        continue;
      }
      if (item.kind === 'space') {
        if (!preserve && (cur.length === 0 || cur[cur.length - 1].kind === 'space')) continue;
        if (width + item.width > maxWidth + 0.01 && !preserve) { flush(); continue; }
        cur.push(item); width += item.width; size = Math.max(size, item.style.size);
        continue;
      }
      if (item.width > maxWidth) { this.splitLong(item, maxWidth).forEach((part, i) => { if (i > 0 && cur.length) flush(); place(part); }); continue; }
      place(item);
    }
    if (cur.length) flush();
    return lines;
  }

  lineHeight(line: Line) { return line.size * LH; }

  drawLine(line: Line, x: number, top: number, width: number, align: string) {
    const lh = this.lineHeight(line);
    const baseline = top - (lh - line.size) / 2 - line.size * 0.82;
    let cx = x;
    if (align === 'center') cx += (width - line.width) / 2;
    else if (align === 'right' || align === 'end') cx += width - line.width;
    for (const piece of line.pieces) {
      const st = piece.style;
      if (st.bg) this.page.drawRectangle({ x: cx, y: baseline - st.size * 0.28, width: piece.width, height: st.size * 1.2, color: st.bg });
      if (piece.kind === 'word') {
        let px = cx;
        for (const seg of piece.segs) {
          this.page.drawText(seg.text, { x: px, y: baseline, size: st.size, font: seg.font, color: st.color });
          px += seg.font.widthOfTextAtSize(seg.text, st.size);
        }
      }
      if (st.underline) this.page.drawLine({ start: { x: cx, y: baseline - st.size * 0.14 }, end: { x: cx + piece.width, y: baseline - st.size * 0.14 }, thickness: Math.max(0.5, st.size * 0.06), color: st.color });
      if (st.strike) this.page.drawLine({ start: { x: cx, y: baseline + st.size * 0.28 }, end: { x: cx + piece.width, y: baseline + st.size * 0.28 }, thickness: Math.max(0.5, st.size * 0.06), color: st.color });
      cx += piece.width;
    }
  }

  // disegna un paragrafo; se contiene immagini le mette al loro posto, in ordine
  async flow(items: Item[], opts: { x: number; width: number; align?: string; before?: number; after?: number; defaultSize?: number; marker?: string; markerStyle?: TextStyle; bar?: RGB }) {
    let run: Item[] = [];
    let first = true;
    const flushRun = () => {
      if (!run.some((i) => i.kind !== 'space' && i.kind !== 'br') && !run.some((i) => i.kind === 'br')) { run = []; return; }
      this.paragraph(run, { ...opts, marker: first ? opts.marker : undefined, before: first ? opts.before : 0 });
      first = false;
      run = [];
    };
    for (const item of items) {
      if (item.kind === 'image') { flushRun(); await this.image(item.el, opts.x, opts.width); first = false; }
      else run.push(item);
    }
    flushRun();
  }

  gapBefore(amount: number) {
    const total = Math.max(this.gap, amount);
    this.gap = 0;
    if (this.y < PAGE_H - MARGIN_TOP - 0.5) this.y -= total;
  }

  paragraph(items: Item[], opts: { x: number; width: number; align?: string; before?: number; after?: number; defaultSize?: number; preserve?: boolean; marker?: string; markerStyle?: TextStyle; bar?: RGB; box?: RGB }) {
    const defaultSize = opts.defaultSize || BASE_PT;
    const lines = this.layout(items, opts.width, Boolean(opts.preserve), defaultSize);
    if (!lines.length) return;
    this.gapBefore(opts.before || 0);
    lines.forEach((line, index) => {
      const lh = this.lineHeight(line);
      this.ensure(lh);
      if (opts.box) this.page.drawRectangle({ x: opts.x - 8, y: this.y - lh, width: opts.width + 16, height: lh, color: opts.box });
      if (opts.bar) this.page.drawRectangle({ x: opts.x - (opts.box ? 8 : 10), y: this.y - lh, width: 2.2, height: lh, color: opts.bar });
      if (index === 0 && opts.marker) {
        const style = opts.markerStyle || line.pieces[0]?.style;
        if (style) {
          const marker = this.makeWord(opts.marker, style);
          if (marker) this.drawLine({ pieces: [marker], width: marker.width, size: line.size }, opts.x - 8 - marker.width, this.y, marker.width, 'left');
        }
      }
      this.drawLine(line, opts.x, this.y, opts.width, opts.align || 'left');
      this.y -= lh;
    });
    this.gap = Math.max(this.gap, opts.after || 0);
  }

  // ---------- struttura a blocchi ----------
  px2pt(px: number) { return (px / this.baseSize) * BASE_PT; }

  margins(el: Element) {
    const cs = getComputedStyle(el);
    return { before: Math.min(28, Math.max(0, this.px2pt(parseFloat(cs.marginTop) || 0))), after: Math.min(28, Math.max(0, this.px2pt(parseFloat(cs.marginBottom) || 0))) };
  }

  isBlockTag(tag: string) {
    return ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'FIGURE', 'IMG', 'SECTION', 'ARTICLE'].includes(tag);
  }

  async container(el: Element, x: number, width: number, parent: TextStyle) {
    let pending: Item[] = [];
    const flush = async (owner: Element) => {
      if (!pending.length) return;
      const cs = getComputedStyle(owner);
      const items = pending;
      pending = [];
      await this.flow(items, { x, width, align: cs.textAlign, defaultSize: parent.size });
    };
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE && this.isBlockTag((child as Element).tagName)) {
        await flush(el);
        await this.block(child as HTMLElement, x, width, parent);
      } else {
        this.collectInline(child, parent, pending);
      }
    }
    await flush(el);
  }

  hasBlockChild(el: Element) {
    return Array.from(el.children).some((c) => this.isBlockTag(c.tagName) || c.classList.contains('code-block-wrap') || c.classList.contains('chart-block'));
  }

  async block(el: HTMLElement, x: number, width: number, parent: TextStyle) {
    const tag = el.tagName;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    if (el.classList.contains('code-block-wrap') || (tag === 'PRE')) return this.codeBlock(el, x, width);
    if (el.classList.contains('chart-block') || el.dataset.petalObject === 'chart') return this.chart(el, x, width);
    if (tag === 'TABLE') return this.table(el as HTMLTableElement, x, width);
    if (tag === 'HR') { this.gapBefore(6); this.ensure(8); this.page.drawLine({ start: { x, y: this.y - 4 }, end: { x: x + width, y: this.y - 4 }, thickness: 0.8, color: rgb(0.9, 0.8, 0.82) }); this.y -= 8; this.gap = 6; return; }
    if (tag === 'IMG') return this.image(el as HTMLImageElement, x, width);
    if (tag === 'UL' || tag === 'OL') return this.list(el, x, width, parent, 0);
    const style = this.styleOf(el, null);
    const m = this.margins(el);
    if (tag === 'BLOCKQUOTE') {
      const before = m.before || 6, after = m.after || 6;
      this.gapBefore(before);
      await this.quote(el, x + 18, width - 18, style);
      this.gap = Math.max(this.gap, after);
      return;
    }
    if (this.hasBlockChild(el)) {
      this.gapBefore(m.before);
      await this.container(el, x, width, style);
      this.gap = Math.max(this.gap, m.after);
      return;
    }
    const items: Item[] = [];
    el.childNodes.forEach((c) => this.collectInline(c, style, items));
    await this.flow(items, { x, width, align: cs.textAlign, before: m.before, after: m.after, defaultSize: style.size });
  }

  async quote(el: HTMLElement, x: number, width: number, style: TextStyle) {
    const items: Item[] = [];
    if (this.hasBlockChild(el)) {
      for (const child of Array.from(el.children)) {
        const inner: Item[] = [];
        this.collectInline(child, style, inner);
        await this.flow(inner, { x, width, bar: rgb(0.788, 0.478, 0.553), defaultSize: style.size });
      }
      return;
    }
    el.childNodes.forEach((c) => this.collectInline(c, style, items));
    await this.flow(items, { x, width, bar: rgb(0.788, 0.478, 0.553), defaultSize: style.size });
  }

  async list(el: Element, x: number, width: number, parent: TextStyle, depth: number) {
    const ordered = el.tagName === 'OL';
    const task = el.getAttribute('data-type') === 'taskList';
    let counter = Number((el as HTMLOListElement).start) || 1;
    const indent = 20;
    this.gapBefore(this.margins(el).before);
    for (const li of Array.from(el.children)) {
      if (li.tagName !== 'LI') continue;
      const style = this.styleOf(li, null);
      const marker = task ? '' : ordered ? `${counter}.` : depth % 2 === 0 ? '\u2022' : '\u25e6';
      counter += 1;
      let items: Item[] = [];
      let first = true;
      const flush = async () => {
        if (!items.length) return;
        const run = items;
        items = [];
        await this.flow(run, { x: x + indent, width: width - indent, defaultSize: style.size, marker: first && marker ? marker : undefined, markerStyle: style, after: 2 });
        first = false;
      };
      for (const child of Array.from(li.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE && ['UL', 'OL'].includes((child as Element).tagName)) {
          await flush();
          await this.list(child as Element, x + indent, width - indent, style, depth + 1);
        } else if (child.nodeType === Node.ELEMENT_NODE && ['P', 'DIV'].includes((child as Element).tagName)) {
          await flush();
          const inner: Item[] = [];
          this.collectInline(child, style, inner);
          await this.flow(inner, { x: x + indent, width: width - indent, defaultSize: style.size, marker: first && marker ? marker : undefined, markerStyle: style, after: 2 });
          first = false;
        } else {
          this.collectInline(child, style, items);
        }
      }
      await flush();
    }
    this.gap = Math.max(this.gap, 4);
  }

  codeBlock(el: HTMLElement, x: number, width: number) {
    const code = el.querySelector('code') || el;
    const text = (code.textContent || '').replace(/\n$/, '');
    const style: TextStyle = { family: 'mono', bold: false, italic: false, size: BASE_PT * 0.82, color: rgb(0.337, 0.239, 0.271), underline: false, strike: false, bg: null };
    const items: Item[] = [];
    this.pushText(text, style, items, true);
    this.paragraph(items, { x: x + 10, width: width - 20, preserve: true, defaultSize: style.size, before: 8, after: 8, box: rgb(1, 0.96, 0.97), bar: rgb(0.937, 0.71, 0.753) });
  }

  async loadImage(img: HTMLImageElement): Promise<PDFImage | null> {
    const src = img.getAttribute('src') || '';
    if (!src) return null;
    try {
      let bytes: Uint8Array;
      let kind: 'png' | 'jpg';
      const mime = (src.match(/^data:([^;,]+)/) || [])[1] || '';
      if (mime === 'image/png' || mime === 'image/jpeg') {
        bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
        kind = mime === 'image/png' ? 'png' : 'jpg';
      } else {
        const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image')); i.src = src; });
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.naturalWidth || 400; canvas.height = bitmap.naturalHeight || 300;
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        bytes = new Uint8Array(await (await fetch(canvas.toDataURL('image/png'))).arrayBuffer());
        kind = 'png';
      }
      try {
        return kind === 'png' ? await this.doc.embedPng(bytes) : await this.doc.embedJpg(bytes);
      } catch {
        // formato non supportato dal PDF (per esempio JPEG particolari): lo ricodifico come PNG
        const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image')); i.src = src; });
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.naturalWidth || 400; canvas.height = bitmap.naturalHeight || 300;
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        return await this.doc.embedPng(new Uint8Array(await (await fetch(canvas.toDataURL('image/png'))).arrayBuffer()));
      }
    } catch {
      return null; // immagine non leggibile: viene saltata
    }
  }

  async image(img: HTMLImageElement, x: number, width: number) {
    const embedded = await this.loadImage(img);
    if (!embedded) return;
    // se l'immagine è stata ridimensionata nella nota (larghezza in %), la stessa proporzione vale nel PDF
    const percent = /%$/.test(img.style.width) ? parseFloat(img.style.width) : NaN;
    let w = Number.isFinite(percent) ? width * (percent / 100) : Math.min(width, embedded.width * 0.75);
    let h = (embedded.height / embedded.width) * w;
    const maxH = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;
    if (h > maxH) { h = maxH; w = (embedded.width / embedded.height) * h; }
    const align = img.dataset.align;
    const dx = align === 'center' ? (width - w) / 2 : align === 'right' ? width - w : 0;
    this.gapBefore(6);
    this.ensure(h);
    this.page.drawImage(embedded, { x: x + Math.max(0, dx), y: this.y - h, width: w, height: h });
    this.y -= h;
    this.gap = 8;
  }

  chart(el: HTMLElement, x: number, width: number) {
    const title = el.querySelector('.chart-title')?.textContent?.trim() || 'Chart';
    const heights = Array.from(el.querySelectorAll('.chart-bar')).map((b) => parseFloat((b as HTMLElement).style.height) || 50);
    const labels = Array.from(el.querySelectorAll('.chart-labels span')).map((s) => (s.textContent || '').trim());
    const type = el.dataset.chartType || 'bar';
    const chartW = Math.min(width, Math.max(200, (parseFloat(el.style.width) || width) * 0.75));
    const chartH = Math.min(260, Math.max(90, (parseFloat(el.style.height) || 220) * 0.62));
    const titleStyle: TextStyle = { family: 'serif', bold: true, italic: false, size: BASE_PT * 1.05, color: rgb(0.227, 0.169, 0.188), underline: false, strike: false, bg: null };
    const items: Item[] = [];
    this.pushText(title, titleStyle, items, false);
    this.gapBefore(8);
    this.ensure(chartH + 22 + titleStyle.size * LH + 8);
    this.paragraph(items, { x, width, after: 4, defaultSize: titleStyle.size });
    this.ensure(chartH + 22);
    const bottom = this.y - chartH;
    const n = Math.max(1, heights.length);
    const slot = chartW / n;
    const pink = rgb(0.788, 0.478, 0.553);
    this.page.drawLine({ start: { x, y: bottom }, end: { x: x + chartW, y: bottom }, thickness: 0.8, color: rgb(0.9, 0.8, 0.82) });
    const pts = heights.map((h, i) => ({ x: x + slot * i + slot / 2, y: bottom + (chartH - 6) * (h / 100) }));
    if (type === 'line') {
      pts.forEach((p, i) => { if (i > 0) this.page.drawLine({ start: pts[i - 1], end: p, thickness: 1.6, color: pink }); this.page.drawCircle({ x: p.x, y: p.y, size: 2.6, color: pink }); });
    } else {
      pts.forEach((p) => this.page.drawRectangle({ x: p.x - slot * 0.3, y: bottom, width: slot * 0.6, height: p.y - bottom, color: pink }));
    }
    const labelStyle: TextStyle = { family: 'sans', bold: false, italic: false, size: 7.5, color: rgb(0.45, 0.36, 0.39), underline: false, strike: false, bg: null };
    labels.forEach((label, i) => {
      const w = this.makeWord(label.slice(0, 14), labelStyle);
      if (w && pts[i]) this.drawLine({ pieces: [w], width: w.width, size: 7.5 }, pts[i].x - w.width / 2, bottom - 2, w.width, 'left');
    });
    this.y = bottom - 16;
    this.gap = 8;
  }

  async table(table: HTMLTableElement, x: number, width: number) {
    const rows = Array.from(table.rows);
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.cells.length), 1);
    const colW = width / cols;
    const pad = 5;
    this.gapBefore(8);
    for (const row of rows) {
      const cellData = [] as { cell: HTMLTableCellElement; lines: Line[]; pics: { image: PDFImage; w: number; h: number }[] }[];
      for (const cell of Array.from(row.cells)) {
        const style = this.styleOf(cell, null);
        const items: Item[] = [];
        cell.childNodes.forEach((c) => this.collectInline(c, style, items));
        const lines = this.layout(items, colW - pad * 2, false, style.size);
        const pics: { image: PDFImage; w: number; h: number }[] = [];
        for (const item of items) {
          if (item.kind !== 'image') continue;
          const image = await this.loadImage(item.el);
          if (!image) continue;
          const w = Math.min(colW - pad * 2, image.width * 0.75);
          pics.push({ image, w, h: (image.height / image.width) * w });
        }
        cellData.push({ cell, lines, pics });
      }
      const contentH = (d: { lines: Line[]; pics: { h: number }[] }) => d.lines.reduce((sum, l) => sum + this.lineHeight(l), 0) + d.pics.reduce((sum, p) => sum + p.h + 4, 0);
      const textH = Math.max(...cellData.map(contentH), BASE_PT * LH);
      const rowH = Math.min(textH + pad * 2, PAGE_H - MARGIN_TOP - MARGIN_BOTTOM);
      this.ensure(rowH);
      cellData.forEach((d, i) => {
        const cx = x + i * colW;
        const header = d.cell.tagName === 'TH';
        this.page.drawRectangle({ x: cx, y: this.y - rowH, width: colW, height: rowH, borderColor: rgb(0.906, 0.796, 0.82), borderWidth: 0.7, color: header ? rgb(0.992, 0.918, 0.933) : undefined });
        let ty = this.y - pad;
        d.lines.forEach((line) => {
          this.drawLine(line, cx + pad, ty, colW - pad * 2, header ? 'center' : getComputedStyle(d.cell).textAlign);
          ty -= this.lineHeight(line);
        });
        d.pics.forEach((pic) => {
          this.page.drawImage(pic.image, { x: cx + pad, y: ty - pic.h, width: pic.w, height: pic.h });
          ty -= pic.h + 4;
        });
      });
      this.y -= rowH;
    }
    this.gap = 10;
  }
}

function slugify(text: string) {
  return (text || 'note').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'note';
}

export function pdfFileName(title: string) {
  return `${slugify(title || 'petal-note')}.pdf`;
}

export async function noteToPdf(note: PdfNote, options: PdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  const builder = new Builder(doc, fonts);

  const host = document.createElement('div');
  host.className = 'app-shell';
  host.setAttribute('data-theme', 'light');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:720px;height:auto;min-height:0;visibility:hidden;pointer-events:none;display:block;';
  const editor = document.createElement('div');
  editor.className = 'rich-editor';
  if (options.fontFamily) editor.style.fontFamily = options.fontFamily;
  editor.innerHTML = note.html;
  host.appendChild(editor);
  document.body.appendChild(host);
  try {
    builder.root = editor;
    builder.baseSize = parseFloat(getComputedStyle(editor).fontSize) || 16;
    const rootStyle = builder.styleOf(editor, null);

    // titolo
    const titleStyle: TextStyle = { family: 'serif', bold: true, italic: false, size: 22, color: rgb(0.227, 0.169, 0.188), underline: false, strike: false, bg: null };
    const titleItems: Item[] = [];
    builder.pushText(note.title.trim() || 'Untitled note', titleStyle, titleItems, false);
    builder.paragraph(titleItems, { x: MARGIN_X, width: CONTENT_W, defaultSize: 22, after: 4 });
    const metaStyle: TextStyle = { family: 'sans', bold: false, italic: false, size: 8.5, color: rgb(0.59, 0.47, 0.5), underline: false, strike: false, bg: null };
    const meta = [new Date(note.updatedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }), ...note.tags.map((t) => `#${t}`)].join('   ');
    const metaItems: Item[] = [];
    builder.pushText(meta, metaStyle, metaItems, false);
    builder.paragraph(metaItems, { x: MARGIN_X, width: CONTENT_W, defaultSize: 8.5, after: 6 });
    builder.ensure(10);
    builder.page.drawLine({ start: { x: MARGIN_X, y: builder.y - 2 }, end: { x: MARGIN_X + CONTENT_W, y: builder.y - 2 }, thickness: 0.8, color: rgb(0.937, 0.71, 0.753) });
    builder.y -= 10;

    // indice dei breakpoint
    const markers = Array.from(editor.querySelectorAll<HTMLElement>('[data-bp]'));
    markers.forEach((el, index) => builder.bpNumbers.set(el, index + 1));
    if (markers.length) {
      const head: TextStyle = { ...metaStyle, bold: true, size: 9, color: rgb(0.788, 0.478, 0.553) };
      const rowStyle: TextStyle = { ...metaStyle, size: 9.5, color: rgb(0.35, 0.27, 0.29) };
      const headItems: Item[] = [];
      builder.pushText('INDEX', head, headItems, false);
      builder.paragraph(headItems, { x: MARGIN_X, width: CONTENT_W, defaultSize: 9, after: 2 });
      markers.forEach((el, index) => {
        const rowItems: Item[] = [];
        builder.pushText(`\u2691${index + 1}   ${el.dataset.label || 'Breakpoint'}`, rowStyle, rowItems, false);
        builder.paragraph(rowItems, { x: MARGIN_X + 6, width: CONTENT_W - 6, defaultSize: 9.5, after: 1 });
      });
      builder.gap = Math.max(builder.gap, 12);
    }

    await builder.container(editor, MARGIN_X, CONTENT_W, { ...rootStyle, size: BASE_PT });

    // note a comparsa: diventano note a piè di documento
    if (builder.glosses.length) {
      builder.ensure(60);
      builder.gapBefore(14);
      builder.ensure(20);
      builder.page.drawLine({ start: { x: MARGIN_X, y: builder.y - 2 }, end: { x: MARGIN_X + 120, y: builder.y - 2 }, thickness: 0.8, color: rgb(0.937, 0.71, 0.753) });
      builder.y -= 10;
      const head: TextStyle = { ...metaStyle, bold: true, size: 9, color: rgb(0.788, 0.478, 0.553) };
      const noteStyle: TextStyle = { ...metaStyle, size: 9.5, color: rgb(0.35, 0.27, 0.29) };
      const headItems: Item[] = [];
      builder.pushText('NOTES', head, headItems, false);
      builder.paragraph(headItems, { x: MARGIN_X, width: CONTENT_W, defaultSize: 9, after: 3 });
      for (const g of builder.glosses) {
        const rowItems: Item[] = [];
        builder.pushText(`[${g.n}] ${g.word}: ${g.text}`, noteStyle, rowItems, false);
        builder.paragraph(rowItems, { x: MARGIN_X + 6, width: CONTENT_W - 6, defaultSize: 9.5, after: 3 });
      }
    }

    // numeri di pagina
    const pages = doc.getPages();
    const numberFont = fonts.sans;
    pages.forEach((page, index) => {
      const label = `${index + 1} / ${pages.length}`;
      const w = numberFont.widthOfTextAtSize(label, 8);
      page.drawText(label, { x: PAGE_W / 2 - w / 2, y: 30, size: 8, font: numberFont, color: rgb(0.65, 0.55, 0.58) });
    });
    doc.setTitle(note.title.trim() || 'Untitled note');
    doc.setCreator('Blush Note Studio');
    doc.setProducer('Blush Note Studio');
  } finally {
    host.remove();
  }
  return doc.save();
}
