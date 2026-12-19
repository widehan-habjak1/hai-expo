"""HAI Expo 데스크톱 액션 (macOS, 로컬 실행 전용).

에이전트가 실제로 이 Mac 에서 일한다: 리서치·스쿨은 Chrome 창을 열어 검색하고 결과 문서를 띄우고,
개발자는 ~/HAI-Workspace 아래 새 폴더에 코드를 한 줄씩 써 내려가며 VS Code 로 보여 준다.

안전 원칙 (관람객이 프롬프트를 입력하므로):
- 파일 쓰기는 WORKSPACE 안의 새 프로젝트 폴더에만. 경로는 검증하고(절대 경로, .., 숨김 파일, 허용되지 않은 확장자 거부),
  파일 개수·크기를 제한한다. 생성된 코드는 절대 실행하지 않는다.
- 브라우저는 http(s) URL 과 WORKSPACE 안의 로컬 HTML 만 연다. AppleScript 에는 값을 argv 로만 넘긴다(문자열 조합 금지).
- Vercel(서버리스)이나 macOS 가 아니면 아무 것도 하지 않는다. 끄려면 .env 에 EXPO_DESK_ACTIONS=false.
"""
import asyncio
import html
import json
import os
import random
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote_plus, urlsplit

WORKSPACE = Path(os.getenv('EXPO_WORKSPACE', '~/HAI-Workspace')).expanduser()
CHROME = Path('/Applications/Google Chrome.app')
EDITOR = next((app for app in (Path('/Applications/Visual Studio Code.app'), Path('/Applications/Cursor.app')) if app.is_dir()), None)
CODE_EXT = {'.py', '.js', '.mjs', '.ts', '.html', '.css', '.json', '.md', '.txt', '.java', '.c', '.cpp', '.go', '.rs', '.kt', '.swift', '.sh'}
MAX_FILES, MAX_BYTES = 6, 40_000
PORT = os.getenv('EXPO_PORT', '8100')
HAI_URL = f'http://127.0.0.1:{PORT}/'
# Where the HAI page itself can be open: the built app (start.sh) or the Vite dev server.
HAI_PREFIXES = (f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}', 'http://127.0.0.1:3100', 'http://localhost:3100')


def enabled():
    return (sys.platform == 'darwin' and not os.getenv('VERCEL')
            and os.getenv('EXPO_DESK_ACTIONS', 'true').lower() not in ('0', 'false', 'off'))


