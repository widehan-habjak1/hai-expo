import { useSyncExternalStore } from 'react';
import type { Attachment } from './attach';

// Everything on screen comes from the expo backend's chat stream. The visitor's own memory, history and
// event log live in this browser (localStorage), so the app also works on serverless hosting (Vercel).
export type Visual = 'idle' | 'thinking' | 'working' | 'completed' | 'error';
export type Tone = 'subtle' | 'blue' | 'cyan' | 'amber' | 'green' | 'red';
export type Agent = {
  id: string; name: string; role: string; description: string; state: Visual; detail: string; task: string; pointer?: 'arrow' | 'text';
  runs: number; ok: number; avg_seconds: number | null;
};
/** Something an agent really did on the expo Mac: a search, a page it opened, a file or folder it wrote, a document. */
export type Output = { kind: 'search' | 'url' | 'file' | 'folder' | 'doc'; label: string; href?: string | null; open?: string | null };
/** A tab in the research agent's in-page browser: a search it really ran, and the page it clicked and read from it.
 *  results/page arrive after the query is typed; page null = nothing new to open in that search. */
export type BrowsePage = { url: string; title: string; host: string; paragraphs: string[]; summary?: boolean };
export type Browse = { kind: 'search'; query: string; results: { title: string; url: string; host: string }[] | null; page?: BrowsePage | null };
/** The developer agent's project, shown in its in-page editor. content arrives (null until then) as each file is written. */
export type CodeFile = { path: string; lang: string; purpose?: string; content: string | null };
export type CodeProject = { title: string; summary: string; name: string; kind: 'python' | 'web'; entry: string; run: string; files: CodeFile[] };
/** The school agent's study note, shown in its in-page notebook. quiz is null until the questions arrive. */
export type QuizItem = { q: string; choices: string[]; answer: string; explain: string };
export type StudyNote = {
  /** section names chosen for this request ("Day별 일정", "단어 테스트"…); missing → the default name */
  labels?: Partial<Record<'timetable' | 'strategy' | 'books' | 'quiz', string>>;
  title: string; level: string; goal: string; dday: { date: string; label: string } | null;
  timetable: { days: string[]; rows: { time: string; cells: string[] }[] } | null;
  /** a Day-by-day plan (Day 1 … Day N, e.g. the schedule in an uploaded photo): each day's tasks as written; replaces the hour grid */
  days?: { day: string; date: string; tasks: string[] }[];
  strategy: { title: string; detail: string }[]; books: { level: '기본' | '중급' | '심화'; name: string; why: string; check: boolean }[];
  quiz: QuizItem[] | null;
};
export type Step = { agent: string; title: string; task?: string; state: Visual; final?: boolean; outputs?: Output[]; browse?: Browse[]; code?: CodeProject; study?: StudyNote;
  /** the agent's full result (markdown) and the sources it used, for the answer sheet */
  result?: string; sources?: { title: string; url: string }[] };
export type Mission = { prompt: string; started: number; memo?: string; notes?: string; files?: { name: string; kind: 'image' | 'text' | 'pdf' }[]; intent?: string; steps: Step[]; answer?: string; agents?: string[]; results?: Output[]; stopped?: boolean;
  /** HAI 코어's verification of this answer: exact calculations, today's facts searched, what it corrected */
  check?: { calc: number; search: string; fixed: string[] };
  /** true: agents really work in this Mac's Chrome/VS Code, so the page doesn't replay browsing in its own mini browser */
  desk?: boolean };
