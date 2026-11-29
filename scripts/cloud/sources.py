#!/usr/bin/env python3
"""Save copies of the two non-Sport80 sources the daily Claude update checks, so the update
never has to fetch them itself (unattended runs can't approve web fetches):

  data/usaw-national-events.json  — events listed on https://www.usaweightlifting.org/national-events
                                     (name, start/end, location, event page) plus the page text
                                     around them, in case the layout changes and parsing misses one.
  data/sanctioned-meets.json      — every row of the PNW WSO Sanctioned Meets Google Sheet
                                     (CSV export; the sheet must be viewable by anyone with the link).
  data/wso-board.json             — the PNW WSO's leadership as listed on USAW's Pacific Northwest WSO page
                                     (name, role, city, state, email); coach shadowing requests go to them.

Adds a "sources" entry to data/cloud-status.json (run after sport80.mjs, which rewrites that file).
A failed source keeps its previous file and is reported as ok: false. Standard library only.
"""
import csv, datetime, hashlib, html, io, json, pathlib, re, sys, urllib.request
from html.parser import HTMLParser

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'data'
NATIONAL_URL = 'https://www.usaweightlifting.org/national-events'
BOARD_URL = 'https://www.usaweightlifting.org/club-wso/wso-information/pacific-northwest'
SHEET_ID = '1TKmTIMT-Hm0bQHlxFZ7ZC_g9FJgRmO_wdLdfOiTQyl4'
SHEET_URL = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid=0'
UA = 'Mozilla/5.0 (compatible; pnw-wso-calendar-check; +https://github.com/Jdhoward1988/PNW-wso-dashboard)'
from zoneinfo import ZoneInfo
TODAY = datetime.datetime.now(ZoneInfo('America/Los_Angeles')).date()  # same Pacific date as sport80.mjs

MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?'
DATE = rf'{MON}\s+\d{{1,2}},?\s+\d{{4}}'
RANGE = re.compile(rf'({DATE})(?:\s*[-–—]\s*({DATE}))?')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'text/html,text/csv,*/*'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.geturl(), r.headers.get('Content-Type', ''), r.read().decode('utf-8', 'replace')


def iso(s):
    s = re.sub(r'\.|,', '', s).replace('Sept', 'Sep')
    for fmt in ('%b %d %Y', '%B %d %Y'):
        try:
            return datetime.datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return None


