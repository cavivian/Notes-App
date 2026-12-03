export type NRect = { x: number; y: number; w: number; h: number };
export type NPoint = { x: number; y: number };
export type Annot = {
  id: string;
  page: number;
  type: 'highlight' | 'underline' | 'comment' | 'ink';
  color: string;
  rects?: NRect[];
  points?: NPoint[];
  x?: number;
  y?: number;
  width?: number;
  text?: string;
  quote?: string;
  created: number;
};
export type PdfFile = { id: string; name: string; data: ArrayBuffer };

const DB_NAME = 'blush-note-studio';
const FILES = 'pdf-files';
const NOTES = 'pdf-annotations';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(NOTES)) db.createObjectStore(NOTES, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open the PDF storage.'));
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export const putPdfFile = (file: PdfFile) => run(FILES, 'readwrite', (s) => s.put(file));
export const getPdfFile = (id: string) => run<PdfFile | undefined>(FILES, 'readonly', (s) => s.get(id));
export const putAnnotations = (id: string, annotations: Annot[]) => run(NOTES, 'readwrite', (s) => s.put({ id, annotations }));
export async function getAnnotations(id: string): Promise<Annot[]> {
  const record = await run<{ id: string; annotations: Annot[] } | undefined>(NOTES, 'readonly', (s) => s.get(id));
  return record?.annotations || [];
}
export async function deletePdf(id: string) {
  await run(FILES, 'readwrite', (s) => s.delete(id));
  await run(NOTES, 'readwrite', (s) => s.delete(id));
}

export function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export function base64ToBuffer(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
