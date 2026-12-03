import { useCallback, useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { Download, Eraser, FileUp, Highlighter, MessageSquarePlus, MousePointer2, PenLine, Quote, Redo2, ScanLine, Trash2, Underline as UnderlineIcon, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { getAnnotations, getPdfFile, putAnnotations } from './pdfStore';
import type { Annot, NPoint, NRect } from './pdfStore';

GlobalWorkerOptions.workerSrc = workerSrc;

type Tool = 'select' | 'pen' | 'comment' | 'eraser';
type Selection = { rects: Record<number, NRect[]>; text: string; firstPage: number; menuLeft: number; menuTop: number };

const COLORS = ['#ffd84d', '#ff8fb1', '#7ee08f', '#7cc4ff'];
const newId = () => `${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36)}`;

function mergeRects(rects: NRect[]): NRect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: NRect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last) {
      const overlap = Math.min(last.y + last.h, r.y + r.h) - Math.max(last.y, r.y);
      const sameLine = overlap > 0.6 * Math.min(last.h, r.h);
      const gap = r.x - (last.x + last.w);
      if (sameLine && gap < 0.012 && gap > -1) {
        const top = Math.min(last.y, r.y);
        const bottom = Math.max(last.y + last.h, r.y + r.h);
        const right = Math.max(last.x + last.w, r.x + r.w);
        last.y = top; last.h = bottom - top; last.w = right - last.x;
        continue;
      }
    }
    out.push({ ...r });
  }
  return out;
}

type PageProps = {
  doc: PDFDocumentProxy;
  num: number;
  scale: number;
  root: HTMLElement | null;
  annots: Annot[];
  tool: Tool;
  color: string;
  editingId: string | null;
  onInk: (page: number, points: NPoint[]) => void;
  onPin: (page: number, x: number, y: number) => void;
  onEraseStart: () => void;
  onEraseAt: (page: number, point: NPoint, width: number, height: number) => void;
  onEraseEnd: () => void;
  onOpenComment: (id: string) => void;
};

