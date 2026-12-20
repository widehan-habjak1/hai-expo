import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, FormEvent, ReactNode, RefObject } from 'react';
import { COLORS, LABEL, SHORT, ask, forget, isLive, openPast, openResult, reset, stop, useLive } from '../lib/live';
import type { Agent, EventRow, Mission, Output, Past, Step, Visual } from '../lib/live';
import { ACCEPT, MAX_FILES, addFiles } from '../lib/attach';
import type { Attachment } from '../lib/attach';
import AgentBrowser from './AgentBrowser';
import AgentEditor from './AgentEditor';
import AgentNotebook from './AgentNotebook';
import AgentLayer from './AgentLayer';
import AnswerCard from './AnswerCard';
import type { Tab } from './Chrome';
import './Overview.css';

/** Figma “Asdahuka UI Design → HAI v3 (expo)”: 01 — Home (idle) and 02 — Chat (agents working). */
export const asset = (name: string) => `/hai-v3/${name}`;
const GITHUB = '깃허브 아이디 ( 여기에 입력 ) 의 저장소를 리뷰해 줘';
type Starter = { agent: string; label: string; prompt?: string };
const STARTERS: Starter[][] = [[
  { agent: 'school', label: '이번 주 파이썬 공부 계획 세워 줘', prompt: '선린인터넷고 1학년인데 이번 주 파이썬 공부 계획 세워 줘' },
  { agent: 'research', label: 'AI 에이전트 트렌드로 동아리 아이디어 3개', prompt: '요즘 AI 에이전트 트렌드를 조사해서 우리 동아리 프로젝트 아이디어 3개 추천해 줘' },
], [
  { agent: 'school', label: '수학 문제집 난이도별 추천', prompt: '고1 수학 문제집을 난이도별(기본·중급·심화)로 추천하고 공부 순서도 짜 줘' },
  { agent: 'developer', label: '내 깃허브 저장소 코드 리뷰' },
  { agent: 'research', label: '요즘 뜨는 개발 기술 조사', prompt: '고등학생 개발자가 지금 주목할 만한 기술 트렌드 3가지를 조사해 줘' },
]];