class Lines(HTMLParser):
    """Page text, one line per block element, with the links found on each line."""
    BLOCK = {'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'tr', 'td', 'section', 'article', 'span'}
    SKIP = {'script', 'style', 'noscript', 'svg', 'head'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.lines, self.cur, self.links, self.skip, self.href, self.atext = [], [], [], 0, None, []

    def flush(self):
        t = re.sub(r'\s+', ' ', ''.join(self.cur)).strip()
        if t:
            self.lines.append((t, self.links))
        self.cur, self.links = [], []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag == 'a':
            self.href, self.atext = dict(attrs).get('href'), []
        if tag in self.BLOCK and tag != 'span':
            self.flush()

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag == 'a' and self.href:
            self.links.append((re.sub(r'\s+', ' ', ''.join(self.atext)).strip(), self.href))
            self.href = None
        if tag in self.BLOCK and tag != 'span':
            self.flush()

    def handle_data(self, d):
        if not self.skip:
            self.cur.append(d)
            if self.href:
                self.atext.append(d)


def absolute(href):
    if not href:
        return None
    if href.startswith('/'):
        return 'https://www.usaweightlifting.org' + href
    return href if href.startswith('http') else None


def national():
    final, ctype, body = get(NATIONAL_URL)
    p = Lines(); p.feed(body); p.flush()
    lines = p.lines
    events, used = [], set()
    for i, (t, _) in enumerate(lines):
        m = RANGE.search(t)
        if not m or i in used:
            continue
        start, end = iso(m.group(1)), iso(m.group(2) or m.group(1))
        if not start:
            continue
        name, link = None, None
        # Name: text before the dates on the same line if it's a title, else the nearest line above.
        # Text after the dates ("| City, ST | Venue" on USAW's cards) is the location.
        before, after = t[:m.start()].strip(' |·-–'), t[m.end():].strip(' |·-–')
        cands = ([(before, lines[i][1])] if len(before) > 12 else []) + \
                [lines[j] for j in range(i - 1, max(-1, i - 5), -1)]
        for ct, cl in cands:
            if len(ct) > 12 and not RANGE.search(ct) and not re.match(r'(?i)(learn more|register|view|details|more info)', ct):
                name = ct
                link = next((absolute(h) for a, h in cl if absolute(h)), None)
                break
        loc = [after] if after else []
        for j in range(i + 1, min(len(lines), i + 4)):
            lt = lines[j][0]
            if not link and re.match(r'(?i)(learn more|register|view|details|more info|event page)', lt):
                link = next((absolute(h) for a, h in lines[j][1] if absolute(h)), None)
            if after or RANGE.search(lt) or len(lt) > 120 or re.match(r'(?i)(learn more|register|view|details|more info|event page)', lt):
                break
            if name and lt == name:
                break
            loc.append(lt)
            if not link:
                link = next((absolute(h) for a, h in lines[j][1] if absolute(h)), None)
        if not link and name:  # a link elsewhere on the page whose text is the event name
            link = next((absolute(h) for t2, ls in lines for a, h in ls if a == name and absolute(h)), None)
        if name:
            used.add(i)
            events.append({'name': html.unescape(name), 'start': start, 'end': end,
                           'location': ' | '.join(loc[:2]) or None, 'eventPage': link})
    # dedupe (some layouts repeat a card for mobile)
    seen, uniq = set(), []
    for e in events:
        k = (e['name'], e['start'])
        if k not in seen:
            seen.add(k); uniq.append(e)
    text = '\n'.join(t for t, _ in lines)
    a = text.find('Upcoming')
    snippet = text[a if a >= 0 else 0:][:8000]
    if not uniq and not RANGE.search(text):
        raise RuntimeError(f'no events or dates found on the page (final URL {final}, {ctype}); layout may have changed')
    # Each event page's dated list (registration opens and closes, qualification period ...).
    # A page that can't be read keeps the dates saved on the previous run.
    try:
        old = {e.get('eventPage'): e.get('keyDates') for e in json.loads((DATA / 'usaw-national-events.json').read_text()).get('events', [])}
    except Exception:
        old = {}
    for e in uniq:
        if not e.get('eventPage'):
            continue
        try:
            kd = key_dates(e['eventPage'])
        except Exception as err:
            print(f"key dates not read for one event page: {err}", file=sys.stderr)
            kd = None
        e['keyDates'] = kd if kd else (old.get(e['eventPage']) or [])
    return {'source': NATIONAL_URL, 'finalUrl': final, 'events': uniq, 'pageText': snippet}


MD = re.compile(r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:\s*[-–—]\s*(\d{1,2})(?!\s*:))?(?:,?\s+(\d{4}))?')


def dates_in(text):
    """Dates in a line such as "Oct. 1-Nov. 9, 2026", "March 4-7, 2027" or "January 1, 2027 - 2:00 p.m. MT"
    -> (first, last) as ISO dates. A date without a year takes the year of the next date on the line."""
    found = [(m.group(1), int(m.group(2)), m.group(3), m.group(4)) for m in MD.finditer(text)]
    year, out = None, []
    for mon, day, day2, yr in reversed(found):
        year = yr or year
        if not year:
            continue
        for d in ([int(day2)] if day2 else []) + [day]:
            try:
                out.append(datetime.datetime.strptime(f'{mon} {d} {year}', '%b %d %Y').date().isoformat())
            except ValueError:
                pass
    out.sort()
    return (out[0], out[-1]) if out else (None, None)


def key_dates(url):
    """The dated list on a USAW event page (qualification period, registration opens and closes,
    schedule release ...), as [{label, text, date, end}]. USAW writes it as a label line followed by
    a date line, sometimes with part of the label on the date line."""
    _, _, body = get(url)
    p = Lines(); p.feed(body); p.flush()
    lines = [t for t, _ in p.lines]
    starts = [i for i, t in enumerate(lines) if re.match(r'(?i)qualification period', t)]
    if not starts:
        return []
    out, label = [], []
    for t in lines[starts[-1]:starts[-1] + 45]:
        if t == 'Related' or (len(out) >= 2 and t.isupper() and len(t) > 12):
            break
        m = MD.search(t)
        tba = re.search(r'\bTBA\b', t)
        if not m and not tba:
            label.append(t)
            if len(' '.join(label)) > 260:   # ran past the list into ordinary page text
                break
            continue
        cut = (m or tba).start()
        name = re.sub(r'\s+', ' ', ' '.join(label + [t[:cut]])).strip(' :-–')
        value = t[cut:].strip()
        first, last = dates_in(value) if m else (None, None)
        if name:
            out.append({'label': name, 'text': value, 'date': first, 'end': last})
        label = []
    return out


def sheet():
    final, ctype, body = get(SHEET_URL)
    if 'csv' not in ctype.lower() or body.lstrip().startswith('<'):
        raise RuntimeError(f'sheet did not return CSV ({ctype}; ended at {final.split("?")[0]}). '
                           'Share it as "Anyone with the link can view".')
    rows = [r for r in csv.reader(io.StringIO(body)) if any(c.strip() for c in r)]
    if not rows:
        raise RuntimeError('sheet returned no rows')
    # The sheet starts with a title row; the column header is the first row with 2+ filled cells.
    hi = next((k for k, r in enumerate(rows) if sum(1 for c in r if c.strip()) >= 2), 0)
    head = [c.strip() or f'column {n + 1}' for n, c in enumerate(rows[hi])]
    recs = [{h: (r[n].strip() if n < len(r) else '') for n, h in enumerate(head)} for r in rows[hi + 1:]]
    return {'source': f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/edit#gid=0',
            'title': ' '.join(c.strip() for r in rows[:hi] for c in r if c.strip()) or None,
            'header': head, 'rows': recs}


def board():
    """The PNW WSO's leadership as USAW lists it (WSO Representatives and Athlete Reps): name, role, city,
    state, email. The coach shadowing page sends requests to every listed address."""
    final, _, body = get(BOARD_URL)
    p = Lines(); p.feed(body); p.flush()
    lines = [t for t, _ in p.lines]
    start = next(i for i, t in enumerate(lines) if t.upper() == 'WSO REPRESENTATIVES')
    members, role, cur = [], 'WSO Representative', []
    for t in lines[start + 1:]:
        if re.match(r'(?i)meeting minutes|instagram', t):
            break
        if t in ('City', 'State', 'Email'):
            continue
        if re.fullmatch(r'(?i)athlete reps?', t):
            role = 'Athlete Rep'; cur = []; continue
        cur.append(t)
        if re.fullmatch(r'[^\s@]+@[^\s@]+\.[A-Za-z]{2,}', t):
            if len(cur) >= 4:
                name, city, state = cur[-4], cur[-3], cur[-2]
                members.append({'name': name, 'role': role, 'city': city, 'state': state, 'email': t})
            cur = []
    if not members:
        raise RuntimeError(f'no board members found on {final}; the page layout may have changed')
    return {'source': BOARD_URL, 'members': members}


def save(name, payload, key):
    out = DATA / name
    try:
        old = json.loads(out.read_text())
    except Exception:
        old = None
    digest = hashlib.sha256(json.dumps(payload[key], sort_keys=True).encode()).hexdigest()[:16]
    changed = not old or old.get('hash') != digest
    if old and old.get(key) and not payload[key]:
        raise RuntimeError('empty result while the saved copy has entries; keeping the previous copy')
    payload = {'checked': TODAY.isoformat(), 'hash': digest,
               'lastChanged': TODAY.isoformat() if changed else (old or {}).get('lastChanged'), **payload}
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + '\n')
    return changed


def main():
    status, failed = {}, False
    for label, fn, fname, key in (('national', national, 'usaw-national-events.json', 'events'),
                                  ('sanctionedSheet', sheet, 'sanctioned-meets.json', 'rows'),
                                  ('wsoBoard', board, 'wso-board.json', 'members')):
        try:
            res = fn()
            changed = save(fname, res, key)
            status[label] = {'ok': True, 'changed': changed, 'count': len(res[key])}
            print(f'{label}: OK, {len(res[key])} {key}, changed={changed}')
        except Exception as e:
            failed = True
            status[label] = {'ok': False, 'error': str(e)[:300]}
            print(f'{label}: FAILED: {e}', file=sys.stderr)
    cs = DATA / 'cloud-status.json'
    try:
        st = json.loads(cs.read_text())
    except Exception:
        st = {}
    st['sources'] = {'checked': TODAY.isoformat(), **status}
    cs.write_text(json.dumps(st, indent=1) + '\n')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
