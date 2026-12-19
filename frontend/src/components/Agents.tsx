import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { COLORS, LABEL, ask, isLive, reset, useLive } from '../lib/live';
import type { Agent, Visual } from '../lib/live';
import type { Tab } from './Chrome';
import { Composer, Nav, asset } from './Overview';
import type { Attachment } from '../lib/attach';
import './Overview.css';
import './Agents.css';

/** 에이전트 커맨드 센터 — same structure as before (stats · list · selected agent · events · composer), in the HAI v3 look of the Overview. */
const tools: Record<string, string[]> = {
  core: ['요청 이해 · 에이전트 선택', '결과 검증 · 종합', '대화 메모리 갱신'],
  research: ['2~3회 심층 웹 검색 (Chrome 에서 직접 검색)', '출처 비교 · 비교표 리포트', '찾은 내용으로 브레인스토밍'],
  school: ['학교 시간표 · 주간 공부 계획표', '실력 맞춤 학습 전략', '난이도별 문제집 추천', '연습 문제 · 채점 · D-day 계획'],
  developer: ['GitHub 저장소 읽고 요약 · 리뷰', '실시간 코딩 (~/HAI-Workspace 새 폴더)', '코드 예시 · 설계 검토'],
};
const SCOPE: Record<string, string> = { core: '총괄', research: '웹 검색 · 읽기 전용', school: '학습 문서 작성', developer: '~/HAI-Workspace 새 폴더 안에서만' };
const TONE: Record<Visual, string> = { idle: 'idle', thinking: 'core', working: 'core', completed: 'green', error: 'red' };