export type EventRow = { id: string; at: number; name: string; agent: string; detail: string; tone: Tone };
export type Memory = { id: string; text: string; at: number };
export type State = {
  busy: boolean; agents: Agent[]; mission: Mission | null; events: EventRow[]; memories: Memory[];
  stats: { turns: number; memories: number; runs: number }; model: string; ready: boolean; accessRequired: boolean;
  log: Past[];
  thumbs: Record<string, string>;
  /** earlier turns of the conversation on screen, oldest first (the current one is `mission`) */
  thread: Mission[];
};
type ServerAgent = Omit<Agent, 'runs' | 'ok' | 'avg_seconds'>;
type ServerState = {
  busy: boolean; agents: ServerAgent[]; mission: Mission | null; events: EventRow[];
  runs: { agent: string; ok: boolean; seconds: number }[]; memory_added: string[]; memory?: string[] | null;
  model?: string; ready?: boolean; access_required?: boolean;
};
type Saved = {
  memories: Memory[]; events: EventRow[]; history: { role: 'user' | 'assistant'; content: string }[];
  runs: Record<string, { runs: number; ok: number; seconds: number }>; turns: number; mission: Mission | null;
  log: Past[];
  /** earlier turns of the current conversation, oldest first, and that conversation's id (its 최근 대화 card) */
  thread?: Mission[]; chat?: string;
  /** small previews of photos the visitor attached, by file name (the server never keeps them) */
  thumbs?: Record<string, string>;
};
/** One finished conversation, kept in this browser for the 최근 대화 cards. */
export type Past = { id: string; at: number; mission: Mission; thread?: Mission[] };

export const COLORS: Record<string, string> = {
  core: '#65e6f2', research: '#5a8cff', school: '#5ce0ae', developer: '#a88bff', business: '#f6c66b', personal: '#40e0cc',
};
export const SHORT: Record<string, string> = {
  core: 'CORE', research: '리서치', school: '스쿨', developer: '개발자', business: '비즈니스', personal: '퍼스널',
};
export const LABEL: Record<Visual, string> = { idle: '대기', thinking: '생각 중', working: '작업 중', completed: '완료', error: '오류' };
export const TONE: Record<Visual, Tone> = { idle: 'subtle', thinking: 'blue', working: 'cyan', completed: 'green', error: 'red' };
export const isLive = (visual: Visual) => visual === 'thinking' || visual === 'working';

const KEY = 'hai-expo-session';
const CODE = 'hai-expo-code';
const empty = (): Saved => ({ memories: [], events: [], history: [], runs: {}, turns: 0, mission: null, log: [] });
function load(): Saved {
  try {
    const data: Saved = { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    if (!data.log.length && data.mission?.prompt) data.log = [{ id: 'first', at: data.mission.started, mission: data.mission }];  // before 최근 대화 existed
    return data;
  } catch { return empty(); }
}
let saved = load();
const persist = () => {
  for (let tries = 0; tries < 6; tries += 1) {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); return; } catch {
      if (saved.log.length <= 1) return;  // private mode, or nothing left to drop
      saved.log = saved.log.slice(0, Math.ceil(saved.log.length / 2));  // full: forget the oldest conversations first
    }
  }
};

let server: ServerState | null = null;
let meta = { model: '', ready: false, accessRequired: false };
let offline = false;
let error = '';
let busy = false;
let viewing: Mission | null = null;  // a past conversation reopened from 최근 대화
const listeners = new Set<() => void>();

function build(): State | null {
  if (!server) return null;
  const mission = viewing ?? server.mission ?? saved.mission;
  return {
    busy: busy || server.busy,
    agents: server.agents.map(agent => {
      const run = saved.runs[agent.id];
      return { ...agent, runs: run?.runs ?? 0, ok: run?.ok ?? 0, avg_seconds: run?.runs ? run.seconds / run.runs : null };
    }),
    mission,
    log: saved.log,
    thumbs: saved.thumbs ?? {},
    thread: (saved.thread ?? []).filter(item => item.started !== mission?.started),
    events: saved.events,
    memories: saved.memories,
    stats: { turns: saved.turns, memories: saved.memories.length, runs: Object.values(saved.runs).reduce((n, r) => n + r.runs, 0) },
    ...meta,
  };
}
type Snapshot = { state: State | null; offline: boolean; error: string };
let snapshot: Snapshot = { state: null, offline, error };
const publish = () => { snapshot = { state: build(), offline, error }; listeners.forEach(listener => listener()); };