const since = (at: number, start: number) => {
  const seconds = Math.max(0, Math.round(at - start));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

export default function Overview({ onTab, startHome = false }: { onTab: (tab: Tab) => void; startHome?: boolean }) {
  const { state, offline, error } = useLive();
  const [draft, setDraft] = useState('');
  const [home, setHome] = useState(startHome);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = !!state?.busy;
  const mission = state?.mission ?? null;
  const agents = state?.agents ?? [];
  const mode = mission && !home ? 'chat' : 'home';

  /** From the home screen a request starts a new conversation; from the chat it continues the one on screen. */
  async function send(text = draft, files: Attachment[] = [], fresh = false) {
    const message = text.trim() || (files.length ? '첨부한 파일을 살펴보고 설명해 줘' : '');
    if (!message || busy || offline) return;
    setDraft('');
    setHome(false);
    await ask(message, files, { fresh });
  }
  function github() {
    setDraft(GITHUB);
    window.setTimeout(() => { const box = input.current; if (box) { box.focus(); box.setSelectionRange(8, 18); } }, 30);
  }

  return <section className="v3" data-mode={mode} aria-label="HAI 오버뷰">
    <div className="v3-bg" aria-hidden="true">
      <img className="v3-bg-home" src={asset('bg-home.svg')} width="1440" height="1024" alt="" />
      <img className="v3-bg-chat" src={asset('bg-chat.svg')} width="1440" height="1024" alt="" />
    </div>
    <Nav busy={busy} offline={offline} agents={agents} onTab={onTab} onHome={() => { setHome(true); setDraft(''); }} onReset={() => {
      if (!window.confirm('대화와 메모리를 모두 지우고 새 관람객 모드로 시작할까요?')) return;
      setDraft(''); setHome(false); void reset();
    }} />
    {mode === 'home'
      ? <Home draft={draft} setDraft={setDraft} send={(text, files) => send(text, files, true)} github={github} input={input} busy={busy} offline={offline} memories={state?.memories.length ?? 0}
          log={state?.log ?? []} onOpen={past => { openPast(past); setHome(false); }} />
      : <Chat mission={mission!} thread={state?.thread ?? []} thumbs={state?.thumbs ?? {}} agents={agents} events={state?.events ?? []} busy={busy} draft={draft} setDraft={setDraft} send={send} input={input}
          memories={state?.memories ?? []} onHome={() => setHome(true)} />}
    {mode === 'chat' && <AgentLayer agents={agents} busy={busy} browsing={mission ? mission.steps.filter(step => step.code || step.study || (!mission.desk && step.browse?.length)).map(step => step.agent) : []} />}
    {(error || (state && !state.ready)) && <p className="v3-error" role="alert">{error || 'OPENAI_API_KEY 가 설정되지 않았어요. .env 파일을 확인해 주세요.'}</p>}
  </section>;
}

export function Nav({ busy, offline, agents, onTab, onReset, onHome, active = 'overview' }: {
  busy: boolean; offline: boolean; agents: Agent[]; onTab: (tab: Tab) => void; onReset: () => void; onHome: () => void; active?: Tab;
}) {
  const specialists = agents.filter(agent => agent.id !== 'core');
  const running = specialists.filter(agent => isLive(agent.state)).length;
  const status = offline ? { tone: 'red', label: '백엔드 연결 끊김' }
    : busy ? { tone: 'core', label: `오케스트레이션 중 · ${running}/${specialists.length} 작업` } : { tone: 'green', label: '코어 온라인' };
  return <header className="v3-nav">
    <button type="button" className="v3-brand" onClick={onHome} aria-label="HAI 처음 화면으로">
      <span className="v3-logo"><img src={asset('hai-mark.png')} width="40" height="40" alt="" /></span>
      <span className="v3-wordmark"><strong>HAI</strong><small>할림이의 AI 에이전트</small></span>
    </button>
    <nav className="v3-tabs" aria-label="주요 메뉴">
      <button type="button" aria-current={active === 'overview' ? 'page' : undefined} onClick={() => onTab('overview')}>오버뷰</button>
      <button type="button" aria-current={active === 'agents' ? 'page' : undefined} onClick={() => onTab('agents')}>에이전트</button>
    </nav>
    <div className="v3-actions">
      <span className="v3-chip v3-chip-dark" data-tone={status.tone}><i aria-hidden="true" />{status.label}</span>
      <button type="button" className="v3-reset" disabled={busy} onClick={onReset}>새로 시작</button>
    </div>
  </header>;
}

/* ---------- 01 — Home ---------- */

function Home({ draft, setDraft, send, github, input, busy, offline, memories, log, onOpen }: {
  draft: string; setDraft: (value: string) => void; send: (text?: string, files?: Attachment[]) => Promise<void>; github: () => void;
  input: RefObject<HTMLTextAreaElement | null>; busy: boolean; offline: boolean; memories: number;
  log: Past[]; onOpen: (past: Past) => void;
}) {
  return <main className="v3-home">
    <h1 className="v3-headline">
      <span>무엇이든 물어보세요,</span>
      <span className="v3-headline-2"><em>HAI</em> 와 함께 풀어요</span>
    </h1>
    <p className="v3-sub">질문 하나면 충분해요. HAI 코어가 필요한 전문 에이전트를 불러<br />조사하고, 계획하고, 답을 깔끔하게 정리해 드려요.</p>
    <Composer variant="hero" draft={draft} setDraft={setDraft} send={send} input={input} disabled={busy || offline}
      placeholder="무엇을 도와드릴까요? 예) 이번 주 파이썬 공부 계획 세워 줘">
      <span className="v3-tool" style={{ '--dot': COLORS.core } as CSSProperties}><i />자동 팀 구성</span>
      <span className="v3-tool" style={{ '--dot': COLORS.school } as CSSProperties}><i />대화 메모리 켜짐{memories ? ` · ${memories}` : ''}</span>
      <span className="v3-tool" style={{ '--dot': '#9aa8c4' } as CSSProperties}><i />한국어</span>
    </Composer>
    <div className="v3-starters">
      <p>이렇게 시작해 보세요</p>
      {STARTERS.map((row, index) => <div key={index}>
        {row.map((starter, column) => <button key={starter.label} type="button" className="v3-starter" disabled={busy || offline}
          style={{ '--dot': COLORS[starter.agent], '--i': index * 2 + column } as CSSProperties}
          onClick={() => starter.prompt ? void send(starter.prompt) : github()}><i aria-hidden="true" />{starter.label}</button>)}
      </div>)}
    </div>
    {log.length ? <Recent log={log} onOpen={onOpen} busy={busy} />
      : <p className="v3-footnote">화면의 모든 상태는 백엔드에서 실제로 일어난 이벤트예요.</p>}
  </main>;
}

const ago = (at: number) => {
  const minutes = Math.round((Date.now() / 1000 - at) / 60);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}시간 전`;
  return new Date(at * 1000).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
};
const firstLine = (text = '') => text.replace(/[#*>`|_-]/g, ' ').split('\n').map(line => line.trim()).find(Boolean) ?? '';

