import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, Archive, ArrowDownToLine, ArrowLeft,
  ArrowRight, Bold, Check, CheckSquare, CircleHelp, Clock3,
  Code2, Copy, FileDown, FileText, Folder, FolderPlus, Heading1, Heading2,
  Image, Italic, Link2, List, ListOrdered, Menu, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, NotebookText, Flag, Pencil, Pin, Plus, Quote, Redo2, Search, Settings2, Strikethrough,
  Trash2, Underline, Undo2, X, Star, Scissors, ClipboardPaste, TextSelect, Highlighter, MessageSquareText, ChevronDown, ChevronRight, Columns2, ArrowLeftRight, ArrowUpToLine, Move, Flower2, Bookmark, AlignJustify, UserRound, Table2, ChartColumn, Palette, BookOpen, Leaf, Moon, Sun, type LucideIcon,
} from 'lucide-react';

type Note = {
  id: string; title: string; content: string; folderId: string; tags: string[];
  pinned: boolean; favorite: boolean; archived: boolean; createdAt: number; updatedAt: number; trashedAt?: number; pdfId?: string; pdfName?: string;
};
type FolderItem = { id: string; name: string; color: string; parentId?: string };
type Profile = { name: string; role: string; bio: string; avatar: string; avatarAlt: string; avatarPreset?: string };
type ModalState = { kind: 'folder'; editId?: string } | { kind: 'delete'; noteId: string } | { kind: 'purge'; noteId: string } | { kind: 'remove-pdf' } | { kind: 'empty-trash' } | { kind: 'import' } | { kind: 'code' } | { kind: 'table' } | { kind: 'chart' } | { kind: 'profile' } | null;
type ViewKind = 'all' | 'favorites' | 'pinned' | 'archive' | 'trash';

import { bufferToBase64, base64ToBuffer, deletePdf, getAnnotations, getPdfFile, putAnnotations, putPdfFile } from './pdfStore';

const PdfPane = lazy(() => import('./PdfPane'));

const SIZE_SCALE: Record<string, number> = { '2': 0.85, '3': 1, '4': 1.2, '5': 1.45, '6': 1.8 };
const STORE_KEY = 'petal-notes-v1';
const seedFolders: FolderItem[] = [
  { id: 'everyday', name: 'Everyday', color: '#c97a8d' },
  { id: 'little-plans', name: 'Little plans', color: '#d79a78' },
  { id: 'in-the-kitchen', name: 'In the kitchen', color: '#8c9b78' },
];
const seedNotes: Note[] = [
  { id: 'welcome', title: 'A little corner of calm', content: '<p>This is your own small patch of paper. A place for the half-formed thought, the list you will actually remember, and all the little things worth keeping.</p><p>Try the toolbar above for headings, lists, color, and more. Everything stays right here in this browser.</p><blockquote>Make room for the things that make a day feel like yours.</blockquote><p>Start anywhere.</p>', folderId: 'everyday', tags: ['hello', 'ideas'], pinned: true, favorite: true, archived: false, createdAt: Date.now() - 86400000, updatedAt: Date.now() - 120000 },
  { id: 'market-list', title: 'Saturday market list', content: '<h2>Pick up on the way</h2><ul><li>Peaches, still a little firm</li><li>Fresh basil</li><li>Oat milk</li><li>Something sweet for later</li></ul><p>Bring the canvas bag by the door.</p>', folderId: 'little-plans', tags: ['weekend'], pinned: false, favorite: true, archived: false, createdAt: Date.now() - 172800000, updatedAt: Date.now() - 86400000 },
  { id: 'soup', title: 'The lemony soup', content: '<p>A loose recipe for the chilly afternoons.</p><ol><li>Soften onion in olive oil.</li><li>Add white beans, stock, and a good pinch of salt.</li><li>Finish with lemon, greens, and plenty of pepper.</li></ol><p>Better the next day.</p>', folderId: 'in-the-kitchen', tags: ['recipe', 'comfort'], pinned: false, favorite: false, archived: false, createdAt: Date.now() - 259200000, updatedAt: Date.now() - 172800000 },
];

function makeId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
const defaultPalette = ['#c97a8d', '#b86b7e', '#efa8b5', '#3a2b30', '#657c9a', '#63866b'];
const avatarChoices: { id: string; label: string; Icon: LucideIcon }[] = [
  { id: 'flower', label: 'Petal bloom', Icon: Flower2 },
  { id: 'notebook', label: 'Pocket notebook', Icon: BookOpen },
  { id: 'leaf', label: 'Little leaf', Icon: Leaf },
  { id: 'bookmark', label: 'Ribbon bookmark', Icon: Bookmark },
];
function codeControlsHtml(lineCount: number, notes: string[]) {
  return Array.from({ length: lineCount }, (_, index) => `<button type="button" class="code-line-note${notes[index] ? ' has-note' : ''}" data-code-line-note="${index}" contenteditable="false" aria-label="${notes[index] ? 'Edit' : 'Add'} note for code line ${index + 1}" title="${notes[index] ? 'Edit line note' : 'Add line note'}"><span aria-hidden="true"></span></button>`).join('');
}
function codeBlockHtml(code: string, id = makeId(), notes: string[] = []) {
  const count = code.split('\n').length;
  const safeNotes = Array.from({ length: count }, (_, index) => notes[index] || '');
  return `<div class="code-block-wrap" data-petal-object="code" data-petal-code data-code-id="${id}" data-line-notes="${escapeHtml(JSON.stringify(safeNotes))}"><button type="button" class="code-copy-action" data-code-copy contenteditable="false" aria-label="Copy code">Copy code</button><button type="button" class="code-edit-action" data-code-edit contenteditable="false" aria-label="Edit code">Edit</button><pre class="code-snippet" contenteditable="false" spellcheck="false"><code contenteditable="false" spellcheck="false">${escapeHtml(code)}</code></pre><div class="code-line-controls" contenteditable="false" aria-label="Code line notes">${codeControlsHtml(count, safeNotes)}</div></div>`;
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char); }
function inferParagraphLanguage(text: string): 'it' | 'en' {
  const italian = new Set('e il lo la gli le un una di che per con non una del della dei delle in a da è sono come questo questa anche più ma se io tu noi loro'.split(' '));
  const english = new Set('the and is are a an of to in for with not this that it you we they have from as but on be was were'.split(' '));
  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) || [];
  let it = 0; let en = 0;
  words.forEach((word) => { if (italian.has(word)) it += 1; if (english.has(word)) en += 1; });
  return it > en ? 'it' : 'en';
}
function plainText(html: string) {
  const div = document.createElement('div');
  // uno spazio tra un paragrafo e l'altro, così le parole non si attaccano
  div.innerHTML = html.replace(/<\/(p|div|li|h[1-6]|blockquote|td|th|tr|pre)>|<br\s*\/?>/gi, ' $&');
  div.querySelectorAll('.code-copy-action,.code-edit-action,.code-line-controls').forEach((control) => control.remove());
  return (div.textContent || '').replace(/\s+/g, ' ').trim();
}
function readStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const defaults = { profile: { name: '', role: '', bio: '', avatar: '', avatarAlt: '', avatarPreset: '' }, palette: defaultPalette, prefs: { font: 'DM Sans', theme: 'light', spellLanguage: 'auto', fontSize: '3' } };
    if (!raw) return { notes: seedNotes, folders: seedFolders, tabs: ['welcome'], active: 'welcome', ...defaults };
    const parsed = JSON.parse(raw);
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : seedNotes,
      folders: Array.isArray(parsed.folders) ? parsed.folders : seedFolders,
      tabs: Array.isArray(parsed.tabs) ? parsed.tabs : [],
      active: typeof parsed.active === 'string' ? parsed.active : '',
      prefs: { ...defaults.prefs, ...(parsed.prefs || {}) },
      profile: { ...defaults.profile, ...(parsed.profile || {}) },
      palette: Array.isArray(parsed.palette) ? parsed.palette : defaults.palette,
    };
  } catch {
    return { notes: seedNotes, folders: seedFolders, tabs: ['welcome'], active: 'welcome', profile: { name: '', role: '', bio: '', avatar: '', avatarAlt: '', avatarPreset: '' }, palette: defaultPalette, prefs: { font: 'DM Sans', theme: 'light', spellLanguage: 'auto', fontSize: '3' } };
  }
}

