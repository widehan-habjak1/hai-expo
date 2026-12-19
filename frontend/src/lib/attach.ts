/** Photos and files the visitor attaches to a request. Read in the browser: photos are resized (so they fit the request
 *  limit on Vercel), text/code files are read as text, PDFs are sent as they are. Nothing is uploaded until 보내기. */
export type Attachment = { id: string; name: string; kind: 'image' | 'text' | 'pdf'; data: string; size: number; thumb?: string };

export const MAX_FILES = 4;
export const ACCEPT = 'image/*,.pdf,.txt,.md,.csv,.json,.py,.js,.ts,.tsx,.jsx,.html,.css,.java,.c,.cpp,.h,.go,.rs,.kt,.swift,.rb,.php,.sql,.yaml,.yml,.xml,.sh';
const TEXT = /\.(txt|md|csv|json|py|js|ts|tsx|jsx|html|css|java|c|cpp|h|go|rs|kt|swift|rb|php|sql|ya?ml|xml|sh)$/i;
const BUDGET = 4_000_000;  // all attachments together, as data URLs (Vercel accepts 4.5 MB per request)

async function shrink(file: File, side: number, quality: number) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';  // transparent PNGs become white, not black, as JPEG
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}

const asDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** Read one picked/dropped/pasted file, or throw a Korean message saying why it can't be attached. */
export async function prepare(file: File): Promise<Attachment> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const name = file.name || (file.type.startsWith('image/') ? '붙여 넣은 사진.png' : '파일');
  if (file.type.startsWith('image/')) {
    try {
      const data = await shrink(file, 1600, 0.85);
      return { id, name, kind: 'image', data, size: data.length, thumb: await shrink(file, 160, 0.7) };
    } catch {
      throw new Error(`${name}: 이 사진 형식은 읽을 수 없어요 (JPG · PNG · WebP 를 올려 주세요)`);
    }
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) {
    if (file.size > 3_000_000) throw new Error(`${name}: PDF 는 3MB 까지 올릴 수 있어요`);
    const data = (await asDataUrl(file)).replace(/^data:[^;]*;/, 'data:application/pdf;');
    return { id, name, kind: 'pdf', data, size: data.length };
  }
  if (TEXT.test(name) || file.type.startsWith('text/')) {
    if (file.size > 300_000) throw new Error(`${name}: 텍스트 파일은 300KB 까지 올릴 수 있어요`);
    const data = await file.text();
    return { id, name, kind: 'text', data, size: data.length };
  }
  throw new Error(`${name}: 사진, PDF, 텍스트·코드 파일만 올릴 수 있어요`);
}

/** Add files to the current list, keeping the count and total size limits. Returns the new list and any problems. */
export async function addFiles(current: Attachment[], files: Iterable<File>) {
  const next = [...current];
  const problems: string[] = [];
  for (const file of files) {
    if (next.length >= MAX_FILES) { problems.push(`한 번에 ${MAX_FILES}개까지 첨부할 수 있어요`); break; }
    try {
      const item = await prepare(file);
      if (next.reduce((sum, entry) => sum + entry.size, 0) + item.size > BUDGET) { problems.push(`${item.name}: 첨부 파일이 너무 커요 (모두 합쳐 3MB 정도까지)`); continue; }
      next.push(item);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { files: next, problem: problems[0] ?? '' };
}