/** Merge one streamed server snapshot into the visitor's saved session. */
function absorb(next: ServerState) {
  server = { ...next, agents: next.agents };
  const known = new Set(saved.events.map(event => event.id));
  saved.events = [...[...next.events].reverse().filter(event => !known.has(event.id)), ...saved.events].slice(0, 40);
  // The server sends HAI's whole updated memory (facts added, changed, or forgotten) once the turn is done.
  if (Array.isArray(next.memory) && next.memory.join('\n') !== saved.memories.map(memory => memory.text).join('\n')) {
    const before = new Map(saved.memories.map(memory => [memory.text, memory]));
    saved.memories = next.memory.slice(0, 20).map((text, index) => before.get(text) ?? { id: `${Date.now()}-${index}`, text, at: Date.now() / 1000 });
  }
  if (next.mission) saved.mission = next.mission;
  persist();
}

async function loadMeta() {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error(String(response.status));
    const data: ServerState = await response.json();
    meta = { model: data.model ?? '', ready: !!data.ready, accessRequired: !!data.access_required };
    if (!busy) server = { ...data, mission: data.mission, events: [], runs: [], memory_added: [] };
    offline = false;
  } catch {
    offline = true;
  }
  publish();
}

let timer = 0;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) { void loadMeta(); timer = window.setInterval(() => { if (!busy) void loadMeta(); }, 4000); }
  return () => { listeners.delete(listener); if (!listeners.size) window.clearInterval(timer); };
}

// The run tab (runner.ts) asks HAI to fix a program that crashed: it becomes the next request of this conversation.
if (typeof window !== 'undefined') {
  window.addEventListener('message', event => {
    const data = event.data;
    if (event.origin !== location.origin || !data || data.hai !== 'fix' || busy) return;
    const title = String(data.title || '프로그램').slice(0, 60), message = String(data.message || '').slice(0, 300);
    void ask(`방금 만든 "${title}" ${data.kind === 'python' ? '파이썬 ' : ''}프로그램을 실행했더니 오류가 났어: ${message}\n이 오류를 고친 전체 코드로 다시 만들어 줘`);
  });
}

/** The visitor removes one thing HAI remembers about them. */
export function forget(id: string) {
  saved.memories = saved.memories.filter(memory => memory.id !== id);
  persist();
  publish();
}

export function useLive() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Send one request; the NDJSON stream pushes every real state change into the store. */
let controller: AbortController | null = null;

/** 멈추기: ask the local backend to cancel the turn (agents stop at their next step). Where it cannot
 *  (Vercel, or no answer within a few seconds), just stop listening to the stream. */
export async function stop() {
  const current = controller;
  if (!current) return;
  const result = await fetch('/api/stop', { method: 'POST' }).then(response => response.json()).catch(() => ({ ok: false }));
  if (!result.ok) current.abort();
  else window.setTimeout(() => { if (controller === current) current.abort(); }, 6000);
}

/** Reopen a past conversation from 최근 대화: its turns come back on screen and the next request continues it. */
export function openPast(past: Past) {
  viewing = past.mission;
  saved.thread = past.thread ?? [];
  saved.chat = past.id;
  saved.mission = past.mission;
  persist();
  publish();
}

/** Save the conversation on screen as one 최근 대화 card (updated with every new turn). */
function keep(mission: Mission | null | undefined) {
  if (!mission?.prompt) return;
  const id = saved.chat ?? (saved.chat = `${Date.now()}`);
  saved.log = [{ id, at: Date.now() / 1000, mission, thread: saved.thread ?? [] },
    ...saved.log.filter(item => item.id !== id && item.mission.started !== mission.started)].slice(0, 12);
}

/** The conversation so far, as the model sees it: every request (with what was in its files) and every answer with the
 *  work behind it (the timetable, code, sources), so "위의 계획표랑 합쳐 줘" has something to refer to. */
function history(thread: Mission[]) {
  return thread.flatMap(mission => {
    const files = mission.files?.length ? `\n(첨부: ${mission.files.map(file => file.name).join(', ')})` : '';
    const notes = mission.notes ? `\n[첨부 파일 내용]\n${mission.notes}` : '';
    const memo = mission.memo ? `\n\n[작업 결과]\n${mission.memo}` : '';
    return [{ role: 'user' as const, content: (mission.prompt + files + notes).slice(0, 6000) },
      ...(mission.answer ? [{ role: 'assistant' as const, content: (mission.answer + memo).slice(0, 12000) }] : [])];
  }).slice(-10);
}

