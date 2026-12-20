import type { QuizItem, StudyNote } from './live';

/** What the visitor can take away from the school agent's study note: a calendar file and a printable page. */
const WEEKDAY: Record<string, [string, number]> = { 월: ['MO', 1], 화: ['TU', 2], 수: ['WE', 3], 목: ['TH', 4], 금: ['FR', 5], 토: ['SA', 6], 일: ['SU', 0] };
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (date: Date) => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
const icsText = (text: string) => text.replace(/\\/g, '\\\\').replace(/[,;]/g, match => `\\${match}`).replace(/\n/g, '\\n');

/** "19:00-20:30", "19시~20시", "7:00 PM" are all read as a start and an end (hours, minutes). */
export function parseTime(text: string): [number, number, number, number] | null {
  const times = [...text.matchAll(/(\d{1,2})(?:[:시]\s*(\d{2}))?/g)].map(match => [Number(match[1]), Number(match[2] ?? 0)]);
  if (!times.length || times[0][0] > 23) return null;
  const [start, end] = [times[0], times[1] ?? [Math.min(23, times[0][0] + 1), times[0][1]]];
  return [start[0], start[1], end[0], end[1]];
}

/** "12/21(월)", "12.21", "12월 21일" → that date (this year, or next year for January in December). */
function dayDate(text: string, now: Date) {
  const dated = text.match(/(\d{1,2})\s*[/.월]\s*(\d{1,2})/);
  if (!dated) return null;
  const date = new Date(now.getFullYear(), Number(dated[1]) - 1, Number(dated[2]));
  if (date.getTime() < now.getTime() - 180 * 86_400_000) date.setFullYear(date.getFullYear() + 1);
  return date;
}

export function hasCalendar(note: StudyNote) {
  return !!note.days?.some(item => dayDate(item.date, new Date()) && item.tasks.length)
    || !!note.timetable?.rows.some(row => parseTime(row.time) && row.cells.some(cell => cell.trim()));
}

/** A weekly-repeating calendar (.ics) for every filled cell of the timetable, until the D-day or for 8 weeks. */
export function downloadCalendar(note: StudyNote) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HAI//School Agent//KO', 'CALSCALE:GREGORIAN'];
  const until = note.dday ? `${note.dday.date.replace(/-/g, '')}T235959` : '';
  const now = new Date();
  const ymd = (date: Date) => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  note.days?.forEach((item, index) => {  // a Day plan: one all-day event per dated Day, its tasks in the description
    const date = dayDate(item.date, now);
    if (!date || !item.tasks.length) return;
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    lines.push('BEGIN:VEVENT', `UID:hai-${Date.now()}-day-${index}@hai`, `DTSTAMP:${stamp(now)}`, `DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(next)}`,
      `SUMMARY:${icsText(`${item.day} · ${item.tasks.join(', ')}`.slice(0, 180))}`, `DESCRIPTION:${icsText(`${item.tasks.join('\n')}\n\n${note.title} · HAI 스쿨 에이전트`)}`, 'END:VEVENT');
  });
  note.timetable?.rows.forEach((row, r) => {
    const time = parseTime(row.time);
    if (!time) return;
    row.cells.forEach((cell, c) => {
      const label = note.timetable!.days[c] ?? '';
      const dated = dayDate(label, now);  // "12/20(일)": that one day; "월": every Monday
      const day = WEEKDAY[label.replace(/^Day\s*\d+\s*/i, '')[0] ?? ''];
      if (!cell.trim() || (!dated && !day)) return;
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), time[0], time[1]);
      if (dated) start.setFullYear(dated.getFullYear(), dated.getMonth(), dated.getDate());
      else start.setDate(start.getDate() + ((day![1] - start.getDay() + 7) % 7));
      const end = new Date(start);
      end.setHours(time[2], time[3]);
      if (end <= start) end.setTime(start.getTime() + 60 * 60 * 1000);
      lines.push('BEGIN:VEVENT', `UID:hai-${Date.now()}-${r}-${c}@hai`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
        ...(dated ? [] : [`RRULE:FREQ=WEEKLY;BYDAY=${day![0]};${until ? `UNTIL=${until}` : 'COUNT=8'}`]),
        `SUMMARY:${icsText(cell)}`, `DESCRIPTION:${icsText(`${note.title} · HAI 스쿨 에이전트`)}`, 'END:VEVENT');
    });
  });
  lines.push('END:VCALENDAR');
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `${note.title.replace(/[\\/:*?"<>|]/g, '')}.ics` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const html = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function daysLeft(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const today = new Date();
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
}

