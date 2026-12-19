"""리서치 에이전트의 '읽기 모드': 출처 페이지의 실제 문단을 가져와 HAI 화면의 미니 브라우저에 보여 준다.

검색 결과의 URL 은 외부에서 오므로 서버가 아무 곳에나 접속하지 않도록 막는다:
http(s) 만, 공인 IP 로만(사설·루프백·링크로컬 등 거부), 리다이렉트도 매번 다시 검사, 시간·크기 제한, HTML 만.
"""
import asyncio
import html
import ipaddress
import re
import socket
from urllib.parse import urljoin, urlsplit

import httpx

TIMEOUT, MAX_BYTES, MAX_REDIRECTS = 4.0, 600_000, 3
HEADERS = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
           'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.6'}


async def _public(url):
    parts = urlsplit(url)
    if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password:
        return False
    if parts.port not in (None, 80, 443):
        return False
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == 'https' else 80),
                                                             type=socket.SOCK_STREAM)
    except OSError:
        return False
    return bool(infos) and all(ipaddress.ip_address(info[4][0]).is_global for info in infos)


def paragraphs(page, limit=6):
    """Readable paragraphs of an HTML page: the article body first, no scripts, menus, notices or tiny fragments."""
    page = re.sub(r'(?is)<(script|style|noscript|svg|nav|header|footer|form|aside|button|template)\b.*?</\1>', ' ', page)
    body = re.search(r'(?is)<(article|main)\b[^>]*>(.*)</\1>', page)
    found = []
    for source in ([body[2]] if body else []) + [page]:
        for tag, block in re.findall(r'(?is)<(p|li|h2|h3)\b[^>]*>(.*?)</\1>', source):
            text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', block))).strip()
            if len(text) < (60 if tag.lower() == 'li' else 40) or text in found or re.search(NOISE, text, re.I):
                continue
            found.append(text[:320])
            if len(found) >= limit:
                return found
        if found:
            return found
    return found


NOISE = (r'cookie|쿠키|javascript|자바스크립트|translated from|번역되었|fallback|subscribe|구독하|로그인|log in|sign in|'
         r'copyright|저작권|무단 ?전재|all rights reserved')


async def read(url):
    """[paragraphs] from the page at url, or [] if it is private, slow, huge, not HTML or unreadable."""
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, headers=HEADERS, follow_redirects=False) as client:
            for _ in range(MAX_REDIRECTS + 1):
                if not await _public(url):
                    return []
                async with client.stream('GET', url) as response:
                    if response.is_redirect and response.headers.get('location'):
                        url = urljoin(url, response.headers['location'])
                        continue
                    if response.status_code != 200 or 'html' not in response.headers.get('content-type', ''):
                        return []
                    body = b''
                    async for chunk in response.aiter_bytes():
                        body += chunk
                        if len(body) > MAX_BYTES:
                            break
                    return paragraphs(body.decode(response.encoding or 'utf-8', 'ignore'))
    except (httpx.HTTPError, UnicodeError, ValueError):
        return []
    return []
