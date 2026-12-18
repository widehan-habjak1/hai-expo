import { useSyncExternalStore } from 'react';

// Everything on screen comes from the expo backend's chat stream. The visitor's own memory, history and
// event log live in this browser (localStorage), so the app also works on serverless hosting (Vercel).
export type Visual = 'idle' | 'thinking' | 'working' | 'completed' | 'error';
export type Tone = 'subtle' | 'blue' | 'cyan' | 'amber' | 'green' | 'red';
export type Agent = {
  id: string; name: string; role: string; description: string; state: Visual; detail: string; task: string;
  runs: number; ok: number; avg_seconds: number | null;
};
export type Step = { agent: string; title: string; task?: string; state: Visual; final?: boolean };
export type Mission = { prompt: string; started: number; intent?: string; steps: Step[]; answer?: string; agents?: string[] };
export type EventRow = { id: string; at: number; name: string; agent: string; detail: string; tone: Tone };
export type Memory = { id: string; text: string; at: number };
export type State = {
  busy: boolean; agents: Agent[]; mission: Mission | null; events: EventRow[]; memories: Memory[];
  stats: { turns: number; memories: number; runs: number }; model: string; ready: boolean; accessRequired: boolean;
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
};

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
const empty = (): Saved => ({ memories: [], events: [], history: [], runs: {}, turns: 0, mission: null });
function load(): Saved {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return empty(); }
}
let saved = load();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };

let server: ServerState | null = null;
let meta = { model: '', ready: false, accessRequired: false };
let offline = false;
let error = '';
let busy = false;
const listeners = new Set<() => void>();

function build(): State | null {
  if (!server) return null;
  return {
    busy: busy || server.busy,
    agents: server.agents.map(agent => {
      const run = saved.runs[agent.id];
      return { ...agent, runs: run?.runs ?? 0, ok: run?.ok ?? 0, avg_seconds: run?.runs ? run.seconds / run.runs : null };
    }),
    mission: server.mission ?? saved.mission,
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
export async function ask(message: string, retried = false): Promise<string | null> {
  error = '';
  busy = true;
  publish();
  let runs: ServerState['runs'] = [];
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Expo-Code': localStorage.getItem(CODE) ?? '' },
      body: JSON.stringify({ message, memory: saved.memories.map(memory => memory.text).slice(0, 20), history: saved.history.slice(-8) }),
    });
    if (response.status === 401 && !retried) {
      const code = window.prompt('전시용 접근 코드를 입력해 주세요.');
      if (code) { localStorage.setItem(CODE, code.trim()); busy = false; return ask(message, true); }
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
    saved.turns += 1;
    saved.history = [...saved.history, { role: 'user' as const, content: message },
      ...(answer ? [{ role: 'assistant' as const, content: answer.slice(0, 1500) }] : [])].slice(-8);
    persist();
    return answer;
  } catch (err) {
    error = err instanceof Error ? err.message : '요청을 보내지 못했습니다.';
    return null;
  } finally {
    busy = false;
    if (server) server = { ...server, busy: false };
    publish();
  }
}

/** New visitor: forget this browser's memory, history and events. */
export async function reset() {
  saved = empty();
  persist();
  server = server && { ...server, mission: null, events: [], agents: server.agents.map(agent => ({ ...agent, state: 'idle', detail: '', task: '' })) };
  await fetch('/api/reset', { method: 'POST' }).catch(() => undefined);
  publish();
}

export const clock = (at: number) => new Date(at * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
