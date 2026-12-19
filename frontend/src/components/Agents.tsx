import { useState } from 'react';
import type { CSSProperties } from 'react';
import { COLORS, LABEL, ask, isLive, useLive } from '../lib/live';
import { AgentGlyph, AgentOrb, CommandBar, EventStream, ListRow, PlanStep, StatCard, StateChip, TopBar, VisualChip } from './Chrome';
import type { Tab } from './Chrome';
import './CoreWorkspace.css';
import './AgentCommand.css';

const tools: Record<string, string[]> = {
  core: ['요청 이해 · 에이전트 선택', '결과 검증 · 종합', '대화 메모리 갱신'],
  research: ['2~3회 심층 웹 검색 (Chrome 에서 직접 검색)', '출처 비교 · 비교표 리포트', '찾은 내용으로 브레인스토밍'],
  school: ['학교 시간표 · 주간 공부 계획표', '실력 맞춤 학습 전략', '난이도별 문제집 추천', '연습 문제 · 채점 · D-day 계획'],
  developer: ['GitHub 저장소 읽고 요약 · 리뷰', '실시간 코딩 (~/HAI-Workspace 새 폴더)', '코드 예시 · 설계 검토'],
  business: ['시장 · 수익 분석', '실행 계획 수립'],
  personal: ['하루 일정 제안', '우선순위 · 루틴 정리'],
};

export default function Agents({ onTab }: { onTab: (tab: Tab) => void }) {
  const { state } = useLive();
  const [selected, setSelected] = useState('core');
  const [draft, setDraft] = useState('');
  const agents = state?.agents ?? [];
  const busy = !!state?.busy;
  const current = agents.find(agent => agent.id === selected);
  const step = state?.mission?.steps.find(item => item.agent === selected && !item.final);
  const working = agents.filter(agent => agent.id !== 'core' && isLive(agent.state)).length;
  const done = agents.reduce((sum, agent) => sum + (agent.id === 'core' ? 0 : agent.ok), 0);
  const timed = agents.filter(agent => agent.avg_seconds != null && agent.id !== 'core');
  const average = timed.length ? timed.reduce((sum, agent) => sum + (agent.avg_seconds ?? 0), 0) / timed.length : null;
  const events = (state?.events ?? []).filter(event => selected === 'core' || event.agent === selected);

  return <section className="hai-v2 hai-page ag" aria-label="에이전트 커맨드 센터">
    <TopBar active="agents" onTab={onTab} />
    <header className="hai-page-header">
      <div className="hai-title-block">
        <small>HAI / 에이전트</small>
        <h1>에이전트 커맨드 센터</h1>
        <p>HAI 코어가 지휘하는 전문 에이전트. 누가 무엇을 하고 있는지 실시간으로 확인하세요.</p>
      </div>
    </header>
    <div className="hai-stats">
      <StatCard index={0} tone="cyan" label="작업 중인 에이전트" value={working} detail={`전문 에이전트 ${Math.max(0, agents.length - 1)}개 + 코어`} />
      <StatCard index={1} tone="green" label="완료한 작업" value={done} detail="이번 전시 세션 누적" />
      <StatCard index={2} tone="amber" label="대화 메모리" value={state?.stats.memories ?? 0} detail="대화에서 배운 사실" />
      <StatCard index={3} tone="blue" label="평균 처리 시간" value={average != null ? `${average.toFixed(1)}초` : '—'} detail="전문 에이전트 1회 작업" />
    </div>
    <div className="ag-body">
      <section className="hai-panel ag-registry" aria-label="에이전트 목록">
        <header className="hai-panel-head"><h2>에이전트 목록</h2><span>{Math.max(0, agents.length - 1)} + CORE</span></header>
        <div className="ag-list hai-scroll">
          {!agents.length && <p className="hai-empty">에이전트를 불러오는 중…</p>}
          {agents.map((agent, index) => <ListRow key={agent.id} index={index} orb={<AgentOrb id={agent.id} />} title={agent.name}
            meta={agent.role} color={COLORS[agent.id]} selected={selected === agent.id} onClick={() => setSelected(agent.id)}
            chip={<VisualChip visual={agent.id === 'core' && !busy ? 'completed' : agent.state}
              label={agent.id === 'core' ? (busy ? '오케스트레이션' : '온라인') : undefined} />} />)}
        </div>
      </section>

      <section className="hai-panel ag-selected" aria-label="선택한 에이전트" key={selected}>
        <div className="ag-identity">
          {selected === 'core' ? <span className="ag-core-glyph"><img src="/hai-v2/core-shell.svg" width="150" height="150" alt="" /><img src="/hai-v2/core-nucleus.svg" width="94" height="94" alt="" /></span>
            : <AgentGlyph id={selected} visual={current?.state === 'idle' ? 'completed' : current?.state ?? 'idle'} />}
          <div className="ag-identity-text">
            <small>선택한 에이전트</small>
            <h2>{current?.name}</h2>
            <p>{current?.description}</p>
          </div>
          <div className="ag-identity-actions">
            {current && <VisualChip visual={selected === 'core' && !busy ? 'completed' : current.state}
              label={selected === 'core' ? (busy ? '오케스트레이션' : '온라인') : undefined} />}
          </div>
        </div>
        <span className="ov-divider" />
        <div className="ag-columns">
          <div className="ag-col">
            <h3 className="hai-label">할 수 있는 일</h3>
            <div className="ag-perms hai-scroll">
              {(tools[selected] ?? []).map((tool, index) => <div className="ag-perm" key={tool} style={{ '--i': index } as CSSProperties}>
                <span><strong>{tool}</strong><small>{selected === 'core' ? '총괄' : '읽기 · 분석 전용'}</small></span>
                <StateChip tone="green">허용</StateChip>
              </div>)}
              <p className="hai-empty">전시용 MVP 라서 외부 계정(메일, 캘린더 등)에는 접근하지 않아요.</p>
            </div>
          </div>
          <div className="ag-col">
            <h3 className="hai-label">현재 작업</h3>
            {step && current ? <>
              <PlanStep color={COLORS[selected]} title={step.title} meta={current.detail || LABEL[step.state]} visual={step.state} />
              {step.task && <p className="ag-run-task">“{step.task}”</p>}
            </> : selected === 'core' && state?.mission ? <PlanStep color={COLORS.core} title={state.mission.intent ?? state.mission.prompt}
              meta={core(state.mission.steps.length)} visual={busy ? 'working' : 'completed'} />
              : <p className="hai-empty">지금은 맡은 작업이 없어요.</p>}
            <h3 className="hai-label">누적 기록</h3>
            <div className="ag-tags">
              <span>실행 ×{current?.runs ?? 0}</span>
              <span>성공 ×{current?.ok ?? 0}</span>
              {current?.avg_seconds != null && <span>평균 {current.avg_seconds.toFixed(1)}초</span>}
            </div>
          </div>
        </div>
      </section>

      <EventStream title="핸드오프 · 이벤트" events={events} live={busy} empty="아직 이 에이전트의 이벤트가 없어요." />
    </div>
    <CommandBar value={draft} onChange={setDraft} busy={busy}
      onSubmit={() => { const text = draft.trim(); setDraft(''); onTab('overview'); void ask(text); }} />
  </section>;
}

const core = (count: number) => `실행 계획 ${count}단계`;
