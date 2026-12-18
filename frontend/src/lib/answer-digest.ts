/** Turn a Markdown answer into a scannable digest: one lead paragraph plus titled points. */
export type Point = { title: string; body: string };
export type Digest = { lead: string; points: Point[]; words: number; minutes: number };

const LIST = /^\s{0,3}(?:\d{1,2}[.)]|[-*•])\s+(.*)$/;

function plain(text: string) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitPoint(raw: string): Point {
  const text = raw.trim();
  const bold = text.match(/^\*\*(.+?)\*\*\s*[:.\-–—]?\s*([\s\S]*)$/);
  if (bold) return { title: plain(bold[1]).replace(/[:.]$/, ''), body: plain(bold[2]) };
  const clean = plain(text.replace(/\*\*|__/g, ''));
  const split = clean.match(/^(.{3,70}?)(?::\s|\s[–—-]\s)(.+)$/);
  if (split) return { title: split[1].trim(), body: split[2].trim() };
  const words = clean.split(' ');
  // "Menu Analisis Keuangan untuk laporan …": keep the short noun phrase as the title.
  const cut = words.findIndex((word, index) => index >= 2 && /^(untuk|yang|agar|supaya|dengan|karena|for|to|that|which|위한|위해|위해서|으로|하기)$/i.test(word));
  if (cut > 0 && cut <= 8 && words.length - cut >= 2) return { title: words.slice(0, cut).join(' '), body: words.slice(cut).join(' ') };
  if (clean.length <= 72) return { title: clean, body: '' };
  const size = 7;
  return { title: words.slice(0, size).join(' '), body: words.slice(size).join(' ') };
}

export function digest(markdown: string): Digest {
  const source = markdown.replace(/```[\s\S]*?(```|$)/g, '\n').replace(/\r/g, '');
  const words = plain(source.replace(/\*\*|__/g, '')).split(' ').filter(Boolean).length;
  const points: Point[] = [];
  const paragraphs: string[] = [];
  let current: string[] = [];
  let item: string[] | null = null;
  const flushItem = () => { if (item) points.push(splitPoint(item.join(' '))); item = null; };
  const flushParagraph = () => { if (current.length) paragraphs.push(current.join(' ')); current = []; };
  const rows: string[][] = [];
  const sections: { title: string; body: string[] }[] = [];
  for (const line of source.split('\n')) {
    const heading = line.match(/^\s{0,3}#{1,4}\s+(.+)$/);
    if (heading) {
      sections.push({ title: plain(heading[1].replace(/\*\*|__/g, '')).replace(/^\d{1,2}[.)]\s*/, ''), body: [] });
    } else if (sections.length && line.trim() && !/^\s*\|/.test(line) && !/^\s*[-=]{3,}\s*$/.test(line)
        && sections[sections.length - 1].body.length < 2) {
      sections[sections.length - 1].body.push(line.replace(LIST, '$1'));
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      // Markdown table row: separator rows are dropped, the header row is removed below.
      flushItem();
      flushParagraph();
      const cells = line.trim().slice(1, -1).split('|').map(cell => plain(cell.replace(/\*\*|__/g, '')));
      if (!cells.every(cell => /^:?-{2,}:?$/.test(cell))) rows.push(cells);
      continue;
    }
    const match = line.match(LIST);
    if (match && !/^\s{4,}/.test(line)) {
      flushParagraph();
      flushItem();
      item = [match[1]];
    } else if (!line.trim()) {
      flushItem();
      flushParagraph();
    } else if (item && /^\s+/.test(line)) {
      item.push(line.trim());
    } else {
      flushItem();
      current.push(line.trim());
    }
  }
  flushItem();
  flushParagraph();

  let lead = paragraphs.find(text => plain(text).length > 0) ?? '';
  const headed = sections.filter(section => section.title && !/^(출처|sources?|sumber)$/i.test(section.title));
  if (headed.length >= 2) {
    // A sectioned answer: each ### heading is one point; its first line explains it.
    points.splice(0, points.length, ...headed.map(section => ({
      title: section.title,
      body: plain(section.body.join(' ').replace(/\*\*|__/g, '')).slice(0, 160),
    })));
  }
  if (!points.length && rows.length > 1) {
    for (const cells of rows.slice(1)) {
      const filled = cells.filter(Boolean);
      if (filled.length) points.push({ title: filled[0], body: filled.slice(1).join(' · ') });
    }
  }
  if (!points.length) {
    // Inline numbering in one paragraph: "…bisnis: 1. Menu A untuk … 2. Menu B …"
    for (const [index, text] of paragraphs.entries()) {
      const parts = text.split(/\s(?=\d{1,2}[.)]\s+\S)/);
      if (parts.length >= 3) {
        parts.slice(1).forEach(part => points.push(splitPoint(part.replace(/^\d{1,2}[.)]\s+/, ''))));
        lead = index === 0 ? parts[0] : paragraphs[0];
        break;
      }
    }
  }
  lead = plain(lead.replace(/\*\*|__/g, ''));
  return { lead, points, words, minutes: Math.max(1, Math.round(words / 200)) };
}