const clock = (at: number) => new Date(at * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function status(agent: Agent, busy: boolean): { visual: Visual; label: string } {
  if (agent.id === 'core') return busy ? { visual: 'working', label: '오케스트레이션' } : { visual: 'completed', label: '온라인' };
  return { visual: agent.state, label: LABEL[agent.state] };
}

function Chip({ visual, label }: { visual: Visual; label: string }) {
  return <span className="v3-chip v3-chip-light" data-tone={TONE[visual]}><i aria-hidden="true" />{label}</span>;
}

function Orb({ id, size = 44 }: { id: string; size?: number }) {
  if (id === 'core') return <span className="v3-logo agc-orb-core" style={{ width: size, height: size }}><img src={asset('hai-mark.png')} width={size} height={size} alt="" /></span>;
  return <span className="v3-avatar-agent agc-orb" style={{ '--agent': COLORS[id], width: size, height: size } as CSSProperties} aria-hidden="true" />;
}

export default function Agents({ onTab, onHome }: { onTab: (tab: Tab) => void; onHome: () => void }) {
  const { state, offline } = useLive();
  const [selected, setSelected] = useState('core');
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const agents = state?.agents ?? [];
  const busy = !!state?.busy;
  const current = agents.find(agent => agent.id === selected);
  const step = selected === 'core' ? undefined : state?.mission?.steps.find(item => item.agent === selected && !item.final);
  const specialists = agents.filter(agent => agent.id !== 'core');
  const working = specialists.filter(agent => isLive(agent.state)).length;
  const done = specialists.reduce((sum, agent) => sum + agent.ok, 0);
  const timed = specialists.filter(agent => agent.avg_seconds != null);
  const average = timed.length ? timed.reduce((sum, agent) => sum + (agent.avg_seconds ?? 0), 0) / timed.length : null;
  const events = (state?.events ?? []).filter(event => selected === 'core' || event.agent === selected);

  async function send(text = draft, files: Attachment[] = []) {
    const message = text.trim() || (files.length ? '첨부한 파일을 살펴보고 설명해 줘' : '');
    if (!message || busy || offline) return;
    setDraft('');
    onTab('overview');
    await ask(message, files);
  }

  const stats = [
    { tone: '#65e6f2', label: '작업 중인 에이전트', value: String(working).padStart(2, '0'), detail: `전문 에이전트 ${specialists.length}개 + 코어` },
    { tone: '#5ce0ae', label: '완료한 작업', value: String(done).padStart(2, '0'), detail: '이 브라우저에서 누적' },
    { tone: '#f6c66b', label: '대화 메모리', value: String(state?.stats.memories ?? 0).padStart(2, '0'), detail: '대화에서 배운 사실' },
    { tone: '#5a8cff', label: '평균 처리 시간', value: average != null ? `${average.toFixed(1)}초` : '—', detail: '전문 에이전트 1회 작업' },
  ];

  return <section className="v3 agc" data-mode="chat" aria-label="에이전트 커맨드 센터">
    <div className="v3-bg" aria-hidden="true">
      <img className="v3-bg-chat" src={asset('bg-chat.svg')} width="1440" height="1024" alt="" />
    </div>
    <Nav active="agents" busy={busy} offline={offline} agents={agents} onTab={onTab} onHome={onHome} onReset={() => {
      if (!window.confirm('대화와 메모리를 모두 지우고 새 관람객 모드로 시작할까요?')) return;
      setDraft(''); void reset();
    }} />

    <main className="agc-main">
      <header className="agc-head">
        <small>HAI / 에이전트</small>
        <h1>에이전트 커맨드 센터</h1>
        <p>HAI 코어가 지휘하는 전문 에이전트. 누가 무엇을 하고 있는지 실시간으로 확인하세요.</p>
      </header>

      <div className="agc-stats">
        {stats.map((stat, index) => <article key={stat.label} className="agc-card agc-stat" style={{ '--tone': stat.tone, '--i': index } as CSSProperties}>
          <small><i aria-hidden="true" />{stat.label}</small>
          <strong>{stat.value}</strong>
          <span>{stat.detail}</span>
        </article>)}
      </div>

      <div className="agc-body">
        <section className="agc-card agc-list" aria-label="에이전트 목록">
          <header className="agc-card-head"><h2>에이전트 목록</h2><span>{specialists.length} + CORE</span></header>
          {!agents.length && <p className="agc-empty">에이전트를 불러오는 중…</p>}
          <ul>
            {agents.map((agent, index) => {
              const now = status(agent, busy);
              return <li key={agent.id} style={{ '--i': index, '--agent': COLORS[agent.id] } as CSSProperties}>
                <button type="button" aria-pressed={selected === agent.id} onClick={() => setSelected(agent.id)}>
                  <Orb id={agent.id} />
                  <span className="agc-row-text"><strong>{agent.name}</strong><small>{agent.role}</small></span>
                  <Chip {...now} />
                </button>
              </li>;
            })}
          </ul>
        </section>

        <section className="agc-card agc-selected" aria-label="선택한 에이전트" key={selected} style={{ '--agent': COLORS[selected] } as CSSProperties}>
          <div className="agc-identity">
            <Orb id={selected} size={88} />
            <div>
              <small>선택한 에이전트</small>
              <h2>{current?.name}</h2>
              <p>{current?.description}</p>
            </div>
            {current && <Chip {...status(current, busy)} />}
          </div>
          <div className="agc-columns">
            <div>
              <h3>할 수 있는 일</h3>
              <ul className="agc-tools">
                {(tools[selected] ?? []).map((tool, index) => <li key={tool} style={{ '--i': index } as CSSProperties}>
                  <span><strong>{tool}</strong><small>{SCOPE[selected] ?? '허용된 범위 안에서'}</small></span>
                  <em>허용</em>
                </li>)}
              </ul>
            </div>
            <div>
              <h3>현재 작업</h3>
              {step && current ? <div className="agc-task" data-visual={step.state}>
                <strong>{step.task ?? step.title}</strong>
                <small>{current.detail || LABEL[step.state]}</small>
              </div> : selected === 'core' && state?.mission ? <div className="agc-task" data-visual={busy ? 'working' : 'completed'}>
                <strong>{state.mission.intent ?? state.mission.prompt}</strong>
                <small>실행 계획 {state.mission.steps.length}단계 · {busy ? '진행 중' : '완료'}</small>
              </div> : <p className="agc-empty">지금은 맡은 작업이 없어요.</p>}
              <h3>누적 기록</h3>
              <div className="agc-tags">
                <span>실행 ×{current?.runs ?? 0}</span>
                <span>성공 ×{current?.ok ?? 0}</span>
                {current?.avg_seconds != null && <span>평균 {current.avg_seconds.toFixed(1)}초</span>}
              </div>
              <p className="agc-note">메일·캘린더 같은 외부 계정에는 접근하지 않아요.</p>
            </div>
          </div>
        </section>

        <section className="agc-card agc-events" aria-label="핸드오프 · 이벤트">
          <header className="agc-card-head"><h2>핸드오프 · 이벤트</h2><span data-live={busy || undefined}><i aria-hidden="true" />LIVE</span></header>
          {events.length ? <ol>
            {events.slice(0, 20).map(event => <li key={event.id} style={{ '--agent': COLORS[event.agent] ?? COLORS.core } as CSSProperties}>
              <b>{clock(event.at)}</b><span>{event.name}</span><small>{event.detail}</small>
            </li>)}
          </ol> : <p className="agc-empty">아직 이 에이전트의 이벤트가 없어요.</p>}
        </section>
      </div>
    </main>

    <Composer variant="dock" draft={draft} setDraft={setDraft} send={send} input={input} disabled={busy || offline} busy={busy}
      placeholder={busy ? '에이전트가 작업 중이에요 · 언제든 멈출 수 있어요' : 'HAI 에게 요청하기…  (보내면 오버뷰에서 진행돼요)'} />
  </section>;
}
