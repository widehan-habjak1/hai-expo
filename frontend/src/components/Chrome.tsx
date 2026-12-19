import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { COLORS, LABEL, TONE, clock, isLive, useLive } from '../lib/live';
import type { EventRow, Tone, Visual } from '../lib/live';
import './HaiChrome.css';

export type Tab = 'overview' | 'agents';
const asset = (name: string) => `/hai-v2/${name}`;
const tabs: { id: Tab; label: string }[] = [{ id: 'overview', label: '오버뷰' }, { id: 'agents', label: '에이전트' }];
let lastTab = -1;

export function StateChip({ tone, children, pulse }: { tone: Tone; children: ReactNode; pulse?: boolean }) {
  return <span className="hai-chip" data-tone={tone} data-pulse={pulse || undefined}><i aria-hidden="true" />{children}</span>;
}

export function VisualChip({ visual, label }: { visual: Visual; label?: string }) {
  return <StateChip tone={TONE[visual]} pulse={isLive(visual)}>{label ?? LABEL[visual]}</StateChip>;
}

export function TopBar({ active, onTab }: { active: Tab; onTab: (tab: Tab) => void }) {
  const { state, offline } = useLive();
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const index = tabs.findIndex(tab => tab.id === active);
  useLayoutEffect(() => {
    const buttons = nav.current?.querySelectorAll<HTMLButtonElement>('[data-tab]');
    const target = buttons?.[index];
    const from = buttons?.[lastTab >= 0 ? lastTab : index];
    const element = pill.current;
    if (!target || !from || !element) return;
    const place = (button: HTMLButtonElement) => {
      element.style.width = `${button.offsetWidth}px`;
      element.style.transform = `translateX(${button.offsetLeft - 4}px)`;
    };
    element.style.transition = 'none';
    place(from);
    void element.offsetWidth;
    element.style.transition = '';
    place(target);
    lastTab = index;
  }, [index]);
  const running = state?.agents.filter(agent => agent.id !== 'core' && isLive(agent.state)).length ?? 0;
  const status = offline ? { tone: 'red' as Tone, label: '백엔드 연결 끊김' }
    : state?.busy ? { tone: 'cyan' as Tone, label: '오케스트레이션 중' } : { tone: 'cyan' as Tone, label: '코어 온라인' };
  return <header className="hai-topbar">
    <div className="hai-brand">
      <span className="hai-brand-mark"><img src="/hai-v3/hai-mark.png" width="30" height="30" alt="" style={{ borderRadius: 8 }} /></span>
      <span className="hai-wordmark"><strong>HAI</strong><small>HALIM AUTONOMOUS INTELLIGENCE</small></span>
    </div>
    <nav className="hai-nav" ref={nav} aria-label="주요 메뉴">
      <span className="hai-nav-pill" ref={pill} aria-hidden="true" />
      {tabs.map(tab => <button key={tab.id} type="button" data-tab aria-current={tab.id === active ? 'page' : undefined}
        onClick={() => onTab(tab.id)}>{tab.label}</button>)}
    </nav>
    <div className="hai-core-status">
      <StateChip tone={status.tone} pulse={state?.busy}>{status.label}</StateChip>
      <span className="hai-mono-note">{running}/{Math.max(0, (state?.agents.length ?? 1) - 1)} 에이전트 작업 중</span>
    </div>
  </header>;
}

export function PlanStep({ color, title, meta, visual, index = 0 }: { color: string; title: string; meta: string; visual: Visual; index?: number }) {
  return <article className="hai-plan-step" data-visual={visual} style={{ '--agent': color, '--i': index } as CSSProperties}>
    <span className="hai-plan-bar" aria-hidden="true" />
    <div><strong>{title}</strong><small>{meta}</small></div>
    <VisualChip visual={visual} />
  </article>;
}

const toneVar: Record<Tone, string> = {
  subtle: 'var(--text-secondary)', blue: 'var(--accent-blue)', cyan: 'var(--accent-cyan)',
  amber: 'var(--status-amber)', green: 'var(--status-green)', red: 'var(--status-red)',
};

export function EventStream({ title, events, live, empty }: { title: string; events: EventRow[]; live: boolean; empty: string }) {
  return <section className="hai-panel hai-events" aria-label={title}>
    <header className="hai-panel-head"><h2>{title}</h2><span className="hai-live" data-on={live || undefined}>● LIVE</span></header>
    {!events.length && <p className="hai-empty">{empty}</p>}
    <ol>
      {events.map(event => <li key={event.id} className="hai-event">
        <time>{clock(event.at)}</time>
        <b style={{ color: toneVar[event.tone] ?? toneVar.cyan }}>{event.name}</b>
        <span>{event.detail}</span>
      </li>)}
    </ol>
  </section>;
}

