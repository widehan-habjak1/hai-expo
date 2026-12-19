import type { CSSProperties } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { COLORS } from '../lib/live';
import type { Step } from '../lib/live';
import { downloadProject, runProject } from '../lib/runner';
import { downloadCalendar, hasCalendar, printNote, studyMarkdown } from '../lib/study';

/** 전체 답변 보기: under HAI's answer, what each agent actually researched or made, in full. */
const link = { a: (props: object) => <a {...props} target="_blank" rel="noreferrer" /> };

export const hasResult = (step: Step) => !!(step.study || step.code || step.result);

/** The same results as text, so 복사 copies everything the sheet shows. */
export function resultsText(work: Step[]) {
  return work.filter(hasResult).map(step => {
    const body = step.study ? studyMarkdown(step.study)
      : step.code ? [`**${step.code.title}** — ${step.code.summary}`, ...step.code.files.filter(file => file.content)
        .map(file => `#### ${file.path}\n\`\`\`${file.lang}\n${file.content}\n\`\`\``)].join('\n\n')
      : step.result ?? '';
    const sources = step.sources?.length ? `\n\n출처: ${step.sources.map(source => `${source.title} (${source.url})`).join(', ')}` : '';
    return `## ${step.title} 결과\n\n${body}${sources}`;
  }).join('\n\n');
}

export default function AnswerResults({ work }: { work: Step[] }) {
  const shown = work.filter(hasResult);
  if (!shown.length) return null;
  return <div className="ans-results">
    <p className="ans-results-title">에이전트가 조사하고 만든 결과</p>
    {shown.map(step => <section key={step.agent} className="ans-result" style={{ '--agent': COLORS[step.agent] ?? '#2f6bff' } as CSSProperties}>
      <header>
        <i aria-hidden="true" />
        <strong>{step.title}</strong>
        <small>{step.study ? '스터디 노트' : step.code ? '만든 프로그램' : step.agent === 'research' ? '조사 보고서' : '작업 결과'}</small>
        <span className="ans-result-tools">
          {step.study && hasCalendar(step.study) && <button type="button" onClick={() => downloadCalendar(step.study!)}>📅 캘린더</button>}
          {step.study && <button type="button" onClick={() => printNote(step.study!)}>🖨 인쇄 · PDF</button>}
          {step.code && <button type="button" onClick={() => runProject(step.code!)}>▶ 새 탭에서 실행</button>}
          {step.code && <button type="button" onClick={() => downloadProject(step.code!)}>⬇ zip</button>}
        </span>
      </header>

      {step.study ? <div className="ans-markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={link}>{studyMarkdown(step.study)}</ReactMarkdown>
        {!!step.study.quiz?.length && <details className="ans-result-more">
          <summary>정답과 해설 보기</summary>
          <ol>{step.study.quiz.map((item, index) => <li key={index}><b>{item.answer}</b>{item.explain && ` — ${item.explain}`}</li>)}</ol>
        </details>}
      </div>

      : step.code ? <div>
        <p className="ans-result-lead"><b>{step.code.title}</b> — {step.code.summary}</p>
        {step.code.files.filter(file => file.content).map(file => <details key={file.path} className="ans-result-file" open={file.path === step.code!.entry}>
          <summary>{file.path} <small>· {file.content!.split('\n').length}줄</small></summary>
          <pre><code>{file.content}</code></pre>
        </details>)}
      </div>

      : <div className="ans-markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={link}>{step.result!}</ReactMarkdown>
      </div>}

      {!!step.sources?.length && <ol className="ans-result-sources">
        {step.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title || source.url}</a>
          <small>{(() => { try { return new URL(source.url).hostname.replace(/^www\./, ''); } catch { return ''; } })()}</small></li>)}
      </ol>}
    </section>)}
  </div>;
}