function PdfPage({ doc, num, scale, root, annots, tool, color, editingId, onInk, onPin, onEraseStart, onEraseAt, onEraseEnd, onOpenComment }: PageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<PDFPageProxy | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [visible, setVisible] = useState(num <= 2);
  const [draft, setDraft] = useState<NPoint[] | null>(null);
  const [erasing, setErasing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    doc.getPage(num).then((page) => {
      if (cancelled) return;
      pageRef.current = page;
      const vp = page.getViewport({ scale });
      setSize({ w: vp.width, h: vp.height });
    });
    return () => { cancelled = true; };
  }, [doc, num, scale]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !root) return undefined;
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setVisible(true); }, { root, rootMargin: '700px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    const page = pageRef.current;
    const canvas = canvasRef.current;
    const text = textRef.current;
    if (!visible || !page || !canvas || !text || !size.w) return undefined;
    let cancelled = false;
    const vp = page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.floor(vp.width * ratio);
    canvas.height = Math.floor(vp.height * ratio);
    canvas.style.width = `${vp.width}px`;
    canvas.style.height = `${vp.height}px`;
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    const task = page.render({ canvasContext: context, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
    task.promise.then(async () => {
      if (cancelled) return;
      text.replaceChildren();
      const layer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: vp });
      await layer.render();
    }).catch(() => { /* render annullato */ });
    return () => { cancelled = true; task.cancel(); };
  }, [visible, size.w, size.h, scale]);

  const norm = (e: React.PointerEvent | React.MouseEvent): NPoint => {
    const box = wrapRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) };
  };

  const mine = annots.filter((a) => a.page === num);
  const marks = mine.filter((a) => a.type === 'highlight' || a.type === 'underline');
  const inks = mine.filter((a) => a.type === 'ink' && a.points && a.points.length > 1);
  const pins = mine.filter((a) => a.type === 'comment');
  const path = (points: NPoint[]) => points.map((p, i) => `${i ? 'L' : 'M'}${(p.x * size.w).toFixed(1)} ${(p.y * size.h).toFixed(1)}`).join(' ');

  return (
    <div ref={wrapRef} className={`pdf-page tool-${tool}`} data-pdf-page={num} data-testid={`pdf-page-${num}`} style={{ width: size.w || 600, height: size.h || 800, ['--scale-factor' as string]: scale } as React.CSSProperties}>
      <canvas ref={canvasRef} />
      <div className="pdf-marks">
        {marks.flatMap((a) => (a.rects || []).map((r, i) => (
          <div key={`${a.id}-${i}`} data-annot-id={a.id} className={`pdf-mark ${a.type}`}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, ...(a.type === 'highlight' ? { background: a.color } : { borderBottomColor: a.color }) }}
            />
        )))}
      </div>
      <div ref={textRef} className="textLayer pdf-text" />
      <svg className="pdf-ink" viewBox={`0 0 ${size.w || 1} ${size.h || 1}`}>
        {inks.map((a) => (
          <path key={a.id} data-annot-id={a.id} d={path(a.points!)} stroke={a.color} strokeWidth={Math.max(1, (a.width || 0.004) * size.w)} fill="none" strokeLinecap="round" strokeLinejoin="round" className="pdf-stroke" />
        ))}
        {draft && draft.length > 1 && <path d={path(draft)} stroke={color} strokeWidth={Math.max(1, 0.004 * size.w)} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {pins.map((a) => (
        <button key={a.id} type="button" data-annot-id={a.id} className={`pdf-pin${editingId === a.id ? ' active' : ''}`} style={{ left: `${(a.x || 0) * 100}%`, top: `${(a.y || 0) * 100}%`, background: a.color }}
          aria-label="Comment" title={a.text || 'Comment'} onClick={(e) => { e.stopPropagation(); onOpenComment(a.id); }}><MessageSquarePlus size={11} /></button>
      ))}
      {tool === 'pen' && (
        <div className="pdf-capture pen" data-testid={`pdf-draw-${num}`}
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDraft([norm(e)]); }}
          onPointerMove={(e) => { if (!draft) return; const p = norm(e); const last = draft[draft.length - 1]; if (Math.hypot((p.x - last.x) * size.w, (p.y - last.y) * size.h) > 1.5) setDraft([...draft, p]); }}
          onPointerUp={() => { if (draft) { const pts = draft.length === 1 ? [draft[0], { x: draft[0].x + 0.0005, y: draft[0].y }] : draft; onInk(num, pts); } setDraft(null); }} />
      )}
      {tool === 'eraser' && (
        <div className="pdf-capture eraser" data-testid={`pdf-erase-${num}`}
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); onEraseStart(); onEraseAt(num, norm(e), size.w, size.h); setErasing(true); }}
          onPointerMove={(e) => { if (erasing) onEraseAt(num, norm(e), size.w, size.h); }}
          onPointerUp={() => { setErasing(false); onEraseEnd(); }}
          onPointerCancel={() => { setErasing(false); onEraseEnd(); }} />
      )}
      {tool === 'comment' && <div className="pdf-capture comment" data-testid={`pdf-comment-${num}`} onClick={(e) => { const p = norm(e); onPin(num, p.x, p.y); }} />}
    </div>
  );
}

type Props = {
  pdfId: string;
  name: string;
  onClose: () => void;
  onReplace: () => void;
  onRemove: () => void;
  onQuote: (text: string, page: number) => void;
};

