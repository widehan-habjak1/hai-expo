import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { CodeFile, CodeProject } from '../lib/live';
import { downloadFile, downloadProject, runProject } from '../lib/runner';
import './AgentEditor.css';
import { useReportPlaying } from '../lib/playing';

/** 개발자 에이전트의 미니 에디터 (HAI 화면 안, VS Code 를 닮은 창).
 *  Types out the files the agent really wrote, as they arrive from the server; then the visitor can run the program in a
 *  sandboxed new tab or download it. Nothing here runs the code itself. */
const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

// ---------- a tiny syntax highlighter (enough to look like an editor, not a parser) ----------
type Token = [string | null, string];
const PY_KW = 'False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield';
const PY_FN = 'print|input|len|range|int|str|float|list|dict|set|tuple|enumerate|zip|sorted|min|max|sum|abs|round|open|isinstance';
const JS_KW = 'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|try|catch|finally|throw|typeof|instanceof|this|null|undefined|true|false|async|await|of|in';
const RULES: Record<string, { re: RegExp; kinds: string[] }> = {
  python: {
    re: new RegExp(`(#[^\\n]*)|("""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|[fFrRbB]?"(?:\\\\.|[^"\\\\\\n])*"?|[fFrRbB]?'(?:\\\\.|[^'\\\\\\n])*'?)|\\b(${PY_KW})\\b|\\b(${PY_FN})\\b|\\b(\\d+(?:\\.\\d+)?)\\b|\\b([A-Za-z_]\\w*)(?=\\()`, 'g'),
    kinds: ['com', 'str', 'kw', 'fn', 'num', 'call'],
  },
  html: {
    re: new RegExp(`(<!--[\\s\\S]*?(?:-->|$)|\\/\\*[\\s\\S]*?(?:\\*\\/|$)|(?<![:"'])\\/\\/[^\\n]*)|("(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?|\`[^\`]*\`?)|(<\\/?[A-Za-z][\\w-]*|\\/?>)|\\b(${JS_KW})\\b|\\b(\\d+(?:\\.\\d+)?(?:px|rem|em|%|s|ms|vh|vw)?)\\b|([A-Za-z_$][\\w$-]*)(?=\\s*\\()|([\\w-]+)(?==)`, 'g'),
    kinds: ['com', 'str', 'tag', 'kw', 'num', 'call', 'attr'],
  },
  markdown: {
    re: /(^#{1,6} [^\n]*)|(`[^`\n]*`?)|(\*\*[^*\n]+\*\*)|(^\s*(?:[-*]|\d+\.) )/gm,
    kinds: ['kw', 'str', 'call', 'num'],
  },
};
RULES.javascript = RULES.html;
RULES.css = RULES.html;

function highlight(text: string, lang: string): Token[][] {
  const rule = RULES[lang];
  const tokens: Token[] = [];
  if (rule) {
    let last = 0;
    rule.re.lastIndex = 0;
    for (let match = rule.re.exec(text); match; match = rule.re.exec(text)) {
      if (!match[0]) { rule.re.lastIndex += 1; continue; }
      const group = match.slice(1).findIndex(value => value !== undefined);
      if (match.index > last) tokens.push([null, text.slice(last, match.index)]);
      tokens.push([rule.kinds[group] ?? null, match[0]]);
      last = match.index + match[0].length;
    }
    if (last < text.length) tokens.push([null, text.slice(last)]);
  } else tokens.push([null, text]);
  const lines: Token[][] = [[]];
  for (const [kind, value] of tokens) {
    value.split('\n').forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines[lines.length - 1].push([kind, part]);
    });
  }
  return lines;
}

