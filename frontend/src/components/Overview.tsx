import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { COLORS, LABEL, SHORT, ask, isLive, reset, useLive } from '../lib/live';
import type { Visual } from '../lib/live';
import AnswerCard from './AnswerCard';
import { AgentGlyph, CommandBar, EventStream, PlanStep, StateChip, TopBar, VisualChip } from './Chrome';
import type { Tab } from './Chrome';
import './CoreWorkspace.css';

const asset = (name: string) => `/hai-v2/${name}`;
type Slot = { cx: number; top: number; link: [number, number, number, number] };
/** Figma “01 — Overview / Entity stage” (680×840) 좌표. */
const slots: Record<string, Slot> = {
  research: { cx: 150, top: 160, link: [286.3, 350.7, 188.9, 243] },
  school: { cx: 530, top: 160, link: [393.7, 350.7, 491.1, 243] },
  developer: { cx: 581, top: 440, link: [416.8, 432.4, 524.3, 463.8] },
  business: { cx: 340.5, top: 650, link: [340, 490, 340, 632] },
  personal: { cx: 100, top: 470, link: [266.2, 440.8, 153.5, 487.7] },
};
const legend: Visual[] = ['idle', 'thinking', 'working', 'completed', 'error'];
const examples = [
  '선린인터넷고 1학년인데 이번 주 파이썬 공부 계획 세워 줘',
  '요즘 AI 에이전트 트렌드를 조사해서 우리 동아리 프로젝트 아이디어 3개 추천해 줘',
  '학교 앞 분식집 창업 아이디어랑 첫 달 수익 계획 짜 줘',
];