/** fresh: a new conversation (from the home screen); otherwise the request continues the conversation on screen. */
export async function ask(message: string, files: Attachment[] = [], options: { fresh?: boolean } = {}, retried = false): Promise<string | null> {
  error = '';
  const previous = viewing ?? server?.mission ?? saved.mission;
  if (!retried) {
    if (options.fresh || !previous?.prompt) { saved.thread = []; saved.chat = `${Date.now()}`; }
    else saved.thread = [...(saved.thread ?? []).filter(item => item.started !== previous.started), previous].slice(-10);
  }
  viewing = null;
  if (server) server = { ...server, mission: null };  // the new turn starts empty below the earlier ones
  busy = true;
  const thumbs = Object.fromEntries(files.filter(file => file.thumb).map(file => [file.name, file.thumb!]));
  if (Object.keys(thumbs).length) {  // keep the newest 16 previews
    saved.thumbs = Object.fromEntries(Object.entries({ ...(saved.thumbs ?? {}), ...thumbs }).slice(-16));
    persist();
  }
  publish();
  let runs: ServerState['runs'] = [];
  const own = controller = new AbortController();
  try {
    const response = await fetch('/api/chat', {
      signal: own.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Expo-Code': localStorage.getItem(CODE) ?? '' },
      body: JSON.stringify({ message, memory: saved.memories.map(memory => memory.text).slice(0, 20), history: history(saved.thread ?? []),
        attachments: files.map(({ name, kind, data }) => ({ name, kind, data })) }),
    });
    if (response.status === 401 && !retried) {
      const code = window.prompt('접근 코드를 입력해 주세요.');
      if (code) { localStorage.setItem(CODE, code.trim()); busy = false; return ask(message, files, options, true); }
    }
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || '요청을 보내지 못했습니다.');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let answer: string | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        const item = JSON.parse(line);
        if (item.type === 'state') { absorb(item.state); runs = item.state.runs ?? runs; publish(); }
        if (item.type === 'answer') answer = item.answer;
        if (item.type === 'error') { error = item.error; publish(); }
      }
    }
    for (const run of runs) {
      const current = saved.runs[run.agent] ?? { runs: 0, ok: 0, seconds: 0 };
      saved.runs[run.agent] = { runs: current.runs + 1, ok: current.ok + (run.ok ? 1 : 0), seconds: current.seconds + run.seconds };
    }
    keep(server?.mission);
    saved.turns += 1;
    persist();
    return answer;
  } catch (err) {
    if (own.signal.aborted) {  // stopped without the backend's help: show it as stopped, not as a failure
      const mission = server?.mission ?? saved.mission;
      if (mission) {
        const stopped: Mission = { ...mission, stopped: true, answer: mission.answer ?? '⏹ 요청에 따라 작업을 멈췄어요.',
          steps: mission.steps.map(step => step.state === 'completed' ? step : { ...step, state: 'error' as const }) };
        saved.mission = stopped;
        if (server) server = { ...server, mission: stopped };
        keep(stopped);
        persist();
      }
      return null;
    }
    error = err instanceof Error ? err.message : '요청을 보내지 못했습니다.';
    return null;
  } finally {
    if (controller === own) controller = null;
    busy = false;
    if (server) server = { ...server, busy: false };
    publish();
  }
}

/** New visitor: forget this browser's memory, history and events. */
export async function reset() {
  saved = empty();
  viewing = null;
  persist();
  try {  // what the visitor's programs saved (runner.ts) goes too
    Object.keys(localStorage).filter(key => key.startsWith('hai-run:')).forEach(key => localStorage.removeItem(key));
  } catch { /* storage unavailable */ }
  server = server && { ...server, mission: null, events: [], agents: server.agents.map(agent => ({ ...agent, state: 'idle', detail: '', task: '' })) };
  await fetch('/api/reset', { method: 'POST' }).catch(() => undefined);
  publish();
}

export const clock = (at: number) => new Date(at * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** Show an agent's result (report page, study plan, code folder) on this Mac again. Paths are inside ~/HAI-Workspace. */
export async function openResult(path: string) {
  const response = await fetch('/api/desk/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
  return response.ok;
}