const BADGE: Record<string, [string, string]> = {
  python: ['py', '#3b77c4'], html: ['<>', '#e2662c'], markdown: ['M↓', '#4b8fe0'], javascript: ['JS', '#d8b31b'], css: ['#', '#7c5cff'], json: ['{}', '#c9a227'],
};
const LANG_NAME: Record<string, string> = { python: 'Python', html: 'HTML', markdown: 'Markdown', javascript: 'JavaScript', css: 'CSS', json: 'JSON' };
const Badge = ({ lang }: { lang: string }) => {
  const [label, color] = BADGE[lang] ?? ['·', '#9aa8c4'];
  return <i className="aed-badge" style={{ color }} aria-hidden="true">{label}</i>;
};

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export default function AgentEditor({ project, live, fresh = live, color, onPlaying }: { project: CodeProject; live: boolean; fresh?: boolean; color: string; onPlaying?: (playing: boolean) => void }) {
  const files = project.files;
  const ready = (file?: CodeFile) => file?.content != null;
  // A conversation reopened later shows everything at once; a live one types each file as it arrives.
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState(() => (fresh ? 0 : Infinity));
  const [playing, setPlaying] = useState(fresh);
  useReportPlaying(playing, onPlaying);
  const latest = useRef({ project, live });
  latest.current = { project, live };
  const frame = useRef<HTMLDivElement>(null);
  const code = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!playing) return;
    let cancelled = false;
    (async () => {
      for (let index = 0; index < latest.current.project.files.length && !cancelled; index += 1) {
        setAt(index); setTyped(0);
        while (!cancelled && !ready(latest.current.project.files[index]) && latest.current.live) await wait(250);
        const text = latest.current.project.files[index]?.content;
        if (cancelled || text == null) break;
        const seconds = index === 0 ? Math.min(9, 2.5 + text.length / 900) : 2.2;
        const tick = 33;
        for (let shown = 0; shown < text.length && !cancelled;) {
          const step = Math.max(1, Math.ceil(text.length / ((seconds * 1000) / tick))) * (latest.current.live ? 1 : 4);  // hurry once the turn is over
          shown = Math.min(text.length, shown + step);
          setTyped(shown);
          await wait(tick);
        }
        await wait(500);
      }
      if (!cancelled) { setAt(0); setTyped(Infinity); setPlaying(false); setCursor(null); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const file = files[at];
  const text = file?.content ?? '';
  const visible = text.slice(0, typed);
  const lines = useMemo(() => highlight(visible, file?.lang ?? 'text'), [visible, file?.lang]);
  const typing = playing && ready(file) && typed < text.length;

  // keep the caret in view and the agent's I-beam on it
  useLayoutEffect(() => {
    if (!playing || !frame.current || !code.current) return;
    const caret = frame.current.querySelector<HTMLElement>('.aed-caret');
    if (!caret) { setCursor(null); return; }
    const box = code.current, top = caret.offsetTop;
    if (top > box.scrollTop + box.clientHeight - 48 || top < box.scrollTop) box.scrollTop = Math.max(0, top - box.clientHeight * 0.55);
    const outer = frame.current.getBoundingClientRect(), spot = caret.getBoundingClientRect();
    setCursor({ x: spot.left - outer.left + 4, y: spot.top - outer.top + spot.height / 2 });
  }, [typed, at, playing]);
  useEffect(() => { if (!playing && code.current) code.current.scrollTop = 0; }, [playing, at]);

  const entry = files.find(item => item.path === project.entry);
  const runnable = ready(entry);
  const status = !ready(file) ? `${file?.path ?? ''} 코드를 생성하는 중…` : typing ? `${file.path} 작성 중` : playing ? '다음 파일 준비 중' : '프로젝트 완성';
  const lastLine = visible.split('\n');

  return <div className="aed" ref={frame} style={{ '--agent': color } as CSSProperties} aria-label="개발자 에이전트의 에디터">
    <div className="aed-title">
      <span className="aed-dots" aria-hidden="true"><i /><i /><i /></span>
      <span className="aed-name"><b>{project.name}</b> — HAI Code</span>
      <span className="aed-mode">{project.kind === 'python' ? '🐍 Python' : '🌐 Web'}</span>
    </div>
    <div className="aed-body">
      <nav className="aed-activity" aria-hidden="true">
        <span data-on="true"><Icon><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></Icon></span>
        <span><Icon><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></Icon></span>
        <span><Icon><circle cx="6" cy="6" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 8v8M18 10c0 4-6 3-10 7" /></Icon></span>
        <span><Icon><path d="M7 5v14l11-7z" /></Icon></span>
      </nav>
      <aside className="aed-side">
        <small>탐색기</small>
        <p className="aed-folder">⌄ {project.name.toUpperCase()}</p>
        <ul>
          {files.map((item, index) => <li key={item.path}>
            <button type="button" aria-current={index === at || undefined} disabled={playing} onClick={() => setAt(index)} title={item.purpose}>
              <Badge lang={item.lang} /><span>{item.path}</span>
              {!ready(item) ? <em className="aed-spin" aria-label="생성 중" /> : playing && index === at && typing ? <em className="aed-dot" aria-label="작성 중" /> : null}
            </button>
          </li>)}
        </ul>
      </aside>
      <section className="aed-main">
        <div className="aed-tabs" role="tablist">
          {files.map((item, index) => <button key={item.path} type="button" role="tab" aria-selected={index === at} disabled={playing} onClick={() => setAt(index)}>
            <Badge lang={item.lang} /><span>{item.path}</span>{index === at && typing && <em className="aed-dot" />}
          </button>)}
        </div>
        <div className="aed-code" ref={code}>
          {!ready(file) ? <p className="aed-wait">{live ? <><em className="aed-spin" />코드를 생성하는 중… 완성되는 대로 여기에 써 내려가요</> : '이 파일은 만들지 못했어요.'}</p>
            : <div className="aed-lines">
              {lines.map((line, index) => <div className="aed-line" key={index}>
                <span className="aed-ln">{index + 1}</span>
                <code>{line.map(([kind, value], part) => kind ? <span key={part} className={`t-${kind}`}>{value}</span> : value)}
                  {playing && index === lines.length - 1 && <span className="aed-caret" />}</code>
              </div>)}
            </div>}
        </div>
      </section>
    </div>
    <div className="aed-status">
      <span>⎇ main</span>
      <span className="aed-status-agent">{playing && <em className="aed-spin aed-spin-light" />}HAI 개발자 에이전트 · {status}</span>
      <span className="aed-status-right">{ready(file) && `Ln ${playing ? lastLine.length : lines.length}, Col ${(playing ? lastLine[lastLine.length - 1].length : 0) + 1}`}</span>
      <span>UTF-8</span>
      <span>{LANG_NAME[file?.lang ?? ''] ?? 'Plain Text'}</span>
    </div>
    <div className="aed-actions">
      <button type="button" className="aed-run" disabled={!runnable} onClick={() => runProject(project)}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 5v14l11-7z" fill="currentColor" /></svg> 새 탭에서 실행
      </button>
      <button type="button" disabled={!runnable} onClick={() => downloadProject(project)}>⬇ 전체 다운로드 (.zip)</button>
      {ready(file) && !playing && <button type="button" className="aed-quiet" onClick={() => downloadFile(file.path, file.content!)}>{file.path} 받기</button>}
      <small>{project.kind === 'python' ? '브라우저 속 파이썬으로 실행돼요 · 내 컴퓨터에서는 python main.py' : '새 탭에서 바로 열려요 · 받은 뒤 index.html 을 열어도 돼요'}</small>
    </div>
    {cursor && typing && <span className="aed-cursor" style={{ left: cursor.x, top: cursor.y }} aria-hidden="true"><i /></span>}
  </div>;
}
