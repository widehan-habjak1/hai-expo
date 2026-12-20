import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { digest } from '../lib/answer-digest';
import type { Mission, Step } from '../lib/live';
import AnswerResults, { hasResult, resultsText } from './AnswerResults';
import './AnswerCard.css';

const SHOWN = 4;

/** 미션 레일의 답변: 긴 문단 대신 요약 한 줄 + 번호 카드, 전체 답변은 읽기 창에서. */
export default function AnswerCard({ text, route, prompt, accent, work = [], check }: { text: string; route: string; prompt?: string; accent: string; work?: Step[]; check?: Mission['check'] }) {
  const view = useMemo(() => digest(text), [text]);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const extra = view.points.length - SHOWN;
  const extras = work.filter(hasResult);
  const full = useMemo(() => (extras.length ? `${text}\n\n---\n\n${resultsText(extras)}` : text), [text, extras]);
  const minutes = Math.max(1, Math.round(full.length / 700));
  async function copy() {
    try { await navigator.clipboard.writeText(full); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { setCopied(false); }
  }
  return <section className="ans" style={{ '--ans-accent': accent } as CSSProperties}>
    <header className="ans-head">
      <span className="ans-mark" aria-hidden="true" />
      <div><strong>HAI 의 답변</strong><small>{route}</small></div>
      <span className="ans-meta">{view.points.length ? `${view.points.length}개 항목 · ` : ''}{minutes}분</span>
    </header>
    {view.lead && <p className="ans-lead">{view.lead}</p>}
    {!!view.points.length && <ol className="ans-points">
      {view.points.slice(0, SHOWN).map((point, index) => <li key={index} style={{ '--i': index } as CSSProperties}>
        <b>{String(index + 1).padStart(2, '0')}</b>
        <div><strong>{point.title}</strong>{point.body && <span>{point.body}</span>}</div>
      </li>)}
    </ol>}
    {extra > 0 && <p className="ans-more">+{extra}개 항목은 전체 답변에서</p>}
    {check && <Verified check={check} />}
    <footer className="ans-actions">
      <button type="button" className="ans-open" onClick={() => setOpen(true)}>{extras.length ? '전체 답변 · 에이전트 결과 보기 ↗' : '전체 답변 보기 ↗'}</button>
      <button type="button" className="ans-copy" onClick={() => void copy()}>{copied ? '복사됨 ✓' : '복사'}</button>
    </footer>
    {open && createPortal(<div className="hai-v2 ans-sheet-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <article className="ans-sheet" role="dialog" aria-modal="true" aria-label="HAI 전체 답변"
        style={{ '--ans-accent': accent } as CSSProperties} onClick={event => event.stopPropagation()}>
        <header className="ans-sheet-head">
          <div><small>{route} · 약 {minutes}분 분량</small>{prompt && <h2>“{prompt}”</h2>}</div>
          <div className="ans-sheet-tools">
            <button type="button" onClick={() => void copy()}>{copied ? '복사됨 ✓' : '복사'}</button>
            <button type="button" onClick={() => setOpen(false)} aria-label="닫기">✕</button>
          </div>
        </header>
        <div className="ans-sheet-body ans-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: props => <a {...props} target="_blank" rel="noreferrer" /> }}>{text}</ReactMarkdown>
        </div>
        <AnswerResults work={extras} />
      </article>
    </div>, document.body)}
  </section>;
}

/** How HAI 코어 checked this answer before showing it. */
function Verified({ check }: { check: NonNullable<Mission['check']> }) {
  const done = [check.calc ? `계산 ${check.calc}개 재확인` : '', check.search ? `최신 정보 검색 · “${check.search}”` : ''].filter(Boolean);
  return <div className="ans-check" data-fixed={check.fixed.length ? true : undefined}>
    <span>{check.fixed.length ? '✎ 검증 후 수정' : '✓ 코어 검증'}</span>
    <small>{[...done, ...(check.fixed.length ? check.fixed : done.length ? [] : ['사실·숫자 확인 완료'])].join(' · ')}</small>
  </div>;
}