function App() {
  const initial = useMemo(readStore, []);
  const [notes, setNotes] = useState<Note[]>(initial.notes);
  const [folders, setFolders] = useState<FolderItem[]>(initial.folders);
  const [tabs, setTabs] = useState<string[]>(initial.tabs);
  const [activeId, setActiveId] = useState<string>(initial.active);
  const [view, setView] = useState<ViewKind>('all');
  const [folderFilter, setFolderFilter] = useState<string | null>(initial.notes.find((note: Note) => note.id === initial.active)?.folderId || initial.folders[0]?.id || null);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [folderName, setFolderName] = useState('');
  const [folderColor, setFolderColor] = useState('#c97a8d');
  const [folderParent, setFolderParent] = useState('');
  const [folderDeleting, setFolderDeleting] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState('Recent');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [mobileEditor, setMobileEditor] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [listHidden, setListHidden] = useState<boolean>(() => { try { return localStorage.getItem('petal-notes-list-hidden') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('petal-notes-list-hidden', listHidden ? '1' : '0'); } catch { /* ignore */ } }, [listHidden]);
  const [toast, setToast] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [fontPref, setFontPref] = useState(initial.prefs.font || 'DM Sans');
  const [theme, setTheme] = useState<'light' | 'dark'>(initial.prefs.theme === 'dark' ? 'dark' : 'light');
  const [spellLanguage, setSpellLanguage] = useState<'auto' | 'it' | 'en'>(initial.prefs.spellLanguage || 'auto');
  const [palette, setPalette] = useState<string[]>(initial.palette);
  const [profile, setProfile] = useState<Profile>(initial.profile);
  const [suggestion, setSuggestion] = useState('');
  const [toolbarStuck, setToolbarStuck] = useState(false);
  const [selImg, setSelImg] = useState<HTMLImageElement | null>(null);
  const [imgRect, setImgRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [dropLine, setDropLine] = useState<{ left: number; top: number; height: number } | null>(null);
  const VIEW_KEY = 'petal-notes-view-v1';
  const viewState = useRef<Record<string, { scroll: number; caret?: number }>>((() => { try { return JSON.parse(localStorage.getItem(VIEW_KEY) || '{}'); } catch { return {}; } })());
  const viewSaveTimer = useRef<number | undefined>(undefined);
  const restoringUntil = useRef(0);
  const paneIds = useRef<{ a: string; b: string | null }>({ a: '', b: null });
  const [format, setFormat] = useState<{ font: string; size: number }>({ font: '', size: 14 });
  const [edges, setEdges] = useState<{ a: 'top' | 'bottom' | null; b: 'top' | 'bottom' | null }>({ a: null, b: null });
  const [edgeShown, setEdgeShown] = useState<{ a: boolean; b: boolean }>({ a: false, b: false });
  const edgeTimers = useRef<{ a?: number; b?: number }>({});
  const edgeHover = useRef<{ a: boolean; b: boolean }>({ a: false, b: false });
  const [selBar, setSelBar] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const [glossTip, setGlossTip] = useState<{ text: string; left: number; top: number; el: HTMLElement } | null>(null);
  const [glossEdit, setGlossEdit] = useState<{ left: number; top: number; text: string; el: HTMLElement | null; range: Range | null } | null>(null);
  const glossTimer = useRef<number | undefined>(undefined);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfWidth, setPdfWidth] = useState<number>(() => { try { return Math.max(320, Number(localStorage.getItem('petal-notes-pdf-width')) || 520); } catch { return 520; } });
  const [pdfResizing, setPdfResizing] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [bpsA, setBpsA] = useState<{ id: string; label: string }[]>([]);
  const [bpsB, setBpsB] = useState<{ id: string; label: string }[]>([]);
  type GlossItem = { word: string; text: string };
  const [glossA, setGlossA] = useState<GlossItem[]>([]);
  const [glossB, setGlossB] = useState<GlossItem[]>([]);
  const [wide, setWide] = useState<{ a: boolean; b: boolean }>({ a: false, b: false });
  const [glossOpen, setGlossOpen] = useState<'a' | 'b' | null>(null);
  const [bpOpen, setBpOpen] = useState(false);
  const [bpEdit, setBpEdit] = useState<string | null>(null);
  const [suggestionPos, setSuggestionPos] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const [fontSize, setFontSize] = useState<string>(SIZE_SCALE[initial.prefs.fontSize || ''] ? (initial.prefs.fontSize as string) : '3');
  const [selectedObject, setSelectedObject] = useState<HTMLElement | null>(null);
  const [codeDraft, setCodeDraft] = useState('');
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [editingCodeNote, setEditingCodeNote] = useState<{ id: string; line: number; value: string } | null>(null);
  const [notePos, setNotePos] = useState<{ left: number; top: number } | null>(null);
  const noteBoxRef = useRef<HTMLDivElement>(null);
  const noteDragged = useRef(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(2);
  const [chartType, setChartType] = useState('bar');
  const [chartCount, setChartCount] = useState(4);
  const [chartWidth, setChartWidth] = useState(460);
  const [chartHeight, setChartHeight] = useState(180);
  const [errorText, setErrorText] = useState('');
  const editorARef = useRef<HTMLDivElement>(null);
  const editorBRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<'a' | 'b'>('a');
  const [focusPane, setFocusPane] = useState<'a' | 'b'>('a');
  const [splitId, setSplitId] = useState<string | null>(null);
  const [splitPicker, setSplitPicker] = useState<{ left: number; top: number } | null>(null);
  // editorRef punta sempre all'editor in cui si sta scrivendo (A o B)
  const editorRef = { get current(): HTMLDivElement | null { return focusRef.current === 'b' ? editorBRef.current : editorARef.current; } };
  const imageRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  type History = { undo: string[]; redo: string[]; last: string };
  const pendingSaves = useRef<Record<string, { timer: number; content: string }>>({});
  const histories = useRef<{ a: History; b: History }>({ a: { undo: [], redo: [], last: '' }, b: { undo: [], redo: [], last: '' } });
  const historyRef = { get current(): History { return histories.current[focusRef.current]; }, set current(value: History) { histories.current[focusRef.current] = value; } };
  const savedRangeRef = useRef<Range | null>(null);
  const primaryNote = notes.find((note) => note.id === activeId);
  const secondaryNote = splitId ? notes.find((note) => note.id === splitId && !note.trashedAt && note.id !== activeId) : undefined;
  const activeNote = focusPane === 'b' && secondaryNote ? secondaryNote : primaryNote;
  focusRef.current = focusPane === 'b' && secondaryNote ? 'b' : 'a';
  paneIds.current = { a: primaryNote?.id || '', b: secondaryNote?.id || null };
  const activeFolder = folders.find((folder) => folder.id === activeNote?.folderId);

  // ---------- cartelle e sottocartelle ----------
  const FOLDER_COLORS = ['#c97a8d', '#d79a78', '#e0b45c', '#8c9b78', '#6fa8a0', '#7b9ac9', '#9b8db2', '#b58aa5'];
  const parentOf = (folder: FolderItem) => (folder.parentId && folders.some((f) => f.id === folder.parentId && f.id !== folder.id) ? folder.parentId : undefined);
  const descendantIds = (id: string) => {
    const result = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      folders.forEach((f) => { const parent = parentOf(f); if (parent && result.has(parent) && !result.has(f.id)) { result.add(f.id); grew = true; } });
    }
    return result;
  };
  const folderRows = (() => {
    const rows: { folder: FolderItem; depth: number; hasChildren: boolean }[] = [];
    const walk = (parent: string | undefined, depth: number, seen: Set<string>) => {
      folders.filter((f) => parentOf(f) === parent && !seen.has(f.id)).forEach((folder) => {
        const hasChildren = folders.some((f) => parentOf(f) === folder.id);
        rows.push({ folder, depth, hasChildren });
        if (!collapsed[folder.id]) walk(folder.id, depth + 1, new Set([...seen, folder.id]));
      });
    };
    walk(undefined, 0, new Set());
    return rows;
  })();
  const allFolderRows = (() => {
    const rows: { folder: FolderItem; depth: number }[] = [];
    const walk = (parent: string | undefined, depth: number, seen: Set<string>) => {
      folders.filter((f) => parentOf(f) === parent && !seen.has(f.id)).forEach((folder) => {
        rows.push({ folder, depth });
        walk(folder.id, depth + 1, new Set([...seen, folder.id]));
      });
    };
    walk(undefined, 0, new Set());
    return rows;
  })();
  const folderPath = (id: string | null) => {
    const names: string[] = [];
    let current = id ? folders.find((f) => f.id === id) : undefined;
    const guard = new Set<string>();
    while (current && !guard.has(current.id)) { names.unshift(current.name); guard.add(current.id); const parent = parentOf(current); current = parent ? folders.find((f) => f.id === parent) : undefined; }
    return names.join(' / ');
  };
  const folderCount = (id: string) => { const scope = descendantIds(id); return notes.filter((note) => scope.has(note.folderId) && !note.archived && !note.trashedAt).length; };

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ notes, folders, tabs, active: activeId, prefs: { font: fontPref, theme, spellLanguage, fontSize }, palette, profile }));
      setErrorText('');
    } catch {
      setErrorText('This browser is running low on local storage. Export a backup and remove a large image.');
      setSaveState('error');
    }
  }, [notes, folders, tabs, activeId, fontPref, fontSize, theme, spellLanguage, palette, profile]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const editor = editorARef.current;
    if (!primaryNote || !editor) { setBpsA([]); setBpOpen(false); setBpEdit(null); return; }
    editor.innerHTML = primaryNote.content;
    refreshBps();
    setBpOpen(false);
    setBpEdit(null);
    prepareExistingCodeBlocks(editor);
    applyParagraphLanguages(editor, spellLanguage);
    setSelectedObject(null);
    setEditingCodeNote(null);
    histories.current.a = { undo: [], redo: [], last: primaryNote.content };
    setTagDraft('');
    restoreView('a', primaryNote.id);
  }, [activeId]);

  useEffect(() => {
    const editor = editorBRef.current;
    if (!secondaryNote || !editor) { setBpsB([]); return; }
    editor.innerHTML = secondaryNote.content;
    prepareExistingCodeBlocks(editor);
    applyParagraphLanguages(editor, spellLanguage);
    histories.current.b = { undo: [], redo: [], last: secondaryNote.content };
    refreshBps();
    restoreView('b', secondaryNote.id);
  }, [splitId, secondaryNote?.id]);

  // se la nota affiancata sparisce (cestino, eliminata) o diventa quella principale, si chiude la vista doppia
  useEffect(() => {
    if (splitId && (!secondaryNote)) { setSplitId(null); setFocusPane('a'); }
  }, [splitId, secondaryNote]);

  const updateNote = useCallback((id: string, patch: Partial<Note>) => {
    setNotes((current) => current.map((note) => note.id === id ? { ...note, ...patch, updatedAt: Date.now() } : note));
  }, []);

  // salva subito le modifiche in sospeso (serve prima di cambiare o scambiare le note)
  const flushPendingSaves = () => {
    Object.entries(pendingSaves.current).forEach(([noteId, pending]) => {
      window.clearTimeout(pending.timer);
      updateNote(noteId, { content: pending.content });
    });
    pendingSaves.current = {};
  };

  const openSecond = (id: string) => {
    if (!id || id === activeId) return;
    flushPendingSaves();
    setSplitId(id);
    setSplitPicker(null);
    setListHidden(true);
  };

  const closeSplit = () => { flushPendingSaves(); setSplitId(null); setFocusPane('a'); };

  const openNote = (id: string) => {
    if (splitId && id === splitId && activeId) {
      // la nota scelta è già affiancata: le due note si scambiano di posto
      flushPendingSaves();
      setSplitId(activeId);
    }
    setActiveId(id);
    setTabs((current) => current.includes(id) ? current : [...current, id]);
    setMobileEditor(true);
  };

  const createNote = (folderId = folderFilter || 'everyday') => {
    const now = Date.now();
    const note: Note = { id: makeId(), title: '', content: '', folderId, tags: [], pinned: false, favorite: false, archived: false, createdAt: now, updatedAt: now };
    setNotes((current) => [note, ...current]);
    setTabs((current) => [...current, note.id]);
    setActiveId(note.id);
    setView('all');
    setMobileEditor(true);
    window.setTimeout(() => document.querySelector<HTMLInputElement>('.title-input')?.focus(), 50);
  };

  const closeTab = (id: string) => {
    const nextTabs = tabs.filter((tabId) => tabId !== id);
    setTabs(nextTabs);
    if (activeId === id) {
      const next = nextTabs[nextTabs.length - 1] || '';
      setActiveId(next);
      if (!next) setMobileEditor(false);
    }
  };

  useEffect(() => {
    setPdfOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  useEffect(() => { setToolbarStuck(false); }, [activeId]);

  useEffect(() => { try { localStorage.setItem('petal-notes-pdf-width', String(Math.round(pdfWidth))); } catch { /* ignore */ } }, [pdfWidth]);

  const attachPdf = async (file?: File) => {
    if (pdfInputRef.current) pdfInputRef.current.value = '';
    if (!file || !primaryNote) return;
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { setToast('Please choose a PDF file.'); return; }
    try {
      const id = makeId();
      await putPdfFile({ id, name: file.name, data: await file.arrayBuffer() });
      const previous = primaryNote.pdfId;
      updateNote(primaryNote.id, { pdfId: id, pdfName: file.name });
      if (previous) void deletePdf(previous);
      setPdfOpen(true);
      setListHidden(true);
      setToast('PDF added next to your note.');
    } catch {
      setToast('The PDF could not be saved in this browser.');
    }
  };

  const removePdf = () => {
    if (!primaryNote?.pdfId) return;
    void deletePdf(primaryNote.pdfId);
    updateNote(primaryNote.id, { pdfId: undefined, pdfName: undefined });
    setPdfOpen(false);
    setModal(null);
    setToast('PDF removed from this note.');
  };

  const quoteIntoNote = (text: string, page: number) => {
    const editor = editorARef.current;
    if (!editor || !primaryNote || primaryNote.trashedAt || !text) return;
    focusRef.current = 'a';
    setFocusPane('a');
    const quote = document.createElement('blockquote');
    quote.textContent = `“${text}” — p. ${page}`;
    const spacer = document.createElement('p');
    spacer.innerHTML = '<br>';
    let anchor: Node | null = null;
    const saved = savedRangeRef.current;
    if (saved && editor.contains(saved.startContainer)) {
      let node: Node | null = saved.startContainer;
      while (node && node.parentNode !== editor) node = node.parentNode;
      anchor = node;
    }
    if (anchor) { (anchor as ChildNode).after(quote, spacer); } else { editor.append(quote, spacer); }
    handleContent();
    setToast('Quote added to your note.');
  };

  // la finestra della nota di riga si apre sopra la riga annotata e si può trascinare
  useLayoutEffect(() => {
    if (!editingCodeNote) { setNotePos(null); return undefined; }
    noteDragged.current = false;
    const place = () => {
      const dot = document.querySelector<HTMLElement>(`[data-pane="${focusRef.current}"] [data-code-id="${editingCodeNote.id}"] [data-code-line-note="${editingCodeNote.line}"]`);
      const box = noteBoxRef.current;
      if (!dot || !box) return;
      const rect = dot.getBoundingClientRect();
      const height = box.offsetHeight || 200;
      const width = box.offsetWidth || 380;
      let top = rect.top - height - 10;
      if (top < 70) top = rect.bottom + 10;
      top = Math.min(Math.max(70, top), Math.max(70, window.innerHeight - height - 10));
      const left = Math.min(Math.max(10, rect.left - 12), Math.max(10, window.innerWidth - width - 10));
      setNotePos({ left, top });
    };
    place();
    const follow = () => { if (!noteDragged.current) place(); };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => { window.removeEventListener('scroll', follow, true); window.removeEventListener('resize', follow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingCodeNote?.id, editingCodeNote?.line]);

  useEffect(() => {
    if (!notePos || !editingCodeNote) return;
    const field = noteBoxRef.current?.querySelector('textarea');
    if (field && document.activeElement !== field) field.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(notePos), editingCodeNote?.id, editingCodeNote?.line]);

  const startNoteDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!notePos || event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = notePos;
    noteDragged.current = true;
    const move = (ev: PointerEvent) => setNotePos({ left: Math.max(4, Math.min(window.innerWidth - 120, origin.left + ev.clientX - startX)), top: Math.max(4, Math.min(window.innerHeight - 60, origin.top + ev.clientY - startY)) });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- ricordare il punto in cui si era arrivati in ogni nota ----------
  const rememberView = (noteId: string, patch: { scroll?: number; caret?: number }) => {
    if (!noteId) return;
    const previous = viewState.current[noteId] || { scroll: 0 };
    viewState.current[noteId] = { ...previous, ...patch };
    window.clearTimeout(viewSaveTimer.current);
    viewSaveTimer.current = window.setTimeout(() => {
      const entries = Object.entries(viewState.current);
      const trimmed = entries.length > 300 ? Object.fromEntries(entries.slice(-300)) : viewState.current;
      try { localStorage.setItem(VIEW_KEY, JSON.stringify(trimmed)); } catch { /* ignore */ }
    }, 500);
  };

  const caretOffsetIn = (editor: HTMLElement, range: Range) => {
    const before = document.createRange();
    before.selectNodeContents(editor);
    before.setEnd(range.startContainer, range.startOffset);
    return before.toString().length;
  };

  const setCaretByOffset = (editor: HTMLElement, offset: number) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let passed = 0;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const length = (node.textContent || '').length;
      if (passed + length >= offset) {
        const range = document.createRange();
        range.setStart(node, Math.max(0, offset - passed));
        range.collapse(true);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }
      passed += length;
    }
  };

  const restoreView = (which: 'a' | 'b', noteId: string) => {
    const saved = viewState.current[noteId];
    restoringUntil.current = Date.now() + 700;
    const apply = () => {
      const scroller = document.querySelector<HTMLElement>(`[data-pane="${which}"] .editor-scroll`);
      if (scroller) scroller.scrollTop = saved?.scroll || 0;
    };
    apply();
    window.requestAnimationFrame(apply);
    window.setTimeout(apply, 140);
    window.setTimeout(apply, 420);
    const editor = which === 'a' ? editorARef.current : editorBRef.current;
    if (editor && saved?.caret) setCaretByOffset(editor, saved.caret);
  };

  const updateEdge = (which: 'a' | 'b', fromScroll = false) => {
    const scroller = document.querySelector<HTMLElement>(`[data-pane="${which}"] .editor-scroll`);
    let edge: 'top' | 'bottom' | null = null;
    // il testo deve davvero superare la prima schermata (lo spazio vuoto sotto una nota corta non conta)
    const last = scroller?.querySelector('.rich-editor')?.lastElementChild;
    const textBottom = scroller && last ? last.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    if (scroller && scroller.scrollHeight - scroller.clientHeight > 80 && textBottom > scroller.clientHeight + 30) {
      if (scroller.scrollTop <= 6) edge = 'top';
      else if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 6) edge = 'bottom';
    }
    setEdges((current) => current[which] === edge ? current : { ...current, [which]: edge });
    if (edge && fromScroll && Date.now() > restoringUntil.current) showEdge(which);
    if (!edge) { window.clearTimeout(edgeTimers.current[which]); setEdgeShown((current) => current[which] ? { ...current, [which]: false } : current); }
    const isWide = Boolean(scroller && scroller.clientWidth >= 1150);
    setWide((current) => current[which] === isWide ? current : { ...current, [which]: isWide });
  };

  const goToGloss = (which: 'a' | 'b', index: number) => {
    const editor = which === 'a' ? editorARef.current : editorBRef.current;
    const el = editor?.querySelectorAll<HTMLElement>('.gloss')[index];
    if (!editor || !el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.animate([{ backgroundColor: 'rgba(240,160,180,.95)', transform: 'scale(1.12)' }, { backgroundColor: 'rgba(247,198,210,.0)', transform: 'scale(1)' }], { duration: 1500, easing: 'ease-out' });
    setGlossOpen(null);
  };

  // i pulsanti compaiono solo quando servono e si ritirano da soli
  const showEdge = (which: 'a' | 'b') => {
    window.clearTimeout(edgeTimers.current[which]);
    setEdgeShown((current) => current[which] ? current : { ...current, [which]: true });
    edgeTimers.current[which] = window.setTimeout(() => {
      if (edgeHover.current[which]) return;
      setEdgeShown((current) => current[which] ? { ...current, [which]: false } : current);
    }, 2300);
  };

  const hideEdges = () => {
    window.clearTimeout(edgeTimers.current.a);
    window.clearTimeout(edgeTimers.current.b);
    setEdgeShown((current) => current.a || current.b ? { a: false, b: false } : current);
  };

  const jumpToEdge = (which: 'a' | 'b') => {
    const scroller = document.querySelector<HTMLElement>(`[data-pane="${which}"] .editor-scroll`);
    if (!scroller) return;
    scroller.scrollTo({ top: edges[which] === 'top' ? scroller.scrollHeight : 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const observers: ResizeObserver[] = [];
    (['a', 'b'] as const).forEach((which) => {
      const scroller = document.querySelector<HTMLElement>(`[data-pane="${which}"] .editor-scroll`);
      if (!scroller) { setEdges((current) => current[which] ? { ...current, [which]: null } : current); return; }
      const observer = new ResizeObserver(() => updateEdge(which));
      observer.observe(scroller);
      const content = scroller.querySelector('.rich-editor');
      if (content) observer.observe(content);
      observers.push(observer);
      updateEdge(which);
    });
    return () => observers.forEach((observer) => observer.disconnect());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, splitId, secondaryNote?.id]);

  const scanBps = (editor: HTMLElement | null) => {
    const list: { id: string; label: string }[] = [];
    if (!editor) return list;
    const seen = new Set<string>();
    editor.querySelectorAll<HTMLElement>('[data-bp]').forEach((el, index) => {
      let id = el.dataset.bp || '';
      if (!id || seen.has(id)) { id = makeId(); el.dataset.bp = id; }
      seen.add(id);
      list.push({ id, label: el.dataset.label || `Breakpoint ${index + 1}` });
    });
    return list;
  };

  const refreshBps = () => {
    const same = (current: { id: string; label: string }[], next: { id: string; label: string }[]) => JSON.stringify(current) === JSON.stringify(next) ? current : next;
    const a = scanBps(editorARef.current);
    const b = scanBps(editorBRef.current);
    setBpsA((current) => same(current, a));
    setBpsB((current) => same(current, b));
    const scanGloss = (editor: HTMLElement | null): GlossItem[] => editor ? Array.from(editor.querySelectorAll<HTMLElement>('.gloss')).map((el) => ({ word: (el.textContent || '').replace(/[\u200b\s]+/g, ' ').trim(), text: el.dataset.gloss || '' })) : [];
    const sameGloss = (current: GlossItem[], next: GlossItem[]) => JSON.stringify(current) === JSON.stringify(next) ? current : next;
    const ga = scanGloss(editorARef.current);
    const gb = scanGloss(editorBRef.current);
    setGlossA((current) => sameGloss(current, ga));
    setGlossB((current) => sameGloss(current, gb));
  };

  const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const insertBreakpoint = () => {
    const editor = editorRef.current;
    if (!editor || !activeNote || activeNote.trashedAt) return;
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    let range: Range | null = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (!range || !editor.contains(range.startContainer)) range = savedRangeRef.current && editor.contains(savedRangeRef.current.startContainer) ? savedRangeRef.current : null;
    if (!range) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
    range = range.cloneRange();
    range.collapse(false);
    // etichetta di partenza: l'inizio del paragrafo in cui si trova il cursore
    const base = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement;
    const block = base?.closest('li,h1,h2,h3,blockquote,td,th,p,div');
    const clone = block && block !== editor ? block.cloneNode(true) as HTMLElement : null;
    clone?.querySelectorAll('[data-bp]').forEach((el) => el.remove());
    let label = (clone?.textContent || '').replace(/[\s\u200b]+/g, ' ').trim();
    if (label.length > 34) label = `${label.slice(0, 33).trim()}…`;
    if (!label) label = `Breakpoint ${editor.querySelectorAll('[data-bp]').length + 1}`;
    const marker = document.createElement('span');
    marker.className = 'bp';
    marker.dataset.bp = makeId();
    marker.dataset.label = label;
    marker.title = label;
    marker.contentEditable = 'false';
    const after = document.createTextNode('\u200b');
    range.insertNode(after);
    range.insertNode(marker);
    const caret = document.createRange();
    caret.setStart(after, 1);
    caret.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(caret);
    savedRangeRef.current = null;
    handleContent();
    setToast('Breakpoint added.');
  };

  const goToBreakpoint = (id: string) => {
    const editor = editorRef.current;
    const el = editor?.querySelector<HTMLElement>(`[data-bp="${id}"]`);
    if (!editor || !el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const block = el.closest('li,h1,h2,h3,blockquote,td,th,p,div');
    (block && block !== editor ? block : el).animate([{ backgroundColor: 'rgba(240,160,180,.55)' }, { backgroundColor: 'rgba(240,160,180,0)' }], { duration: 1700, easing: 'ease-out' });
    el.animate([{ transform: 'scale(1.9)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'ease-out' });
    editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStartAfter(el);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    setBpOpen(false);
  };

  const removeBreakpoint = (id: string) => {
    editorRef.current?.querySelector(`[data-bp="${id}"]`)?.remove();
    handleContent();
    refreshBps();
  };

  const renameBreakpoint = (id: string, value: string) => {
    const el = editorRef.current?.querySelector<HTMLElement>(`[data-bp="${id}"]`);
    setBpEdit(null);
    if (!el) return;
    const label = value.trim().slice(0, 60) || el.dataset.label || 'Breakpoint';
    el.dataset.label = label;
    el.title = label;
    handleContent();
    refreshBps();
  };

  const handleContent = () => {
    const note = activeNote;
    const editor = editorRef.current;
    if (!note || !editor) return;
    refreshBps();
    const content = editor.innerHTML;
    const history = historyRef.current;
    if (content === history.last) return;
    history.undo.push(history.last);
    if (history.undo.length > 60) history.undo.shift();
    history.last = content;
    history.redo = [];
    setSaveState('saving');
    const id = note.id;
    if (pendingSaves.current[id]) window.clearTimeout(pendingSaves.current[id].timer);
    pendingSaves.current[id] = {
      content,
      timer: window.setTimeout(() => {
        delete pendingSaves.current[id];
        updateNote(id, { content });
        setSaveState('saved');
      }, 350),
    };
  };

  const updateTitle = (title: string) => {
    if (!activeNote) return;
    setSaveState('saving');
    updateNote(activeNote.id, { title });
    setSaveState('saved');
  };

  const command = (name: string, value?: string) => {
    if (savedRangeRef.current && editorRef.current?.contains(savedRangeRef.current.startContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(savedRangeRef.current);
      savedRangeRef.current = null;
    }
    editorRef.current?.focus();
    document.execCommand(name, false, value);
    handleContent();
  };

  const insertHtml = (html: string) => {
    if (savedRangeRef.current && editorRef.current?.contains(savedRangeRef.current.startContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(savedRangeRef.current);
    }
    editorRef.current?.focus();
    document.execCommand('insertHTML', false, html);
    savedRangeRef.current = null;
    handleContent();
  };
  const prepareInsert = (kind: 'code' | 'table' | 'chart') => {
    const selection = window.getSelection();
    savedRangeRef.current = selection?.rangeCount && editorRef.current?.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
    if (kind === 'code') setEditingCodeId(null);
    setModal({ kind });
  };
  const applyParagraphLanguages = (editor: HTMLElement, mode: 'auto' | 'it' | 'en') => {
    editor.querySelectorAll<HTMLElement>('p,h1,h2,h3,h4,li,blockquote').forEach((block) => {
      if (block.closest('[data-petal-code]') || block.closest('pre')) return;
      block.lang = mode === 'auto' ? inferParagraphLanguage(block.textContent || '') : mode;
    });
  };
  const prepareExistingCodeBlocks = (editor: HTMLElement) => {
    editor.querySelectorAll<HTMLElement>('pre.code-snippet').forEach((pre) => {
      if (pre.closest('[data-petal-code]')) return;
      const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
      const holder = document.createElement('div');
      holder.innerHTML = codeBlockHtml(code);
      pre.replaceWith(holder.firstElementChild!);
    });
  };
  const insertCode = () => {
    if (editingCodeId && editorRef.current) {
      const block = Array.from(editorRef.current.querySelectorAll<HTMLElement>('[data-petal-code]')).find((item) => item.dataset.codeId === editingCodeId);
      const code = block?.querySelector('code');
      if (block && code) {
        code.textContent = codeDraft;
        syncCodeLineControls(editorRef.current);
        handleContent();
      }
      setEditingCodeId(null);
    } else {
      if (codeDraft === '') { setModal(null); return; }
      insertHtml(`${codeBlockHtml(codeDraft)}<p><br></p>`);
    }
    setCodeDraft('');
    setModal(null);
  };
  const insertTable = () => {
    const rows = Math.max(1, Math.min(12, tableRows));
    const cols = Math.max(1, Math.min(8, tableCols));
    const html = `<table data-petal-object="table"><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, (_, c) => r === 0 ? `<th contenteditable="true">Heading ${c + 1}</th>` : `<td contenteditable="true">Write here</td>`).join('')}</tr>`).join('')}</tbody></table><p><br></p>`;
    insertHtml(html); setModal(null);
  };
  const insertChart = () => {
    const count = Math.max(2, Math.min(10, chartCount));
    const bars = Array.from({ length: count }, (_, i) => `<div class="chart-bar" style="height:${35 + ((i * 19 + 27) % 58)}%"></div>`).join('');
    const labels = Array.from({ length: count }, (_, i) => `<span contenteditable="true">Item ${i + 1}</span>`).join('');
    const width = Math.max(240, Math.min(850, chartWidth));
    const height = Math.max(120, Math.min(600, chartHeight));
    insertHtml(`<div class="chart-block" data-petal-object="chart" data-chart-type="${chartType}" style="width:min(100%,${width}px);height:${height}px"><div class="chart-title" contenteditable="true">${chartType === 'line' ? 'Line' : chartType === 'donut' ? 'Donut' : 'Bar'} chart</div><div class="chart-bars" style="height:calc(100% - 48px)">${bars}</div><div class="chart-labels">${labels}</div></div><p><br></p>`);
    setModal(null);
  };
  const saveProfile = (patch: Partial<Profile>) => setProfile((current) => ({ ...current, ...patch }));
  const addAvatar = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => saveProfile({ avatar: String(reader.result), avatarPreset: '' });
    reader.onerror = () => setToast('That picture could not be added.');
    reader.readAsDataURL(file);
  };
  const acceptSuggestion = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount || !suggestion) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer)) return;
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return;
    const text = node.textContent || '';
    const offset = range.startOffset;
    const match = text.slice(0, offset).match(/[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u);
    if (!match) return;
    const next = text.charAt(offset);
    const needsSpace = !next || !/[\s.,;:!?)\]}»”"']/.test(next);
    const target = document.createRange();
    target.setStart(node, offset - match[0].length);
    target.setEnd(node, offset);
    selection.removeAllRanges();
    selection.addRange(target);
    document.execCommand('insertText', false, suggestion + (needsSpace ? ' ' : ''));
    setSuggestion('');
    handleContent();
  };
  const syncCodeLineControls = (editor: HTMLElement) => {
    editor.querySelectorAll<HTMLElement>('[data-petal-code]').forEach((block) => {
      const code = block.querySelector('code');
      const controls = block.querySelector<HTMLElement>('.code-line-controls');
      if (!code || !controls) return;
      const count = code.textContent!.split('\n').length;
      let notes: string[] = [];
      try { notes = JSON.parse(block.dataset.lineNotes || '[]'); } catch { notes = []; }
      if (notes.length !== count) {
        notes = Array.from({ length: count }, (_, index) => notes[index] || '');
        block.dataset.lineNotes = JSON.stringify(notes);
      }
      if (controls.children.length !== count) controls.innerHTML = codeControlsHtml(count, notes);
      else Array.from(controls.children).forEach((button, index) => {
        button.classList.toggle('has-note', Boolean(notes[index]));
        button.setAttribute('aria-label', `${notes[index] ? 'Edit' : 'Add'} note for code line ${index + 1}`);
        button.setAttribute('title', notes[index] ? 'Edit line note' : 'Add line note');
      });
    });
  };
  const saveCodeLineNote = () => {
    if (!editingCodeNote || !editorRef.current) return;
    const block = Array.from(editorRef.current.querySelectorAll<HTMLElement>('[data-petal-code]')).find((item) => item.dataset.codeId === editingCodeNote.id);
    if (!block) { setEditingCodeNote(null); return; }
    let notes: string[] = [];
    try { notes = JSON.parse(block.dataset.lineNotes || '[]'); } catch { notes = []; }
    const count = block.querySelector('code')?.textContent?.split('\n').length || 1;
    notes = Array.from({ length: count }, (_, index) => index === editingCodeNote.line ? editingCodeNote.value : (notes[index] || ''));
    block.dataset.lineNotes = JSON.stringify(notes);
    syncCodeLineControls(editorRef.current);
    handleContent();
    setEditingCodeNote(null);
  };
  const copyCode = async (blockId: string) => {
    const block = Array.from(editorRef.current?.querySelectorAll<HTMLElement>('[data-petal-code]') || []).find((item) => item.dataset.codeId === blockId);
    const value = block?.querySelector('code')?.textContent ?? '';
    try { await navigator.clipboard.writeText(value); setToast('Code copied.'); }
    catch { setToast('Clipboard access is unavailable in this browser.'); }
  };
  const insertArrow = (arrow: string) => {
    const editor = editorRef.current;
    if (savedRangeRef.current && editor?.contains(savedRangeRef.current.startContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges(); selection?.addRange(savedRangeRef.current); savedRangeRef.current = null;
    }
    editor?.focus();
    document.execCommand('insertText', false, arrow);
    handleContent();
  };
  const removeSelectedObject = () => {
    if (!selectedObject || !editorRef.current?.contains(selectedObject)) return;
    const following = selectedObject.nextSibling;
    selectedObject.remove();
    if (following instanceof HTMLParagraphElement && !following.textContent?.trim()) following.remove();
    setSelectedObject(null); handleContent();
  };
  const updateSuggestion = () => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    if (!selection || !selection.isCollapsed || !node || !editorRef.current?.contains(node) || node.nodeType !== Node.TEXT_NODE) { setSuggestion(''); return; }
    const text = node.textContent || '';
    const offset = selection.anchorOffset || 0;
    if (/[\p{L}\p{M}'’-]/u.test(text.charAt(offset))) { setSuggestion(''); return; }
    const typed = text.slice(0, offset).match(/[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u)?.[0];
    if (!typed || typed.length < 2) { setSuggestion(''); return; }
    const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const key = plain(typed);
    // parole già usate nelle note (le maiuscole e gli accenti contano)
    const words = new Map<string, { total: number; forms: Map<string, number> }>();
    notes.filter((note) => !note.trashedAt).forEach((note) => plainText(note.content).match(/[\p{L}\p{M}][\p{L}\p{M}'’-]{2,}/gu)?.forEach((word) => {
      const form = word.toLowerCase();
      const entry = words.get(plain(word)) || { total: 0, forms: new Map<string, number>() };
      entry.total += 1;
      entry.forms.set(form, (entry.forms.get(form) || 0) + 1);
      words.set(plain(word), entry);
    }));
    const lowered = typed.toLowerCase();
    const candidates = [...words].filter(([k, entry]) => entry.total > 1 && k.startsWith(key)).map(([, entry]) => {
      const form = [...entry.forms].sort((x, y) => y[1] - x[1] || (/[^\u0000-\u007f]/.test(y[0]) ? 1 : 0) - (/[^\u0000-\u007f]/.test(x[0]) ? 1 : 0) || y[0].length - x[0].length)[0][0];
      return { form, total: entry.total };
    }).filter(({ form }) => form !== lowered).sort((x, y) => y.total - x.total || x.form.length - y.form.length);
    const best = candidates[0]?.form;
    if (!best) { setSuggestion(''); setSuggestionPos(null); return; }
    const allCaps = typed.length > 1 && typed === typed.toUpperCase() && typed !== typed.toLowerCase();
    const capital = typed[0] !== typed[0].toLowerCase();
    const shown = allCaps ? best.toUpperCase() : capital ? best.charAt(0).toUpperCase() + best.slice(1) : best;
    const wordRange = document.createRange();
    wordRange.setStart(node, offset - typed.length);
    wordRange.setEnd(node, offset);
    const rect = wordRange.getBoundingClientRect();
    setSuggestionPos({ left: rect.left, top: rect.top, bottom: rect.bottom });
    setSuggestion(shown);
  };

  const insertTab = () => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, '\t');
    handleContent();
  };

  const removeTabBeforeCaret = () => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !selection.isCollapsed) return;
    selection.modify('extend', 'backward', 'character');
    if (selection.toString() === '\t') { document.execCommand('delete'); handleContent(); } else { selection.collapseToEnd(); }
  };

  useEffect(() => {
    const hide = () => { setSuggestion(''); setSelBar(null); setGlossTip(null); };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, []);

  // ---------- elenchi puntati e to-do ----------
  const listItemEmpty = (li: HTMLElement) => {
    if (li.querySelector('ul,ol')) return false;
    const clone = li.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input').forEach((el) => el.remove());
    return !clone.querySelector('img,table,[data-bp],[data-petal-object]') && (clone.textContent || '').replace(/[\s\u200b\u00a0]+/g, '') === '';
  };

  const itemOf = (node: Node | null | undefined): HTMLElement | null => {
    const el = node ? (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement) : null;
    const li = el?.closest('li') as HTMLElement | null;
    return li && editorRef.current?.contains(li) && li.parentElement ? li : null;
  };

  const currentListItem = () => itemOf(window.getSelection()?.anchorNode);

  const isTaskItem = (li: HTMLElement) => li.parentElement?.getAttribute('data-type') === 'taskList';

  const makeTaskItem = () => {
    const li = document.createElement('li');
    const box = document.createElement('input');
    box.type = 'checkbox';
    const anchor = document.createTextNode('\u200b');
    li.append(box, anchor);
    return { li, anchor };
  };

  const placeCaret = (node: Node, offset: number) => {
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const placeCaretAtEnd = (el: Node) => {
    const last = el.lastChild;
    if (last && last.nodeType === Node.TEXT_NODE) placeCaret(last, (last.textContent || '').length);
    else placeCaret(el, el.childNodes.length);
  };

  // trasforma una voce di elenco in un paragrafo normale, spezzando l'elenco se serve
  const listItemToParagraph = (li: HTMLElement): HTMLElement | null => {
    const list = li.parentElement;
    if (!list) return null;
    const paragraph = document.createElement('p');
    const nested: Element[] = [];
    Array.from(li.childNodes).forEach((child) => {
      const tag = child.nodeType === Node.ELEMENT_NODE ? (child as Element).tagName : '';
      if (tag === 'UL' || tag === 'OL') nested.push(child as Element);
      else if (tag !== 'INPUT') paragraph.appendChild(child);
    });
    const first = paragraph.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) first.textContent = (first.textContent || '').replace(/^[\u200b\s]+/, '');
    if (!(paragraph.textContent || '').replace(/[\u200b\s]/g, '') && !paragraph.querySelector('img,table,[data-bp],[data-petal-object]')) paragraph.innerHTML = '<br>';
    const following: ChildNode[] = [];
    for (let n = li.nextSibling; n; n = n.nextSibling) following.push(n);
    let tail: HTMLElement | null = null;
    if (following.some((n) => n.nodeType === Node.ELEMENT_NODE)) {
      tail = list.cloneNode(false) as HTMLElement;
      following.forEach((n) => tail!.appendChild(n));
    }
    let anchor: Node = list;
    const place = (n: Node) => { anchor.parentNode!.insertBefore(n, anchor.nextSibling); anchor = n; };
    place(paragraph);
    nested.forEach(place);
    if (tail) place(tail);
    li.remove();
    if (!list.querySelector(':scope > li')) list.remove();
    return paragraph;
  };

  const resetListItem = (li: HTMLElement) => {
    if (li.parentElement?.closest('li')) { document.execCommand('outdent'); handleContent(); return; }
    const paragraph = listItemToParagraph(li);
    if (!paragraph) return;
    const first = paragraph.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) placeCaret(first, 0); else placeCaret(paragraph, 0);
    handleContent();
  };

  const caretAtItemStart = (li: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !selection.isCollapsed || !selection.anchorNode) return false;
    const range = document.createRange();
    range.setStart(li, 0);
    range.setEnd(selection.anchorNode, selection.anchorOffset);
    const fragment = range.cloneContents();
    fragment.querySelectorAll('input').forEach((el) => el.remove());
    return !fragment.querySelector('img,table,[data-bp],[data-petal-object]') && (fragment.textContent || '').replace(/[\s\u200b\u00a0]+/g, '') === '';
  };

  const enterInTaskItem = (li: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();
    if (listItemEmpty(li)) { resetListItem(li); return; }
    const tail = document.createRange();
    tail.setStart(range.endContainer, range.endOffset);
    tail.setEnd(li, li.childNodes.length);
    const rest = tail.extractContents();
    const { li: next, anchor } = makeTaskItem();
    Array.from(rest.childNodes).forEach((n) => next.appendChild(n));
    li.after(next);
    placeCaret(anchor, 1);
    handleContent();
    next.scrollIntoView({ block: 'nearest' });
  };

  type ListKind = 'task' | 'ul' | 'ol';

  const makeListItem = (kind: ListKind) => {
    if (kind === 'task') return makeTaskItem();
    const li = document.createElement('li');
    return { li, anchor: null as Text | null };
  };

  const newListElement = (kind: ListKind) => {
    const list = document.createElement(kind === 'ol' ? 'ol' : 'ul');
    if (kind === 'task') list.setAttribute('data-type', 'taskList');
    return list;
  };

  const toggleList = (kind: ListKind) => {
    const editor = editorRef.current;
    if (!editor || !activeNote || activeNote.trashedAt) return;
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    let range: Range | null = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (!range || !editor.contains(range.startContainer)) range = savedRangeRef.current && editor.contains(savedRangeRef.current.startContainer) ? savedRangeRef.current : null;
    if (!range) { range = document.createRange(); range.selectNodeContents(editor); range.collapse(false); }
    const activeRange = range;
    const li = itemOf(activeRange.startContainer);
    const sameKind = (item: HTMLElement) => {
      const parent = item.parentElement;
      if (!parent) return false;
      if (kind === 'task') return isTaskItem(item);
      return !isTaskItem(item) && parent.tagName === (kind === 'ol' ? 'OL' : 'UL');
    };

    // 1) già in un elenco di questo tipo: lo tolgo (torna testo normale)
    if (li && sameKind(li)) {
      const items = Array.from(li.parentElement!.children).filter((c) => c.tagName === 'LI' && activeRange.intersectsNode(c)) as HTMLElement[];
      let last: HTMLElement | null = null;
      items.forEach((item) => { last = listItemToParagraph(item) || last; });
      if (last) placeCaretAtEnd(last);
      handleContent();
      return;
    }
    // 2) in un elenco di un altro tipo: lo converto
    if (li) {
      const list = li.parentElement as HTMLElement;
      const target = newListElement(kind);
      Array.from(list.children).forEach((item) => {
        if (item.tagName !== 'LI') return;
        const box = item.querySelector(':scope > input[type="checkbox"]');
        if (kind === 'task' && !box) {
          const input = document.createElement('input');
          input.type = 'checkbox';
          item.insertBefore(input, item.firstChild);
          item.insertBefore(document.createTextNode(' '), input.nextSibling);
        }
        if (kind !== 'task' && box) {
          const next = box.nextSibling;
          if (next && next.nodeType === Node.TEXT_NODE) next.textContent = (next.textContent || '').replace(/^[\u200b\s]+/, '');
          box.remove();
        }
        target.appendChild(item);
      });
      list.replaceWith(target);
      placeCaretAtEnd(li);
      handleContent();
      return;
    }
    // 3) paragrafi: diventano un elenco
    const isLeaf = (el: Element | null): el is HTMLElement => !!el && /^(P|DIV|H1|H2|H3|H4|H5|H6|BLOCKQUOTE)$/.test(el.tagName) && !el.classList.contains('code-block-wrap') && !el.hasAttribute('data-petal-object') && !el.querySelector(':scope > p,:scope > div,:scope > ul,:scope > ol,:scope > table');
    const blockOf = (node: Node): HTMLElement | null => {
      let cur: Element | null = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
      while (cur && cur !== editor) { if (isLeaf(cur)) return cur; cur = cur.parentElement; }
      return null;
    };
    const startBlock = blockOf(activeRange.startContainer);
    const endBlock = blockOf(activeRange.endContainer);
    if (!startBlock) {
      // nessun paragrafo (per esempio dentro una cella o testo libero): inserisco la lista nel punto del cursore
      const list = newListElement(kind);
      const { li: only, anchor } = makeListItem(kind);
      if (!anchor) only.innerHTML = '<br>';
      list.appendChild(only);
      const insertion = activeRange.cloneRange();
      insertion.collapse(false);
      insertion.insertNode(list);
      if (anchor) placeCaret(anchor, 1); else placeCaret(only, 0);
      handleContent();
      return;
    }
    let blocks: HTMLElement[] = [startBlock];
    if (endBlock && endBlock !== startBlock && startBlock.parentElement === endBlock.parentElement) {
      blocks = [];
      for (let n: Element | null = startBlock; n; n = n.nextElementSibling) {
        if (!isLeaf(n)) break;
        blocks.push(n);
        if (n === endBlock) break;
      }
    }
    const list = newListElement(kind);
    let firstItem: HTMLElement | null = null;
    blocks.forEach((block) => {
      const { li: item } = makeListItem(kind);
      const onlyBreak = block.childNodes.length === 1 && block.firstChild?.nodeName === 'BR';
      if (!onlyBreak) Array.from(block.childNodes).forEach((n) => item.appendChild(n));
      else if (kind !== 'task') item.innerHTML = '<br>';
      list.appendChild(item);
      firstItem = firstItem || item;
    });
    blocks[0].before(list);
    blocks.forEach((block) => block.remove());
    if (firstItem) placeCaretAtEnd(firstItem);
    handleContent();
  };

  // ---------- chiusura automatica di parentesi e virgolette (come in VS Code) ----------
  const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
  const WORDCHAR = /[\p{L}\p{N}_]/u;

  const peekChar = (direction: 'backward' | 'forward') => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return '';
    const saved = selection.getRangeAt(0).cloneRange();
    selection.modify('extend', direction, 'character');
    const text = selection.toString();
    selection.removeAllRanges();
    selection.addRange(saved);
    return text.length === 1 ? text : '';
  };

  const autoPair = (key: string): boolean => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || !selection.rangeCount) return false;
    const node = selection.anchorNode;
    if (!node || !editor.contains(node)) return false;
    const holder = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
    if (holder?.closest('[contenteditable="false"]')) return false;
    const closer = PAIRS[key];
    if (closer) {
      if (!selection.isCollapsed) {
        const text = selection.toString();
        if (!text || text.length > 1500 || text.includes('\n')) return false;
        document.execCommand('insertText', false, key + text + closer);
        selection.modify('move', 'backward', 'character');
        for (let i = 0; i < text.length; i += 1) selection.modify('extend', 'backward', 'character');
        handleContent();
        return true;
      }
      const before = peekChar('backward');
      const after = peekChar('forward');
      const isQuote = key === '"' || key === "'";
      if (isQuote && after === key) { selection.modify('move', 'forward', 'character'); return true; }
      if (isQuote && before && WORDCHAR.test(before)) return false;
      if (after && WORDCHAR.test(after)) return false;
      document.execCommand('insertText', false, key + closer);
      selection.modify('move', 'backward', 'character');
      handleContent();
      return true;
    }
    if ((key === ')' || key === ']' || key === '}') && selection.isCollapsed && peekChar('forward') === key) {
      selection.modify('move', 'forward', 'character');
      return true;
    }
    return false;
  };

  const pairBackspace = (): boolean => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !selection.isCollapsed) return false;
    const before = peekChar('backward');
    const after = peekChar('forward');
    if (before && PAIRS[before] && PAIRS[before] === after) {
      document.execCommand('delete');
      document.execCommand('forwardDelete');
      handleContent();
      return true;
    }
    return false;
  };

  const onCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const { selectionStart: start, selectionEnd: end, value } = ta;
    const apply = (text: string, from: number, to: number, caretStart: number, caretEnd = caretStart) => {
      ta.setRangeText(text, from, to, 'preserve');
      ta.setSelectionRange(caretStart, caretEnd);
      setCodeDraft(ta.value);
    };
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const first = value.lastIndexOf('\n', start - 1) + 1;
      const lastEnd = (() => { const stop = end > start && value[end - 1] === '\n' ? end - 1 : end; const nl = value.indexOf('\n', stop); return nl < 0 ? value.length : nl; })();
      const block = value.slice(first, lastEnd);
      if (e.key === 'ArrowUp') {
        if (first === 0) return;
        const prevStart = value.lastIndexOf('\n', first - 2) + 1;
        const prevLine = value.slice(prevStart, first - 1);
        ta.setRangeText(`${block}\n${prevLine}`, prevStart, lastEnd, 'preserve');
        const shift = prevLine.length + 1;
        ta.setSelectionRange(start - shift, end - shift);
      } else {
        if (lastEnd >= value.length) return;
        const nextEndRaw = value.indexOf('\n', lastEnd + 1);
        const nextEnd = nextEndRaw < 0 ? value.length : nextEndRaw;
        const nextLine = value.slice(lastEnd + 1, nextEnd);
        ta.setRangeText(`${nextLine}\n${block}`, first, nextEnd, 'preserve');
        const shift = nextLine.length + 1;
        ta.setSelectionRange(start + shift, end + shift);
      }
      setCodeDraft(ta.value);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const indent = (value.slice(lineStart, start).match(/^[ \t]*/) || [''])[0];
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const lineText = value.slice(lineStart);
        const remove = lineText.startsWith('\t') ? 1 : (lineText.match(/^ {1,4}/) || [''])[0].length;
        if (remove) apply('', lineStart, lineStart + remove, Math.max(lineStart, start - remove), Math.max(lineStart, end - remove));
      } else apply('\t', start, end, start + 1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const prev = value[start - 1] || '';
      const next = value[end] || '';
      const opens = '{([:'.includes(prev);
      const between = (prev === '{' && next === '}') || (prev === '(' && next === ')') || (prev === '[' && next === ']');
      if (between) { apply(`\n${indent}\t\n${indent}`, start, end, start + 2 + indent.length); return; }
      const extra = opens ? '\t' : '';
      apply(`\n${indent}${extra}`, start, end, start + 1 + indent.length + extra.length);
      return;
    }
    if (e.key === 'Backspace' && start === end && PAIRS[value[start - 1] || ''] && PAIRS[value[start - 1]] === value[start]) {
      e.preventDefault();
      apply('', start - 1, start + 1, start - 1);
      return;
    }
    if (e.key.length !== 1) return;
    const closer = PAIRS[e.key];
    if (closer) {
      if (start !== end) { e.preventDefault(); apply(e.key + value.slice(start, end) + closer, start, end, start + 1, end + 1); return; }
      const before = value[start - 1] || '';
      const after = value[start] || '';
      const isQuote = e.key === '"' || e.key === "'";
      if (isQuote && after === e.key) { e.preventDefault(); ta.setSelectionRange(start + 1, start + 1); return; }
      if (isQuote && before && WORDCHAR.test(before)) return;
      if (after && WORDCHAR.test(after)) return;
      e.preventDefault();
      apply(e.key + closer, start, end, start + 1);
      return;
    }
    if ((e.key === ')' || e.key === ']' || e.key === '}') && start === end && value[start] === e.key) { e.preventDefault(); ta.setSelectionRange(start + 1, start + 1); }
  };

  // ---------- barra di azioni sulla selezione e note a comparsa ----------
  const selectionEditor = (): HTMLElement | null => {
    const node = window.getSelection()?.anchorNode;
    const el = node ? (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement) : null;
    return (el?.closest('.rich-editor') as HTMLElement | null) || null;
  };

  const refreshSelBar = () => {
    const selection = window.getSelection();
    const editor = selectionEditor();
    if (!selection || !selection.rangeCount || selection.isCollapsed || !editor || !editor.isContentEditable) { setSelBar(null); return; }
    const node = selection.anchorNode;
    const holder = node && node.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement;
    if (holder?.closest('.code-block-wrap,[contenteditable="false"]')) { setSelBar(null); return; }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) { setSelBar(null); return; }
    const below = rect.top < 120;
    const top = below ? Math.min(window.innerHeight - 60, Math.max(80, rect.bottom + 8)) : rect.top - 8;
    setSelBar({ left: Math.max(190, Math.min(window.innerWidth - 190, rect.left + rect.width / 2)), top, below });
  };

  const selectAllText = () => {
    const editor = selectionEditor() || editorRef.current;
    if (!editor) return;
    editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    refreshSelBar();
  };

  const cutText = () => { document.execCommand('cut'); handleContent(); setSelBar(null); };
  const copyText = () => { document.execCommand('copy'); setToast('Copied.'); };
  const pasteText = async () => {
    try {
      const text = await navigator.clipboard.readText();
      editorRef.current?.focus();
      document.execCommand('insertText', false, text);
      handleContent();
    } catch {
      setToast('Your browser blocked the Paste button. Press Ctrl+V instead.');
    }
  };

  const openGlossEditor = () => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed || !selectionEditor()) return;
    const range = selection.getRangeAt(0).cloneRange();
    const blockOf = (n: Node) => (n.nodeType === Node.ELEMENT_NODE ? n as Element : n.parentElement)?.closest('p,li,h1,h2,h3,h4,blockquote,td,th,div');
    if (blockOf(range.startContainer) !== blockOf(range.endContainer)) { setToast('Select words inside one paragraph to add a hover note.'); return; }
    const rect = range.getBoundingClientRect();
    setGlossEdit({ left: Math.max(8, Math.min(window.innerWidth - 330, rect.left)), top: Math.max(8, Math.min(window.innerHeight - 250, rect.bottom + 10)), text: '', el: null, range });
    setSelBar(null);
  };

  const editGloss = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    setGlossEdit({ left: Math.max(8, Math.min(window.innerWidth - 330, rect.left)), top: Math.max(8, Math.min(window.innerHeight - 250, rect.bottom + 10)), text: el.dataset.gloss || '', el, range: null });
    setGlossTip(null);
  };

  const unwrapGloss = (el: HTMLElement) => {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
  };

  const saveGloss = () => {
    if (!glossEdit) return;
    const text = glossEdit.text.trim();
    if (glossEdit.el) {
      if (text) glossEdit.el.dataset.gloss = text; else unwrapGloss(glossEdit.el);
    } else if (glossEdit.range && text) {
      const span = document.createElement('span');
      span.className = 'gloss';
      span.dataset.gloss = text;
      span.appendChild(glossEdit.range.extractContents());
      span.querySelectorAll<HTMLElement>('.gloss').forEach(unwrapGloss);
      glossEdit.range.insertNode(span);
      span.after(document.createTextNode('\u200b'));
    }
    setGlossEdit(null);
    handleContent();
  };

  const removeGloss = () => {
    if (glossEdit?.el) unwrapGloss(glossEdit.el);
    setGlossEdit(null);
    setGlossTip(null);
    handleContent();
  };

  useEffect(() => {
    const onChange = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) setSelBar(null);
      syncFormat();
      const editor = selectionEditor();
      if (editor && selection?.rangeCount && Date.now() > restoringUntil.current) {
        const pane = editor.closest('[data-pane]')?.getAttribute('data-pane') === 'b' ? 'b' : 'a';
        const id = pane === 'b' ? paneIds.current.b : paneIds.current.a;
        if (id) rememberView(id, { caret: caretOffsetIn(editor, selection.getRangeAt(0)) });
      }
    };
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, []);

  // Alt + freccia su/giù: sposta la riga (o le righe selezionate) in alto o in basso
  const moveLines = (direction: -1 | 1): boolean => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || !selection.rangeCount || !editor.contains(selection.anchorNode)) return false;
    const range = selection.getRangeAt(0);
    const unitOf = (node: Node): HTMLElement | null => {
      let cur: Element | null = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
      while (cur && cur !== editor) {
        if (cur.closest('td,th') && cur.tagName !== 'TD' && cur.tagName !== 'TH') { cur = cur.parentElement; continue; }
        if (/^(LI|P|DIV|H1|H2|H3|H4|H5|H6|BLOCKQUOTE)$/.test(cur.tagName) && !cur.classList.contains('code-block-wrap')) {
          const parent: Element | null = cur.parentElement;
          if (cur.tagName !== 'LI' && parent?.tagName === 'LI') { cur = parent; continue; }
          return cur as HTMLElement;
        }
        cur = cur.parentElement;
      }
      return null;
    };
    const first = unitOf(range.startContainer);
    const last = unitOf(range.endContainer);
    if (!first || !last || first.parentElement !== last.parentElement || first.closest('table')) return false;
    // le righe selezionate sono quelle comprese tra la prima e l'ultima
    const group: HTMLElement[] = [];
    for (let n: Element | null = first; n; n = n.nextElementSibling) { group.push(n as HTMLElement); if (n === last) break; }
    if (group[group.length - 1] !== last) return false;
    const parent = first.parentElement as HTMLElement;
    if (direction === -1) {
      const neighbour = first.previousElementSibling;
      if (!neighbour || (neighbour as HTMLElement).dataset.petalObject !== undefined && false) return true;
      parent.insertBefore(neighbour, last.nextSibling);
    } else {
      const neighbour = last.nextElementSibling;
      if (!neighbour) return true;
      parent.insertBefore(neighbour, first);
    }
    handleContent();
    first.scrollIntoView({ block: 'nearest' });
    return true;
  };

  // ---------- tipo di carattere e grandezza: valgono per le parole selezionate ----------
  const FONT_OPTIONS = ['DM Sans', 'Georgia', 'Fraunces', 'Courier New', 'monospace', 'Caveat', 'Permanent Marker', 'Verdana', 'Trebuchet MS'];
  const SIZE_STEPS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 56, 64, 72];

  const restoreSavedRange = () => {
    if (savedRangeRef.current && editorRef.current?.contains(savedRangeRef.current.startContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(savedRangeRef.current);
      savedRangeRef.current = null;
    }
  };

  const saveRangeNow = () => {
    const selection = window.getSelection();
    savedRangeRef.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  };

  const syncFormat = () => {
    const selection = window.getSelection();
    const editor = selectionEditor();
    if (!selection || !editor || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    let node: Node | null = range.startContainer;
    if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node.childNodes[range.startOffset] || node.childNodes[range.startOffset - 1];
      if (child) node = child;
    }
    const el = node && (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement);
    if (!el) return;
    const cs = getComputedStyle(el);
    const base = parseFloat(getComputedStyle(editor).fontSize) || 16;
    const size = Math.round((parseFloat(cs.fontSize) / base) * 14);
    const font = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    setFormat((current) => current.font === font && current.size === size ? current : { font, size });
  };

  const applyFont = (family: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    restoreSavedRange();
    editor.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand('fontName', false, family);
    document.execCommand('styleWithCSS', false, 'false');
    handleContent();
    syncFormat();
  };

  // le <font size="7"> create dal browser diventano <span> con la grandezza scelta
  const normalizeFontTags = (nominal: number) => {
    const editor = editorRef.current;
    if (!editor) return [] as HTMLElement[];
    const made: HTMLElement[] = [];
    editor.querySelectorAll('font[size="7"]').forEach((font) => {
      const span = document.createElement('span');
      span.style.fontSize = `calc(${nominal}px * var(--fs))`;
      while (font.firstChild) span.appendChild(font.firstChild);
      span.querySelectorAll<HTMLElement>('[style*="font-size"]').forEach((inner) => inner.style.removeProperty('font-size'));
      font.replaceWith(span);
      made.push(span);
    });
    return made;
  };

  const applySize = (nominal: number) => {
    const editor = editorRef.current;
    if (!editor || !Number.isFinite(nominal)) return;
    restoreSavedRange();
    editor.focus();
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    if (selection.isCollapsed) {
      // senza selezione cambia la parola su cui si trova il cursore
      const node = selection.anchorNode;
      if (node && node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        let start = selection.anchorOffset;
        let end = start;
        while (start > 0 && /[\p{L}\p{N}_'’-]/u.test(text[start - 1])) start -= 1;
        while (end < text.length && /[\p{L}\p{N}_'’-]/u.test(text[end])) end += 1;
        if (end > start) { const word = document.createRange(); word.setStart(node, start); word.setEnd(node, end); selection.removeAllRanges(); selection.addRange(word); }
      }
    }
    if (selection.isCollapsed) {
      // nessuna parola sotto il cursore: il testo che scrivi da qui in poi avrà questa grandezza
      const span = document.createElement('span');
      span.style.fontSize = `calc(${nominal}px * var(--fs))`;
      const anchor = document.createTextNode('\u200b');
      span.appendChild(anchor);
      const insertion = selection.getRangeAt(0).cloneRange();
      insertion.collapse(false);
      insertion.insertNode(span);
      const caret = document.createRange();
      caret.setStart(anchor, 1);
      caret.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caret);
      handleContent();
      syncFormat();
      return;
    }
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand('fontSize', false, '7');
    const made = normalizeFontTags(nominal);
    if (made.length) {
      const textNodes = (el: HTMLElement) => { const out: Text[] = []; const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n: Node | null; while ((n = walker.nextNode())) out.push(n as Text); return out; };
      const firstTexts = textNodes(made[0]);
      const lastTexts = textNodes(made[made.length - 1]);
      const range = document.createRange();
      if (firstTexts.length && lastTexts.length) {
        range.setStart(firstTexts[0], 0);
        range.setEnd(lastTexts[lastTexts.length - 1], lastTexts[lastTexts.length - 1].length);
      } else {
        range.selectNodeContents(made[0]);
      }
      selection.removeAllRanges();
      selection.addRange(range);
    }
    handleContent();
    syncFormat();
  };

  const stepSize = (direction: -1 | 1) => {
    const current = format.size;
    const next = direction > 0 ? SIZE_STEPS.find((n) => n > current) : [...SIZE_STEPS].reverse().find((n) => n < current);
    if (next) applySize(next);
  };

  // ---------- immagini: selezione, dimensioni, allineamento, spostamento, eliminazione ----------
  const refreshImgRect = () => {
    if (!selImg) return;
    if (!selImg.isConnected) { setSelImg(null); setImgRect(null); return; }
    const r = selImg.getBoundingClientRect();
    setImgRect((current) => current && Math.abs(current.left - r.left) < 0.5 && Math.abs(current.top - r.top) < 0.5 && Math.abs(current.width - r.width) < 0.5 && Math.abs(current.height - r.height) < 0.5 ? current : { left: r.left, top: r.top, width: r.width, height: r.height });
  };

  useEffect(() => {
    if (!selImg) { setImgRect(null); return undefined; }
    let frame = 0;
    const tick = () => { refreshImgRect(); frame = window.requestAnimationFrame(tick); };
    tick();
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selImg]);

  useEffect(() => { setSelImg(null); }, [activeId, splitId]);

  const imgBaseWidth = (img: HTMLImageElement) => {
    const holder = img.parentElement;
    const box = holder ? holder.getBoundingClientRect().width : 0;
    return box > 40 ? box : (img.closest('.rich-editor')?.getBoundingClientRect().width || 600);
  };

  const setImgWidthPercent = (percent: number) => {
    if (!selImg) return;
    const value = Math.max(5, Math.min(100, percent));
    selImg.style.width = `${Math.round(value * 10) / 10}%`;
    selImg.style.height = 'auto';
    handleContent();
    refreshImgRect();
  };

  const setImgAlign = (align: 'left' | 'center' | 'right') => {
    if (!selImg) return;
    selImg.dataset.align = align;
    selImg.style.display = 'block';
    selImg.style.margin = align === 'center' ? '10px auto' : align === 'right' ? '10px 0 10px auto' : '10px auto 10px 0';
    handleContent();
    refreshImgRect();
  };

  const deleteSelectedImage = () => {
    if (!selImg) return;
    const holder = selImg.parentElement;
    selImg.remove();
    if (holder && holder !== editorRef.current && !(holder.textContent || '').replace(/\u200b/g, '').trim() && !holder.querySelector('img,table,[data-bp]')) holder.innerHTML = '<br>';
    setSelImg(null);
    setImgRect(null);
    handleContent();
    setToast('Image removed.');
  };

  const startImgResize = (event: React.PointerEvent, handle: string) => {
    if (!selImg) return;
    event.preventDefault();
    event.stopPropagation();
    const img = selImg;
    const base = imgBaseWidth(img);
    const startX = event.clientX;
    const startW = img.getBoundingClientRect().width;
    const direction = handle.includes('e') ? 1 : -1;
    const move = (ev: PointerEvent) => {
      const width = Math.max(40, Math.min(base, startW + direction * (ev.clientX - startX)));
      img.style.width = `${Math.round((width / base) * 1000) / 10}%`;
      img.style.height = 'auto';
      refreshImgRect();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); handleContent(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startImgMove = (event: React.PointerEvent) => {
    if (!selImg) return;
    event.preventDefault();
    event.stopPropagation();
    const img = selImg;
    const editor = img.closest('.rich-editor') as HTMLElement | null;
    const scroller = img.closest('.editor-scroll') as HTMLElement | null;
    if (!editor) return;
    let target: Range | null = null;
    let pointer = { x: event.clientX, y: event.clientY };
    let frame = 0;
    img.style.opacity = '0.35';
    const locate = () => {
      const found = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(pointer.x, pointer.y) || null;
      const node = found?.startContainer;
      const holder = node ? (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement) : null;
      if (found && node && editor.contains(node) && !img.contains(node) && !holder?.closest('[contenteditable="false"],.code-block-wrap,table')) {
        target = found;
        const probe = found.cloneRange();
        probe.collapse(true);
        let rect = probe.getClientRects()[0] || probe.getBoundingClientRect();
        if (!rect || (!rect.height && !rect.width)) rect = (holder || editor).getBoundingClientRect();
        setDropLine({ left: rect.left, top: rect.top, height: Math.max(18, rect.height || 18) });
      } else {
        target = null;
        setDropLine(null);
      }
    };
    // trascinando vicino al bordo alto o basso la nota scorre da sola
    const autoscroll = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        if (pointer.y > box.bottom - 70) scroller.scrollTop += Math.min(22, 6 + (pointer.y - (box.bottom - 70)) / 3);
        else if (pointer.y < box.top + 70) scroller.scrollTop -= Math.min(22, 6 + ((box.top + 70) - pointer.y) / 3);
        locate();
      }
      frame = window.requestAnimationFrame(autoscroll);
    };
    frame = window.requestAnimationFrame(autoscroll);
    const move = (ev: PointerEvent) => { pointer = { x: ev.clientX, y: ev.clientY }; locate(); };
    const up = () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      img.style.opacity = '';
      setDropLine(null);
      if (!target) return;
      const oldHolder = img.parentElement;
      target.insertNode(img);
      if (oldHolder && oldHolder !== editor && oldHolder.isConnected && !(oldHolder.textContent || '').replace(/\u200b/g, '').trim() && !oldHolder.querySelector('img,table,[data-bp]')) {
        if (['P', 'DIV'].includes(oldHolder.tagName)) oldHolder.remove(); else oldHolder.innerHTML = '<br>';
      }
      handleContent();
      refreshImgRect();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const changeBlock = (tag: string) => {
    command('formatBlock', tag);
  };

  const undo = () => {
    const history = historyRef.current;
    if (!editorRef.current || !history.undo.length) return;
    history.redo.push(editorRef.current.innerHTML);
    const html = history.undo.pop() || '';
    editorRef.current.innerHTML = html;
    history.last = html;
    refreshBps();
    if (activeNote) updateNote(activeNote.id, { content: html });
  };
  const redo = () => {
    const history = historyRef.current;
    if (!editorRef.current || !history.redo.length) return;
    history.undo.push(editorRef.current.innerHTML);
    const html = history.redo.pop() || '';
    editorRef.current.innerHTML = html;
    history.last = html;
    refreshBps();
    if (activeNote) updateNote(activeNote.id, { content: html });
  };

  const addTag = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'Enter' || event.key === ',') && activeNote && tagDraft.trim()) {
      event.preventDefault();
      const newTag = tagDraft.trim().replace(/,$/, '');
      if (!activeNote.tags.includes(newTag)) updateNote(activeNote.id, { tags: [...activeNote.tags, newTag] });
      setTagDraft('');
    }
  };

  const duplicateNote = (note: Note) => {
    const copy: Note = { ...note, id: makeId(), title: `${note.title || 'Untitled'} (copy)`, createdAt: Date.now(), updatedAt: Date.now(), pinned: false };
    if (note.pdfId) {
      const newPdf = makeId();
      copy.pdfId = newPdf;
      void (async () => {
        const file = await getPdfFile(note.pdfId as string);
        if (file) { await putPdfFile({ id: newPdf, name: file.name, data: file.data.slice(0) }); await putAnnotations(newPdf, await getAnnotations(note.pdfId as string)); }
      })();
    }
    setNotes((current) => [copy, ...current]);
    openNote(copy.id);
    setToast('A copy is ready to make your own.');
  };

  const deleteNote = (id: string) => {
    setNotes((current) => current.map((note) => note.id === id ? { ...note, trashedAt: Date.now() } : note));
    closeTab(id);
    setModal(null);
    setToast('Moved to Trash. You can bring it back from there.');
  };

  const restoreNote = (id: string) => {
    setNotes((current) => current.map((note) => note.id === id ? { ...note, trashedAt: undefined } : note));
    setToast('Note restored.');
  };

  const purgeNote = (id: string) => {
    const pdf = notes.find((note) => note.id === id)?.pdfId;
    if (pdf) void deletePdf(pdf);
    setNotes((current) => current.filter((note) => note.id !== id));
    closeTab(id);
    setModal(null);
    setToast('Note deleted forever.');
  };

  const emptyTrash = () => {
    notes.filter((note) => note.trashedAt && note.pdfId).forEach((note) => { void deletePdf(note.pdfId as string); });
    const gone = new Set(notes.filter((note) => note.trashedAt).map((note) => note.id));
    setNotes((current) => current.filter((note) => !note.trashedAt));
    setTabs((current) => current.filter((id) => !gone.has(id)));
    if (gone.has(activeId)) setActiveId('');
    setModal(null);
    setToast('Trash emptied.');
  };

  const openFolderModal = (parentId = '', editId?: string) => {
    const editing = editId ? folders.find((f) => f.id === editId) : undefined;
    setFolderName(editing?.name || '');
    setFolderColor(editing?.color || FOLDER_COLORS[folders.length % FOLDER_COLORS.length]);
    setFolderParent(editing ? (parentOf(editing) || '') : parentId);
    setFolderDeleting(false);
    setModal({ kind: 'folder', editId });
  };

  const addFolder = (event: FormEvent) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name) return;
    const editId = modal?.kind === 'folder' ? modal.editId : undefined;
    if (editId) {
      setFolders((current) => current.map((f) => f.id === editId ? { ...f, name, color: folderColor, parentId: folderParent || undefined } : f));
      setModal(null);
      setToast(`“${name}” updated.`);
      return;
    }
    const folder: FolderItem = { id: makeId(), name, color: folderColor, parentId: folderParent || undefined };
    setFolders((current) => [...current, folder]);
    if (folderParent) setCollapsed((current) => ({ ...current, [folderParent]: false }));
    setFolderName('');
    setModal(null);
    setFolderFilter(folder.id);
    setView('all');
    setToast(folderParent ? `“${name}” subfolder created.` : `“${name}” notebook created.`);
  };

  const deleteFolder = (id: string) => {
    const folder = folders.find((f) => f.id === id);
    if (!folder || folders.length < 2) return;
    const parent = parentOf(folder);
    const fallback = parent || folders.find((f) => f.id !== id && !descendantIds(id).has(f.id))?.id || '';
    if (!fallback) return;
    setNotes((current) => current.map((note) => note.folderId === id ? { ...note, folderId: fallback } : note));
    setFolders((current) => current.filter((f) => f.id !== id).map((f) => f.parentId === id ? { ...f, parentId: parent } : f));
    if (folderFilter === id) setFolderFilter(fallback);
    setModal(null);
    setToast(`“${folder.name}” removed. Its notes moved to “${folders.find((f) => f.id === fallback)?.name || 'another notebook'}”.`);
  };

  const addImage = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => insertHtml(`<p><img src="${String(reader.result)}" alt="${file.name.replace(/[<>"']/g, '')}" /></p>`);
    reader.onerror = () => setToast('That picture could not be added. Try another file.');
    reader.readAsDataURL(file);
  };

  const exportBackup = async () => {
    const pdfs: { id: string; name: string; data: string; annotations: unknown[] }[] = [];
    for (const note of notes) {
      if (!note.pdfId) continue;
      try {
        const file = await getPdfFile(note.pdfId);
        if (file) pdfs.push({ id: file.id, name: file.name, data: bufferToBase64(file.data), annotations: await getAnnotations(file.id) });
      } catch { /* PDF non leggibile: resta fuori dal backup */ }
    }
    const blob = new Blob([JSON.stringify({ version: 3, exportedAt: new Date().toISOString(), notes, folders, tabs, active: activeId, prefs: { font: fontPref, theme, spellLanguage, fontSize }, profile, palette, pdfs }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'petal-notes-backup.json';
    anchor.click();
    URL.revokeObjectURL(url);
    setToast(pdfs.length ? 'Your notebook backup is downloaded, with your PDFs.' : 'Your notebook backup is downloaded.');
  };

  const exportNote = async () => {
    if (!activeNote) return;
    setToast('Preparing your PDF…');
    try {
      const { noteToPdf, pdfFileName } = await import('./pdfExport');
      const html = editorRef.current?.innerHTML ?? activeNote.content;
      const bytes = await noteToPdf({ title: activeNote.title, html, tags: activeNote.tags, updatedAt: activeNote.updatedAt }, { fontFamily: fontPref });
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = pdfFileName(activeNote.title);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setToast('Note saved as a PDF.');
    } catch (error) {
      console.error(error);
      setToast('The PDF could not be created.');
    }
  };

  const importBackup = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!Array.isArray(data.notes) || !Array.isArray(data.folders)) throw new Error('This file does not look like a Petal Notes backup.');
        if (Array.isArray(data.pdfs)) {
          for (const item of data.pdfs) {
            if (item && item.id && typeof item.data === 'string') {
              await putPdfFile({ id: item.id, name: item.name || 'PDF', data: base64ToBuffer(item.data) });
              await putAnnotations(item.id, Array.isArray(item.annotations) ? item.annotations : []);
            }
          }
        }
        setNotes(data.notes);
        setFolders(data.folders);
        setProfile({ name: '', role: '', bio: '', avatar: '', avatarAlt: '', avatarPreset: '', ...(data.profile || {}) });
        setPalette(Array.isArray(data.palette) ? data.palette : defaultPalette);
        setFontPref(data.prefs?.font || 'DM Sans');
        setFontSize(SIZE_SCALE[data.prefs?.fontSize] ? data.prefs.fontSize : '3');
        setTheme(data.prefs?.theme === 'dark' ? 'dark' : 'light');
        setSpellLanguage(['auto', 'it', 'en'].includes(data.prefs?.spellLanguage) ? data.prefs.spellLanguage : 'auto');
        const first = data.notes[0]?.id || '';
        setTabs(first ? [first] : []);
        setActiveId(first);
        setModal(null);
        setToast('Your backup is back in the notebook.');
      } catch (error) {
        setToast(error instanceof Error ? error.message : 'Could not read that backup file.');
      }
    };
    reader.onerror = () => setToast('Could not read that file.');
    reader.readAsText(file);
  };

  const filteredNotes = useMemo(() => {
    let result = notes.filter((note) => {
      if (view === 'trash') { if (!note.trashedAt) return false; } else if (note.trashedAt) return false;
      if (view === 'favorites' && !note.favorite) return false;
      if (view === 'pinned' && !note.pinned) return false;
      if (view === 'archive' && !note.archived) return false;
      if (view !== 'archive' && view !== 'trash' && note.archived) return false;
      if (folderFilter && !descendantIds(folderFilter).has(note.folderId)) return false;
      if (query.trim()) {
        const searchable = `${note.title} ${plainText(note.content)} ${note.tags.join(' ')}`.toLowerCase();
        if (!searchable.includes(query.toLowerCase())) return false;
      }
      return true;
    });
    if (filter === 'Oldest') result = [...result].sort((a, b) => a.updatedAt - b.updatedAt);
    else if (filter === 'A to Z') result = [...result].sort((a, b) => a.title.localeCompare(b.title));
    else result = [...result].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    if (view === 'trash') result = [...result].sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0));
    return result;
  }, [notes, view, folderFilter, query, filter]);

  const visibleTabs = tabs.map((id) => notes.find((note) => note.id === id)).filter((note): note is Note => Boolean(note));
  const sectionTitle = folderFilter ? folders.find((item) => item.id === folderFilter)?.name || 'Notebook' : ({ all: 'All notes', favorites: 'Favorites', pinned: 'Pinned', archive: 'Archive', trash: 'Trash' } as Record<ViewKind, string>)[view];

  const iconButton = (label: string, Icon: LucideIcon, onClick: () => void, testId: string, active = false) => (
    <button type="button" className={`tool-btn${active ? ' active' : ''}`} title={label} aria-label={label} data-testid={testId} onMouseDown={(e) => e.preventDefault()} onClick={onClick}><Icon size={15} /></button>
  );
  const ProfileGlyph = avatarChoices.find((choice) => choice.id === profile.avatarPreset)?.Icon || UserRound;

  const splitActive = Boolean(secondaryNote);

  const glossListEl = (which: 'a' | 'b') => {
    const list = which === 'a' ? glossA : glossB;
    return (
      <div className="gloss-list" role="list" data-testid={`gloss-list-${which}`}>
        {list.map((g, index) => (
          <button type="button" role="listitem" className="gloss-item" key={`${index}-${g.word}`} data-testid={`gloss-item-${which}-${index}`} onClick={() => goToGloss(which, index)}>
            <span className="gloss-num">{index + 1}</span>
            <span className="gloss-body"><strong>{g.word}</strong><span>{g.text}</span></span>
          </button>
        ))}
      </div>
    );
  };

  const glossChipEl = (which: 'a' | 'b') => {
    const list = which === 'a' ? glossA : glossB;
    if (!list.length || wide[which]) return null;
    return (
      <div className={`gloss-chip-wrap${glossOpen === which ? ' open' : ''}`} data-testid={`gloss-chip-wrap-${which}`}>
        <button type="button" className="gloss-chip" aria-expanded={glossOpen === which} data-testid={`button-gloss-chip-${which}`} onClick={() => setGlossOpen((open) => open === which ? null : which)}><MessageSquareText size={13} /> Notes <span>{list.length}</span></button>
        {glossOpen === which && <div className="gloss-pop">{glossListEl(which)}</div>}
      </div>
    );
  };

  const bpIndexEl = (which: 'a' | 'b') => {
    const bpList = which === 'a' ? bpsA : bpsB;
    return (
      <>
              {bpList.length > 0 && (
                <div className={`bp-index${bpOpen ? ' open' : ''}`} data-testid="panel-breakpoints">
                  <button type="button" className="bp-chip" aria-expanded={bpOpen} aria-label="Breakpoint index" data-testid="button-bp-index" onClick={() => setBpOpen((open) => !open)}><Flag size={13} /> Index <span>{bpList.length}</span></button>
                  {bpOpen && focusPane === which && (
                    <div className="bp-list" role="list">
                      {bpList.map((bp, index) => (
                        <div className="bp-row" role="listitem" key={bp.id}>
                          {bpEdit === bp.id
                            ? <input className="bp-input" autoFocus defaultValue={bp.label} aria-label="Breakpoint name" data-testid={`input-bp-name-${index}`} onBlur={(e) => renameBreakpoint(bp.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.preventDefault(); setBpEdit(null); } }} />
                            : <>
                              <button type="button" className="bp-go" title="Go to this point" data-testid={`button-bp-go-${index}`} onClick={() => goToBreakpoint(bp.id)}><span className="bp-num">{index + 1}</span><span className="bp-label">{bp.label}</span></button>
                              <button type="button" className="small-icon" title="Rename" aria-label="Rename breakpoint" data-testid={`button-bp-rename-${index}`} onClick={() => setBpEdit(bp.id)}><Pencil size={13} /></button>
                              <button type="button" className="small-icon" title="Remove breakpoint" aria-label="Remove breakpoint" data-testid={`button-bp-remove-${index}`} onClick={() => removeBreakpoint(bp.id)}><X size={13} /></button>
                            </>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
      </>
    );
  };

  const toolbarEl = (
                  <div className={`toolbar${toolbarStuck && !splitActive ? ' is-stuck' : ''}`} role="toolbar" aria-label="Text formatting">
                    {!splitActive && bpIndexEl('a')}
                    {!splitActive && glossChipEl('a')}
                    <button className="tool-btn" title="Undo" aria-label="Undo" data-testid="button-undo" onMouseDown={(e) => e.preventDefault()} onClick={undo}><Undo2 size={15} /></button>
                    <button className="tool-btn" title="Redo" aria-label="Redo" data-testid="button-redo" onMouseDown={(e) => e.preventDefault()} onClick={redo}><Redo2 size={15} /></button>
                    <span className="tool-sep" />
                    <select className="font-select" aria-label="Font family" title="Font of the selected words" data-testid="select-font-family" value={FONT_OPTIONS.find((f) => f.toLowerCase() === format.font.toLowerCase()) || format.font || fontPref} onMouseDown={saveRangeNow} onChange={(e) => applyFont(e.target.value)}>
                      {!FONT_OPTIONS.some((f) => f.toLowerCase() === format.font.toLowerCase()) && format.font && <option value={format.font}>{format.font}</option>}
                      <optgroup label="Readable"><option>DM Sans</option><option>Georgia</option><option>Fraunces</option><option>Courier New</option><option>monospace</option></optgroup><optgroup label="Handwritten"><option>Caveat</option><option>Permanent Marker</option></optgroup><optgroup label="System"><option>Verdana</option><option>Trebuchet MS</option></optgroup>
                    </select>
                    <span className="size-control" role="group" aria-label="Text size">
                      <button type="button" className="size-step" title="Smaller" aria-label="Smaller text" data-testid="button-size-down" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(-1)}>−</button>
                      <select className="size-select" aria-label="Font size" title="Size of the selected words" data-testid="select-font-size" value={String(format.size)} onMouseDown={saveRangeNow} onChange={(e) => applySize(Number(e.target.value))}>
                        {(SIZE_STEPS.includes(format.size) ? SIZE_STEPS : [...SIZE_STEPS, format.size].sort((x, y) => x - y)).map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                      <button type="button" className="size-step" title="Larger" aria-label="Larger text" data-testid="button-size-up" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(1)}>+</button>
                    </span>
                     <select className="arrow-select" aria-label="Insert an arrow" data-testid="select-insert-arrow" defaultValue="" onMouseDown={() => { const s = window.getSelection(); savedRangeRef.current = s?.rangeCount ? s.getRangeAt(0).cloneRange() : null; }} onChange={(e) => { if (e.target.value) insertArrow(e.target.value); e.target.value = ''; }}>
                       <option value="">Arrow</option><option value="→">Right →</option><option value="←">Left ←</option><option value="↑">Up ↑</option><option value="↓">Down ↓</option>
                     </select>
                     <select className="spell-select" aria-label="Spelling language" data-testid="select-spell-language" value={spellLanguage} onChange={(e) => { const language = e.target.value as 'auto' | 'it' | 'en'; setSpellLanguage(language); if (editorRef.current) { applyParagraphLanguages(editorRef.current, language); handleContent(); } }}>
                       <option value="auto">Spell: Auto</option><option value="it">Spell: Italiano</option><option value="en">Spell: English</option>
                     </select>
                    <span className="tool-sep" />
                    {iconButton('Bold', Bold, () => command('bold'), 'button-bold')}
                    {iconButton('Italic', Italic, () => command('italic'), 'button-italic')}
                    {iconButton('Underline', Underline, () => command('underline'), 'button-underline')}
                    {iconButton('Strikethrough', Strikethrough, () => command('strikeThrough'), 'button-strikethrough')}
                    <span className="palette-swatches" role="group" aria-label="Text color palette">{palette.map((color) => <button type="button" key={color} className="color-swatch" title={`Apply ${color}`} aria-label={`Apply text color ${color}`} data-testid={`button-color-${color.replace('#', '')}`} style={{ backgroundColor: color }} onMouseDown={(e) => e.preventDefault()} onClick={() => command('foreColor', color)} />)}</span>
                    <label className="color-picker custom-color" title="Add and apply a custom text color" aria-label="Add custom text color"><input type="color" aria-label="Choose custom text color" data-testid="input-text-color" defaultValue="#3a2b30" onMouseDown={() => { const s = window.getSelection(); savedRangeRef.current = s?.rangeCount ? s.getRangeAt(0).cloneRange() : null; }} onChange={(e) => { const color = e.target.value.toLowerCase(); command('foreColor', color); setPalette((current) => current.includes(color) ? current : [...current, color]); }} /></label>
                    <label className="color-picker" title="Highlight color" aria-label="Highlight color"><input type="color" aria-label="Choose highlight color" data-testid="input-highlight-color" defaultValue="#f7d6dd" onChange={(e) => command('hiliteColor', e.target.value)} /></label>
                    <span className="tool-sep" />
                    {iconButton('Heading 1', Heading1, () => changeBlock('h1'), 'button-heading-one')}
                    {iconButton('Heading 2', Heading2, () => changeBlock('h2'), 'button-heading-two')}
                    {iconButton('Paragraph', AlignJustify, () => changeBlock('p'), 'button-paragraph')}
                    {iconButton('Align left', AlignLeft, () => command('justifyLeft'), 'button-align-left')}
                    {iconButton('Align center', AlignCenter, () => command('justifyCenter'), 'button-align-center')}
                    {iconButton('Align right', AlignRight, () => command('justifyRight'), 'button-align-right')}
                    <span className="tool-sep" />
                    {iconButton('Bulleted list', List, () => toggleList('ul'), 'button-bullet-list')}
                    {iconButton('Numbered list', ListOrdered, () => toggleList('ol'), 'button-numbered-list')}
                    {iconButton('Checklist', CheckSquare, () => toggleList('task'), 'button-checklist')}
                    {iconButton('Add breakpoint here (Ctrl+Alt+B)', Flag, insertBreakpoint, 'button-add-breakpoint')}
                    {iconButton('Indent', ArrowRight, () => command('indent'), 'button-indent')}
                    {iconButton('Outdent', ArrowLeft, () => command('outdent'), 'button-outdent')}
                    {iconButton('Quote', Quote, () => changeBlock('blockquote'), 'button-quote')}
                    {iconButton('Add link', Link2, () => { const url = window.prompt('Paste a link'); if (url) command('createLink', url); }, 'button-add-link')}
                    {iconButton('Insert image', Image, () => imageRef.current?.click(), 'button-insert-image')}
                    {iconButton('Insert code block', Code2, () => prepareInsert('code'), 'button-insert-code')}
                    {iconButton('Insert table', Table2, () => prepareInsert('table'), 'button-insert-table')}
                    {iconButton('Insert chart', ChartColumn, () => prepareInsert('chart'), 'button-insert-chart')}
                    {selectedObject && <button className="tool-btn object-delete" title={`Delete selected ${selectedObject.dataset.petalObject}`} aria-label={`Delete selected ${selectedObject.dataset.petalObject}`} data-testid="button-delete-selected-object" onMouseDown={(e) => e.preventDefault()} onClick={removeSelectedObject}><Trash2 size={14} /> Delete object</button>}
                    <input ref={imageRef} className="file-input-hidden" type="file" accept="image/*" aria-label="Choose an image" data-testid="input-image-upload" onChange={(e) => { addImage(e.target.files?.[0]); e.currentTarget.value = ''; }} />
                  </div>
  );

  const renderNoteColumn = (note: Note, which: 'a' | 'b') => {
    const bpList = which === 'a' ? bpsA : bpsB;
    return (
      <div className={`note-col ${which}${bpList.length ? ' has-bps' : ''}${splitActive && focusPane === which ? ' focused' : ''}`} data-pane={which}
        onMouseMove={(e) => { if (!edges[which]) return; const box = e.currentTarget.getBoundingClientRect(); if (e.clientX > box.left + box.width * 0.62) showEdge(which); }}
        onKeyDownCapture={() => { if (edgeShown.a || edgeShown.b) hideEdges(); }}
        onPointerDownCapture={() => { focusRef.current = which; setFocusPane(which); }}
        onFocusCapture={() => { focusRef.current = which; setFocusPane(which); }}>
              {which === 'b' && (
                <div className="split-head" data-testid="split-head">
                  <select aria-label="Note shown in this panel" data-testid="select-split-note" value={note.id} onChange={(e) => openSecond(e.target.value)}>
                    {notes.filter((n) => !n.trashedAt && n.id !== activeId).map((n) => <option key={n.id} value={n.id}>{n.title || 'Untitled note'}</option>)}
                  </select>
                  <button type="button" className="small-icon" title="Swap the two notes" aria-label="Swap the two notes" data-testid="button-split-swap" onClick={() => openNote(note.id)}><ArrowLeftRight size={14} /></button>
                  <button type="button" className="small-icon" title="Close this note" aria-label="Close this note" data-testid="button-split-close" onClick={closeSplit}><X size={14} /></button>
                </div>
              )}
              {splitActive && bpIndexEl(which)}
              {splitActive && <div className="gloss-chip-col">{glossChipEl(which)}</div>}
              {wide[which] && (which === 'a' ? glossA : glossB).length > 0 && (
                <aside className="gloss-rail" aria-label="Hover notes" data-testid={`gloss-rail-${which}`}>
                  <div className="gloss-rail-title">Notes</div>
                  {glossListEl(which)}
                </aside>
              )}
              <div className={`editor-scroll${note.trashedAt ? ' trashed' : ''}`} onScroll={(e) => { const scroller = e.currentTarget; const bar = scroller.querySelector('.toolbar'); if (bar) { const stuck = bar.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + 2; setToolbarStuck((current) => current === stuck ? current : stuck); } updateEdge(which, true); if (Date.now() > restoringUntil.current) rememberView(note.id, { scroll: scroller.scrollTop }); }}>
                {note.trashedAt && <div className="trash-banner" data-testid="banner-trash"><Trash2 size={15} /><span>This note is in the trash. Restore it to edit it again.</span><button className="quiet-btn" data-testid="button-restore-note" onClick={() => restoreNote(note.id)}>Restore</button><button className="danger-btn" data-testid="button-purge-note" onClick={() => setModal({ kind: 'purge', noteId: note.id })}>Delete forever</button></div>}
                <div className="editor-topline">
                  <span className="save-state" data-testid="status-autosave">{saveState === 'error' ? <CircleHelp size={13} /> : <Check size={13} />} {saveState === 'saving' ? 'Saving locally…' : saveState === 'error' ? 'Storage needs attention' : 'Saved on this device'}</span>
                  <div className="note-actions">
                    <button className="small-icon" title={note.pinned ? 'Unpin note' : 'Pin note'} aria-label={note.pinned ? 'Unpin note' : 'Pin note'} data-testid="button-toggle-pin" onClick={() => updateNote(note.id, { pinned: !note.pinned })}><Pin size={15} fill={note.pinned ? 'currentColor' : 'none'} /></button>
                    <button className="small-icon" title={note.favorite ? 'Remove favorite' : 'Add favorite'} aria-label={note.favorite ? 'Remove favorite' : 'Add favorite'} data-testid="button-toggle-favorite" onClick={() => updateNote(note.id, { favorite: !note.favorite })}><Star size={15} fill={note.favorite ? 'currentColor' : 'none'} /></button>
                    <button className="small-icon" title="Duplicate note" aria-label="Duplicate note" data-testid="button-duplicate-note" onClick={() => duplicateNote(note)}><Copy size={15} /></button>
                    <button className="small-icon" title={note.archived ? 'Restore note' : 'Archive note'} aria-label={note.archived ? 'Restore note' : 'Archive note'} data-testid="button-toggle-archive" onClick={() => { updateNote(note.id, { archived: !note.archived }); setToast(note.archived ? 'Note restored.' : 'Note tucked into the archive.'); }}><Archive size={15} /></button>
                    {which === 'a' && <button className="small-icon" title={splitActive ? 'Close the second note' : 'Open another note beside this one'} aria-label="Split view" data-testid="button-split-view" onClick={(e) => { if (splitActive) closeSplit(); else { const r = e.currentTarget.getBoundingClientRect(); setSplitPicker({ left: Math.max(8, Math.min(window.innerWidth - 310, r.right - 300)), top: r.bottom + 8 }); } }}><Columns2 size={15} /></button>}
                    {which === 'a' && <button className="small-icon" title={note.pdfId ? (pdfOpen ? 'Hide the PDF panel' : 'Show the PDF panel') : 'Add a PDF to study next to this note'} aria-label="PDF panel" data-testid="button-study-pdf" onClick={() => { if (note.pdfId) { if (!pdfOpen) setListHidden(true); setPdfOpen((open) => !open); } else pdfInputRef.current?.click(); }}><BookOpen size={15} /></button>}
                    <button className="small-icon" title="Download note as PDF" aria-label="Download note as PDF" data-testid="button-download-note" onClick={exportNote}><FileDown size={15} /></button>
                    <button className="small-icon" title="Delete note" aria-label="Delete note" data-testid="button-delete-note" onClick={() => setModal({ kind: 'delete', noteId: note.id })}><Trash2 size={15} /></button>
                  </div>
                </div>
                <div className="editor-content">
                  <input className="title-input" type="text" placeholder="Give this thought a name" aria-label="Note title" data-testid="input-note-title" readOnly={!!note.trashedAt} value={note.title} onChange={(e) => updateTitle(e.target.value)} />
                  <div className="meta-row">
                    <span className="meta-date"><Clock3 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />Edited {new Date(note.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    <select className="meta-select" aria-label="Move note to notebook" data-testid="select-note-folder" value={note.folderId} onChange={(e) => updateNote(note.id, { folderId: e.target.value })}>
                      {allFolderRows.map(({ folder, depth }) => <option key={folder.id} value={folder.id}>{`${'\u00a0\u00a0'.repeat(depth)}${folder.name}`}</option>)}
                    </select>
                    {note.tags.map((tag) => <button className="tag" key={tag} aria-label={`Remove tag ${tag}`} data-testid={`button-remove-tag-${tag}`} onClick={() => updateNote(note.id, { tags: note.tags.filter((item) => item !== tag) })}>{tag}<span aria-hidden="true"> ×</span></button>)}
                    <input className="tag-input" aria-label="Add a tag" data-testid="input-add-tag" placeholder="+ add tag" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={addTag} />
                  </div>
                  {which === 'a' && !splitActive && toolbarEl}
                  <div
                    className="rich-editor"
                    style={{ fontFamily: fontPref, ['--note-scale' as string]: SIZE_SCALE[fontSize] } as React.CSSProperties}
                    contentEditable={!note.trashedAt}
                    suppressContentEditableWarning
                    ref={which === 'a' ? editorARef : editorBRef}
                    role="textbox"
                    aria-label="Note contents"
                    aria-multiline="true"
                    data-testid="editor-note-content"
                    data-placeholder="Start with a thought, a list, a loose thread..."
                     spellCheck={true}
                     lang={spellLanguage === 'it' ? 'it' : 'en'}
                     onInput={() => { if (editorRef.current) { applyParagraphLanguages(editorRef.current, spellLanguage); syncCodeLineControls(editorRef.current); } handleContent(); updateSuggestion(); }}
                     onClick={(e) => {
                       const target = e.target as HTMLElement;
                       const clickedImg = target.closest('img') as HTMLImageElement | null;
                       if (clickedImg && (e.currentTarget as HTMLElement).isContentEditable && !clickedImg.closest('.code-block-wrap')) setSelImg(clickedImg);
                       else if (selImg) setSelImg(null);
                       const checkbox = target.closest<HTMLInputElement>('input[type="checkbox"]');
                       if (checkbox && editorRef.current?.contains(checkbox)) { checkbox.toggleAttribute('checked', checkbox.checked); handleContent(); return; }
                       const copyButton = target.closest<HTMLElement>('[data-code-copy]');
                       if (copyButton) { e.preventDefault(); void copyCode(copyButton.closest<HTMLElement>('[data-petal-code]')?.dataset.codeId || ''); return; }
                       const editButton = target.closest<HTMLElement>('[data-code-edit]');
                       if (editButton) {
                         e.preventDefault();
                         const block = editButton.closest<HTMLElement>('[data-petal-code]');
                         if (block) {
                           setEditingCodeId(block.dataset.codeId || null);
                           setCodeDraft(block.querySelector('code')?.textContent || '');
                           setModal({ kind: 'code' });
                         }
                         return;
                       }
                       const lineButton = target.closest<HTMLButtonElement>('[data-code-line-note]');
                       if (lineButton) {
                         e.preventDefault(); e.stopPropagation();
                         const block = lineButton.closest<HTMLElement>('[data-petal-code]');
                         if (block) {
                           let lineNotes: string[] = [];
                           try { lineNotes = JSON.parse(block.dataset.lineNotes || '[]'); } catch { lineNotes = []; }
                           const line = Number(lineButton.dataset.codeLineNote);
                           setEditingCodeNote({ id: block.dataset.codeId || '', line, value: lineNotes[line] || '' });
                         }
                         return;
                       }
                       const object = target.closest<HTMLElement>('[data-petal-object]'); setSelectedObject(object || null);
                     }}
                    onKeyUp={() => { updateSuggestion(); refreshSelBar(); }}
                    onMouseUp={() => { updateSuggestion(); window.setTimeout(refreshSelBar, 10); }}
                    onMouseOver={(e) => { const gloss = (e.target as HTMLElement).closest?.('.gloss') as HTMLElement | null; if (gloss) { window.clearTimeout(glossTimer.current); const r = gloss.getBoundingClientRect(); setGlossTip({ text: gloss.dataset.gloss || '', left: Math.max(8, Math.min(window.innerWidth - 350, r.left)), top: r.bottom + 4, el: gloss }); } }}
                    onMouseOut={(e) => { if ((e.target as HTMLElement).closest?.('.gloss')) { window.clearTimeout(glossTimer.current); glossTimer.current = window.setTimeout(() => setGlossTip(null), 280); } }}
                    onBlur={() => setSuggestion('')}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); handleContent(); setSaveState('saved'); }
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); command('bold'); }
                      if (selImg) {
                        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelectedImage(); return; }
                        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) setSelImg(null);
                      }
                      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent.isComposing) {
                        if (e.key.length === 1 && autoPair(e.key)) { e.preventDefault(); return; }
                        if (e.key === 'Backspace' && pairBackspace()) { e.preventDefault(); return; }
                      }
                      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        const item = currentListItem();
                        if (item && isTaskItem(item)) { e.preventDefault(); enterInTaskItem(item); return; }
                      }
                      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && window.getSelection()?.isCollapsed) {
                        const item = currentListItem();
                        if (item && (listItemEmpty(item) || (e.key === 'Backspace' && caretAtItemStart(item)))) { e.preventDefault(); resetListItem(item); return; }
                      }
                      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { if (moveLines(e.key === 'ArrowUp' ? -1 : 1)) { e.preventDefault(); return; } }
                      if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyB') { e.preventDefault(); insertBreakpoint(); return; }
                      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setSuggestion(''); if (e.shiftKey) removeTabBeforeCaret(); else insertTab(); }
                      if (e.key === 'ArrowRight' && suggestion && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); acceptSuggestion(); }
                      if (e.key === 'Escape' && suggestion) setSuggestion('');
                    }}
                  />
                   {editingCodeNote && focusPane === which && (
                     <div className="code-note-editor floating" ref={noteBoxRef} style={{ left: notePos?.left ?? -9999, top: notePos?.top ?? -9999, visibility: notePos ? 'visible' : 'hidden' }} data-testid="panel-code-line-note" role="dialog" aria-label={`Note for line ${editingCodeNote.line + 1}`}>
                       <div className="code-note-grip" data-testid="code-note-grip" title="Drag to move this window" onPointerDown={startNoteDrag}><span>Note for line {editingCodeNote.line + 1}</span><small>drag to move</small></div>
                       <textarea id="code-line-note" className="modal-input" rows={3} spellCheck={false} autoFocus value={editingCodeNote.value} data-testid="input-code-line-note" onChange={(e) => setEditingCodeNote({ ...editingCodeNote, value: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setEditingCodeNote(null); } if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveCodeLineNote(); } }} />
                       <div className="code-note-actions"><button type="button" className="quiet-btn" data-testid="button-cancel-code-line-note" onClick={() => setEditingCodeNote(null)}>Cancel</button><button type="button" className="primary-btn" data-testid="button-save-code-line-note" onClick={saveCodeLineNote}>Save line note</button></div>
                     </div>
                   )}
                  {suggestion && suggestionPos && <div className={`suggestion-chip${suggestionPos.top < 70 ? ' below' : ''}`} style={{ left: Math.max(8, suggestionPos.left), top: suggestionPos.top < 70 ? suggestionPos.bottom : suggestionPos.top }} role="status" title="Press the right arrow key to accept" data-testid="text-word-suggestion"><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={acceptSuggestion} data-testid="button-accept-suggestion">{suggestion}</button><span>→</span></div>}
                   <p className="spellcheck-help" data-testid="text-spellcheck-help">Spelling uses your browser’s local Italian and English dictionaries. Enable both dictionaries in browser settings; your writing is never sent to a service.</p>
                  <div className="editor-bottom"><span>Only you can see this page.</span><span><span className="hint-key">⌘</span> + <span className="hint-key">B</span> for bold</span></div>
                </div>
              </div>
        {edges[which] && (
          <button type="button" className={`edge-btn ${edges[which]}${edgeShown[which] ? ' show' : ''}`} data-testid={`button-edge-${which}`} aria-label={edges[which] === 'top' ? 'Go to the end of the note' : 'Back to the top of the note'} title={edges[which] === 'top' ? 'Go to the end' : 'Back to the top'}
            tabIndex={edgeShown[which] ? 0 : -1}
            onMouseEnter={() => { edgeHover.current[which] = true; window.clearTimeout(edgeTimers.current[which]); }}
            onMouseLeave={() => { edgeHover.current[which] = false; showEdge(which); }}
            onFocus={() => showEdge(which)}
            onClick={() => jumpToEdge(which)}>
            {edges[which] === 'top' ? <ArrowDownToLine size={17} /> : <ArrowUpToLine size={17} />}
            <span className="edge-label">{edges[which] === 'top' ? 'Go to the end' : 'Back to the top'}</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className={`sidebar${mobileNav ? ' mobile-open' : ''}`} data-testid="sidebar">
        <div className="brand">
          <div className="brand-mark"><Flower2 size={21} strokeWidth={1.8} /></div>
          <div><div className="brand-name">petal notes</div><div className="brand-sub">your own little corner</div></div>
          <button className="small-icon" aria-label="Close navigation" data-testid="button-close-navigation" onClick={() => setMobileNav(false)} style={{ marginLeft: 'auto', display: mobileNav ? 'grid' : 'none' }}><X size={16} /></button>
        </div>
        <div className="side-label">Your space</div>
        <button className={`nav-item${view === 'all' && !folderFilter ? ' active' : ''}`} data-testid="nav-all-notes" onClick={() => { setView('all'); setFolderFilter(null); setListHidden(false); setMobileNav(false); }}><NotebookText size={16} /> All notes <span className="nav-count">{notes.filter((n) => !n.archived && !n.trashedAt).length}</span></button>
        <button className={`nav-item${view === 'favorites' ? ' active' : ''}`} data-testid="nav-favorites" onClick={() => { setView('favorites'); setFolderFilter(null); setListHidden(false); setMobileNav(false); }}><Star size={16} /> Favorites <span className="nav-count">{notes.filter((n) => n.favorite && !n.archived && !n.trashedAt).length}</span></button>
        <button className={`nav-item${view === 'pinned' ? ' active' : ''}`} data-testid="nav-pinned" onClick={() => { setView('pinned'); setFolderFilter(null); setListHidden(false); setMobileNav(false); }}><Pin size={16} /> Pinned <span className="nav-count">{notes.filter((n) => n.pinned && !n.archived && !n.trashedAt).length}</span></button>
        <button className={`nav-item${view === 'archive' ? ' active' : ''}`} data-testid="nav-archive" onClick={() => { setView('archive'); setFolderFilter(null); setListHidden(false); setMobileNav(false); }}><Archive size={16} /> Archive <span className="nav-count">{notes.filter((n) => n.archived && !n.trashedAt).length}</span></button>
        <button className={`nav-item${view === 'trash' ? ' active' : ''}`} data-testid="nav-trash" onClick={() => { setView('trash'); setFolderFilter(null); setListHidden(false); setMobileNav(false); }}><Trash2 size={16} /> Trash <span className="nav-count">{notes.filter((n) => n.trashedAt).length}</span></button>
        <div className="side-spacer" />
        <div className="folder-head"><div className="side-label" style={{ paddingBottom: 8 }}>Notebooks</div><button className="small-icon" title="Add a notebook" aria-label="Add notebook" data-testid="button-add-folder" onClick={() => openFolderModal()}><FolderPlus size={16} /></button></div>
        {folderRows.map(({ folder, depth, hasChildren }) => (
          <div className="folder-row" key={folder.id} style={{ paddingLeft: depth * 14 }}>
            {hasChildren
              ? <button type="button" className="folder-chevron" aria-label={collapsed[folder.id] ? 'Expand' : 'Collapse'} aria-expanded={!collapsed[folder.id]} data-testid={`folder-toggle-${folder.id}`} onClick={() => setCollapsed((current) => ({ ...current, [folder.id]: !current[folder.id] }))}>{collapsed[folder.id] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>
              : <span className="folder-chevron spacer" />}
            <button className={`folder-item${folderFilter === folder.id ? ' active' : ''}`} data-testid={`nav-folder-${folder.id}`} onClick={() => { setFolderFilter(folder.id); setView('all'); setListHidden(false); setMobileNav(false); }}>
              <span className="folder-color" style={{ background: folder.color }} /><Folder size={15} style={{ color: folder.color }} /> <span className="folder-name">{folder.name}</span>
              <span className="nav-count">{folderCount(folder.id)}</span>
            </button>
            <span className="folder-actions">
              <button type="button" title="Add a subfolder" aria-label={`Add a subfolder inside ${folder.name}`} data-testid={`folder-add-sub-${folder.id}`} onClick={() => openFolderModal(folder.id)}><FolderPlus size={13} /></button>
              <button type="button" title="Rename, recolor or move" aria-label={`Edit ${folder.name}`} data-testid={`folder-edit-${folder.id}`} onClick={() => openFolderModal('', folder.id)}><Pencil size={13} /></button>
            </span>
          </div>
        ))}
        <div className="side-footer">
           <button className="nav-item" data-testid="button-open-profile" onClick={() => { setModal({ kind: 'profile' }); setMobileNav(false); }}>{profile.avatar ? <img src={profile.avatar} alt={profile.avatarAlt || 'Profile avatar'} className="nav-avatar" /> : <span className="nav-avatar-preset"><ProfileGlyph size={15} /></span>} {profile.name || 'Your profile'}</button>
          <div className="local-note"><span className="local-dot" /><span><strong>Just for you.</strong><br />Saved only in this browser, never sent anywhere.</span></div>
          <button className="nav-item" data-testid="button-import-backup" onClick={() => setModal({ kind: 'import' })}><ArrowDownToLine size={15} /> Restore a backup</button>
          <button className="nav-item" data-testid="button-export-backup" onClick={exportBackup}><FileDown size={15} /> Export notebook</button>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn list-toggle" aria-label={listHidden ? 'Show notes list' : 'Hide notes list'} title={listHidden ? 'Show notes list' : 'Hide notes list'} data-testid="button-toggle-list" onClick={() => setListHidden((v) => !v)}>{listHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>
          <div className="crumb"><span>your notebook</span><span>/</span><strong>{folderFilter ? folderPath(folderFilter) || activeFolder?.name || sectionTitle : sectionTitle}</strong></div>
          <div className="top-actions">
            <button className="icon-btn mobile-menu" aria-label="Open navigation" data-testid="button-open-navigation" onClick={() => setMobileNav(true)}><Menu size={17} /></button>
            <div className="search-wrap"><Search size={15} /><input className="search-input" type="search" placeholder="Find a thought..." aria-label="Search notes" data-testid="input-search-notes" value={query} onChange={(e) => setQuery(e.target.value)} /><span className="key-hint">/</span></div>
            <button className="icon-btn" aria-label="Import notebook backup" title="Restore backup" data-testid="button-quick-import" onClick={() => setModal({ kind: 'import' })}><ArrowDownToLine size={16} /></button>
             <button className="icon-btn" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} data-testid="button-toggle-theme" onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
            <button className="primary-btn" data-testid="button-new-note" onClick={() => createNote()}><Plus size={15} /><span>New note</span></button>
          </div>
        </header>
        <div className={`workspace${listHidden ? ' list-hidden' : ''}`}>
          <section className="note-list-pane" aria-label="Notes list">
            <div className="list-heading">
              <div><div className="eyebrow">A collection of thoughts</div><h1 className="list-title" data-testid="text-list-title">{sectionTitle}</h1><div className="note-count" data-testid="text-note-count">{filteredNotes.length} {filteredNotes.length === 1 ? 'note' : 'notes'} {view === 'trash' ? 'in the trash' : 'tucked away'}</div></div>
              {view === 'trash'
                ? <button className="quiet-btn" data-testid="button-empty-trash" disabled={!filteredNotes.length} onClick={() => setModal({ kind: 'empty-trash' })}>Empty trash</button>
                : <button className="icon-btn" aria-label="Create note" title="Create note" data-testid="button-new-note-list" onClick={() => createNote()}><Plus size={16} /></button>}
            </div>
            <div className="filter-row" role="tablist" aria-label="Sort notes">
              {['Recent', 'Oldest', 'A to Z'].map((item) => <button key={item} className={`filter-chip${filter === item ? ' active' : ''}`} role="tab" aria-selected={filter === item} data-testid={`filter-${item.toLowerCase().replaceAll(' ', '-')}`} onClick={() => setFilter(item)}>{item}</button>)}
            </div>
            {errorText && <div className="local-note" role="alert" data-testid="status-storage-error" style={{ background: '#fff0ed', borderRadius: 9, marginBottom: 10 }}><CircleHelp size={14} />{errorText}</div>}
            {filteredNotes.length === 0 ? (
              <div className="empty-list" data-testid="empty-notes-state"><div className="empty-art"><Bookmark size={21} /></div><strong>{query ? 'Nothing by that name' : 'A fresh page'}</strong><br />{query ? 'Try a different word or phrase.' : 'Your next thought can start right here.'}<div style={{ marginTop: 14 }}><button className="quiet-btn" data-testid="button-create-first-note" onClick={() => createNote()}>Write a note</button></div></div>
            ) : filteredNotes.map((note) => (
              <article key={note.id} className={`note-card${activeId === note.id ? ' selected' : ''}`} data-testid={`card-note-${note.id}`} onClick={(e) => { if (e.ctrlKey || e.metaKey) openSecond(note.id); else openNote(note.id); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNote(note.id); } }} tabIndex={0} role="button" aria-label={`Open ${note.title || 'untitled note'}`}>
                {note.pinned && <Pin className="card-pin" size={13} fill="currentColor" />}
                <h2 className="note-card-title" data-testid={`text-note-title-${note.id}`}>{note.title || 'Untitled note'}</h2>
                <p className="note-card-preview" data-testid={`text-note-preview-${note.id}`}>{plainText(note.content) || 'A new page, ready for your words.'}</p>
                <div className="note-card-meta"><span>{new Date(note.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><span>{note.tags.slice(0, 2).map((tag) => <span className="tag" key={tag}>{tag}</span>)}</span></div>
              </article>
            ))}
          </section>
          {primaryNote ? (
            <section className={`editor-pane${mobileEditor ? ' mobile-visible' : ''}${splitActive ? ' split' : ''}`} aria-label="Note editor">
              <div className="tabs-row" role="tablist" aria-label="Open notes">
                {visibleTabs.map((note) => <button className={`note-tab${activeId === note.id ? ' active' : ''}`} key={note.id} role="tab" aria-selected={activeId === note.id} data-testid={`tab-note-${note.id}`} onClick={() => setActiveId(note.id)}><FileText size={13} /><span className="tab-label">{note.title || 'Untitled'}</span><span className="tab-close" role="button" aria-label={`Close ${note.title || 'untitled'} tab`} data-testid={`button-close-tab-${note.id}`} onClick={(event) => { event.stopPropagation(); closeTab(note.id); }}><X size={12} /></span></button>)}
                <button className="small-icon" title="Close editor" aria-label="Close editor" data-testid="button-close-editor-mobile" onClick={() => setMobileEditor(false)} style={{ marginLeft: 'auto', display: 'none' }}><X size={15} /></button>
              </div>
              {splitActive && <div className="split-toolbar" data-testid="split-toolbar">{toolbarEl}</div>}
              <div className={`split-body${splitActive ? ' two' : ''}`}>
                {renderNoteColumn(primaryNote, 'a')}
                {splitActive && secondaryNote && renderNoteColumn(secondaryNote, 'b')}
              </div>
            </section>
          ) : (
            <section className="welcome-pane" data-testid="welcome-empty-state">
              <div className="welcome-card"><div className="welcome-flower"><Flower2 size={39} strokeWidth={1.4} /></div><div className="eyebrow">A little room to think</div><h2>{notes.length ? 'Pick up where you left off.' : 'Your pages are waiting.'}</h2><p>Choose a note from your collection, or begin with a fresh page. Your words stay on this device.</p><button className="primary-btn" data-testid="button-start-writing" onClick={() => createNote()}><Plus size={15} /> Start a new note</button><div className="welcome-shortcuts"><span><span className="local-dot" /> Saved locally</span><span><PanelLeftClose size={12} /> Private by design</span></div></div>
            </section>
          )}
          {primaryNote?.pdfId && pdfOpen && (
            <aside className="pdf-pane" style={{ width: pdfWidth }} data-testid="pdf-aside">
              <div
                className={`pdf-resizer${pdfResizing ? ' dragging' : ''}`}
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize the PDF panel"
                data-testid="pdf-resizer"
                onPointerDown={(e) => {
                  e.preventDefault();
                  const startX = e.clientX;
                  const startWidth = pdfWidth;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setPdfResizing(true);
                  const move = (ev: PointerEvent) => setPdfWidth(Math.max(320, Math.min(window.innerWidth * 0.8, startWidth + (startX - ev.clientX))));
                  const up = () => { setPdfResizing(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                  window.addEventListener('pointermove', move);
                  window.addEventListener('pointerup', up);
                }}
              />
              <Suspense fallback={<div className="pdf-message">Opening your PDF…</div>}>
                <PdfPane key={primaryNote.pdfId} pdfId={primaryNote.pdfId} name={primaryNote.pdfName || 'PDF'} onClose={() => setPdfOpen(false)} onReplace={() => pdfInputRef.current?.click()} onRemove={() => setModal({ kind: 'remove-pdf' })} onQuote={quoteIntoNote} />
              </Suspense>
            </aside>
          )}
        </div>
        <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" hidden data-testid="input-pdf-file" onChange={(e) => { void attachPdf(e.target.files?.[0]); }} />
      </main>
      {modal?.kind === 'folder' && (() => {
        const editId = modal.editId;
        const editing = editId ? folders.find((f) => f.id === editId) : undefined;
        const blocked = editId ? descendantIds(editId) : new Set<string>();
        const title = editing ? `Edit “${editing.name}”` : folderParent ? 'A new subfolder' : 'A new notebook';
        return (
          <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
            <form className="modal folder-modal" role="dialog" aria-modal="true" aria-labelledby="folder-dialog-title" onSubmit={addFolder}>
              <h2 id="folder-dialog-title">{title}</h2>
              <p>{editing ? 'Change the name, the colour, or where it lives.' : 'Make a small home for a particular kind of thought.'}</p>
              <label className="modal-label" htmlFor="folder-name">Name</label>
              <input className="modal-input" id="folder-name" autoFocus placeholder="e.g. Places to wander" data-testid="input-folder-name" value={folderName} onChange={(e) => setFolderName(e.target.value)} />
              <label className="modal-label" htmlFor="folder-parent">Inside</label>
              <select className="modal-input" id="folder-parent" data-testid="select-folder-parent" value={folderParent} onChange={(e) => setFolderParent(e.target.value)}>
                <option value="">Nothing — a top-level notebook</option>
                {allFolderRows.filter(({ folder }) => !blocked.has(folder.id)).map(({ folder, depth }) => <option key={folder.id} value={folder.id}>{`${'\u00a0\u00a0'.repeat(depth)}${folder.name}`}</option>)}
              </select>
              <span className="modal-label">Colour</span>
              <div className="folder-swatches" role="radiogroup" aria-label="Folder colour">
                {FOLDER_COLORS.map((c) => <button type="button" key={c} role="radio" aria-checked={folderColor === c} aria-label={`Colour ${c}`} data-testid={`folder-color-${c.slice(1)}`} className={`folder-swatch${folderColor === c ? ' active' : ''}`} style={{ background: c }} onClick={() => setFolderColor(c)} />)}
                <label className="folder-swatch custom" title="Pick any colour" style={{ background: FOLDER_COLORS.includes(folderColor) ? undefined : folderColor }}><input type="color" aria-label="Custom colour" data-testid="folder-color-custom" value={/^#[0-9a-f]{6}$/i.test(folderColor) ? folderColor : '#c97a8d'} onChange={(e) => setFolderColor(e.target.value)} />+</label>
              </div>
              {editing && folderDeleting && <p className="folder-warning" data-testid="folder-delete-warning">Its notes{folders.some((f) => parentOf(f) === editing.id) ? ' and subfolders' : ''} will move up one level. Nothing is deleted.</p>}
              <div className="modal-footer">
                {editing && folders.length > 1 && (folderDeleting
                  ? <button type="button" className="danger-btn" data-testid="button-confirm-delete-folder" onClick={() => deleteFolder(editing.id)}>Yes, remove this notebook</button>
                  : <button type="button" className="quiet-btn" data-testid="button-delete-folder" onClick={() => setFolderDeleting(true)}>Remove notebook</button>)}
                <button type="button" className="quiet-btn" data-testid="button-cancel-folder" onClick={() => setModal(null)}>Not now</button>
                <button type="submit" className="primary-btn" data-testid="button-create-folder"><FolderPlus size={14} /> {editing ? 'Save' : folderParent ? 'Create subfolder' : 'Create notebook'}</button>
              </div>
            </form>
          </div>
        );
      })()}
      {modal?.kind === 'delete' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-dialog-title"><h2 id="delete-dialog-title">Move this note to the trash?</h2><p>You can bring it back any time from Trash.</p><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-delete" onClick={() => setModal(null)}>Keep note</button><button className="danger-btn" data-testid="button-confirm-delete" onClick={() => deleteNote(modal.noteId)}><Trash2 size={14} style={{ verticalAlign: '-3px', marginRight: 5 }} />Move to trash</button></div></div></div>}
      {modal?.kind === 'remove-pdf' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="remove-pdf-title"><h2 id="remove-pdf-title">Remove this PDF from the note?</h2><p>The PDF and the annotations you made on it will be deleted. Your note stays as it is.</p><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-remove-pdf" onClick={() => setModal(null)}>Keep it</button><button className="danger-btn" data-testid="button-confirm-remove-pdf" onClick={removePdf}>Remove PDF</button></div></div></div>}
      {modal?.kind === 'purge' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="purge-dialog-title"><h2 id="purge-dialog-title">Delete this note forever?</h2><p>This cannot be undone.</p><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-purge" onClick={() => setModal(null)}>Keep in trash</button><button className="danger-btn" data-testid="button-confirm-purge" onClick={() => purgeNote(modal.noteId)}>Delete forever</button></div></div></div>}
      {modal?.kind === 'empty-trash' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="empty-dialog-title"><h2 id="empty-dialog-title">Empty the trash?</h2><p>Every note in the trash will be deleted forever. This cannot be undone.</p><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-empty" onClick={() => setModal(null)}>Cancel</button><button className="danger-btn" data-testid="button-confirm-empty" onClick={emptyTrash}>Empty trash</button></div></div></div>}
      {modal?.kind === 'import' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="import-dialog-title"><h2 id="import-dialog-title">Bring your notes back</h2><p>Choose a Petal Notes backup file. Restoring replaces the notes currently in this browser.</p><input ref={importRef} className="file-input-hidden" type="file" accept="application/json,.json" aria-label="Choose backup file" data-testid="input-backup-file" onChange={(e) => { importBackup(e.target.files?.[0]); e.currentTarget.value = ''; }} /><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-import" onClick={() => setModal(null)}>Cancel</button><button className="primary-btn" data-testid="button-choose-backup" onClick={() => importRef.current?.click()}><ArrowDownToLine size={14} /> Choose backup</button></div></div></div>}
       {splitPicker && (
        <>
          <div className="split-backdrop" onMouseDown={() => setSplitPicker(null)} />
          <div className="split-picker" style={{ left: splitPicker.left, top: splitPicker.top }} role="listbox" aria-label="Choose a note to open beside this one" data-testid="split-picker">
            <div className="split-picker-title">Open beside this note</div>
            {notes.filter((n) => !n.trashedAt && n.id !== activeId).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 40).map((n) => (
              <button type="button" role="option" aria-selected="false" key={n.id} data-testid={`split-pick-${n.id}`} onClick={() => openSecond(n.id)}>
                <span>{n.title || 'Untitled note'}</span><small>{folderPath(n.folderId)}</small>
              </button>
            ))}
            {!notes.some((n) => !n.trashedAt && n.id !== activeId) && <div className="split-empty">There are no other notes yet.</div>}
          </div>
        </>
      )}
      {selImg && imgRect && (
        <div className="img-frame" style={{ left: imgRect.left, top: imgRect.top, width: imgRect.width, height: imgRect.height }} data-testid="img-frame">
          {['nw', 'ne', 'sw', 'se'].map((h) => <span key={h} className={`img-handle ${h}`} data-testid={`img-handle-${h}`} onPointerDown={(e) => startImgResize(e, h)} />)}
          <div className={`img-bar${imgRect.top < 110 ? ' below' : ''}`} role="toolbar" aria-label="Image tools" data-testid="img-bar" onMouseDown={(e) => e.preventDefault()}>
            {[25, 50, 75, 100].map((pct) => <button type="button" key={pct} title={`Width ${pct}%`} data-testid={`img-width-${pct}`} onClick={() => setImgWidthPercent(pct)}>{pct}%</button>)}
            <span className="img-sep" />
            <button type="button" title="Align left" aria-label="Align left" data-testid="img-align-left" onClick={() => setImgAlign('left')}><AlignLeft size={14} /></button>
            <button type="button" title="Center" aria-label="Center" data-testid="img-align-center" onClick={() => setImgAlign('center')}><AlignCenter size={14} /></button>
            <button type="button" title="Align right" aria-label="Align right" data-testid="img-align-right" onClick={() => setImgAlign('right')}><AlignRight size={14} /></button>
            <span className="img-sep" />
            <button type="button" className="img-grip" title="Drag to move the image" aria-label="Move the image" data-testid="img-move" onPointerDown={startImgMove}><Move size={14} /></button>
            <button type="button" className="img-delete" title="Delete the image" aria-label="Delete the image" data-testid="img-delete" onClick={deleteSelectedImage}><Trash2 size={14} /></button>
          </div>
        </div>
      )}
      {dropLine && <div className="img-drop-line" style={{ left: dropLine.left, top: dropLine.top, height: dropLine.height }} />}
      {selBar && (
        <div className={`sel-bar${selBar.below ? ' below' : ''}`} style={{ left: selBar.left, top: selBar.top }} onMouseDown={(e) => e.preventDefault()} role="toolbar" aria-label="Selection actions" data-testid="selection-bar">
          <button type="button" title="Select all" aria-label="Select all" data-testid="sel-select-all" onClick={selectAllText}><TextSelect size={15} /></button>
          <button type="button" title="Cut" aria-label="Cut" data-testid="sel-cut" onClick={cutText}><Scissors size={15} /></button>
          <button type="button" title="Copy" aria-label="Copy" data-testid="sel-copy" onClick={copyText}><Copy size={15} /></button>
          <button type="button" title="Paste" aria-label="Paste" data-testid="sel-paste" onClick={() => { void pasteText(); }}><ClipboardPaste size={15} /></button>
          <span className="sel-sep" />
          <button type="button" title="Bold" aria-label="Bold" data-testid="sel-bold" onClick={() => command('bold')}><Bold size={15} /></button>
          <button type="button" title="Italic" aria-label="Italic" data-testid="sel-italic" onClick={() => command('italic')}><Italic size={15} /></button>
          <button type="button" title="Underline" aria-label="Underline" data-testid="sel-underline" onClick={() => command('underline')}><Underline size={15} /></button>
          <button type="button" title="Strikethrough" aria-label="Strikethrough" data-testid="sel-strike" onClick={() => command('strikeThrough')}><Strikethrough size={15} /></button>
          <button type="button" title="Highlight" aria-label="Highlight" data-testid="sel-highlight" onClick={() => command('hiliteColor', '#ffe58a')}><Highlighter size={15} /></button>
          <span className="sel-sep" />
          <button type="button" title="Add a hover note to these words" aria-label="Add a hover note" data-testid="sel-gloss" onClick={openGlossEditor}><MessageSquareText size={15} /></button>
        </div>
      )}
      {glossTip && (
        <div className="gloss-tip" style={{ left: glossTip.left, top: glossTip.top }} data-testid="gloss-tip" onMouseEnter={() => window.clearTimeout(glossTimer.current)} onMouseLeave={() => { glossTimer.current = window.setTimeout(() => setGlossTip(null), 200); }}>
          <div className="gloss-text">{glossTip.text}</div>
          {glossTip.el.closest('.rich-editor')?.getAttribute('contenteditable') !== 'false' && <div className="gloss-actions"><button type="button" data-testid="gloss-edit" onClick={() => editGloss(glossTip.el)}>Edit</button><button type="button" data-testid="gloss-remove-tip" onClick={() => { unwrapGloss(glossTip.el); setGlossTip(null); handleContent(); }}>Remove</button></div>}
        </div>
      )}
      {glossEdit && (
        <div className="gloss-edit" style={{ left: glossEdit.left, top: glossEdit.top }} role="dialog" aria-label="Hover note" data-testid="gloss-editor">
          <label htmlFor="gloss-text">Note shown when you hover these words</label>
          <textarea id="gloss-text" autoFocus placeholder="Write what should appear…" value={glossEdit.text} data-testid="gloss-text" onChange={(e) => setGlossEdit({ ...glossEdit, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setGlossEdit(null); } if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveGloss(); } }} />
          <div className="gloss-edit-actions">
            {glossEdit.el && <button type="button" className="quiet-btn" data-testid="gloss-remove" onClick={removeGloss}>Remove note</button>}
            <button type="button" className="quiet-btn" data-testid="gloss-cancel" onClick={() => setGlossEdit(null)}>Cancel</button>
            <button type="button" className="primary-btn" data-testid="gloss-save" onClick={saveGloss}>Save</button>
          </div>
        </div>
      )}
      {modal?.kind === 'code' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) { setModal(null); setEditingCodeId(null); } }}><div className="modal code-modal" role="dialog" aria-modal="true" aria-labelledby="code-dialog-title"><h2 id="code-dialog-title">{editingCodeId ? 'Edit code block' : 'Add a code block'}</h2><p>Code stays preformatted and is never spellchecked. Pasting preserves its line breaks and spacing.</p><label className="modal-label" htmlFor="code-draft">Code</label><textarea id="code-draft" className="modal-input code-input" autoFocus spellCheck={false} wrap="off" value={codeDraft} onChange={(e) => setCodeDraft(e.target.value)} onKeyDown={onCodeKeyDown} data-testid="input-code-snippet" placeholder="const thought = 'keep it close';" /><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-code" onClick={() => { setModal(null); setEditingCodeId(null); }}>Cancel</button><button className="primary-btn" data-testid="button-confirm-code" onClick={insertCode}><Code2 size={14} /> {editingCodeId ? 'Save code' : 'Insert code'}</button></div></div></div>}
      {modal?.kind === 'table' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="table-dialog-title"><h2 id="table-dialog-title">Set up a table</h2><p>Choose its starting shape; each cell stays editable in your note.</p><div className="field-grid"><label className="modal-label">Rows<input className="modal-input" type="number" min="1" max="12" value={tableRows} data-testid="input-table-rows" onChange={(e) => setTableRows(Number(e.target.value))} /></label><label className="modal-label">Columns<input className="modal-input" type="number" min="1" max="8" value={tableCols} data-testid="input-table-columns" onChange={(e) => setTableCols(Number(e.target.value))} /></label></div><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-table" onClick={() => setModal(null)}>Cancel</button><button className="primary-btn" data-testid="button-confirm-table" onClick={insertTable}><Table2 size={14} /> Insert table</button></div></div></div>}
      {modal?.kind === 'chart' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="chart-dialog-title"><h2 id="chart-dialog-title">Set up a chart</h2><p>Labels, chart dimensions, and title can be edited in the note after insertion.</p><label className="modal-label">Chart type<select className="modal-input" value={chartType} data-testid="select-chart-type" onChange={(e) => setChartType(e.target.value)}><option value="bar">Bar</option><option value="line">Line</option><option value="donut">Donut</option></select></label><div className="field-grid"><label className="modal-label">Categories<input className="modal-input" type="number" min="2" max="10" value={chartCount} data-testid="input-chart-count" onChange={(e) => setChartCount(Number(e.target.value))} /></label><label className="modal-label">Width (px)<input className="modal-input" type="number" min="240" max="850" value={chartWidth} data-testid="input-chart-width" onChange={(e) => setChartWidth(Number(e.target.value))} /></label><label className="modal-label">Height (px)<input className="modal-input" type="number" min="120" max="600" value={chartHeight} data-testid="input-chart-height" onChange={(e) => setChartHeight(Number(e.target.value))} /></label></div><div className="modal-footer"><button className="quiet-btn" data-testid="button-cancel-chart" onClick={() => setModal(null)}>Cancel</button><button className="primary-btn" data-testid="button-confirm-chart" onClick={insertChart}><ChartColumn size={14} /> Insert chart</button></div></div></div>}
       {modal?.kind === 'profile' && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title"><h2 id="profile-dialog-title">Your local profile</h2><p>A little context for your notebook, stored only in this browser. No sensitive details needed.</p><div className="profile-avatar-row">{profile.avatar ? <img src={profile.avatar} alt={profile.avatarAlt || 'Profile avatar'} className="profile-avatar" /> : <div className="profile-avatar avatar-fallback"><ProfileGlyph size={24} /></div>}<button type="button" className="quiet-btn" data-testid="button-upload-avatar" onClick={() => avatarRef.current?.click()}>Choose a photo</button>{(profile.avatar || profile.avatarPreset) && <button type="button" className="quiet-btn" data-testid="button-remove-avatar" onClick={() => saveProfile({ avatar: '', avatarPreset: '' })}>Clear avatar</button>}</div><div className="avatar-choice-group" role="group" aria-label="Built-in profile avatars">{avatarChoices.map(({ id, label, Icon }) => <button type="button" key={id} className={`avatar-choice${profile.avatarPreset === id ? ' selected' : ''}`} aria-label={`Use ${label} avatar`} aria-pressed={profile.avatarPreset === id} data-testid={`button-avatar-preset-${id}`} onClick={() => saveProfile({ avatar: '', avatarPreset: id, avatarAlt: label })}><Icon size={20} /><span>{label}</span></button>)}</div><input ref={avatarRef} type="file" accept="image/*" className="file-input-hidden" aria-label="Upload profile avatar" data-testid="input-profile-avatar" onChange={(e) => { addAvatar(e.target.files?.[0]); e.currentTarget.value = ''; }} /><label className="modal-label" htmlFor="profile-name">Display name</label><input id="profile-name" className="modal-input" maxLength={50} value={profile.name} data-testid="input-profile-name" onChange={(e) => saveProfile({ name: e.target.value })} placeholder="What should we call you?" /><label className="modal-label" htmlFor="profile-role">Role (optional)</label><input id="profile-role" className="modal-input" maxLength={60} value={profile.role} data-testid="input-profile-role" onChange={(e) => saveProfile({ role: e.target.value })} placeholder="e.g. Front-end developer" /><label className="modal-label" htmlFor="profile-bio">Short bio</label><textarea id="profile-bio" className="modal-input" maxLength={240} rows={3} value={profile.bio} data-testid="input-profile-bio" onChange={(e) => saveProfile({ bio: e.target.value })} placeholder="A few words about what you like to make." /><label className="modal-label" htmlFor="profile-avatar-alt">Avatar description / alt text</label><input id="profile-avatar-alt" className="modal-input avatar-alt-input" maxLength={120} value={profile.avatarAlt} data-testid="input-profile-avatar-alt" onChange={(e) => saveProfile({ avatarAlt: e.target.value })} placeholder="Describe the image" /><div className="modal-footer"><button className="primary-btn" data-testid="button-done-profile" onClick={() => setModal(null)}>Done</button></div></div></div>}
      {toast && <div className="toast-message" role="status" data-testid="status-toast">{toast}</div>}
    </div>
  );
}

export default App;
