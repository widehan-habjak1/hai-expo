import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { StudyNote } from '../lib/live';
import { daysLeft, downloadCalendar, grade, hasCalendar, printNote } from '../lib/study';
import './AgentNotebook.css';
import { useReportPlaying } from '../lib/playing';

/** 스쿨 에이전트의 스터디 노트 (HAI 화면 안).
 *  Fills in the note the agent really wrote: the timetable cell by cell, then the strategy, workbooks and practice
 *  questions (which arrive a little later). Afterwards the visitor can tick off the plan, solve and grade the questions,
 *  add the timetable to their calendar or print the note. */
type Section = 'timetable' | 'days' | 'strategy' | 'books' | 'quiz';
const NAMES: Record<Section, string> = { timetable: '시간표', days: 'Day별 일정', strategy: '학습 전략', books: '문제집', quiz: '연습 문제' };
const ORDER: Section[] = ['timetable', 'days', 'strategy', 'books', 'quiz'];
const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const LEVEL_TONE: Record<string, string> = { 기본: '#1f9d6b', 중급: '#2f6bff', 심화: '#a24bdc' };

export default function AgentNotebook({ note, live, fresh = live, color, onPlaying }: { note: StudyNote; live: boolean; fresh?: boolean; color: string; onPlaying?: (playing: boolean) => void }) {
  const present = (current: StudyNote, live: boolean) => ORDER.filter(section =>
    section === 'timetable' ? !!current.timetable : section === 'days' ? !!current.days?.length
      : section === 'quiz' ? (current.quiz === null ? live : current.quiz.length > 0) : current[section].length > 0);
  const count = (current: StudyNote, section: Section) => section === 'timetable' ? current.timetable?.rows.length ?? 0
    : section === 'days' ? current.days?.length ?? 0 : section === 'quiz' ? current.quiz?.length ?? 0 : current[section].length;
  const label = (section: Section) => section === 'days' ? note.labels?.timetable || NAMES.days : note.labels?.[section] || NAMES[section];
  const sections = present(note, live);
  const [tab, setTab] = useState<Section>(() => sections[0] ?? 'strategy');
  const [shown, setShown] = useState<Partial<Record<Section, number>>>(() => (fresh ? {} : { timetable: Infinity, days: Infinity, strategy: Infinity, books: Infinity, quiz: Infinity }));
  const [playing, setPlaying] = useState(fresh);
  useReportPlaying(playing, onPlaying);
  const [cursor, setCursor] = useState<{ x: number; y: number; writing: boolean } | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [doneDays, setDoneDays] = useState<Set<number>>(new Set());
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [graded, setGraded] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const latest = useRef({ note, live });
  latest.current = { note, live };

  /** Fly the agent's pen to an element of the note (scrolling the note so it is in view). */
  async function aim(selector: string, writing = true) {
    const target = frame.current?.querySelector<HTMLElement>(selector);
    if (!target || !frame.current || !body.current) return;
    const box = body.current, top = target.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + target.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 3);
    await wait(30);
    const outer = frame.current.getBoundingClientRect(), spot = target.getBoundingClientRect();
    setCursor({ x: spot.left - outer.left + Math.min(spot.width - 8, 28), y: spot.top - outer.top + spot.height / 2, writing });
  }

  useEffect(() => {
    if (!playing) return;
    let cancelled = false;
    const speed = () => (latest.current.live ? 1 : 0.35);
    (async () => {
      for (const section of ORDER) {
        if (cancelled) return;
        if (section === 'quiz') while (!cancelled && latest.current.note.quiz === null && latest.current.live) await wait(250);
        const current = latest.current.note;
        if (!present(current, latest.current.live).includes(section)) continue;
        setTab(section);
        if (body.current) body.current.scrollTop = 0;
        await wait(350);
        if (section === 'timetable') {
          const rows = current.timetable!.rows, columns = current.timetable!.days.length;
          for (let index = 0; index < rows.length * columns && !cancelled; index += 1) {
            const [r, c] = [Math.floor(index / columns), index % columns];
            setShown(old => ({ ...old, timetable: index + 1 }));
            if (rows[r].cells[c]) { await aim(`[data-cell="${r}-${c}"]`); await wait(230 * speed()); }
          }
        } else {
          const total = count(current, section);
          for (let index = 0; index < total && !cancelled; index += 1) {
            setShown(old => ({ ...old, [section]: index + 1 }));
            await wait(60);
            await aim(`[data-item="${section}-${index}"]`);
            await wait((section === 'days' ? (total > 14 ? 160 : 320) : section === 'strategy' ? 750 : 600) * speed());
          }
        }
        setShown(old => ({ ...old, [section]: Infinity }));
        await wait(300);
      }
      if (cancelled) return;
      setCursor(null);
      setPlaying(false);
      const final = present(latest.current.note, false);
      setTab(final.includes('quiz') ? 'quiz' : final[0] ?? 'strategy');  // end on the questions: "now try them"
      if (body.current) body.current.scrollTop = 0;
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const visible = (section: Section, index: number) => index < (shown[section] ?? 0);
  const left = note.dday ? daysLeft(note.dday.date) : null;
  const quiz = note.quiz ?? [];
  const score = quiz.filter((item, index) => grade(item, answers[index] ?? '')).length;
  const done = note.strategy.length ? Math.round((checked.size / note.strategy.length) * 100) : 0;

  return <div className="anb" ref={frame} style={{ '--agent': color } as CSSProperties} aria-label="스쿨 에이전트의 스터디 노트">
    <div className="anb-top">
      <span className="anb-rings" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
      <small>HAI 스터디 노트</small>
      {note.dday && left !== null && <span className="anb-dday" title={note.dday.date}>{note.dday.label} <b>D{left > 0 ? `-${left}` : left === 0 ? '-DAY' : `+${-left}`}</b></span>}
    </div>
    <header className="anb-cover">
      <h4>{note.title}</h4>
      {note.goal && <p>🎯 {note.goal}</p>}
      {note.level && <small>{note.level}</small>}
    </header>
    <div className="anb-tabs" role="tablist">
      {sections.map(section => <button key={section} type="button" role="tab" aria-selected={tab === section} disabled={playing} onClick={() => setTab(section)}>
        {label(section)}
        {section === 'quiz' && note.quiz === null ? <em className="anb-spin" aria-label="출제 중" /> : <span>{count(note, section)}</span>}
      </button>)}
    </div>
    <div className="anb-body" ref={body}>
      {tab === 'timetable' && note.timetable && <table className="anb-table">
        <thead><tr><th />{note.timetable.days.map(day => <th key={day}>{day}</th>)}</tr></thead>
        <tbody>{note.timetable.rows.map((row, r) => <tr key={r}>
          <th>{row.time}</th>
          {row.cells.map((cell, c) => {
            const on = visible('timetable', r * note.timetable!.days.length + c) && !!cell;
            return <td key={c} data-cell={`${r}-${c}`} data-on={on || undefined}>{on && <span>{cell}</span>}</td>;
          })}
        </tr>)}</tbody>
      </table>}

      {tab === 'days' && note.days && <>
        {!playing && <div className="anb-progress"><span style={{ width: `${Math.round((doneDays.size / note.days.length) * 100)}%` }} /><small>{doneDays.size}/{note.days.length} 완료</small></div>}
        <ol className="anb-days">
          {note.days.map((item, index) => visible('days', index) && <li key={index} data-item={`days-${index}`} data-done={doneDays.has(index) || undefined}
            data-rest={item.tasks.length > 0 && item.tasks.every(task => /휴식|쉬는\s*날|rest|off/i.test(task)) || undefined}>
            <label>
              <input type="checkbox" disabled={playing} checked={doneDays.has(index)} aria-label={`${item.day} 완료`}
                onChange={() => setDoneDays(old => { const next = new Set(old); if (next.has(index)) next.delete(index); else next.add(index); return next; })} />
              <span className="anb-day"><b>{item.day}</b>{item.date && <small>{item.date}</small>}</span>
              <ul>{item.tasks.map((task, n) => <li key={n}>{task}</li>)}</ul>
            </label>
          </li>)}
        </ol>
      </>}

      {tab === 'strategy' && <>
        {!playing && <div className="anb-progress"><span style={{ width: `${done}%` }} /><small>{checked.size}/{note.strategy.length} 완료</small></div>}
        <ol className="anb-steps">
          {note.strategy.map((item, index) => visible('strategy', index) && <li key={index} data-item={`strategy-${index}`} data-done={checked.has(index) || undefined}>
            <label>
              <input type="checkbox" disabled={playing} checked={checked.has(index)}
                onChange={() => setChecked(old => { const next = new Set(old); if (next.has(index)) next.delete(index); else next.add(index); return next; })} />
              <span><b>{item.title}</b>{item.detail}</span>
            </label>
          </li>)}
        </ol>
      </>}

      {tab === 'books' && <ul className="anb-books">
        {note.books.map((item, index) => visible('books', index) && <li key={index} data-item={`books-${index}`} style={{ '--tone': LEVEL_TONE[item.level] } as CSSProperties}>
          <span className="anb-level">{item.level}</span>
          <div><b>{item.name}</b>{item.check && <small className="anb-check">확인 필요</small>}<p>{item.why}</p></div>
        </li>)}
        {note.books.some(item => item.check) && !playing && <p className="anb-note">‘확인 필요’ 표시는 이름·판이 정확한지 서점에서 한 번 더 확인해 주세요.</p>}
      </ul>}

      {tab === 'quiz' && (note.quiz === null ? <p className="anb-wait"><em className="anb-spin" />수준에 맞는 연습 문제를 내는 중…</p> : <>
        {graded && <div className="anb-score" data-perfect={score === quiz.length || undefined}>
          <b>{score} / {quiz.length}</b><span>{score === quiz.length ? '완벽해요! 🎉' : score >= quiz.length / 2 ? '좋아요, 틀린 문제의 해설을 읽어 보세요.' : '해설을 보고 다시 풀어 봐요.'}</span>
          <button type="button" onClick={() => { setAnswers({}); setGraded(false); }}>다시 풀기</button>
        </div>}
        <ol className="anb-quiz">
          {quiz.map((item, index) => {
            if (!visible('quiz', index)) return null;
            const given = answers[index] ?? '', right = graded && grade(item, given);
            return <li key={index} data-item={`quiz-${index}`} data-result={graded ? (right ? 'right' : 'wrong') : undefined}>
              <p>{item.q}</p>
              {item.choices.length ? <div className="anb-choices">
                {item.choices.map(choice => <button key={choice} type="button" disabled={playing || graded} aria-pressed={given === choice}
                  data-answer={graded && grade(item, choice) || undefined} onClick={() => setAnswers(old => ({ ...old, [index]: choice }))}>{choice}</button>)}
              </div> : <input type="text" value={given} disabled={playing || graded} placeholder="답을 입력하세요" aria-label={`${index + 1}번 답`}
                onChange={event => setAnswers(old => ({ ...old, [index]: event.target.value }))} />}
              {graded && <p className="anb-explain">{right ? '✓ 정답' : `✗ 정답: ${item.answer}`}{item.explain && ` — ${item.explain}`}</p>}
            </li>;
          })}
        </ol>
        {!playing && !graded && quiz.length > 0 && <button type="button" className="anb-grade" onClick={() => setGraded(true)}
          disabled={!Object.values(answers).some(value => value.trim())}>채점하기</button>}
      </>)}
    </div>
    <div className="anb-actions">
      {hasCalendar(note) && <button type="button" disabled={playing} onClick={() => downloadCalendar(note)}>📅 캘린더에 추가 (.ics)</button>}
      <button type="button" disabled={playing} onClick={() => printNote(note)}>🖨 인쇄 · PDF</button>
      <small>{playing ? '스쿨 에이전트가 노트를 채우는 중…' : hasCalendar(note) ? (note.days?.length || /\d/.test(note.timetable?.days[0] ?? '') ? '날짜별 일정으로 캘린더 앱에 들어가요' : '시간표는 매주 반복 일정으로 캘린더 앱에 들어가요') : '문제는 바로 풀고 채점할 수 있어요'}</small>
    </div>
    {cursor && playing && <span className="anb-cursor" data-writing={cursor.writing || undefined} style={{ left: cursor.x, top: cursor.y }} aria-hidden="true"><i /></span>}
  </div>;
}