/** 최근 대화: this visitor's finished conversations (kept in this browser). Click to reopen one. */
function Recent({ log, onOpen, busy }: { log: Past[]; onOpen: (past: Past) => void; busy: boolean }) {
  return <section className="v3-recent" aria-label="최근 대화">
    <p>최근 대화 <span>{log.length}</span></p>
    <ul>
      {log.slice(0, 8).map((past, index) => {
        const mission = past.mission;
        const agents = mission.agents?.length ? mission.agents : ['core'];
        return <li key={past.id} style={{ '--i': index } as CSSProperties}>
          <button type="button" disabled={busy} onClick={() => onOpen(past)} title={mission.prompt}>
            <span className="v3-recent-meta">
              <span className="v3-recent-dots" aria-hidden="true">{agents.map(id => <i key={id} style={{ background: COLORS[id] }} />)}</span>
              {agents.map(id => SHORT[id] ?? id).join(' · ')}
              {!!past.thread?.length && <em className="v3-recent-turns">{past.thread.length + 1}턴</em>}
              <time>{mission.stopped ? '멈춤 · ' : ''}{ago(past.at)}</time>
            </span>
            <strong>{mission.intent ?? mission.prompt}</strong>
            <small>{firstLine(mission.answer) || mission.prompt}</small>
          </button>
        </li>;
      })}
    </ul>
  </section>;
}

/* ---------- Composer (hero + dock) ---------- */

type Recognition = { lang: string; interimResults: boolean; start: () => void; stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null };
const Speech = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

