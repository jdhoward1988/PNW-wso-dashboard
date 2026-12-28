"""Build data/new-pages.json for the PNW WSO draft pages, and data/history/<season>.json for Most Improved.

  python3 scripts/features/build.py            (run from the repo root; the cloud job runs it daily)

Each run also keeps a full copy of the rankings in data/history/rankings-<season>.json. Once a new season is
under way it first rebuilds last season's files from that copy (build.py --last): data/history/<season>.json and
data/history/pages-<season>.json, which the pages show when a visitor picks last season.

Inputs: data/rankings.json, data/results.json (every meet result), data/adaptive.json, data/adaptive-results.json, data/qualifying-2027.json,
data/usaw-national-events.json (event locations),
scripts/features/qyouth_factors.json. Prints counts only: this repo and its Action logs are public.

Best lifter: Q-points (Huebner et al. 2023), the metric USAW uses for Best Lifter at national events.
Masters: Q-Masters = Q-points x age factor (values read from Huebner's Q-points calculator, 2024-09-24 update).
Team scoring: IWF TCRR 6.8.3 place points (28, 25, 23, 22, 21, 20 ... 1 for places 1-25), as used by
USAW national events and the USAW Club League (top 5 men and top 5 women per club score).
The rankings feed carries totals only, so places are scored on the total (TCRR also scores snatch and C&J).
"""
import json, sys, collections, os, re, datetime, shutil, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DATA = os.path.join(ROOT, 'data')
HIST = os.path.join(DATA, 'history')
LAST = '--last' in sys.argv  # rebuilding last season from its saved copy
src = os.path.join(DATA, 'rankings.json')
out_path = os.path.join(DATA, 'new-pages.json')
os.makedirs(HIST, exist_ok=True)
_season = json.load(open(src))['season']
prev_src = os.path.join(HIST, f'rankings-{_season - 1}.json')
P = json.load(open(prev_src)) if os.path.exists(prev_src) and not LAST else None  # last season's full rankings
if LAST:
    src, out_path = prev_src, os.path.join(HIST, f'pages-{_season - 1}.json')
else:
    shutil.copyfile(src, os.path.join(HIST, f'rankings-{_season}.json'))
    if P: subprocess.run([sys.executable, os.path.abspath(__file__), '--last'], check=True)
# Q-Youth factors sampled from Huebner's official Q-Youth calculator (huebner.shinyapps.io/Qyouth):
# {sex: {age: [factor at 20 kg, 21 kg, ... 160 kg]}}, ages 10-20. Q-Youth = total x factor.
QY = json.load(open(os.path.join(HERE, 'qyouth_factors.json')))
d = json.load(open(src))
C = d['clubs']

def club(x, clubs=C):
    """Club name of a rankings row; '' when the lifter has no club listed (index -1)."""
    return clubs[x[4]] if x[4] >= 0 else ''

