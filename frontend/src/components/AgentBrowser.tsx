import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Browse } from '../lib/live';
import './AgentBrowser.css';
import { useReportPlaying } from '../lib/playing';

/** 리서치 에이전트의 미니 브라우저 (HAI 화면 안).
 *  Replays what the agent really did, one tab per search: types its real query, shows the real results, clicks the
 *  source it really read and scrolls that page's real paragraphs (fetched by the server). No third-party site is embedded. */
type Phase = 'typing' | 'waiting' | 'results' | 'aim' | 'reading' | 'done';

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const shown = (url: string) => { try { const u = new URL(url); return u.host + (u.pathname === '/' ? '' : u.pathname); } catch { return url; } };
const textWidth = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x1100 ? 13 : 7.2), 0);

export default function AgentBrowser({ tabs, live, fresh = live, color, onPlaying }: { tabs: Browse[]; live: boolean; fresh?: boolean; color: string; onPlaying?: (playing: boolean) => void }) {
  // A conversation reopened later starts on its last tab; a live one plays from the first.
  const [at, setAt] = useState(() => (fresh ? 0 : Math.max(0, tabs.length - 1)));
  const [phase, setPhase] = useState<Phase>(fresh ? 'typing' : 'done');
  const [view, setView] = useState<'results' | 'page'>(() => (!fresh && tabs[tabs.length - 1]?.page ? 'page' : 'results'));
  const [typed, setTyped] = useState(0);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [ripple, setRipple] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const latest = useRef({ tabs, live });
  latest.current = { tabs, live };
  const tab = tabs[at];
  const playing = phase !== 'done';
  useReportPlaying(playing, onPlaying);

  useEffect(() => {
    if (phase === 'done' || !latest.current.tabs[at]) return;
    let cancelled = false;
    const now = () => latest.current.tabs[at];
    const speed = () => (latest.current.tabs.length - 1 - at > 1 || !latest.current.live ? 0.45 : 1);  // catch up when behind
    const until = async (ready: () => boolean) => { while (!cancelled && !ready() && latest.current.live) await wait(250); };
    (async () => {
      const query = now().query;
      setView('results'); setAim(null); setPhase('typing');
      if (body.current) body.current.scrollTop = 0;
      for (let i = 1; i <= query.length && !cancelled; i += 1) { setTyped(i); await wait(Math.min(55, 1500 / query.length) * speed()); }
      setPhase('waiting');
      await until(() => !!now().results);
      if (cancelled) return;
      setPhase('results');
      await wait(800 * speed());
      await until(() => now().page !== undefined);
      const page = now().page;
      if (cancelled) return;
      if (page && frame.current) {
        const target = frame.current.querySelector<HTMLElement>(`[data-url="${CSS.escape(page.url)}"]`) ?? frame.current.querySelector<HTMLElement>('[data-url]');
        if (target) {
          target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          await wait(300);
          const box = frame.current.getBoundingClientRect(), spot = target.getBoundingClientRect();
          setPhase('aim');
          setAim({ x: spot.left - box.left + Math.min(spot.width / 2, 120), y: spot.top - box.top + spot.height - 12 });
          await wait(900 * speed());
          if (cancelled) return;
          setRipple(value => value + 1);
          await wait(400);
        }
        setView('page'); setAim(null); setPhase('reading');
        await wait(80);
        const scroller = body.current;
        if (scroller) scroller.scrollTop = 0;
        for (let step = 1; step <= 3 && !cancelled; step += 1) {
          await wait(1100 * speed());
          scroller?.scrollTo({ top: (scroller.scrollHeight - scroller.clientHeight) * (step / 3), behavior: 'smooth' });
        }
        await wait(700 * speed());
      }
      await until(() => at + 1 < latest.current.tabs.length);
      if (cancelled) return;
      if (at + 1 < latest.current.tabs.length) { setTyped(0); setAt(at + 1); setPhase('typing'); }
      else setPhase('done');
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  if (!tab) return null;
  const page = tab.page;
  const onPage = view === 'page' && !!page;
  const address = onPage ? shown(page!.url) : phase === 'typing' ? tab.query.slice(0, typed) : tab.query;
  const listed = phase !== 'typing' && phase !== 'waiting';
  const cursor = phase === 'typing' ? { x: 106 + Math.min(textWidth(address), (frame.current?.clientWidth ?? 600) - 150), y: 59 }
    : aim ?? (onPage ? { x: 300, y: 200 } : { x: 380, y: 140 });

  return <div className="abr" ref={frame} style={{ '--agent': color } as CSSProperties} aria-label="리서치 에이전트의 브라우저">
    <div className="abr-tabs" role="tablist">
      {tabs.map((item, index) => <button key={index} type="button" role="tab" aria-selected={index === at} disabled={playing}
        onClick={() => { setAt(index); setView(item.page ? 'page' : 'results'); }} title={item.query}>
        <i aria-hidden="true">{index === at && onPage ? '📄' : '🔎'}</i>
        <span>{index === at && onPage ? page!.title : item.query}</span>
      </button>)}
    </div>
    <div className="abr-bar">
      <span className="abr-dots" aria-hidden="true"><i /><i /><i /></span>
      <span className="abr-address" data-typing={phase === 'typing' || undefined}>
        <i aria-hidden="true">{onPage ? '🔒' : '🔎'}</i>{address || ' '}
      </span>
    </div>
    <div className="abr-view" ref={body}>
      {onPage ? <article className="abr-page" key={page!.url}>
        {!playing && <button type="button" className="abr-back" onClick={() => setView('results')}>← 검색 결과</button>}
        <small>{page!.host}</small>
        <h4><a href={page!.url} target="_blank" rel="noreferrer">{page!.title}</a></h4>
        {page!.summary && <p className="abr-note">이 페이지는 직접 읽을 수 없어 검색 결과 요약을 보여 줘요.</p>}
        {page!.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
      </article> : <>
        <p className="abr-kicker">웹 검색 · “{tab.query}”</p>
        {tab.results?.length ? <ol className="abr-results">
          {tab.results.map((result, index) => <li key={result.url} data-url={result.url} style={{ '--i': index } as CSSProperties}
            data-show={listed || undefined} data-picked={page?.url === result.url || undefined}>
            <small>{result.host}</small>
            <a href={result.url} target="_blank" rel="noreferrer">{result.title}</a>
          </li>)}
        </ol> : <p className="abr-wait" data-spin={live || undefined}>{phase === 'typing' ? '입력 중…' : live ? '검색 결과를 기다리는 중…' : '이 검색에서는 새 출처를 찾지 못했어요.'}</p>}
        {!playing && page && <button type="button" className="abr-back" onClick={() => setView('page')}>읽은 페이지 보기 →</button>}
      </>}
    </div>
    {playing && <span className="abr-cursor" data-text={phase === 'typing' || undefined} style={{ left: cursor.x, top: cursor.y }} aria-hidden="true">
      <i />
      {ripple > 0 && <b key={ripple} />}
    </span>}
  </div>;
}