export function Composer({ variant, draft, setDraft, send, input, disabled, placeholder, children, busy = false }: {
  variant: 'hero' | 'dock'; draft: string; setDraft: (value: string) => void; send: (text?: string, files?: Attachment[]) => Promise<void>;
  input: RefObject<HTMLTextAreaElement | null>; disabled: boolean; placeholder: string; children?: ReactNode; busy?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [problem, setProblem] = useState('');
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!busy) setStopping(false); }, [busy]);
  useEffect(() => { if (!problem) return; const timer = window.setTimeout(() => setProblem(''), 5000); return () => window.clearTimeout(timer); }, [problem]);
  const recognition = useRef<Recognition | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); recognition.current?.stop(); };
  }, [input]);
  const canSend = !disabled && !reading && (!!draft.trim() || files.length > 0);
  async function attach(list: Iterable<File>) {
    const picked = [...list];
    if (!picked.length) return;
    setReading(true);
    const result = await addFiles(files, picked);
    setFiles(result.files);
    setProblem(result.problem);
    setReading(false);
    input.current?.focus();
  }
  function go() {
    if (!canSend) return;
    const sending = files;
    setFiles([]);
    void send(undefined, sending);
  }
  function submit(event: FormEvent) { event.preventDefault(); go(); }
  function listen() {
    if (!Speech) return;
    if (listening) { recognition.current?.stop(); return; }
    const rec = new Speech();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.onresult = event => setDraft(Array.from(event.results).map(result => result[0].transcript).join(''));
    rec.onend = () => setListening(false);
    recognition.current = rec;
    setListening(true);
    rec.start();
  }
  const field = <textarea ref={input} rows={1} maxLength={4000} value={draft} aria-label="HAI 에게 요청하기" placeholder={placeholder} disabled={disabled && variant === 'dock'}
    onChange={event => setDraft(event.target.value)}
    onPaste={event => { const pasted = [...event.clipboardData.files]; if (pasted.length) { event.preventDefault(); void attach(pasted); } }}
    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); go(); } }} />;
  const sendButton = <button type="submit" className="v3-send" disabled={!canSend} aria-label="보내기">
    <svg viewBox="0 0 44 44" width="22" height="22" aria-hidden="true"><path d="M13 13.5L32 22L13 30.5L16.5 22L13 13.5Z" fill="currentColor" /></svg>
  </button>;
  const stopButton = <button type="button" className="v3-stop" disabled={stopping} aria-label="에이전트 작업 멈추기"
    onClick={() => { setStopping(true); void stop(); }}>
    <i aria-hidden="true" />{stopping ? '멈추는 중…' : '멈추기'}
  </button>;
  const attachButton = <button type="button" className={variant === 'hero' ? 'v3-tool v3-add' : 'v3-attach'} disabled={(disabled && variant === 'dock') || files.length >= MAX_FILES}
    aria-label="사진 · 파일 첨부" title="사진 · 파일 첨부 (끌어다 놓거나 붙여 넣어도 돼요)" onClick={() => picker.current?.click()}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  </button>;
  const hidden = <input ref={picker} type="file" multiple accept={ACCEPT} hidden onChange={event => { void attach(event.target.files ?? []); event.target.value = ''; }} />;
  const strip = (files.length > 0 || reading || problem) && <div className="v3-files" aria-live="polite">
    {files.map(file => <span key={file.id} className="v3-file" data-kind={file.kind} title={file.name}>
      {file.thumb ? <img src={file.thumb} alt="" /> : <i aria-hidden="true">{file.kind === 'pdf' ? 'PDF' : '</>'}</i>}
      <span>{file.name}</span>
      <button type="button" aria-label={`${file.name} 빼기`} onClick={() => setFiles(list => list.filter(item => item.id !== file.id))}>×</button>
    </span>)}
    {reading && <span className="v3-file v3-file-wait">파일을 읽는 중…</span>}
    {problem && <small className="v3-file-problem" role="alert">{problem}</small>}
  </div>;
  const drop = {
    onDragOver: (event: DragEvent) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); },
    onDrop: (event: DragEvent) => { event.preventDefault(); setDragging(false); if (!(disabled && variant === 'dock')) void attach(event.dataTransfer.files); },
  };
  if (variant === 'dock') return <form className="v3-dock" data-busy={disabled || undefined} data-drag={dragging || undefined} onSubmit={submit} {...drop}>
    {hidden}{attachButton}{strip}{field}{busy ? stopButton : sendButton}
  </form>;
  return <form className="v3-composer" data-drag={dragging || undefined} onSubmit={submit} {...drop}>
    {strip}
    {field}
    {hidden}
    <div className="v3-tools">
      {attachButton}
      {children}
      <span className="v3-grow" />
      {Speech && <button type="button" className="v3-mic" data-on={listening || undefined} aria-label={listening ? '듣기 멈추기' : '말로 입력하기'} onClick={listen}>
        <img src={asset('icon-mic.svg')} width="40" height="40" alt="" />
      </button>}
      {sendButton}
    </div>
  </form>;
}

