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
export type Step = { agent: string; title: string; task?: string; state: Visual; final?: boolean; outputs?: Output[]; browse?: Browse[]; code?: CodeProject };
export type Mission = { prompt: string; started: number; files?: { name: string; kind: 'image' | 'text' | 'pdf' }[]; intent?: string; steps: Step[]; answer?: string; agents?: string[]; results?: Output[]; stopped?: boolean;
  /** true: agents really work in this Mac's Chrome/VS Code, so the page doesn't replay browsing in its own mini browser */
  desk?: boolean };
export type EventRow = { id: string; at: number; name: string; agent: string; detail: string; tone: Tone };
export type Memory = { id: string; text: string; at: number };
export type State = {
  busy: boolean; agents: Agent[]; mission: Mission | null; events: EventRow[]; memories: Memory[];
  stats: { turns: number; memories: number; runs: number }; model: string; ready: boolean; accessRequired: boolean;
  log: Past[];
  thumbs: Record<string, string>;
};
type ServerAgent = Omit<Agent, 'runs' | 'ok' | 'avg_seconds'>;
type ServerState = {
  busy: boolean; agents: ServerAgent[]; mission: Mission | null; events: EventRow[];
  runs: { agent: string; ok: boolean; seconds: number }[]; memory_added: string[];
  model?: string; ready?: boolean; access_required?: boolean;
};
type Saved = {
  memories: Memory[]; events: EventRow[]; history: { role: 'user' | 'assistant'; content: string }[];
  runs: Record<string, { runs: number; ok: number; seconds: number }>; turns: number; mission: Mission | null;
  log: Past[];
  /** small previews of photos the visitor attached, by file name (the server never keeps them) */
  thumbs?: Record<string, string>;
};
/** One finished conversation, kept in this browser for the 최근 대화 cards. */
export type Past = { id: string; at: number; mission: Mission };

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
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };

let server: ServerState | null = null;
let meta = { model: '', ready: false, accessRequired: false };
let offline = false;
let error = '';
let busy = false;
let viewing: Mission | null = null;  // a past conversation reopened from 최근 대화
const listeners = new Set<() => void>();

function build(): State | null {
  if (!server) return null;
  return {
    busy: busy || server.busy,
    agents: server.agents.map(agent => {
      const run = saved.runs[agent.id];
      return { ...agent, runs: run?.runs ?? 0, ok: run?.ok ?? 0, avg_seconds: run?.runs ? run.seconds / run.runs : null };
    }),
    mission: viewing ?? server.mission ?? saved.mission,
    log: saved.log,
    thumbs: saved.thumbs ?? {},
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
  for (const fact of next.memory_added ?? []) {
    if (!saved.memories.some(memory => memory.text === fact)) {
      saved.memories = [{ id: `${Date.now()}-${saved.memories.length}`, text: fact, at: Date.now() / 1000 }, ...saved.memories].slice(0, 30);
    }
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

/** Reopen a past conversation from 최근 대화 (read-only view until the next request). */
export function openPast(past: Past) {
  viewing = past.mission;
  publish();
}

function keep(mission: Mission | null | undefined) {
  if (!mission?.prompt) return;
  saved.log = [{ id: `${Date.now()}`, at: Date.now() / 1000, mission }, ...saved.log.filter(item => item.mission.started !== mission.started)].slice(0, 12);
}

export async function ask(message: string, files: Attachment[] = [], retried = false): Promise<string | null> {
  error = '';
  viewing = null;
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
      body: JSON.stringify({ message, memory: saved.memories.map(memory => memory.text).slice(0, 20), history: saved.history.slice(-8),
        attachments: files.map(({ name, kind, data }) => ({ name, kind, data })) }),
    });
    if (response.status === 401 && !retried) {
      const code = window.prompt('접근 코드를 입력해 주세요.');
      if (code) { localStorage.setItem(CODE, code.trim()); busy = false; return ask(message, files, true); }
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
    const note = files.length ? `\n(첨부: ${files.map(file => file.name).join(', ')})` : '';
    saved.history = [...saved.history, { role: 'user' as const, content: message + note },
      ...(answer ? [{ role: 'assistant' as const, content: answer.slice(0, 1500) }] : [])].slice(-8);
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