function useScale(width: number, height: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setScale(Math.max(.42, Math.min(element.clientWidth / width, element.clientHeight / height, 1.25)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  return [ref, scale] as const;
}

export default function Overview({ onTab }: { onTab: (tab: Tab) => void }) {
  const { state, offline, error } = useLive();
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState('');
  const composer = useRef<HTMLTextAreaElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [stage, scale] = useScale(680, 840);
  const busy = !!state?.busy;
  const mission = state?.mission;
  const agents = state?.agents ?? [];
  const core = agents.find(agent => agent.id === 'core');
  const specialists = agents.filter(agent => agent.id in slots);
  const working = specialists.filter(agent => isLive(agent.state));
  const operator = working[0] ?? (core && isLive(core.state) ? core : undefined);
  const steps = mission?.steps ?? [];
  const done = steps.filter(step => step.state === 'completed').length;
  const percent = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const coreVisual: Visual = offline ? 'error' : core?.state === 'completed' && !busy ? 'idle' : core?.state ?? 'idle';
  const headline = offline ? '백엔드에 연결할 수 없어요' : busy && working.length ? `코어가 에이전트 ${working.length}개를 조율 중`
    : busy ? (core?.detail || '요청을 이해하는 중') : mission?.answer ? '답변이 준비됐어요' : '코어 온라인 · 요청을 기다리는 중';
  const used = mission?.agents ?? [];
  const route = used.length ? `HAI 코어 → ${used.map(id => agents.find(agent => agent.id === id)?.name ?? id).join(' · ')}` : 'HAI 코어';
  const picked = specialists.find(agent => agent.id === selected);

  // A new answer slides the mission rail down to it (only this panel scrolls, never the page).
  const answer = mission?.answer;
  useEffect(() => {
    const box = rail.current;
    const card = box?.querySelector<HTMLElement>('.ans');
    if (answer && box && card) box.scrollTo({ top: card.offsetTop - box.offsetTop - 8, behavior: 'smooth' });
  }, [answer]);

  async function send(text = draft) {
    const message = text.trim();
    if (!message || busy) return;
    setDraft('');
    setSelected('');
    await ask(message);
  }
  function look(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || !scene.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    scene.current.style.setProperty('--px', (((event.clientX - box.left) / box.width) * 2 - 1).toFixed(3));
    scene.current.style.setProperty('--py', (((event.clientY - box.top) / box.height) * 2 - 1).toFixed(3));
  }

  return <section className="hai-v2 ov" aria-label="HAI 오버뷰">
    <TopBar active="overview" onTab={onTab} />
    <div className="ov-body">
      <aside className="hai-panel ov-mission" aria-label="현재 미션">
        <h2 className="hai-label">현재 미션</h2>
        {mission ? <>
          <p className="ov-mission-text">“{mission.prompt}”</p>
          <small className="ov-mission-meta">{new Date(mission.started * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })} 시작 · 텍스트 요청</small>
        </> : <p className="ov-mission-text ov-muted">아직 미션이 없어요. 아래 입력창에 부탁해 보세요.</p>}
        <span className="ov-divider" />
        <header className="hai-panel-head"><h2>실행 계획 · 코어 오케스트레이션</h2><span>{steps.length ? `${done}/${steps.length}` : '—'}</span></header>
        <div className="ov-mission-scroll hai-scroll" ref={rail}>
          {steps.map((step, index) => <PlanStep key={`${step.agent}-${index}`} index={index} color={COLORS[step.agent]}
            title={step.title} meta={step.task ? step.task : step.agent === 'core' ? 'CORE' : SHORT[step.agent]} visual={step.state} />)}
          {!steps.length && <div className="ov-quick">
            <p className="hai-empty">코어가 일을 나누면 여기에 단계가 나타나요. 이렇게 시작해 보세요:</p>
            {examples.map(example => <button key={example} type="button" className="hai-dashed ov-example" disabled={busy || offline}
              onClick={() => void send(example)}>{example}</button>)}
            <button type="button" className="hai-dashed ov-example" disabled={busy || offline}
              onClick={() => { setDraft('깃허브 아이디 ( 여기에 입력 ) 의 저장소를 리뷰해 줘'); window.setTimeout(() => {
                const box = composer.current; if (!box) return; box.focus(); box.setSelectionRange(8, 18); }, 30); }}>
              깃허브 저장소 코드 리뷰 받기 — 아이디를 직접 입력해 주세요</button>
          </div>}
          {mission?.answer && <AnswerCard text={mission.answer} route={route} prompt={mission.prompt}
            accent={used.length === 1 ? COLORS[used[0]] : COLORS.core} />}
        </div>
        <div className="ov-mission-foot">
          <button type="button" className="hai-secondary" disabled={busy} onClick={() => { if (window.confirm('대화와 메모리를 모두 지우고 새 관람객 모드로 시작할까요?')) void reset(); }}>새로 시작 (초기화)</button>
        </div>
        <p className="ov-footnote">화면의 모든 상태는 백엔드에서 실제로 일어난 이벤트예요. 가짜 애니메이션은 없어요.</p>
      </aside>

      <div className="ov-stage" ref={stage} onPointerMove={look} data-active={busy || undefined}
        onPointerLeave={() => { scene.current?.style.setProperty('--px', '0'); scene.current?.style.setProperty('--py', '0'); }}>
        <header className="ov-stage-head">
          <small>HAI / 오버뷰</small>
          <h1 aria-live="polite">{headline}</h1>
          {picked && <p className="ov-picked">{picked.name} · {LABEL[picked.state]}{picked.detail ? ` · ${picked.detail}` : ''}</p>}
        </header>
        <div className="ov-scene" ref={scene} style={{ '--s': scale } as CSSProperties} data-core={coreVisual}>
          <img className="ov-orbit" src={asset('orbit-field.svg')} width="680" height="840" alt="" />
          <span className="ov-radar" aria-hidden="true" />
          <svg className="ov-links" width="680" height="840" viewBox="0 0 680 840" aria-hidden="true">
            {specialists.map(agent => {
              const [x1, y1, x2, y2] = slots[agent.id].link;
              return <line key={agent.id} x1={x1} y1={y1} x2={x2} y2={y2} data-visual={agent.state} style={{ '--agent': COLORS[agent.id] } as CSSProperties} />;
            })}
          </svg>
          {specialists.filter(agent => agent.state === 'working' || agent.state === 'thinking' || agent.state === 'completed').map(agent => {
            const [x1, y1, x2, y2] = slots[agent.id].link;
            const path = agent.state === 'completed' ? `path('M ${x2} ${y2} L ${x1} ${y1}')` : `path('M ${x1} ${y1} L ${x2} ${y2}')`;
            return [0, 1, 2].map(n => <i key={`${agent.id}-${n}`} className="ov-particle" data-visual={agent.state}
              style={{ offsetPath: path, '--agent': COLORS[agent.id], '--n': n } as CSSProperties} />);
          })}
          <div className="ov-core" data-visual={coreVisual}>
            <img className="ov-core-glow" src={asset('core-glow.svg')} width="380" height="380" alt="" />
            <span className="ov-core-ping" /><span className="ov-core-ping" /><span className="ov-core-ping" />
            <button type="button" className="ov-core-button" aria-label="HAI 코어에게 요청하기" onClick={() => composer.current?.focus()}>
              <img className="ov-core-shell" src={asset('core-shell.svg')} width="150" height="150" alt="" />
            </button>
            <img className="ov-core-rings" src={asset('core-orbit-rings.svg')} width="240" height="240" alt="" />
            <img className="ov-core-nucleus" src={asset('core-nucleus.svg')} width="94" height="94" alt="" />
            <img className="ov-core-highlight" src={asset('nucleus-highlight.svg')} width="12" height="12" alt="" />
          </div>
          <div className="ov-core-label">
            <strong>HAI CORE</strong>
            <VisualChip visual={offline ? 'error' : busy ? 'working' : 'completed'} label={offline ? '오프라인' : busy ? '오케스트레이션' : '온라인'} />
          </div>
          {specialists.map((agent, index) => {
            const slot = slots[agent.id];
            return <button type="button" key={agent.id} className="ov-entity" data-visual={agent.state} data-dim={agent.state === 'idle' || undefined}
              aria-pressed={selected === agent.id} style={{ left: slot.cx, top: slot.top, '--i': index } as CSSProperties}
              onClick={() => setSelected(current => current === agent.id ? '' : agent.id)} aria-label={`${agent.name}: ${LABEL[agent.state]}`}>
              <AgentGlyph id={agent.id} visual={agent.state} />
              <strong>{SHORT[agent.id]}</strong>
              <VisualChip visual={agent.state} />
            </button>;
          })}
        </div>
        <footer className="ov-legend">
          <small>시각 상태 ← 백엔드 이벤트</small>
          <div>{legend.map(visual => <VisualChip key={visual} visual={visual} />)}</div>
        </footer>
      </div>

      <div className="ov-rail">
        <section className="hai-panel ov-ops" aria-label="실시간 작업" data-live={operator ? '' : undefined}>
          <header className="hai-panel-head"><h2>실시간 작업</h2>
            {operator ? <VisualChip visual={operator.state} label={`${operator.id === 'core' ? 'CORE' : SHORT[operator.id]} · ${LABEL[operator.state]}`} /> : <StateChip tone="subtle">대기</StateChip>}
          </header>
          <div className="ov-browser" style={{ '--agent': operator ? COLORS[operator.id] : 'var(--agent-research)' } as CSSProperties}>
            <div className="ov-chrome">
              <img src={asset('chrome-dot.svg')} width="6" height="6" alt="" /><img src={asset('chrome-dot.svg')} width="6" height="6" alt="" /><img src={asset('chrome-dot.svg')} width="6" height="6" alt="" />
              <span className="ov-url">{operator ? `hai.core/${operator.id} · ${operator.detail}` : 'hai.core · 진행 중인 작업 없음'}</span>
            </div>
            <div className="ov-page" aria-hidden="true">
              <i style={{ left: 14, top: 14, width: 180, height: 8, opacity: .35 }} />
              <i style={{ left: 14, top: 32, width: 260, height: 5, opacity: .15 }} />
              <i style={{ left: 14, top: 44, width: 240, height: 5, opacity: .15 }} />
              <i style={{ left: 22, top: 66, width: 200, height: 8, opacity: .5 }} />
              <i style={{ left: 22, top: 84, width: 250, height: 5, opacity: .25 }} />
              <i style={{ left: 22, top: 96, width: 220, height: 5, opacity: .25 }} />
              <i style={{ left: 14, top: 120, width: 150, height: 5, opacity: .15 }} />
              <span className="ov-reading" />
              <img className="ov-cursor" src={asset('agent-cursor.svg')} width="16" height="16" alt="" />
            </div>
          </div>
          <div className="ov-progress-meta"><span>{steps.length ? `${busy ? '진행 중' : '마지막 실행'} · 단계 ${done}/${steps.length}` : '요청 대기 중'}</span><b>{percent}%</b></div>
          <div className="ov-progress"><span style={{ width: `${percent}%` }} /></div>
        </section>
        <section className="hai-panel ov-memory" aria-label="대화 메모리">
          <header className="hai-panel-head"><h2>대화 메모리</h2><span>{state?.stats.memories ?? 0}개 기억</span></header>
          {state?.memories.length ? <ul className="ov-memory-list hai-scroll">
            {state.memories.slice(0, 6).map((memory, index) => <li key={memory.id} style={{ '--i': index } as CSSProperties}>{memory.text}</li>)}
          </ul> : <p className="hai-empty">대화하면서 알게 된 사실(이름, 학교, 관심사 등)이 여기에 기억돼요. 다음 답변에 바로 반영돼요.</p>}
        </section>
        <EventStream title="이벤트 스트림" events={state?.events ?? []} live={busy} empty="아직 이벤트가 없어요. 요청을 보내면 에이전트 이벤트가 실시간으로 흐릅니다." />
      </div>
    </div>
    {(error || (state && !state.ready)) && <p className="ov-error-line" role="alert">{error || 'OPENAI_API_KEY 가 설정되지 않았어요. .env 파일을 확인해 주세요.'}</p>}
    <CommandBar value={draft} onChange={setDraft} onSubmit={() => void send()} busy={busy || offline} inputRef={composer} />
  </section>;
}