type Layer = { src: string; w: number; h: number; x: number; y: number };
const glyphs: Record<string, { aura?: Layer; ring?: Layer; layers: Layer[] }> = {
  research: {
    aura: { src: 'aura-research.svg', w: 168, h: 168, x: -44, y: -44 },
    ring: { src: 'ring-research.svg', w: 100, h: 100, x: -10, y: -10 },
    layers: [
      { src: 'body-research.svg', w: 80, h: 80, x: 0, y: 0 },
      { src: 'form-research-a.svg', w: 55.44, h: 50.8, x: 11.46, y: 17.75 },
      { src: 'form-research-b.svg', w: 59.5, h: 55.5, x: 10, y: 15 },
    ],
  },
  developer: {
    aura: { src: 'aura-developer.svg', w: 168, h: 168, x: -44, y: -44 },
    ring: { src: 'ring-developer.png', w: 100, h: 100, x: -10, y: -10 },
    layers: [{ src: 'body-developer.svg', w: 80, h: 80, x: 0, y: 0 }, { src: 'form-developer.svg', w: 80, h: 80, x: 0, y: 0 }],
  },
  business: {
    aura: { src: 'aura-business.svg', w: 168, h: 168, x: -44, y: -44 },
    ring: { src: 'ring-business.png', w: 100, h: 100, x: -10, y: -10 },
    layers: [{ src: 'body-business.svg', w: 80, h: 80, x: 0, y: 0 }, { src: 'form-business.svg', w: 80, h: 80, x: 0, y: 0 }],
  },
  school: { layers: [{ src: 'glyph-school.svg', w: 80, h: 80, x: 0, y: 0 }] },
  personal: { layers: [{ src: 'glyph-personal.svg', w: 80, h: 80, x: 0, y: 0 }] },
};
const place = (layer: Layer): CSSProperties => ({ left: layer.x, top: layer.y, width: layer.w, height: layer.h });

export function AgentGlyph({ id, visual }: { id: string; visual: Visual }) {
  const glyph = glyphs[id];
  const style = { '--agent': COLORS[id] ?? '#8fbdff' } as CSSProperties;
  if (!glyph) return null;
  return <span className="hai-glyph" data-visual={visual} style={style} aria-hidden="true">
    {glyph.aura ? <img className="hai-glyph-aura" src={asset(glyph.aura.src)} width={glyph.aura.w} height={glyph.aura.h} alt="" style={place(glyph.aura)} />
      : <span className="hai-glyph-aura hai-glyph-aura-css" />}
    {glyph.ring ? <img className="hai-glyph-ring" src={asset(glyph.ring.src)} width={glyph.ring.w} height={glyph.ring.h} alt="" style={place(glyph.ring)} />
      : <span className="hai-glyph-ring hai-glyph-ring-css" />}
    {glyph.layers.map((layer, index) => <img key={layer.src} className={index ? 'hai-glyph-form' : 'hai-glyph-base'}
      src={asset(layer.src)} width={layer.w} height={layer.h} alt="" style={place(layer)} />)}
  </span>;
}

export function AgentOrb({ id }: { id: string }) {
  return <img className="hai-orb" src={asset(`orb-${id}.svg`)} width="32" height="32" alt="" />;
}

export function ListRow({ orb, title, meta, chip, selected, color, onClick, index = 0 }: {
  orb: ReactNode; title: string; meta: string; chip?: ReactNode; selected?: boolean; color: string; onClick: () => void; index?: number;
}) {
  return <button type="button" className="hai-row" aria-pressed={selected} style={{ '--agent': color, '--i': index } as CSSProperties} onClick={onClick}>
    {orb}<span className="hai-row-text"><strong>{title}</strong><small>{meta}</small></span>{chip}
  </button>;
}

export function StatCard({ label, value, detail, tone, index = 0 }: { label: string; value: number | string; detail: string; tone: Tone; index?: number }) {
  const numeric = typeof value === 'number';
  const [shown, setShown] = useState(numeric ? 0 : value);
  const previous = useRef(0);
  useEffect(() => {
    if (typeof value !== 'number') { setShown(value); return; }
    const start = previous.current;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 900);
      setShown(Math.round(start + (value - start) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(step); else previous.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <article className="hai-stat" data-tone={tone} style={{ '--i': index } as CSSProperties}>
    <h2><i aria-hidden="true" />{label}</h2>
    <strong>{numeric ? String(shown).padStart(2, '0') : shown}</strong>
    <small>{detail}</small>
  </article>;
}

export function CommandBar({ value, onChange, onSubmit, busy, inputRef }: {
  value: string; onChange: (value: string) => void; onSubmit: () => void; busy: boolean; inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const local = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? local;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref]);
  const canSend = !busy && !!value.trim();
  return <form className="hai-command" data-busy={busy || undefined} onSubmit={event => { event.preventDefault(); if (canSend) onSubmit(); }}>
    <span className="hai-command-orb"><img src={asset('core-orb.svg')} width="24" height="24" alt="" /></span>
    <textarea ref={ref} rows={1} maxLength={4000} value={value} aria-label="HAI 에게 요청하기"
      placeholder={busy ? 'HAI 가 작업 중이에요…' : 'HAI 에게 무엇이든 부탁해 보세요…  예: “다음 주 시험 대비 공부 계획 세워 줘”'}
      onChange={event => onChange(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (canSend) onSubmit(); } }} />
    <kbd>⌘K</kbd>
    <button type="submit" className="hai-send" disabled={!canSend} aria-label="보내기"><img src={asset('icon-send.svg')} width="18" height="18" alt="" /></button>
  </form>;
}