QMF = {  # Q-Masters age factors, ages 30-80
 'M': {30:1,31:1.01,32:1.018,33:1.026,34:1.038,35:1.052,36:1.064,37:1.076,38:1.088,39:1.1,40:1.112,41:1.124,42:1.136,43:1.148,44:1.16,45:1.173,46:1.187,47:1.201,48:1.215,49:1.23,50:1.247,51:1.264,52:1.283,53:1.304,54:1.327,55:1.351,56:1.376,57:1.401,58:1.425,59:1.451,60:1.477,61:1.504,62:1.531,63:1.56,64:1.589,65:1.62,66:1.654,67:1.693,68:1.736,69:1.784,70:1.833,71:1.883,72:1.932,73:1.981,74:2.031,75:2.083,76:2.139,77:2.202,78:2.271,79:2.348,80:2.43},
 'W': {30:1,31:1.01,32:1.021,33:1.031,34:1.042,35:1.052,36:1.063,37:1.073,38:1.084,39:1.096,40:1.108,41:1.122,42:1.138,43:1.155,44:1.173,45:1.194,46:1.216,47:1.24,48:1.265,49:1.292,50:1.321,51:1.352,52:1.384,53:1.419,54:1.456,55:1.494,56:1.534,57:1.575,58:1.617,59:1.66,60:1.704,61:1.748,62:1.794,63:1.841,64:1.89,65:1.942,66:1.996,67:2.052,68:2.109,69:2.168,70:2.226,71:2.285,72:2.343,73:2.402,74:2.464,75:2.528,76:2.597,77:2.67,78:2.749,79:2.831,80:2.918},
}
TEAM_PTS = [28, 25, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
NEW_CLASSES = '0801'  # IWF/USAW bodyweight categories changed Aug 1, 2026

def qpts(total, bw, sex):
    b = bw / 100
    if sex == 'M':
        return total * 463.26 / (416.7 - 47.87 * b ** -2 + 18.93 * b ** 2)
    return total * 306.54 / (266.5 - 19.44 * b ** -2 + 18.61 * b ** 2)

def qmasters(q, age, sex):
    if age < 30: return q
    return q * QMF[sex][min(age, 80)]

def qyouth(total, bw, age, sex):
    """(score, estimated). Under 10 uses the age-10 factors (youngest in the calculator) and is flagged.
    None over 20."""
    est = age < 10
    t = QY['Male' if sex == 'M' else 'Female'].get(str(max(age, 10)))
    if not t: return None
    x = min(max(bw, 20), 160) - 20
    i = min(int(x), len(t) - 2)
    f = t[i] + (t[i + 1] - t[i]) * (x - i)  # straight line between whole-kg samples
    return total * f, est

def sex_of(cls): return 'W' if cls.startswith('Women') else 'M'

rows = [(cls, x) for cls, v in d['classes'].items() for x in v]

def lifter_entries(rs, clubs=C):
    best = {}
    for cls, x in rs:
        sx = sex_of(cls)
        q = qpts(x[2], x[6], sx)
        e = {'q': round(q, 2), 'qm': round(qmasters(q, x[5], sx), 2), 'name': x[3], 'club': club(x, clubs),
             'age': x[5], 'cls': cls, 'total': x[2], 'bw': x[6], 'sex': sx, 'id': x[9], 'date': x[7], 'lvl': x[8], 'us': x[1]}
        if x[9] not in best or e['q'] > best[x[9]]['q']:
            best[x[9]] = e
    return list(best.values())

L = lifter_entries(rows)
out = {'updated': d['updated'], 'season': d['season']}
if P: out['lastSeason'] = P['season']  # the pages offer a switch to data/history/pages-<lastSeason>.json

# ---- season bests: best total per class, filtered like the rankings page ----
def sb(x): return [x[2], x[3], C[x[4]] if x[4] >= 0 else '', x[5], x[7], x[9], x[8], x[6]]
AGES = {'all': lambda a: True, 'junior': lambda a: 15 <= a <= 20, 'masters': lambda a: a >= 35}
bests = {k: {} for k in AGES}
for cls, rs in d['classes'].items():
    for k, f in AGES.items():
        r = [x for x in rs if f(x[5])]
        bests[k][cls] = sb(max(r, key=lambda x: (x[2], -x[6]))) if r else None
bests['youth'] = {g: {cls: (sb(r[0]) if r else None) for cls, r in cl.items()} for g, cl in d['youth'].items()}
out['bests'] = bests

# ---- awards: Youth by Q-Youth; Junior and Senior by Q-points; Masters by Q-Masters ----
youth_best, youth_skipped = {}, set()
for g, cl in d['youth'].items():
    for cls, xs in cl.items():
        sx = sex_of(cls)
        for x in xs:
            r = qyouth(x[2], x[6], x[5], sx)
            if r is None: youth_skipped.add(x[9]); continue
            qy, est = r
            e = {'qy': round(qy, 2), 'est': est, 'q': round(qpts(x[2], x[6], sx), 2), 'name': x[3], 'club': C[x[4]] if x[4] >= 0 else '',
                 'age': x[5], 'cls': g + ' ' + cls, 'total': x[2], 'bw': x[6], 'sex': sx, 'id': x[9], 'date': x[7]}
            if x[9] not in youth_best or e['qy'] > youth_best[x[9]]['qy']: youth_best[x[9]] = e
YL = list(youth_best.values())
aw = {}
for sx in 'WM':
    aw[sx + 'Youth'] = sorted([l for l in YL if l['sex'] == sx], key=lambda l: -l['qy'])[:3]
    for cat, f, key in [('Junior', lambda a: 15 <= a <= 20, 'q'), ('Senior', lambda a: 21 <= a <= 34, 'q'), ('Masters', lambda a: a >= 35, 'qm')]:
        aw[sx + cat] = sorted([l for l in L if l['sex'] == sx and f(l['age'])], key=lambda l: -l[key])[:3]
out['awards'] = aw
out['youthSkipped'] = len(youth_skipped - set(youth_best))
out['overall'] = {s: sorted([l for l in L if l['sex'] == s], key=lambda l: -l['q'])[:10] for s in 'WM'}
out['youthOverall'] = {s: sorted([l for l in YL if l['sex'] == s], key=lambda l: -l['qy']) for s in 'WM'}  # every youth lifter, so under-10s always show

# ---- season archive for Most Improved (data/history/<season>.json in the repo) ----
hist = {}
for l in L:
    hist[str(l['id'])] = {'name': l['name'], 'sex': l['sex'], 'age': l['age'], 'club': l['club'], 'cls': l['cls'],
                          'total': l['total'], 'bw': l['bw'], 'q': l['q'], 'qm': l['qm']}
for l in YL:
    h = hist.setdefault(str(l['id']), {'name': l['name'], 'sex': l['sex'], 'age': l['age'], 'club': l['club'], 'cls': l['cls'],
                                        'total': l['total'], 'bw': l['bw'], 'q': l['q'], 'qm': l['q']})
    h['qy'] = l['qy']; h['qyEst'] = l['est']; h['ycls'] = l['cls']; h['ytotal'] = l['total']; h['ybw'] = l['bw']
# The rankings keep one total per weight class, which isn't always the lifter's best score (a smaller total at a
# lighter bodyweight can score more, and results from meets outside the PNW can be missing). So every saved meet
# result of the season is scored too, and the best one counts.
def class_of(bw, sex):
    pre = "Women's " if sex == 'W' else "Men's "
    cl = [c for c in d['classes'] if c.startswith(pre)]  # lightest first
    return next((c for c in cl if '+' not in c and bw <= float(re.search(r'\d+', c[len(pre):]).group())), cl[-1])

res_path = os.path.join(DATA, 'results.json')
saved_results = json.load(open(res_path))['lifters'] if os.path.exists(res_path) else {}
for k, h in hist.items():
    for r in saved_results.get(k, {}).get('r', []):
        total, bw = r[1], r[2]
        if r[0][:4] != str(d['season']) or total <= 0 or bw <= 0: continue
        q = round(qpts(total, bw, h['sex']), 2)
        if q > h['q']:
            h.update(q=q, qm=round(qmasters(q, h['age'], h['sex']), 2), total=total, bw=bw, cls=class_of(bw, h['sex']))
        if h['age'] <= 17:
            qy, est = qyouth(total, bw, h['age'], h['sex'])
            if round(qy, 2) > h.get('qy', 0):
                h.update(qy=round(qy, 2), qyEst=est, ytotal=total, ybw=bw)
archive = {'season': d['season'], 'updated': d['updated'],
           'note': "Each PNW lifter's best score of the season over every saved meet result: Q-points (q), Q-Masters (qm, = q under 30) and, for lifters 17 and under or in youth classes, Q-Youth (qy). Keyed by USAW rankings profile id. Used next season for Most Improved.",
           'lifters': dict(sorted(hist.items(), key=lambda kv: int(kv[0])))}
with open(os.path.join(DATA, 'history', f"{d['season']}.json"), 'w') as f:
    json.dump(archive, f, separators=(',', ':'))
out['archive'] = {'season': d['season'], 'lifters': len(hist), 'withQy': sum(1 for h in hist.values() if 'qy' in h)}

# ---- Most Improved: points gained over last season's archive. Youth on Q-Youth, Masters on Q-Masters, everyone
# else on Q-points; a lifter who changed category between seasons is compared on Q-points.
def category(h): return 'qy' if h['age'] <= 17 else 'qm' if h['age'] >= 35 else 'q'
last_archive = os.path.join(HIST, f"{d['season'] - 1}.json")
if os.path.exists(last_archive):
    before, gains = json.load(open(last_archive))['lifters'], []
    for k, h in hist.items():
        b = before.get(k)
        if not b: continue
        key = category(h) if category(h) == category(b) else 'q'
        if key not in h or key not in b: key = 'q'
        if h[key] > b[key]:
            gains.append({'id': int(k), 'name': h['name'], 'club': h['club'], 'key': key, 'from': b[key], 'to': h[key], 'gain': round(h[key] - b[key], 2),
                          'est': key == 'qy' and bool(h.get('qyEst') or b.get('qyEst')), 'fromTotal': b['ytotal' if key == 'qy' else 'total'], 'toTotal': h['ytotal' if key == 'qy' else 'total']})
    out['improved'] = {'since': d['season'] - 1, 'compared': sum(1 for k in hist if k in before),
                       'top': sorted(gains, key=lambda g: (-g['gain'], g['id']))[:10]}

# ---- team standings: TCRR place points on the total, top 5 per club per gender ----
def team_table(rs):
    by_class = collections.defaultdict(list)
    for cls, x in rs: by_class[cls].append(x)
    lifter_pts = {}  # (club, sex, id) -> (pts, place, name, cls)
    for cls, xs in by_class.items():
        xs = sorted(xs, key=lambda x: (-x[2], x[6]))  # heavier total first; lighter bodyweight wins ties
        for i, x in enumerate(xs[:25]):
            if x[4] < 0: continue
            k = (C[x[4]], sex_of(cls), x[9])
            p = TEAM_PTS[i]
            if k not in lifter_pts or p > lifter_pts[k][0]:
                lifter_pts[k] = (p, i + 1, x[3], cls)
    clubs = collections.defaultdict(lambda: {'W': [], 'M': []})
    for (club, sx, _), v in lifter_pts.items(): clubs[club][sx].append(v)
    res = {}
    for scope in ('A', 'W', 'M'):
        t = []
        for club, g in clubs.items():
            sc = [s for s in 'WM' if scope in ('A', s)]
            counted = {s: sorted(g[s], key=lambda v: -v[0])[:5] for s in sc}
            pts = sum(v[0] for s in sc for v in counted[s])
            if not pts: continue
            places = sorted([v[1] for s in sc for v in counted[s]])
            t.append({'club': club, 'pts': pts, 'n': sum(len(counted[s]) for s in sc),
                      'firsts': sum(1 for p in places if p == 1), 'places': places,
                      'top': [[v[2], v[3], v[1], v[0]] for s in sc for v in counted[s]]})
        # TCRR 6.8.5 tie-break: more of the higher places
        t.sort(key=lambda r: (-r['pts'], [-places_count for places_count in [r['places'].count(p) for p in range(1, 26)]]))
        res[scope] = t[:15]
    return res

out['teams'] = {'open': {'season': team_table(rows), 'since': team_table([(c, x) for c, x in rows if x[7] >= NEW_CLASSES])}}

# ---- youth team standings: separate from Open. Youth classes are too thin for per-class places,
# so youth lifters are ranked together by Q-Youth (per sex) and scored with the same TCRR place points.
def youth_team_table(since):
    best = {}
    for g, cl in d['youth'].items():
        for cls, xs in cl.items():
            sx = sex_of(cls)
            for x in xs:
                if x[7] < since or x[4] < 0: continue
                r = qyouth(x[2], x[6], x[5], sx)
                if r is None: continue
                qy, est = r
                if x[9] not in best or qy > best[x[9]][0]:
                    best[x[9]] = (qy, est, sx, C[x[4]], x[3], f"{g.replace(' Under', ' & Under')} {cls.split(' ', 1)[1]}")
    clubs = collections.defaultdict(lambda: {'W': [], 'M': []})
    for sx in 'WM':
        ranked = sorted([v for v in best.values() if v[2] == sx], key=lambda v: -v[0])
        for i, (qy, est, _, club, name, lab) in enumerate(ranked[:25]):
            clubs[club][sx].append((TEAM_PTS[i], i + 1, name, f"{lab} · {qy:.1f} Q-Youth{'*' if est else ''}"))
    res = {}
    for scope in ('A', 'W', 'M'):
        t = []
        for club, g in clubs.items():
            sc = [s for s in 'WM' if scope in ('A', s)]
            counted = {s: sorted(g[s], key=lambda v: -v[0])[:5] for s in sc}
            pts = sum(v[0] for s in sc for v in counted[s])
            if not pts: continue
            places = sorted(v[1] for s in sc for v in counted[s])
            t.append({'club': club, 'pts': pts, 'n': sum(len(counted[s]) for s in sc), 'firsts': places.count(1),
                      'places': places, 'top': [[v[2], v[3], v[1], v[0]] for s in sc for v in counted[s]]})
        t.sort(key=lambda r: (-r['pts'], [-r['places'].count(p) for p in range(1, 26)]))
        res[scope] = t[:15]
    return res

out['teams']['youth'] = {'season': youth_team_table('0101'), 'since': youth_team_table(NEW_CLASSES)}

# ---- this quarter and the one before it, for the draft quarterly letter ----
# WSO quarters start in February, May, August and November. The rankings cover one season (Jan 1 - Dec 31), so the
# November-January quarter is put together from last season's saved rankings and this season's.
def quarter(start, end):
    """Figures for the WSO quarter from start to end (dates, inclusive)."""
    def picked(s):
        lo, hi = start.isoformat(), end.isoformat()
        return lambda x: lo <= f"{s['season']}-{x[7][:2]}-{x[7][2:]}" <= hi
    parts = []  # (season, class, row, club name)
    Ls, youth_hi = [], []
    for s in ([P] if P else []) + [d]:
        ok, clubs, yr = picked(s), s['clubs'], s['season']
        rs = [(c, x) for c, v in s['classes'].items() for x in v if ok(x)]
        parts += [(yr, c, x, club(x, clubs)) for c, x in rs]
        Ls += lifter_entries(rs, clubs)
        youth_hi += [{'group': g, 'cls': c, 'name': x[3], 'total': x[2], 'us': x[1], 'date': x[7], 'season': yr, 'lvl': x[8], 'club': club(x, clubs)}
                     for g, cl in s['youth'].items() for c, v in cl.items() for x in v if ok(x) and x[1] <= 3]
    def best(sex):
        seen = {}
        for l in sorted((l for l in Ls if l['sex'] == sex), key=lambda l: -l['q']): seen.setdefault(l['id'], l)
        return list(seen.values())[:3]
    row = lambda yr, c, x, cn: {'cls': c, 'name': x[3], 'total': x[2], 'us': x[1], 'date': x[7], 'season': yr, 'club': cn, 'lvl': x[8]}
    return {
        'start': start.isoformat(), 'end': end.isoformat(), 'results': len(parts), 'lifters': len({x[9] for _, _, x, _ in parts}),
        'clubs': len({cn for *_, cn in parts if cn}),
        # a finished season's US ranks first: early in a new season nearly everyone is in the top 10
        'usTop10': sorted([row(*p) for p in parts if p[2][1] <= 10], key=lambda r: (r['season'], r['us'])),
        'pnwFirsts': [row(*p) for p in parts if p[2][0] == 1],
        'national': sum(1 for _, _, x, _ in parts if x[8] == 'N'),
        'bestQ': {s: best(s) for s in 'WM'},
        'youth': sorted(youth_hi, key=lambda r: (r['season'], r['us'], r['group'])),
    }

def quarter_start(day):
    m = max([q for q in (2, 5, 8, 11) if q <= day.month], default=None)
    return datetime.date(day.year, m, 1) if m else datetime.date(day.year - 1, 11, 1)

if not LAST:
    _day = datetime.date.fromisoformat(d['updated'])
    _start = quarter_start(_day)
    _before = _start - datetime.timedelta(days=1)
    out['quarterNow'] = quarter(_start, _day)
    out['quarterLast'] = quarter(quarter_start(_before), _before)
    if P:  # the final table of last season, for a letter that covers its end
        out['lastStandings'] = json.load(open(os.path.join(HIST, f"pages-{P['season']}.json")))['teams']['open']['season']['A'][:3]
mon = collections.Counter(int(x[7][:2]) for _, x in rows)
# ---- adaptive results: self-identified (opted-in) PNW athletes matched to adaptive sessions in USAW results books ----
optin = json.load(open(os.path.join(DATA, 'adaptive.json')))['athletes']
AR = json.load(open(os.path.join(DATA, 'adaptive-results.json')))
CAT = {'PD': 'Physical impairment', 'VI': 'Visual impairment', 'DHH': 'Deaf / hard of hearing', 'ID': 'Intellectual impairment'}
idname = {}
for s in [d] + ([P] if P else []):  # last season too, so nobody drops off before their first result of the year
    for v in s['classes'].values():
        for x in v: idname.setdefault(str(x[9]), (x[3], club(x, s['clubs'])))
adp = []
for mid, cat in optin.items():
    if mid not in idname: continue
    name, club = idname[mid]
    res = [r for r in AR['results'] if r['name'].lower() == name.lower()]
    adp.append({'id': int(mid), 'name': name, 'club': club, 'cat': CAT.get(cat, ''), 'results': res})
out['adaptive'] = {'athletes': adp, 'placings': len(AR['results']), 'events': sorted({r['event'] for r in AR['results']})}

qtp = os.path.join(DATA, 'qualifying-2027.json')
out['qt'] = json.load(open(qtp)) if os.path.exists(qtp) and not LAST else None

def use_usaw_locations(events):
    """Replace the typed location of each qualifying event with the one USAW lists for the same start date.

    An event USAW doesn't list on that date keeps its typed location and is named in the log.
    """
    path = os.path.join(DATA, 'usaw-national-events.json')
    if not os.path.exists(path): return
    listed = {}
    for e in json.load(open(path)).get('events', []):
        place = (e.get('location') or '').split(' | ')[0].replace(', United States', '').replace(', Puerto Rico', ', PR').strip()
        if place: listed[e['start']] = place
    months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
    for ev in events:
        year = re.search(r'\d{4}', ev['dates']).group()
        places = ev['where'].split(' · ')
        starts = ev['dates'].split(' and ')
        if len(places) != len(starts): continue
        for i, text in enumerate(starts):
            m = re.match(r'([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})', text)
            start = f'{year}-{months.index(m[1]) + 1:02d}-{int(m[2]):02d}' if m and m[1] in months else text
            if start not in listed:
                print(f"location not checked: {ev['name']} ({start}) is not on USAW's national events list")
                continue
            label = re.match(r'[^:]*: ', places[i])  # "Series 2: " when one entry covers two events
            places[i] = (label.group() if label else '') + listed[start]
        ev['where'] = ' · '.join(places)

if out['qt']: use_usaw_locations(out['qt']['events'])

out['byMonth'] = [mon.get(m, 0) for m in range(1, 13)]
out['counts'] = {'results': len(rows), 'lifters': len(L), 'clubs': len({x[4] for _, x in rows})}
with open(out_path, 'w') as f:
    json.dump(out, f, separators=(',', ':'))
print(f"{os.path.basename(out_path)}: {out['counts']['lifters']} lifters, {len(out['teams']['open']['season']['A'])} clubs in standings, "
      f"{out['archive']['lifters']} archived, {len(out['qt']['totals']) if out['qt'] else 0} qualifying totals")