async def run(*args, timeout=15):
    """Run a fixed program with argv (no shell). Returns stdout text, '' on any failure."""
    try:
        process = await asyncio.create_subprocess_exec(*map(str, args), stdin=asyncio.subprocess.DEVNULL,
                                                       stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        try:
            async with asyncio.timeout(timeout):
                out, _ = await process.communicate()
        except (TimeoutError, asyncio.CancelledError):
            if process.returncode is None:  # stopped by 멈추기 or too slow: don't leave AppleScript running
                process.kill()
            raise
        return out.decode('utf-8', 'replace').strip() if process.returncode == 0 else ''
    except (OSError, TimeoutError):
        return ''


async def osascript(script, *argv):
    return await run('/usr/bin/osascript', '-e', script, *argv)


_screen = None


async def screen():
    """Desktop size in points, e.g. (1680, 1050)."""
    global _screen
    if _screen is None:
        raw = await osascript('tell application "Finder" to get bounds of window of desktop')
        numbers = [int(n) for n in re.findall(r'-?\d+', raw)]
        _screen = (numbers[2], numbers[3]) if len(numbers) == 4 else (1440, 900)
    return _screen


async def layout(side):
    """Window rect (x, y, w, h in points) for an agent: research on the right, school on the left, developer centre."""
    width, height = await screen()
    w, h = int(width * 0.46), int(height * 0.62)
    x = {'right': width - w - 24, 'left': 24}.get(side, (width - w) // 2)
    return [x, 70, w, h]


def safe_url(url):
    parts = urlsplit(url)
    if parts.scheme in ('http', 'https') and parts.hostname:
        return url
    if parts.scheme == 'file':
        path = Path(parts.path).resolve()
        if path.is_relative_to(WORKSPACE.resolve()) and path.suffix == '.html':
            return path.as_uri()
    return None


_js_allowed = False


async def js_allowed():
    """Chrome runs page scripts from AppleScript only after View > Developer > Allow JavaScript from Apple Events."""
    global _js_allowed
    if not _js_allowed and enabled() and CHROME.is_dir():
        _js_allowed = await osascript('tell application "Google Chrome" to execute active tab of front window javascript "1+1"') == '2'
    return _js_allowed


# Screen geometry of the page (top-left origin, points), shared by every script below.
_VIEW = ('const V = () => ({x: screenX + (outerWidth - innerWidth) / 2, y: screenY + outerHeight - innerHeight, '
         'w: innerWidth, h: innerHeight});'
         'const P = el => { const r = el.getBoundingClientRect(), v = V(); '
         'return JSON.stringify([v.x + r.left + Math.min(r.width / 2, 90), v.y + r.top + Math.min(r.height / 2, 20)]); };')


class Browser:
    """One Chrome window per agent turn; later pages open as tabs in that window.

    hand (optional) is the agent's overlay cursor: async move(x, y), click(), pointer('text' | 'arrow').
    With page scripting allowed, the agent types into Google, scrolls, and clicks the exact link it read."""

    def __init__(self, side, hand=None):
        self.side, self.hand, self.window, self.rect, self.tab = side, hand, None, None, None
        self.lock = asyncio.Lock()  # parallel searches share one window: one pair of hands at a time

    async def open(self, url):
        url = safe_url(url)
        if not url or not enabled():
            return False
        if not CHROME.is_dir():
            await run("/usr/bin/open", url)
            return True
        if self.window is None:
            self.rect = await layout(self.side)
            x, y, w, h = self.rect
            raw = await osascript(
                'on run argv\n'
                'tell application "Google Chrome"\n'
                '  set w to make new window\n'
                '  set URL of active tab of w to item 1 of argv\n'
                '  set bounds of w to {(item 2 of argv) as integer, (item 3 of argv) as integer, (item 4 of argv) as integer, (item 5 of argv) as integer}\n'
                '  return (id of w as text) & "," & (id of active tab of w as text)\n'
                'end tell\nend run', url, x, y, x + w, y + h)
            if ',' in raw:
                self.window, self.tab = raw.split(',', 1)
            return self.window is not None
        raw = await osascript(
            'on run argv\n'
            'tell application "Google Chrome"\n'
            '  repeat with w in windows\n'
            '    if (id of w as text) is (item 2 of argv) then\n'
            '      set t to make new tab at end of tabs of w with properties {URL:item 1 of argv}\n'
            '      return id of t as text\n'
            '    end if\n'
            '  end repeat\n'
            'end tell\nend run', url, self.window)
        if raw:
            self.tab = raw
        return bool(raw)

    async def search(self, query):
        return await self.open(f'https://www.google.com/search?q={quote_plus(query)}&hl=ko')

    # ---- hands on the page (needs js_allowed) ----

    async def js(self, code):
        """Run a script in this agent's current tab. Values reach the page only as JSON literals inside code."""
        if not (self.window and self.tab):
            return ''
        return await osascript(
            'on run argv\n'
            'tell application "Google Chrome"\n'
            '  repeat with w in windows\n'
            '    if (id of w as text) is (item 2 of argv) then\n'
            '      repeat with t in tabs of w\n'
            '        if (id of t as text) is (item 3 of argv) then return (execute t javascript (item 1 of argv)) as text\n'
            '      end repeat\n'
            '    end if\n'
            '  end repeat\n'
            'end tell\nend run', code, self.window, self.tab)

    async def loaded(self, timeout=8.0):
        end = time.monotonic() + timeout
        await asyncio.sleep(0.4)
        while time.monotonic() < end:
            if await self.js('document.readyState') == 'complete':
                return True
            await asyncio.sleep(0.3)
        return False

    async def _spot(self, code):
        try:
            x, y = json.loads(await self.js(_VIEW + code) or 'null')
            return float(x), float(y)
        except (TypeError, ValueError):
            return None

    async def _press(self, spot):
        """Fly the cursor onto spot, then a click ripple."""
        if self.hand and spot:
            await self.hand.move(*spot)
            await asyncio.sleep(1.1)
            await self.hand.click()
            await asyncio.sleep(0.3)

    async def read(self, steps=3):
        """Scroll down through the page the way a person reads it; the cursor follows the text."""
        for _ in range(steps):
            raw = await self.js(_VIEW + 'scrollBy({top: innerHeight * 0.55, behavior: "smooth"}); JSON.stringify(V());')
            try:
                view = json.loads(raw)
            except ValueError:
                return
            if self.hand:
                await self.hand.move(view['x'] + view['w'] * random.uniform(0.2, 0.55), view['y'] + view['h'] * random.uniform(0.35, 0.7))
            await asyncio.sleep(1.2)

    async def google(self, query):
        """Type the query into Google's search box like a person; without page scripting, open the results URL."""
        async with self.lock:
            if not (await js_allowed() and self.hand):
                return await self.search(query)
            if not await self.open('https://www.google.com/?hl=ko'):
                return False
            await self.loaded()
            box = 'document.querySelector("textarea[name=q], input[name=q]")'
            spot = await self._spot(f'(() => {{ const el = {box}; return el ? P(el) : "null"; }})()')
            if not spot:
                return bool(await self.js(f'location.href = {json.dumps("https://www.google.com/search?hl=ko&q=" + quote_plus(query))}; "ok"'))
            await self._press(spot)
            await self.hand.pointer('text')
            delay = min(90, 3500 // max(1, len(query)))
            await self.js(f'(() => {{ const el = {box}, q = {json.dumps(query)}; let i = 0; el.focus(); el.value = ""; '
                          f'const tick = () => {{ el.value = q.slice(0, ++i); el.dispatchEvent(new Event("input", {{bubbles: true}})); '
                          f'if (i < q.length) setTimeout(tick, {delay}); }}; tick(); return "ok"; }})()')
            await asyncio.sleep(len(query) * delay / 1000 + 0.5)
            await self.hand.pointer('arrow')
            await self.js(f'(() => {{ const el = {box}; el.value = {json.dumps(query)}; '
                          f'if (el.form) el.form.submit(); else location.href = {json.dumps("/search?hl=ko&q=" + quote_plus(query))}; return "ok"; }})()')
            await self.loaded()
            return True

    async def visit(self, url):
        """On the results page, scroll to the link for url and click exactly on it, then read the page.
        If the link is not on the page, open url in a new tab and read that."""
        async with self.lock:
            if not (await js_allowed() and self.hand):
                return await self.open(url)
            host = (urlsplit(url).hostname or '').removeprefix('www.')
            await self.read(1)
            found = await self.js(
                f'(() => {{ const host = {json.dumps(host)}; '
                'const a = [...document.querySelectorAll("a[href]")].find(a => { try { const h = new URL(a.href).hostname.replace(/^www\\./, ""); '
                'return a.offsetParent && (h === host || h.endsWith("." + host)) && !/google\\./.test(h); } catch (e) { return false; } }); '
                'if (!a) return "no"; document.querySelectorAll("[data-hai]").forEach(n => n.removeAttribute("data-hai")); '
                'a.setAttribute("data-hai", "1"); a.scrollIntoView({block: "center", behavior: "smooth"}); return "yes"; })()')
            if found == 'yes':
                await asyncio.sleep(0.9)
                await self._press(await self._spot('P(document.querySelector("[data-hai]"))'))
                await self.js('(() => { const a = document.querySelector("[data-hai]"); a.removeAttribute("target"); a.click(); return "ok"; })()')
            elif not await self.open(url):
                return False
            await self.loaded()
            await self.read(3)
            return True


async def focus_tab(*prefixes):
    """Bring the first Chrome tab whose URL starts with one of prefixes to the front. True if one was found."""
    if not enabled() or not CHROME.is_dir():
        return False
    return await osascript(
        'on run argv\n'
        'tell application "Google Chrome"\n'
        '  repeat with w in windows\n'
        '    set i to 0\n'
        '    repeat with t in tabs of w\n'
        '      set i to i + 1\n'
        '      set u to URL of t\n'
        '      if u does not contain "/api/" then\n'
        '        repeat with p in argv\n'
        '          if u starts with (p as text) then\n'
        '            set active tab index of w to i\n'
        '            set index of w to 1\n'
        '            activate\n'
        '            return "ok"\n'
        '          end if\n'
        '        end repeat\n'
        '      end if\n'
        '    end repeat\n'
        '  end repeat\n'
        'end tell\nend run', *prefixes) == 'ok'


async def close_tab(url):
    """Close the Chrome tab showing url (a workspace result page)."""
    url = safe_url(url)
    if not (url and url.startswith('file:') and enabled() and CHROME.is_dir()):
        return False
    return await osascript(
        'on run argv\n'
        'tell application "Google Chrome"\n'
        '  repeat with w in windows\n'
        '    repeat with t in tabs of w\n'
        '      if (URL of t) is (item 1 of argv) then\n'
        '        close t\n'
        '        return "ok"\n'
        '      end if\n'
        '    end repeat\n'
        '  end repeat\n'
        'end tell\nend run', url) == 'ok'


async def back_to_hai(page=''):
    """The result page's '← HAI' button: switch to the tab where HAI is open (or open HAI), then close the result tab."""
    if not enabled():
        return False
    if not await focus_tab(*HAI_PREFIXES):
        await run('/usr/bin/open', '-a', CHROME if CHROME.is_dir() else 'Safari', HAI_URL)
    if page:
        await close_tab(page)
    return True


def workspace_path(relative):
    """An existing file or folder inside WORKSPACE, from a workspace-relative path; None otherwise."""
    parts = [part for part in str(relative).replace('\\', '/').split('/') if part]
    if not parts or len(parts) > 5 or any(part in ('.', '..') or part.startswith('.') for part in parts):
        return None
    path = WORKSPACE.joinpath(*parts).resolve()
    return path if path.is_relative_to(WORKSPACE.resolve()) and path.exists() else None


def relative(path):
    return Path(path).resolve().relative_to(WORKSPACE.resolve()).as_posix()


async def open_result(path):
    """Open an agent's result again from HAI: an HTML page in Chrome (reusing its tab), a folder in the editor."""
    if not enabled():
        return False
    if path.is_dir():
        await reveal(path)
        return True
    if path.suffix == '.html':
        uri = path.as_uri()
        return await focus_tab(uri) or await Browser('right').open(uri)
    await show_file(path)
    return True


# ---------- workspace (Developer / School documents) ----------

def slug(text, fallback='project'):
    value = re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')[:40]
    return value or fallback


def new_folder(kind, name):
    folder = WORKSPACE / kind / f"{time.strftime('%m%d-%H%M%S')}-{slug(name, kind)}"
    folder.mkdir(parents=True, exist_ok=False)
    return folder


def safe_file(folder, relative):
    """A path inside folder, or None if the model asked for anything unusual."""
    parts = [part for part in str(relative).replace('\\', '/').split('/') if part]
    if not parts or len(parts) > 3 or any(not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9._-]{0,60}', part) for part in parts):
        return None
    path = folder.joinpath(*parts)
    if path.suffix.lower() not in CODE_EXT or not path.resolve().is_relative_to(folder.resolve()):
        return None
    return path


async def reveal(folder):
    """Show the new project folder: in the code editor if there is one, else in Finder."""
    if not enabled():
        return
    if EDITOR:
        await run('/usr/bin/open', '-a', EDITOR, folder)
    else:
        await run('/usr/bin/open', folder)


async def show_file(path):
    if enabled() and EDITOR:
        await run('/usr/bin/open', '-a', EDITOR, path)


async def finder(folder):
    if enabled():
        await run('/usr/bin/open', '-R', folder)


async def type_out(path, text, progress, *, tick=0.07):
    """Write a file the way a person types it, so the open editor shows the code appearing line by line."""
    data = text.encode('utf-8')[:MAX_BYTES].decode('utf-8', 'ignore')
    lines = data.splitlines(keepends=True)
    lines_per_tick = 1 if len(lines) <= 160 else 2  # ~0.07 s per line, so a visitor can watch it being written
    path.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with path.open('w', encoding='utf-8') as handle:
        for index in range(0, len(lines), lines_per_tick):
            handle.write(''.join(lines[index:index + lines_per_tick]))
            handle.flush()
            written = min(len(lines), index + lines_per_tick)
            if written % 8 < lines_per_tick or written == len(lines):
                await progress(written, len(lines))
            await asyncio.sleep(tick)
    return len(lines)


# ---------- markdown → small HTML document (School / Research reports) ----------

def _inline(text):
    text = html.escape(text)
    text = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
    return re.sub(r'\[([^\]]+)\]\((https?://[^)\s]+)\)', r'<a href="\2">\1</a>', text)


BACK = '''<a class="hai-back" href="{url}" id="hai-back">← HAI 로 돌아가기</a>
<script>
document.getElementById('hai-back').addEventListener('click', function (event) {{
  event.preventDefault();
  fetch('{url}api/desk/back', {{ method: 'POST', mode: 'no-cors', body: location.href }})
    .catch(function () {{ location.href = '{url}'; }});
}});
</script>'''


def markdown_html(title, markdown, accent):
    out, table, listing = [], [], None

    def flush():
        nonlocal table, listing
        if table:
            rows = [row for row in table if not all(re.fullmatch(r':?-{2,}:?', c) for c in row if c)]
            head, body = rows[0], rows[1:]
            out.append('<table><thead><tr>' + ''.join(f'<th>{_inline(c)}</th>' for c in head) + '</tr></thead><tbody>'
                       + ''.join('<tr>' + ''.join(f'<td>{_inline(c)}</td>' for c in row) + '</tr>' for row in body) + '</tbody></table>')
            table = []
        if listing:
            out.append(f'</{listing}>')
            listing = None

    for line in markdown.splitlines():
        if re.match(r'^\s*\|.*\|\s*$', line):
            if listing:
                out.append(f'</{listing}>'); listing = None
            table.append([cell.strip() for cell in line.strip().strip('|').split('|')])
            continue
        heading = re.match(r'^\s{0,3}(#{1,4})\s+(.+)$', line)
        bullet = re.match(r'^\s{0,3}([-*•]|\d{1,2}[.)])\s+(.+)$', line)
        if heading:
            flush(); level = min(4, len(heading[1]) + 1); out.append(f'<h{level}>{_inline(heading[2])}</h{level}>')
        elif bullet:
            kind = 'ol' if bullet[1][0].isdigit() else 'ul'
            if table:
                flush()
            if listing != kind:
                if listing:
                    out.append(f'</{listing}>')
                out.append(f'<{kind}>'); listing = kind
            out.append(f'<li>{_inline(bullet[2])}</li>')
        elif line.strip():
            flush(); out.append(f'<p>{_inline(line.strip())}</p>')
        else:
            flush()
    flush()
    return f'''<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<style>
body{{margin:0;padding:48px 56px;font:16px/1.7 'Noto Sans KR',-apple-system,sans-serif;color:#0b1530;background:linear-gradient(180deg,#eef3ff,#fff 320px)}}
header{{margin-bottom:28px}} header small{{font:500 12px/1 ui-monospace,monospace;letter-spacing:.08em;color:{accent}}}
h1{{margin:10px 0 0;font-size:30px;letter-spacing:-.02em}} h2,h3,h4{{margin:28px 0 10px}}
table{{width:100%;border-collapse:separate;border-spacing:0;margin:16px 0;border:1px solid #d6e0f5;border-radius:14px;overflow:hidden;background:#fff}}
th{{background:{accent}1f;text-align:left;font-size:13px;padding:10px 14px}} td{{padding:10px 14px;border-top:1px solid #eef3ff;font-size:14px}}
li{{margin:6px 0}} a{{color:{accent}}}
.hai-back{{position:sticky;top:16px;float:right;z-index:9;display:inline-flex;align-items:center;gap:6px;padding:10px 18px;border-radius:999px;
  background:#0b1530;color:#fff;font:600 14px/1 'Noto Sans KR',-apple-system,sans-serif;text-decoration:none;box-shadow:0 8px 24px #0b153033}}
.hai-back:hover{{background:{accent}}}
</style></head><body>{BACK.format(url=HAI_URL)}<header><small>HAI EXPO · {time.strftime('%Y-%m-%d %H:%M')}</small><h1>{html.escape(title)}</h1></header>
{''.join(out)}</body></html>'''