/** A clean printable page (Save as PDF from the print dialog), opened in a new tab. Answers go on a separate last page. */
export function printNote(note: StudyNote) {
  const table = note.timetable ? `<h2>${html(note.labels?.timetable || '시간표')}</h2><table><tr><th>시간</th>${note.timetable.days.map(day => `<th>${html(day)}</th>`).join('')}</tr>
    ${note.timetable.rows.map(row => `<tr><th>${html(row.time)}</th>${row.cells.map(cell => `<td>${html(cell)}</td>`).join('')}</tr>`).join('')}</table>` : '';
  const plan = note.days?.length ? `<h2>${html(note.labels?.timetable || 'Day별 일정')}</h2><table class="days">${note.days.map(item =>
    `<tr><th>${html(item.day)}${item.date ? `<br><small>${html(item.date)}</small>` : ''}</th><td><span class="box">☐</span>${item.tasks.map(html).join(' · ')}</td></tr>`).join('')}</table>` : '';
  const strategy = note.strategy.length ? `<h2>${html(note.labels?.strategy || '학습 전략')}</h2><ol class="check">${note.strategy.map(item => `<li><b>${html(item.title)}</b> ${html(item.detail)}</li>`).join('')}</ol>` : '';
  const books = note.books.length ? `<h2>${html(note.labels?.books || '문제집')}</h2><ul>${note.books.map(item => `<li><span class="lv">${item.level}</span><b>${html(item.name)}</b>${item.check ? ' <small>(확인 필요)</small>' : ''} — ${html(item.why)}</li>`).join('')}</ul>` : '';
  const quiz = note.quiz?.length ? `<h2>${html(note.labels?.quiz || '연습 문제')}</h2><ol>${note.quiz.map(item => `<li>${html(item.q)}${item.choices.length ? `<ol class="choices">${item.choices.map(choice => `<li>${html(choice)}</li>`).join('')}</ol>` : '<div class="blank"></div>'}</li>`).join('')}</ol>
    <section class="answers"><h2>정답과 해설</h2><ol>${note.quiz.map(item => `<li><b>${html(item.answer)}</b> — ${html(item.explain)}</li>`).join('')}</ol></section>` : '';
  const dday = note.dday ? `<span class="dday">${html(note.dday.label)} · ${html(note.dday.date)} (D${daysLeft(note.dday.date) >= 0 ? '-' : '+'}${Math.abs(daysLeft(note.dday.date))})</span>` : '';
  const page = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${html(note.title)} · HAI 스터디 노트</title><style>
  @page { margin: 16mm; } * { box-sizing: border-box; }
  body { max-width: 820px; margin: 32px auto; padding: 0 24px; font: 15px/1.7 -apple-system, 'Pretendard', 'Apple SD Gothic Neo', sans-serif; color: #0b1530; }
  header { padding-bottom: 14px; border-bottom: 3px solid #5ce0ae; } header small { color: #1f9d6b; font-weight: 700; letter-spacing: .04em; }
  h1 { margin: 4px 0; font-size: 26px; } header p { margin: 2px 0; color: #5b6b8c; } .dday { display: inline-block; margin-top: 6px; padding: 2px 10px; border-radius: 99px; background: #e6faf2; color: #1f9d6b; font-weight: 700; font-size: 13px; }
  h2 { margin: 28px 0 10px; font-size: 18px; } table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #d6e0f5; padding: 8px; text-align: center; word-break: keep-all; } th { background: #f3f8ff; } td { height: 44px; }
  .days th { width: 96px; white-space: nowrap; } .days td { height: auto; text-align: left; } .days tr { break-inside: avoid; } .box { margin-right: 8px; color: #9aa8c4; }
  .check { list-style: none; padding: 0; } .check li::before { content: '☐'; margin-right: 8px; } li { margin: 6px 0; }
  .lv { display: inline-block; margin-right: 8px; padding: 0 8px; border-radius: 6px; background: #eef3ff; font-size: 12px; } small { color: #9aa8c4; }
  .choices { list-style: circled-decimal; margin: 6px 0; } .blank { height: 36px; border-bottom: 1px dashed #9aa8c4; width: 60%; }
  .answers { break-before: page; } .print { position: fixed; top: 16px; right: 16px; padding: 8px 18px; border: 0; border-radius: 99px; background: #1f9d6b; color: #fff; font: 600 14px sans-serif; cursor: pointer; }
  @media print { .print { display: none; } body { margin: 0; } }
</style></head><body><button class="print" onclick="print()">🖨 인쇄 · PDF 저장</button>
<header><small>HAI 스쿨 에이전트 · 스터디 노트</small><h1>${html(note.title)}</h1><p>${html(note.goal)}</p><p>${html(note.level)}</p>${dday}</header>
${table}${plan}${strategy}${books}${quiz}</body></html>`;
  window.open(URL.createObjectURL(new Blob([page], { type: 'text/html' })), '_blank');
}

const normal = (text: string) => text.toLowerCase().replace(/^[①-⑤]|^[a-e1-5][.)]\s*/i, '').replace(/[\s.,·'"`()[\]{}]/g, '');

/** Grade one answer: the exact choice for multiple choice; for short answers the same text or the same number. */
export function grade(item: QuizItem, given: string) {
  if (!given.trim()) return false;
  const a = normal(item.answer), g = normal(given);
  if (a === g) return true;
  const number = (text: string) => { const value = Number(text.replace(/[^\d.\-/]/g, '')); return Number.isFinite(value) && /\d/.test(text) ? value : null; };
  const [na, ng] = [number(item.answer), number(given)];
  if (!item.choices.length && na !== null && ng !== null && Math.abs(na - ng) < 1e-9) return true;
  return !item.choices.length && a.length > 1 && (a.includes(g) && g.length >= Math.ceil(a.length * 0.6));
}

/** The study note as markdown, for the answer sheet (전체 답변 보기) and copying. */
export function studyMarkdown(note: StudyNote) {
  const out = [`**${note.title}**${note.goal ? ` — ${note.goal}` : ''}`];
  if (note.level) out.push(`수준: ${note.level}`);
  if (note.dday) out.push(`${note.dday.label}: ${note.dday.date} (D${daysLeft(note.dday.date) >= 0 ? '-' : '+'}${Math.abs(daysLeft(note.dday.date))})`);
  const cell = (text: string) => (text || '·').replace(/\|/g, '/');
  if (note.timetable) {
    out.push('', `### ${note.labels?.timetable || '시간표'}`, `| 시간 | ${note.timetable.days.map(cell).join(' | ')} |`, `|${'---|'.repeat(note.timetable.days.length + 1)}`,
      ...note.timetable.rows.map(row => `| ${cell(row.time)} | ${row.cells.map(cell).join(' | ')} |`));
  }
  if (note.days?.length) out.push('', `### ${note.labels?.timetable || 'Day별 일정'}`, '| Day | 날짜 | 할 일 |', '|---|---|---|',
    ...note.days.map(item => `| ${cell(item.day)} | ${cell(item.date)} | ${cell(item.tasks.join(' · '))} |`));
  if (note.strategy.length) out.push('', `### ${note.labels?.strategy || '학습 전략'}`, ...note.strategy.map((item, index) => `${index + 1}. **${item.title}**: ${item.detail}`));
  if (note.books.length) out.push('', `### ${note.labels?.books || '문제집'}`, ...note.books.map(item => `- **[${item.level}] ${item.name}**${item.check ? ' (확인 필요)' : ''}: ${item.why}`));
  if (note.quiz?.length) {
    out.push('', `### ${note.labels?.quiz || '연습 문제'}`, ...note.quiz.map((item, index) => `${index + 1}. ${item.q}${item.choices.length ? `  \n   ${item.choices.map((choice, n) => `${'①②③④⑤'[n]} ${choice}`).join('  ')}` : ''}`));
  }
  return out.join('\n');
}