export default function PdfPane({ pdfId, name, onClose, onReplace, onRemove, onQuote }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bytesRef = useRef<ArrayBuffer | null>(null);
  const loaded = useRef(false);
  const latest = useRef<Annot[]>([]);
  const history = useRef<{ past: Annot[][]; future: Annot[][] }>({ past: [], future: [] });
  const eraseBatch = useRef<{ snapshot: Annot[]; changed: boolean } | null>(null);
  const [, bump] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const [scale, setScale] = useState(0);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(COLORS[0]);
  const [annots, setAnnots] = useState<Annot[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorPos, setEditorPos] = useState<{ left: number; top: number } | null>(null);
  const [current, setCurrent] = useState(1);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  const fit = useCallback(async (d: PDFDocumentProxy) => {
    const first = await d.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    const width = (scrollRef.current?.clientWidth || 640) - 40;
    setScale(Math.max(0.4, Math.min(3, width / vp.width)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    loaded.current = false;
    setDoc(null); setAnnots([]); setError(''); setScale(0); setEditingId(null); setSelection(null);
    history.current = { past: [], future: [] };
    (async () => {
      const file = await getPdfFile(pdfId);
      if (!file) throw new Error('This PDF could not be found in the browser storage.');
      bytesRef.current = file.data;
      const base = new URL('./pdfjs/', document.baseURI).href;
      task = getDocument({ data: new Uint8Array(file.data.slice(0)), standardFontDataUrl: `${base}standard_fonts/`, cMapUrl: `${base}cmaps/`, cMapPacked: true });
      const d = await task.promise;
      if (cancelled) { void task.destroy(); return; }
      const saved = await getAnnotations(pdfId);
      if (cancelled) return;
      latest.current = saved;
      setAnnots(saved);
      loaded.current = true;
      await fit(d);
      if (!cancelled) setDoc(d);
    })().catch((e: Error) => { if (!cancelled) setError(/password/i.test(e?.message || '') ? 'This PDF is password protected.' : (e?.message || 'This PDF could not be opened.')); });
    return () => { cancelled = true; if (task) void task.destroy(); };
  }, [pdfId, fit]);

  // salvataggio delle annotazioni
  useEffect(() => {
    latest.current = annots;
    if (!loaded.current) return undefined;
    const timer = window.setTimeout(() => { void putAnnotations(pdfId, annots); }, 300);
    return () => window.clearTimeout(timer);
  }, [annots, pdfId]);
  useEffect(() => () => { if (loaded.current) void putAnnotations(pdfId, latest.current); }, [pdfId]);

  // ogni modifica passa da qui, così si può sempre tornare indietro
  const commit = (next: Annot[]) => {
    history.current.past.push(latest.current);
    if (history.current.past.length > 150) history.current.past.shift();
    history.current.future = [];
    latest.current = next;
    setAnnots(next);
    bump((n) => n + 1);
  };
  const add = (items: Annot[]) => commit([...latest.current, ...items]);
  const erase = (id: string) => { commit(latest.current.filter((a) => a.id !== id)); if (editingId === id) setEditingId(null); };

  const goTo = (next: Annot[]) => {
    latest.current = next;
    setAnnots(next);
    setEditingId((id) => (id && !next.some((a) => a.id === id) ? null : id));
    bump((n) => n + 1);
  };
  const undo = () => { const prev = history.current.past.pop(); if (!prev) return; history.current.future.push(latest.current); goTo(prev); };
  const redo = () => { const next = history.current.future.pop(); if (!next) return; history.current.past.push(latest.current); goTo(next); };

  // gomma: cancella tutto ciò che si trova sotto il puntatore mentre si trascina
  const eraseStart = () => { eraseBatch.current = { snapshot: latest.current, changed: false }; };
  const eraseAt = (page: number, point: NPoint, width: number, height: number) => {
    const batch = eraseBatch.current;
    if (!batch) return;
    const px = point.x * width;
    const py = point.y * height;
    const radius = 9;
    const distToSegment = (ax: number, ay: number, bx: number, by: number) => {
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    };
    const hit = (a: Annot) => {
      if (a.page !== page) return false;
      if ((a.type === 'highlight' || a.type === 'underline') && a.rects) return a.rects.some((r) => px >= r.x * width - 3 && px <= (r.x + r.w) * width + 3 && py >= r.y * height - 3 && py <= (r.y + r.h) * height + 3);
      if (a.type === 'ink' && a.points) {
        const pts = a.points;
        if (pts.length === 1) return Math.hypot(px - pts[0].x * width, py - pts[0].y * height) <= radius;
        for (let i = 1; i < pts.length; i += 1) if (distToSegment(pts[i - 1].x * width, pts[i - 1].y * height, pts[i].x * width, pts[i].y * height) <= radius) return true;
        return false;
      }
      if (a.type === 'comment') { const cx = (a.x || 0) * width; const cy = (a.y || 0) * height; return px >= cx - 14 && px <= cx + 14 && py >= cy - 26 && py <= cy + 6; }
      return false;
    };
    const kept = latest.current.filter((a) => !hit(a));
    if (kept.length !== latest.current.length) {
      batch.changed = true;
      latest.current = kept;
      setAnnots(kept);
    }
  };
  const eraseEnd = () => {
    const batch = eraseBatch.current;
    eraseBatch.current = null;
    if (batch?.changed) {
      history.current.past.push(batch.snapshot);
      history.current.future = [];
      setEditingId((id) => (id && !latest.current.some((a) => a.id === id) ? null : id));
      bump((n) => n + 1);
    }
  };

  const readSelection = (): Selection | null => {
    const sel = window.getSelection();
    const container = scrollRef.current;
    if (!sel || sel.isCollapsed || !sel.rangeCount || !container) return null;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) return null;
    const pages = Array.from(container.querySelectorAll<HTMLElement>('[data-pdf-page]'));
    const byPage: Record<number, NRect[]> = {};
    let lastRect: DOMRect | null = null;
    Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1).forEach((r) => {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const el = pages.find((p) => { const b = p.getBoundingClientRect(); return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom; });
      if (!el) return;
      const b = el.getBoundingClientRect();
      const n = Number(el.dataset.pdfPage);
      const x = Math.max(0, (r.left - b.left) / b.width);
      const y = Math.max(0, (r.top - b.top) / b.height);
      const w = Math.min(1 - x, r.width / b.width);
      const h = Math.min(1 - y, r.height / b.height);
      (byPage[n] = byPage[n] || []).push({ x, y, w, h });
      lastRect = r;
    });
    const numbers = Object.keys(byPage).map(Number).sort((a, b) => a - b);
    if (!numbers.length || !lastRect) return null;
    const merged: Record<number, NRect[]> = {};
    numbers.forEach((n) => { merged[n] = mergeRects(byPage[n]); });
    const rect = lastRect as DOMRect;
    return {
      rects: merged,
      text: sel.toString().replace(/\s+/g, ' ').trim(),
      firstPage: numbers[0],
      menuLeft: Math.max(8, Math.min(window.innerWidth - 300, rect.left)),
      menuTop: Math.min(window.innerHeight - 56, rect.bottom + 8),
    };
  };

  const applyMark = (type: 'highlight' | 'underline', chosen?: string) => {
    if (!selection) return;
    const useColor = chosen || color;
    const quote = selection.text.slice(0, 400);
    add(Object.entries(selection.rects).map(([page, rects], i) => ({ id: newId(), page: Number(page), type, color: useColor, rects, quote: i === 0 ? quote : undefined, created: Date.now() })));
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const commentOnSelection = () => {
    if (!selection) return;
    const rects = selection.rects[selection.firstPage];
    const first = rects[0];
    const id = newId();
    add([{ id, page: selection.firstPage, type: 'comment', color, x: Math.max(0, first.x), y: Math.max(0, first.y), text: '', quote: selection.text.slice(0, 400), created: Date.now() }]);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
    setEditingId(id);
  };

  // posizione della finestrella del commento
  useEffect(() => {
    if (!editingId) { setEditorPos(null); return undefined; }
    const place = () => {
      const pin = scrollRef.current?.querySelector<HTMLElement>(`[data-annot-id="${editingId}"]`);
      if (!pin) return;
      const b = pin.getBoundingClientRect();
      setEditorPos({ left: Math.max(8, Math.min(window.innerWidth - 300, b.left)), top: Math.min(window.innerHeight - 190, b.bottom + 8) });
    };
    const timer = window.setTimeout(place, 30);
    return () => window.clearTimeout(timer);
  }, [editingId, annots.length]);

  const closeComment = () => {
    const id = editingId;
    setEditingId(null);
    if (!id) return;
    const target = latest.current.find((a) => a.id === id);
    if (target && target.type === 'comment' && !(target.text || '').trim()) {
      const next = latest.current.filter((a) => a.id !== id);
      const last = history.current.past[history.current.past.length - 1];
      if (last && last.length === next.length) history.current.past.pop();
      goTo(next);
    }
  };

  const download = async () => {
    if (!doc || !bytesRef.current) return;
    const { exportAnnotatedPdf } = await import('./pdfAnnotExport');
    const bytes = await exportAnnotatedPdf(bytesRef.current, annots, doc);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${name.replace(/\.pdf$/i, '') || 'document'}-annotated.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const onScroll = () => {
    const container = scrollRef.current;
    if (!container) return;
    const top = container.getBoundingClientRect().top + 60;
    const pages = Array.from(container.querySelectorAll<HTMLElement>('[data-pdf-page]'));
    const hit = pages.find((p) => p.getBoundingClientRect().bottom > top);
    if (hit) setCurrent(Number(hit.dataset.pdfPage));
    setSelection(null);
  };

  const editing = editingId ? annots.find((a) => a.id === editingId) : null;
  const total = doc?.numPages || 0;
  const toolButton = (id: Tool, label: string, icon: React.ReactNode) => (
    <button type="button" className={`pdf-tool${tool === id ? ' active' : ''}`} title={label} aria-label={label} aria-pressed={tool === id} data-testid={`pdf-tool-${id}`} onClick={() => { setTool(id); setSelection(null); }}>{icon}</button>
  );

  return (
    <div className="pdf-shell" data-testid="pdf-pane">
      <div className="pdf-bar">
        <div className="pdf-title" title={name}>{name}</div>
        <div className="pdf-actions">
          <button type="button" className="pdf-tool" title="Replace PDF" aria-label="Replace PDF" data-testid="pdf-replace" onClick={onReplace}><FileUp size={15} /></button>
          <button type="button" className="pdf-tool" title="Remove PDF from this note" aria-label="Remove PDF from this note" data-testid="pdf-remove" onClick={onRemove}><Trash2 size={15} /></button>
          <button type="button" className="pdf-tool" title="Close PDF panel" aria-label="Close PDF panel" data-testid="pdf-close" onClick={onClose}><X size={16} /></button>
        </div>
      </div>
      <div className="pdf-bar tools">
        <button type="button" className="pdf-tool" title="Undo (Ctrl+Z)" aria-label="Undo" data-testid="pdf-undo" disabled={!history.current.past.length} onClick={undo}><Undo2 size={15} /></button>
        <button type="button" className="pdf-tool" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" data-testid="pdf-redo" disabled={!history.current.future.length} onClick={redo}><Redo2 size={15} /></button>
        <span className="pdf-sep" />
        {toolButton('select', 'Select text', <MousePointer2 size={15} />)}
        {toolButton('pen', 'Draw', <PenLine size={15} />)}
        {toolButton('comment', 'Add a comment', <MessageSquarePlus size={15} />)}
        {toolButton('eraser', 'Erase an annotation', <Eraser size={15} />)}
        <span className="pdf-sep" />
        {COLORS.map((c) => <button key={c} type="button" className={`pdf-color${color === c ? ' active' : ''}`} style={{ background: c }} title="Colour" aria-label={`Colour ${c}`} data-testid={`pdf-color-${c.slice(1)}`} onClick={() => setColor(c)} />)}
        <span className="pdf-sep" />
        <button type="button" className="pdf-tool" title="Zoom out" aria-label="Zoom out" data-testid="pdf-zoom-out" onClick={() => setScale((s) => Math.max(0.4, +(s - 0.15).toFixed(2)))}><ZoomOut size={15} /></button>
        <button type="button" className="pdf-tool" title="Fit to width" aria-label="Fit to width" data-testid="pdf-fit" onClick={() => doc && fit(doc)}><ScanLine size={15} /></button>
        <button type="button" className="pdf-tool" title="Zoom in" aria-label="Zoom in" data-testid="pdf-zoom-in" onClick={() => setScale((s) => Math.min(3.5, +(s + 0.15).toFixed(2)))}><ZoomIn size={15} /></button>
        <span className="pdf-count" data-testid="pdf-page-count">{total ? `${current} / ${total}` : ''}</span>
        <button type="button" className="pdf-tool" title="Download a copy with your annotations" aria-label="Download annotated PDF" data-testid="pdf-download" onClick={() => { void download(); }}><Download size={15} /></button>
      </div>
      <div
        className="pdf-scroll"
        ref={(el) => { scrollRef.current = el; if (el !== root) setRoot(el); }}
        onScroll={onScroll}
        tabIndex={0}
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('textarea,input')) return;
          const key = e.key.toLowerCase();
          if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
          if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
        }}
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('.pdf-menu')) setSelection(null); }}
        onMouseUp={() => { if (tool === 'select') window.setTimeout(() => setSelection(readSelection()), 10); }}
      >
        {error && <div className="pdf-message" data-testid="pdf-error">{error}</div>}
        {!error && !doc && <div className="pdf-message">Opening your PDF…</div>}
        {doc && scale > 0 && Array.from({ length: doc.numPages }, (_, i) => (
          <PdfPage key={i + 1} doc={doc} num={i + 1} scale={scale} root={root} annots={annots} tool={tool} color={color} editingId={editingId}
            onInk={(page, points) => add([{ id: newId(), page, type: 'ink', color, points, width: 0.004, created: Date.now() }])}
            onPin={(page, x, y) => { const id = newId(); add([{ id, page, type: 'comment', color, x, y, text: '', created: Date.now() }]); setEditingId(id); setTool('select'); }}
            onEraseStart={eraseStart}
            onEraseAt={eraseAt}
            onEraseEnd={eraseEnd}
            onOpenComment={(id) => setEditingId(id)} />
        ))}
      </div>
      {selection && (
        <div className="pdf-menu" style={{ left: selection.menuLeft, top: selection.menuTop }} onMouseDown={(e) => e.preventDefault()} data-testid="pdf-selection-menu">
          {COLORS.map((c) => <button key={c} type="button" className="pdf-color" style={{ background: c }} title="Highlight" aria-label={`Highlight ${c}`} data-testid={`pdf-hl-${c.slice(1)}`} onClick={() => applyMark('highlight', c)}><Highlighter size={10} /></button>)}
          <button type="button" className="pdf-tool" title="Underline" aria-label="Underline" data-testid="pdf-underline" onClick={() => applyMark('underline')}><UnderlineIcon size={14} /></button>
          <button type="button" className="pdf-tool" title="Comment" aria-label="Comment" data-testid="pdf-comment-sel" onClick={commentOnSelection}><MessageSquarePlus size={14} /></button>
          <button type="button" className="pdf-tool" title="Add this quote to the note" aria-label="Add this quote to the note" data-testid="pdf-quote" onClick={() => { onQuote(selection.text, selection.firstPage); window.getSelection()?.removeAllRanges(); setSelection(null); }}><Quote size={14} /></button>
        </div>
      )}
      {editing && editorPos && (
        <div className="pdf-comment-box" style={{ left: editorPos.left, top: editorPos.top }} data-testid="pdf-comment-box">
          {editing.quote && <div className="pdf-quote">“{editing.quote.slice(0, 120)}{editing.quote.length > 120 ? '…' : ''}”</div>}
          <textarea autoFocus aria-label="Comment" placeholder="Write your comment…" value={editing.text || ''} data-testid="pdf-comment-text"
            onChange={(e) => { const next = latest.current.map((a) => a.id === editing.id ? { ...a, text: e.target.value } : a); latest.current = next; setAnnots(next); }}
            onKeyDown={(e) => { if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); closeComment(); } }} />
          <div className="pdf-comment-actions">
            <button type="button" className="quiet-btn" data-testid="pdf-comment-delete" onClick={() => erase(editing.id)}>Delete</button>
            <button type="button" className="primary-btn" data-testid="pdf-comment-done" onClick={closeComment}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
