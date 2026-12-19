import type { CodeProject } from './live';

/** Run and download what the developer agent wrote. Everything happens in the visitor's browser: the server never runs code.
 *  The program runs in a new tab inside a sandboxed iframe (no allow-same-origin), so it cannot read HAI's storage or navigate HAI. */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.28.2/full/';

const escapeAttr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** JSON that is safe inside a <script> element. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** index.html with any sibling style.css / script.js the model linked put inline (the sandbox has no files to fetch). */
function webPage(project: CodeProject) {
  const file = (path: string) => project.files.find(item => item.path === path)?.content ?? null;
  let html = file(project.entry) ?? '';
  html = html.replace(/<link[^>]+href=["']([\w./-]+\.css)["'][^>]*>/gi, (tag, path) => {
    const css = file(path.replace(/^\.\//, ''));
    return css == null ? tag : `<style>\n${css}\n</style>`;
  });
  html = html.replace(/<script([^>]*)\ssrc=["']([\w./-]+\.js)["']([^>]*)>\s*<\/script>/gi, (tag, before, path, after) => {
    const js = file(path.replace(/^\.\//, ''));
    return js == null ? tag : `<script${before}${after}>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  });
  return html;
}

/** A small terminal that runs main.py with Pyodide (Python compiled to WebAssembly). input() waits for the visitor to type
 *  in the terminal itself (needs JSPI, Chrome 137+); older browsers fall back to a prompt dialog. */
function pythonPage(project: CodeProject) {
  const code = project.files.find(item => item.path === project.entry)?.content ?? '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root { color-scheme: light; --ink:#0b1530; --muted:#5b6b8c; --faint:#9aa8c4; --line:#d6e0f5; --mist:#eef3ff; --agent:#7c5cff; }
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; display: flex; flex-direction: column; background: #f7f9ff; font: 14px/1.6 'SF Mono', Menlo, Consolas, monospace; color: var(--ink); }
  header { display: flex; align-items: center; gap: 10px; padding: 10px 18px; border-bottom: 1px solid var(--line); background: #fff;
    font: 500 13px/normal -apple-system, 'Pretendard', 'Apple SD Gothic Neo', sans-serif; color: var(--muted); }
  header b { color: var(--ink); }
  header button { margin-left: auto; padding: 6px 14px; border: 1px solid var(--line); border-radius: 999px; background: #fff; font: inherit; color: var(--ink); cursor: pointer; }
  header button:hover { border-color: var(--agent); color: var(--agent); }
  #out { flex: 1; overflow: auto; margin: 0; padding: 18px 22px 40px; white-space: pre-wrap; word-break: break-word; }
  .err { color: #d93a44; } .sys { color: var(--faint); } .you { color: var(--agent); font-weight: 600; }
  .ask { display: inline-flex; } .ask input { min-width: 240px; border: 0; border-bottom: 2px solid var(--agent); outline: 0; background: transparent; font: inherit; color: var(--agent); }
</style></head><body>
<header><span>🐍 <b>main.py</b> · 브라우저 속 파이썬</span><button id="again" hidden>↻ 다시 실행</button></header>
<pre id="out"><span class="sys">파이썬을 준비하는 중… (처음 한 번은 몇 초 걸려요)</span>
</pre>
<script src="${PYODIDE}pyodide.js"></script>
<script>
const CODE = ${scriptJson(code)};
const out = document.getElementById('out'), again = document.getElementById('again');
const write = (text, cls) => { const span = document.createElement('span'); if (cls) span.className = cls; span.textContent = text; out.appendChild(span); out.scrollTop = out.scrollHeight; };
let tail = '';
const print = text => { write(text + '\\n'); tail = (tail + text + '\\n').slice(-400); };
function ask() {
  return new Promise(resolve => {
    const wrap = document.createElement('span'), field = document.createElement('input');
    wrap.className = 'ask'; wrap.appendChild(field); out.appendChild(wrap); field.focus(); out.scrollTop = out.scrollHeight;
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      wrap.remove(); write(field.value + '\\n', 'you'); resolve(field.value);
    });
  });
}
globalThis.haiAsk = ask;
let pyodide;
async function run() {
  again.hidden = true;
  try {
    pyodide = pyodide || await loadPyodide({ indexURL: '${PYODIDE}' });
    out.textContent = '';
    const decoder = new TextDecoder();
    pyodide.setStdout({ write: bytes => { const text = decoder.decode(bytes, { stream: true }); write(text); tail = (tail + text).slice(-400); return bytes.length; } });
    pyodide.setStderr({ batched: text => write(text + '\\n', 'err') });
    // Older browsers (no JSPI): input() falls back to a prompt dialog that shows the last lines printed.
    pyodide.setStdin({ stdin: () => { const value = window.prompt(tail.trim().split('\\n').slice(-6).join('\\n') || '입력'); if (value === null) return null; write(value + '\\n', 'you'); tail = ''; return value; } });
    pyodide.globals.set('HAI_CODE', CODE);
    await pyodide.runPythonAsync(\`
import builtins, sys
from pyodide.ffi import can_run_sync, run_sync
from js import haiAsk
_hai_plain_input = builtins.input
def _hai_input(prompt=''):
    if not can_run_sync():
        return _hai_plain_input(prompt)
    print(prompt, end='')
    sys.stdout.flush()
    return run_sync(haiAsk())
builtins.input = _hai_input
try:
    exec(compile(HAI_CODE, 'main.py', 'exec'), {'__name__': '__main__'})
except SystemExit:
    pass
except (EOFError, KeyboardInterrupt):
    print('\\\\n(입력이 취소되어 종료했어요)')
\`);
    write('\\n— 프로그램이 끝났어요 —\\n', 'sys');
  } catch (error) {
    write('\\n' + String(error && error.message || error) + '\\n', 'err');
  }
  again.hidden = false;
}
again.onclick = () => { out.textContent = ''; tail = ''; run(); };
run();
</script></body></html>`;
}

/** The new tab: a plain HAI frame (no script of its own) around the sandboxed program. */
export function runProject(project: CodeProject) {
  const inner = project.kind === 'python' ? pythonPage(project) : webPage(project);
  const shell = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeHtml(project.title)} · HAI</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  * { box-sizing: border-box; } html, body { height: 100%; margin: 0; }
  body { display: flex; flex-direction: column; background: linear-gradient(180deg, #e9efff, #f7f9ff); font: 14px/1.5 -apple-system, 'Pretendard', 'Apple SD Gothic Neo', sans-serif; color: #0b1530; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 20px; }
  header i { width: 10px; height: 10px; border-radius: 50%; background: #a88bff; box-shadow: 0 0 0 4px #a88bff33; }
  header b { font-size: 15px; } header span { color: #5b6b8c; font-size: 13px; }
  header small { margin-left: auto; padding: 5px 12px; border-radius: 999px; background: #fff; border: 1px solid #d6e0f5; color: #5b6b8c; font-size: 12px; }
  iframe { flex: 1; margin: 0 16px 16px; border: 1px solid #fff; border-radius: 16px; background: #fff; box-shadow: 0 18px 44px -20px #1a40bf66; }
</style></head><body>
<header><i></i><b>${escapeHtml(project.title)}</b><span>HAI 개발자 에이전트가 만든 프로그램</span><small>🔒 안전한 샌드박스에서 실행 중</small></header>
<iframe title="${escapeAttr(project.title)}" sandbox="allow-scripts allow-modals allow-forms" srcdoc="${escapeAttr(inner)}"></iframe>
</body></html>`;
  const url = URL.createObjectURL(new Blob([shell], { type: 'text/html' }));
  window.open(url, '_blank');
}

// ---------- download: an uncompressed .zip (store method), so no library is needed ----------
const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files: { path: string; data: Uint8Array }[]) {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const file of files) {
    const name = encoder.encode(file.path), crc = crc32(file.data), size = file.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);  // UTF-8 names
    local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true); local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, file.data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true);
    entry.setUint16(12, time, true); entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true); entry.setUint32(20, size, true); entry.setUint32(24, size, true); entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' });
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadProject(project: CodeProject) {
  const encoder = new TextEncoder();
  const files = project.files.filter(file => file.content != null).map(file => ({ path: `${project.name}/${file.path}`, data: encoder.encode(file.content!) }));
  save(zip(files), `${project.name}.zip`);
}

export function downloadFile(path: string, content: string) {
  save(new Blob([content], { type: 'text/plain;charset=utf-8' }), path.split('/').pop() || 'file.txt');
}
