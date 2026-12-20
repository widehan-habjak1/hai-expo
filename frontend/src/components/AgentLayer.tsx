import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { COLORS, LABEL, isLive } from '../lib/live';
import type { Agent, Visual } from '../lib/live';

/** Figma “HAI v3 / 02 — Chat”: where each sub-agent's tile and cursor sit. Business · Personal are hidden in the expo. */
const SLOTS = ['research', 'developer', 'school'] as const;
const LINGER = 4000;  // Motion spec: a finished agent leaves 4s after the turn ends.
const EXIT = 280;

type Shown = Agent & { leaving?: boolean };

/** Keeps a leaving agent mounted long enough to play its exit animation. */
function usePresence(agents: Agent[]) {
  const [shown, setShown] = useState<Shown[]>([]);
  const key = agents.map(agent => `${agent.id}:${agent.state}:${agent.detail}`).join('|');
  useEffect(() => {
    setShown(previous => {
      const ids = new Set(agents.map(agent => agent.id));
      const leaving = previous.filter(agent => !ids.has(agent.id)).map(agent => ({ ...agent, leaving: true }));
      return [...agents, ...leaving].sort((a, b) => SLOTS.indexOf(a.id as never) - SLOTS.indexOf(b.id as never));
    });
    const timer = window.setTimeout(() => setShown(previous => previous.filter(agent => !agent.leaving)), EXIT);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shown;
}

const progress: Record<Visual, number> = { idle: 0, thinking: 18, working: 62, completed: 100, error: 100 };

/** browsing: agents whose own in-page browser (AgentBrowser) is showing; their cursor works inside it instead. */
export default function AgentLayer({ agents, busy, browsing = [] }: { agents: Agent[]; busy: boolean; browsing?: string[] }) {
  // After the turn, completed agents stay for LINGER ms, then leave together.
  const [linger, setLinger] = useState(false);
  useEffect(() => {
    if (busy) { setLinger(true); return; }
    const timer = window.setTimeout(() => setLinger(false), LINGER);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const active = useMemo(() => agents.filter(agent => (SLOTS as readonly string[]).includes(agent.id)
    && (isLive(agent.state) || ((agent.state === 'completed' || agent.state === 'error') && (busy || linger)))), [agents, busy, linger]);
  const shown = usePresence(active);
  // The cursor appears only once an agent has really started working (not while it is still reading its task),
  // and then stays with it until the agent leaves, even if it pauses to think in between.
  const [started, setStarted] = useState<string[]>([]);
  const startedKey = agents.filter(agent => agent.state === 'working').map(agent => agent.id).join();
  const activeKey = active.map(agent => agent.id).join();
  useEffect(() => {
    setStarted(previous => {
      const next = [...previous.filter(id => activeKey.split(',').includes(id)), ...startedKey.split(',').filter(Boolean)];
      const unique = [...new Set(next)];
      return unique.join() === previous.join() ? previous : unique;
    });
  }, [startedKey, activeKey]);

  return <div className="v3-agents" aria-live="polite">
    {shown.map((agent, index) => {
      const style = { '--agent': COLORS[agent.id], '--i': index } as CSSProperties;
      return <div key={agent.id} className="v3-agent" data-slot={agent.id} data-visual={agent.state} data-leaving={agent.leaving || undefined} style={style}>
        <article className="v3-tile" aria-label={`${agent.name}: ${LABEL[agent.state]}`}>
          <header>
            <span className="v3-orb" aria-hidden="true" />
            <div><strong>{agent.name}</strong><small>{agent.role}</small></div>
          </header>
          <span className="v3-chip v3-chip-light"><i aria-hidden="true" /><span>{LABEL[agent.state]}{agent.detail ? ` · ${agent.detail}` : ''}</span></span>
          <span className="v3-progress" aria-hidden="true"><b style={{ width: `${progress[agent.state]}%` }} /></span>
        </article>
        {agent.state !== 'error' && (agent.state === 'working' || started.includes(agent.id)) && !browsing.includes(agent.id) && <span className="v3-cursor" data-pointer={agent.pointer === 'text' ? 'text' : undefined} aria-hidden="true">
          <span className="v3-cursor-move">
            <i className="v3-cursor-arrow" />
            <b>{agent.name}</b>
          </span>
        </span>}
      </div>;
    })}
  </div>;
}