/* ---------- 02 — Chat ---------- */

const clockShort = (at: number) => new Date(at * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
const HAI_AVATAR = <span className="v3-logo v3-logo-lg"><img src={asset('hai-mark.png')} width="44" height="44" alt="" /></span>;

function UserMessage({ mission, thumbs, time }: { mission: Mission; thumbs: Record<string, string>; time: string }) {
  return <Message avatar={<span className="v3-avatar-me">나</span>} time={time}>
    <p className="v3-said">{mission.prompt}</p>
    {!!mission.files?.length && <div className="v3-files v3-files-sent">
      {mission.files.map(file => <span key={file.name} className="v3-file" data-kind={file.kind} title={file.name}>
        {thumbs[file.name] ? <img src={thumbs[file.name]} alt="" /> : <i aria-hidden="true">{file.kind === 'pdf' ? 'PDF' : file.kind === 'image' ? '🖼' : '</>'}</i>}
        <span>{file.name}</span>
      </span>)}
    </div>}
  </Message>;
}

/** An earlier turn of this conversation: the request, what the agents made (their windows, finished) and HAI's answer. */
function PastTurn({ mission, thumbs }: { mission: Mission; thumbs: Record<string, string> }) {
  const work = mission.steps.filter(step => step.agent !== 'core');
  return <div className="v3-past-turn">
    <UserMessage mission={mission} thumbs={thumbs} time={clockShort(mission.started)} />
    {work.map(step => <AgentMessage key={step.agent} step={step} desk={!!mission.desk} busy={false} time="" />)}
    {mission.answer && <Message avatar={HAI_AVATAR} time="">
      <AnswerCard text={mission.answer} prompt={mission.prompt} accent="#2f6bff" work={work} check={mission.check}
        route={mission.agents?.length ? `HAI 코어 → ${mission.agents.map(id => work.find(step => step.agent === id)?.title ?? id).join(' · ')}` : 'HAI 코어'} />
      {!!mission.results?.length && <Results results={mission.results} />}
    </Message>}
  </div>;
}

function Chat({ mission, thread, thumbs, agents, events, busy, draft, setDraft, send, input, memories, onHome }: {
  mission: Mission; thread: Mission[]; thumbs: Record<string, string>; agents: Agent[]; events: EventRow[]; busy: boolean; draft: string; setDraft: (value: string) => void;
  send: (text?: string, files?: Attachment[]) => Promise<void>; input: RefObject<HTMLTextAreaElement | null>; memories: { id: string; text: string }[]; onHome: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<'' | 'memory' | 'events' | 'more'>('');
  const steps = mission.steps;
  const work = steps.filter(step => step.agent !== 'core');
  const core = agents.find(agent => agent.id === 'core');
  const done = steps.filter(step => step.state === 'completed').length;
  const percent = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const failed = steps.some(step => step.state === 'error');
  // Each agent window reports while it still plays its work back; HAI's answer waits until they have all finished.
  const [playing, setPlaying] = useState<Record<string, boolean>>({});
  const report = useCallback((key: string, on: boolean) => setPlaying(current => (!!current[key] === on ? current : { ...current, [key]: on })), []);
  const holding = Object.entries(playing).some(([key, on]) => on && key.startsWith(`${mission.started}:`));
  const answer = mission.stopped || !holding ? mission.answer : undefined;
  const visual: Visual = mission.stopped ? 'error' : answer ? 'completed' : failed && !busy ? 'error' : busy ? 'working' : 'completed';
  const ours = events.filter(event => event.at >= mission.started - 1);
  const at = (name: string, agent?: string) => {
    const hit = [...ours].reverse().find(event => event.name === name && (!agent || event.agent === agent));
    return hit ? since(hit.at, mission.started) : '';
  };
  const byId = (id: string) => agents.find(agent => agent.id === id);

  const browsing = steps.some(step => isLive(step.state) && (step.code || step.study || (!mission.desk && step.browse?.length)));
  const signature = `${steps.map(step => `${step.state}:${step.browse?.length ?? 0}:${step.code ? 1 : 0}${step.study ? 1 : 0}`).join()}|${answer?.length ?? 0}`;
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    // While an agent browses or codes in its in-page window, keep that window in view; otherwise follow the newest message.
    const browser = browsing ? box.querySelector<HTMLElement>('.aed, .anb, .abr') : null;
    if (browser) {
      const top = browser.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTo({ top: Math.max(0, top - (box.clientHeight - browser.offsetHeight) / 2), behavior: 'smooth' });
    } else box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [signature, browsing]);

  return <main className="v3-chat">
    <div className="v3-column">
      <header className="v3-mission">
        <small>현재 미션</small>
        <h1>{mission.intent ?? mission.prompt}</h1>
        <span className="v3-chip v3-chip-light" data-tone={visual === 'working' ? 'core' : visual === 'error' ? 'red' : 'green'}><i aria-hidden="true" />{mission.stopped ? '멈춤' : LABEL[visual]}</span>
      </header>
      <div className="v3-transcript" ref={scroller}>
        {thread.map(past => <PastTurn key={past.started} mission={past} thumbs={thumbs} />)}
        {thread.length > 0 && <p className="v3-turn-divider"><span>이어서 · {clockShort(mission.started)}</span></p>}
        <UserMessage mission={mission} thumbs={thumbs} time="00:00" />
        <Message avatar={<span className="v3-logo v3-logo-lg"><img src={asset('hai-mark.png')} width="44" height="44" alt="" /></span>} time={at('agent.assigned') || at('task.received')}>
          {mission.intent ? <>
            <p className="v3-core-said">{work.length > 1 ? `알겠어요. 에이전트 ${work.length}명에게 나눠 맡길게요.` : work.length ? `알겠어요. ${SHORT[work[0].agent]} 에이전트에게 맡길게요.` : '알겠어요. 바로 답해 드릴게요.'}</p>
            {!!work.length && <div className="v3-handoffs">
              {work.map(step => <span key={step.agent} className="v3-handoff" style={{ '--agent': COLORS[step.agent] } as CSSProperties}><i />{byId(step.agent)?.name ?? step.title} 호출</span>)}
            </div>}
            {!!work.length && <p className="v3-said">{work.length > 1 ? `${work.map(step => SHORT[step.agent]).join(' · ')} 에이전트가 동시에 일하고,` : `${SHORT[work[0].agent]} 에이전트가 먼저 살펴보고,`}<br />코어가 결과를 검증해 하나로 묶어 드려요.</p>}
          </> : <><p className="v3-core-said">요청을 이해하는 중이에요</p><Typing color={COLORS.core} /></>}
        </Message>
        {work.map(step => <AgentMessage key={step.agent} step={step} agent={byId(step.agent)} desk={!!mission.desk} busy={busy} report={report} turn={mission.started} time={at(step.state === 'completed' ? 'agent.completed' : 'agent.working', step.agent)} />)}
        {answer ? <Message avatar={<span className="v3-logo v3-logo-lg"><img src={asset('hai-mark.png')} width="44" height="44" alt="" /></span>} time={at('turn.finished')}>
          <AnswerCard text={answer} prompt={mission.prompt} accent="#2f6bff" work={work} check={mission.check}
            route={mission.agents?.length ? `HAI 코어 → ${mission.agents.map(id => byId(id)?.name ?? id).join(' · ')}` : 'HAI 코어'} />
          {!!mission.results?.length && <Results results={mission.results} />}
        </Message> : (holding && mission.answer || busy && steps[steps.length - 1]?.state === 'working') && <Message avatar={<span className="v3-logo v3-logo-lg"><img src={asset('hai-mark.png')} width="44" height="44" alt="" /></span>} time="">
          <p className="v3-said">{core?.detail || '결과를 검증하고 종합하는 중'}</p><Typing color={COLORS.core} />
        </Message>}
      </div>
    </div>

    <Timeline steps={steps} agents={agents} percent={percent} done={done} />
    <Composer variant="dock" draft={draft} setDraft={setDraft} send={send} input={input} disabled={busy} busy={busy}
      placeholder={busy ? '에이전트가 작업 중이에요 · 언제든 멈출 수 있어요' : '이어서 물어보기…  (Enter 로 보내기)'} />

    <nav className="v3-side" aria-label="보조 메뉴">
      {([['memory', '대화 메모리'], ['events', '이벤트'], ['more', '더 보기']] as const).map(([id, label]) =>
        <button key={id} type="button" aria-label={label} aria-expanded={panel === id} onClick={() => setPanel(current => current === id ? '' : id)}>
          <img src={asset(`action-${id}.svg`)} width="80" height="80" alt="" />
        </button>)}
      {panel && <div className="v3-pop" data-panel={panel}>
        {panel === 'memory' && <><h2>대화 메모리 <span>{memories.length}개</span></h2>
          {memories.length ? <ul>{memories.slice(0, 12).map(memory => <li key={memory.id}><span>{memory.text}</span>
            <button type="button" className="v3-forget" aria-label={`${memory.text} 잊기`} title="잊기" onClick={() => forget(memory.id)}>✕</button></li>)}</ul>
            : <p>대화하면서 알게 된 사실(이름, 학교, 관심사 등)이 여기에 기억돼요.</p>}</>}
        {panel === 'events' && <><h2>이벤트 <span>LIVE</span></h2>
          {ours.length ? <ol>{ours.slice(0, 8).map(event => <li key={event.id} style={{ '--agent': COLORS[event.agent] ?? COLORS.core } as CSSProperties}>
            <b>{since(event.at, mission.started)}</b><span>{event.name}</span><small>{event.detail}</small></li>)}</ol> : <p>아직 이벤트가 없어요.</p>}</>}
        {panel === 'more' && <div className="v3-more">
          <button type="button" disabled={busy} onClick={onHome}>홈 화면으로</button>
        </div>}
      </div>}
    </nav>
  </main>;
}

function Message({ avatar, time, children }: { avatar: ReactNode; time: string; children: ReactNode }) {
  return <article className="v3-msg">{avatar}<div className="v3-msg-body">{children}</div><time>{time}</time></article>;
}

const RESULT_LABEL: Partial<Record<Output['kind'], string>> = { doc: '결과 페이지 열기', folder: '프로젝트 폴더 열기' };

/** Under HAI's short answer: buttons that bring each agent's full result page back to the front. */
function Results({ results }: { results: Output[] }) {
  const [opened, setOpened] = useState<string | null>(null);
  const open = async (path: string) => { if (await openResult(path)) { setOpened(path); window.setTimeout(() => setOpened(null), 1600); } };
  return <div className="v3-results" aria-label="에이전트 결과 페이지">
    <p>👉 자세한 내용은 <b>에이전트의 결과 페이지</b>에서 확인하세요</p>
    {results.map(result => <button key={result.open} type="button" data-kind={result.kind} onClick={() => void open(result.open!)}>
      <i aria-hidden="true">{ICON[result.kind]}</i>
      <span><b>{result.label}</b><small>{opened === result.open ? '✓ 열었어요' : RESULT_LABEL[result.kind] ?? '열기'} ↗</small></span>
    </button>)}
  </div>;
}

function Typing({ color }: { color: string }) {
  return <span className="v3-typing" style={{ '--agent': color } as CSSProperties} aria-label="작성 중"><i /><i /><i /></span>;
}

const ICON: Record<Output['kind'], string> = { search: '🔎', url: '🌐', file: '📄', folder: '📁', doc: '📊' };

function AgentMessage({ step, agent, time, desk, busy, report, turn }: {
  step: Step; agent?: Agent; time: string; desk: boolean; busy: boolean; report?: (key: string, on: boolean) => void; turn?: number;
}) {
  const live = isLive(step.state);
  const key = `${turn}:${step.agent}`;
  const onBrowse = useCallback((on: boolean) => report?.(`${key}:browse`, on), [report, key]);
  const onCode = useCallback((on: boolean) => report?.(`${key}:code`, on), [report, key]);
  const onStudy = useCallback((on: boolean) => report?.(`${key}:study`, on), [report, key]);
  // Play the agent's window while this turn runs, even if its step finished in the same stream chunk that brought the window.
  const fresh = live || busy;
  return <Message time={time} avatar={<span className="v3-avatar-agent" style={{ '--agent': COLORS[step.agent] } as CSSProperties} aria-hidden="true" />}>
    <p className="v3-said" data-visual={step.state}>
      <strong>{agent?.name ?? step.title}</strong> · {step.task ?? LABEL[step.state]}
    </p>
    {!!step.outputs?.length && <ul className="v3-outputs" aria-label="에이전트가 실제로 한 일">
      {step.outputs.map((output, index) => <li key={index} data-kind={output.kind} style={{ '--i': index } as CSSProperties}>
        <i aria-hidden="true">{ICON[output.kind]}</i>
        {output.open ? <button type="button" onClick={() => void openResult(output.open!)} title="이 Mac 에서 다시 열기">{output.label}</button>
          : output.href ? <a href={output.href} target="_blank" rel="noreferrer">{output.label}</a> : <span>{output.label}</span>}
      </li>)}
    </ul>}
    {!!step.browse?.length && !desk && <AgentBrowser tabs={step.browse} live={live} fresh={fresh} color={COLORS[step.agent]} onPlaying={onBrowse} />}
    {step.code && <AgentEditor project={step.code} live={live} fresh={fresh} color={COLORS[step.agent]} onPlaying={onCode} />}
    {step.study && <AgentNotebook note={step.study} live={live} fresh={fresh} color={COLORS[step.agent]} onPlaying={onStudy} />}
    {live ? <><small className="v3-agent-detail">{agent?.detail || LABEL[step.state]}</small><Typing color={COLORS[step.agent]} /></>
      : <small className="v3-agent-detail" data-visual={step.state}>{step.state === 'completed' ? '✓ ' : ''}{agent?.detail && step.state === agent.state ? agent.detail : LABEL[step.state]}</small>}
  </Message>;
}

function Timeline({ steps, agents, percent, done }: { steps: Step[]; agents: Agent[]; percent: number; done: number }) {
  const active = steps.findIndex(step => isLive(step.state));
  const label = (step: Step) => {
    if (step.agent === 'core') return step.title.replace('HAI 코어', '코어');
    const agent = agents.find(item => item.id === step.agent);
    return `${SHORT[step.agent]} · ${isLive(step.state) && agent?.detail ? agent.detail : LABEL[step.state]}`;
  };
  return <section className="v3-timeline" aria-label="실행 계획">
    <div className="v3-timeline-label"><strong>실행 계획</strong><small>PLAN {done}/{steps.length}</small></div>
    <ol>
      {steps.map((step, index) => <li key={`${step.agent}-${index}`} data-visual={step.state} data-active={index === active || undefined}
        style={{ '--agent': COLORS[step.agent] } as CSSProperties}>
        <i aria-hidden="true" />
        <span><b>{String(index + 1).padStart(2, '0')}</b>{label(step)}{step.state === 'completed' ? '  ✓' : ''}</span>
      </li>)}
    </ol>
    <span className="v3-percent">{percent}%</span>
  </section>;
}
