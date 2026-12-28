// PNW WSO cloud job (GitHub Actions): reads Sport80 in a headless browser so the daily
// Claude update doesn't need anyone's laptop.
//
//   node scripts/cloud/sport80.mjs [--rankings]
//
// Every run:  data/sport80-events.json  — in-person Meets / Courses / Camps & Speaker Series
//             in Alaska, Oregon or Washington from Sport80's public widgets 1, 2, 3.
// --rankings (daily, from the workflow): runs scripts/rankings/fetch.js on the USAW rankings page, rebuilds
//             data/rankings.json through assemble.py (same length + hash check), then refreshes
//             data/adaptive.json from the approved opt-in list (sync.py, matched by hashed
//             USAW membership number).
// Always writes data/cloud-status.json (no athlete names; this repo and its logs are public).
import { chromium } from 'playwright';
import { copyFileSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = 'https://usaweightlifting.sport80.com';
const WEBAPP = JSON.parse(readFileSync('data/adaptive.json', 'utf8')).approvedSource;
const STATES = { Alaska: 'AK', Oregon: 'OR', Washington: 'WA' };
const LISTS = { 1: 'meets', 2: 'courses', 3: 'camps' };
const doRankings = process.argv.includes('--rankings');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const status = { checked: today, events: null, rankings: doRankings ? null : 'not scheduled today', adaptive: doRankings ? null : 'not scheduled today' };

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', env: { ...process.env, PNW_NO_NAMES: '1' } }).trim();
const iso = s => { const m = String(s || '').match(/(\d\d)\/(\d\d)\/(\d{4})/); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

// First website named in a Sport80 "Additional Info" block (a link, or a bare address such as
// PARAMOUNTBARBELLCLUB.COM/EVENTS). Social media, maps and Sport80 itself are skipped.
function siteIn(htmlText) {
  const t = String(htmlText || '').replace(/mailto:[^"'\s<]+/gi, ' ').replace(/[^\s<>"']+@[^\s<>"']+/g, ' ');
  const cands = [...t.matchAll(/href="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&'))
    .concat(t.replace(/<[^>]+>/g, ' ').match(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|us|co)(?:\/[^\s<"]*)?/gi) || []);
  for (let u of cands) {
    if (/instagram|facebook|google\.com\/maps|maps\.app|sport80|mailto:|tiktok|youtube|usaweightlifting\.org/i.test(u)) continue;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    try { const x = new URL(u); return x.origin.toLowerCase() + x.pathname.replace(/\/$/, '').toLowerCase() + x.search; } catch { }
  }
  return null;
}

// The link the calendar shows for an event, best first: its Sport80 entry page; its Sport80 event page
// (registration not open yet); the host's website (Sport80's Additional Info, or the WSO's Add Your Event
// form); an email to the meet director; and only then Sport80's list for that kind of event.
function linkFor(e, formSites) {
  if (e.entryUrl) return { link: e.entryUrl, linkLabel: 'Register on USAW', linkKind: 'entry' };
  if (e.onPlatform) return { link: `${BASE}/public/wizard/e/${e.id}`, linkLabel: 'Event page on USAW', linkKind: 'event' };
  const site = e.website || formSites(e);
  if (site) return { link: site, linkLabel: 'Meet website', linkKind: 'website' };
  if (e.email) return { link: `mailto:${e.email}?subject=${encodeURIComponent(e.name)}`, linkLabel: 'Email the meet director', linkKind: 'email' };
  return { link: e.url, linkLabel: 'Find it on USAW', linkKind: 'list' };
}

const browser = await chromium.launch();
const page = await browser.newPage();
let failed = false;

// ---- 1. Events (every day) ----
try {
  await page.goto(`${BASE}/public/widget/1`, { waitUntil: 'networkidle', timeout: 90000 });
  const lists = {};
  for (const [w, key] of Object.entries(LISTS)) {
    const items = await page.evaluate(async ({ w, today }) => {
      let all = [];
      for (let p = 0; p < 20; p++) {
        const fd = new FormData(); fd.append('event_from_date', today);
        const r = await fetch(`/api/public/widget/data/new/${w}?p=${p}&i=50&s=&l=&d=&f=`, {
          method: 'POST', body: fd, headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
        });
        if (!r.ok) throw new Error(`widget ${w} page ${p}: HTTP ${r.status}`);
        const j = await r.json();
        all = all.concat(j.data || []);
        // Stop once every event Sport80 reports is in hand: with exactly a full page of events it still
        // offers a "next page", and asking for that empty page returns a server error (HTTP 500).
        if (!j.next_page_url || (+j.total > 0 && all.length >= +j.total)) break;
      }
      return all;
    }, { w, today });
    lists[key] = items.map(e => {
      // Address looks like "street, City, State, United States of America, zip". The state is the
      // part right before the country, so "…, Washington, District of Columbia, …" is NOT Washington state.
      const parts = String(e.address || '').split(',').map(s => s.trim()).filter(Boolean);
      const ci = parts.findIndex(p => /^(United States( of America)?|USA)$/i.test(p));
      const si = ci > 0 ? ci - 1 : parts.length - 1 - [...parts].reverse().findIndex(p => /^\d{5}(-\d{4})?$/.test(p)) - 1;
      if (si < 0 || !STATES[parts[si]]) return null; // not in AK/OR/WA (or online / no address)
      const [start, end] = String(e.subtitle || '').split(' - ').map(iso);
      return {
        id: +e.id, name: String(e.name || '').trim(), start, end: end || start,
        city: si > 0 ? parts[si - 1] : '', state: STATES[parts[si]], address: parts.slice(0, si + 1).join(', '),
        type: ((e.info || []).find(i => /Type$/.test(i.title)) || {}).value || '',
        url: `${BASE}/public/widget/${w}`, entryUrl: ((e.actions || [])[0] || {}).url || null,
        // Not every meet is run on Sport80. Keep the host's own website (from Additional Info) and the
        // listed contact email so the calendar can link to the meet itself, not to the meet search.
        website: siteIn(((e.info || []).find(i => /Additional/i.test(i.title)) || {}).value),
        email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(e.email || '').trim()) ? String(e.email).trim() : null
      };
    }).filter(Boolean).sort((a, b) => (a.start || '').localeCompare(b.start || '') || a.id - b.id);
    console.log(`widget ${w} (${key}): ${items.length} upcoming nationwide, ${lists[key].length} in AK/OR/WA`);
  }
  // Events without an "Enter Now" button: is there still a Sport80 event page (registration not open yet),
  // or is the meet not run on Sport80 at all? Then pick each event's link.
  let formRows = [];
  try { formRows = JSON.parse(readFileSync('data/local-events.json', 'utf8')).rows || []; } catch { }
  const norm = x => String(x || '').toLowerCase().replace(/\b20\d\d\b/g, '').replace(/[^a-z]/g, '');
  const formSites = e => {
    const n = norm(e.name);
    const r = formRows.find(r => /^https?:\/\//i.test(r['Event Website'] || '') && n && (norm(r['Name of Event']).includes(n) || n.includes(norm(r['Name of Event']))));
    return r ? r['Event Website'].trim() : null;
  };
  for (const arr of Object.values(lists)) for (const e of arr) {
    const pg = await page.evaluate(async id => {
      try {
        const r = await fetch(`/api/wizard/event/${id}`, { headers: { Accept: 'application/json' } });
        if (!r.ok) return { live: r.status === 404 ? false : null };
        const j = await r.json();
        return { live: true, text: [j.info, ...(j.additional_info || []).map(x => x && x.value)].filter(Boolean).join(' ') };
      } catch { return { live: null }; }
    }, e.id);
    if (!e.entryUrl) e.onPlatform = pg.live;
    // a website written on the meet's own Sport80 page counts too (not an organizer's email address)
    if (!e.website && pg.text) e.website = siteIn(pg.text);
    Object.assign(e, linkFor(e, formSites));
    // shown as a second link next to the main button, when the main button goes somewhere else
    e.siteLink = e.website && e.website !== e.link ? e.website : null;
  }

  const file = 'data/sport80-events.json';
  let old = null; try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { }

  // Events that drop out of Sport80's public lists before they happen: usually full, unlisted
  // or cancelled. Check each one's own event page so the calendar can keep a working link
  // (or flag a cancellation). Kept until the event's end date passes.
  const listedIds = new Set(Object.values(lists).flat().map(e => e.id));
  const prevUnlisted = (old && old.unlisted) || [];
  const candidates = new Map();
  for (const [key, arr] of Object.entries((old && old.lists) || {})) for (const e of arr) candidates.set(e.id, { ...e, list: key, droppedOn: today });
  for (const e of prevUnlisted) candidates.set(e.id, e);
  const unlisted = [];
  for (const e of candidates.values()) {
    if (listedIds.has(e.id) || (e.end || e.start) < today) continue;
    const info = await page.evaluate(async id => {
      try {
        const r = await fetch(`/api/wizard/event/${id}`, { headers: { Accept: 'application/json' } });
        if (r.status === 404 || r.status === 410) return { pageLive: false };
        if (!r.ok) return { pageLive: null, http: r.status };
        const j = await r.json();
        return { pageLive: true, registrationOpen: j.registration_open_date || null, registrationClose: j.registration_close_date || null };
      } catch (err) { return { pageLive: null }; }
    }, e.id);
    const u = { ...e, eventPage: `${BASE}/public/wizard/e/${e.id}`, ...info, checked: today };
    if (info.pageLive) Object.assign(u, { link: u.eventPage, linkLabel: 'Event page on USAW', linkKind: 'event' });
    else if (info.pageLive === false) Object.assign(u, linkFor({ ...u, entryUrl: null, onPlatform: false }, formSites));
    unlisted.push(u);
  }
  unlisted.sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
  const newlyUnlisted = unlisted.filter(e => !prevUnlisted.some(p => p.id === e.id));
  if (unlisted.length) console.log('Dropped from Sport80 lists:', unlisted.map(e => `${e.name} (${e.start}) page ${e.pageLive === true ? 'live' : e.pageLive === false ? 'GONE' : 'unknown'}`).join('; '));

  const strip = o => JSON.stringify(o, (k, v) => (k === 'checked' ? undefined : v));
  const changed = !old || JSON.stringify(old.lists) !== JSON.stringify(lists) || strip(old.unlisted || []) !== strip(unlisted);
  writeFileSync(file, JSON.stringify({
    source: 'Sport80 public widgets (1 = Meets, 2 = Courses, 3 = Camps/Speaker Series), upcoming events located in Alaska, Oregon or Washington',
    updated: changed ? today : old.updated, lists,
    unlisted_note: 'Upcoming events that were listed before but have dropped out of Sport80\'s public lists (full, unlisted or cancelled). pageLive = their own event page still loads.',
    unlisted
  }, null, 1) + '\n');
  status.events = {
    ok: true, changed, counts: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])),
    unlisted: unlisted.map(e => ({ id: e.id, name: e.name, start: e.start, pageLive: e.pageLive })),
    newlyUnlisted: newlyUnlisted.map(e => e.id)
  };
} catch (e) {
  failed = true; status.events = { ok: false, error: String(e.message || e).slice(0, 300) };
  console.error('EVENTS FAILED:', e);
}

// ---- 1b. Referees (every day): Sport80's public Referees listing (widget 5), PNW only ----
// The listing is public on Sport80, so names are published on referees.html; only counts go to the log.
// The widget's own filters do the narrowing: WSO = Pacific Northwest (membership), and State = Alaska /
// Oregon / Washington (to show each official's state). The listing itself has no addresses.
try {
  await page.goto(`${BASE}/public/widget/5`, { waitUntil: 'networkidle', timeout: 90000 });
  const res = await page.evaluate(async () => {
    const H = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
    const cfg = await fetch('/api/public/widget/5', { headers: H }).then(r => r.json());
    const filters = cfg.filter || [];
    const get = async (field, value) => {
      let all = [], total = null;
      for (let p = 0; p < 60; p++) {
        const fd = new FormData(); if (field) fd.append(field, value);
        const r = await fetch(`/api/public/widget/data/new/5?p=${p}&i=50&s=&l=&d=&f=`, { method: 'POST', body: fd, headers: H });
        if (!r.ok) throw new Error(`widget 5 page ${p}: HTTP ${r.status}`);
        const j = await r.json(); total = j.total; all = all.concat(j.data || []);
        if (!j.next_page_url || (+j.total > 0 && all.length >= +j.total)) break;  // see the events loop above
      }
      return { total, rows: all.map(e => ({ name: String(e.name || '').trim().replace(/\s+/g, ' '), level: String(e.subtitle || '').trim() })) };
    };
    const all = await get(null);
    const wsoF = filters.find(f => /wso/i.test(`${f.label} ${f.name}`));
    const wsoItem = wsoF && (wsoF.items || []).find(i => /pacific\s*northwest/i.test(i.text));
    const stateF = filters.find(f => /state|region/i.test(`${f.label} ${f.name}`));
    const byState = {};
    for (const st of ['Alaska', 'Oregon', 'Washington']) {
      const it = stateF && (stateF.items || []).find(i => i.text === st);
      if (it) byState[st] = await get(stateF.name, it.value);
    }
    const wso = wsoItem ? await get(wsoF.name, wsoItem.value) : null;
    const filterInfo = filters.map(f => ({ name: f.name, label: f.label, items: (f.items || []).length,
      sample: (f.items || []).filter(i => !/^(Alabama|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New |North |Ohio|Oklahoma|Pennsylvania|Rhode|South |Tennessee|Texas|Utah|Vermont|Virginia|West |Wisconsin|Wyoming|Armed|District)/.test(i.text)).slice(0, 40).map(i => i.text) }));
    return { nationwide: all.rows.length, allRows: all.rows, wso, wsoCount: wso ? wso.rows.length : null, byState, hasWso: !!wsoItem, hasState: !!stateF, filterInfo };
  });
  const ST = { Alaska: 'AK', Oregon: 'OR', Washington: 'WA' };
  // A filter that comes back with the whole country was ignored; refuse rather than publish everyone.
  const narrowed = g => g && g.rows.length < res.nationwide;
  const stateOf = {};
  for (const [st, g] of Object.entries(res.byState)) if (narrowed(g)) for (const r of g.rows) stateOf[r.name] = ST[st];
  let list;
  if (narrowed(res.wso)) list = res.wso.rows;
  else if (Object.keys(stateOf).length) list = Object.values(res.byState).filter(narrowed).flatMap(g => g.rows);
  else throw new Error(`could not narrow the referee listing to the PNW (WSO filter ${res.hasWso ? 'found' : 'missing'}, state filter ${res.hasState ? 'found' : 'missing'})`);
  const seen = new Set();
  const referees = list.filter(r => r.name && !seen.has(r.name) && seen.add(r.name))
    .map(r => ({ name: r.name, level: r.level, state: stateOf[r.name] || '' }))
    .sort((a, b) => a.name.split(' ').slice(-1)[0].localeCompare(b.name.split(' ').slice(-1)[0]) || a.name.localeCompare(b.name));
  // PNW WSO corrections (data/referees-overrides.json): level fixes and officials missing from USAW's listing.
  try {
    const ov = JSON.parse(readFileSync('data/referees-overrides.json', 'utf8'));
    const key = n => n.toLowerCase().replace(/\s+/g, ' ').trim();
    const lv = new Map((ov.levels || []).map(o => [key(o.name), o.level]));
    for (const r of referees) if (lv.has(key(r.name)) && lv.get(key(r.name)) !== r.level) { r.level = lv.get(key(r.name)); r.wso = true; }
    const have = new Set(referees.map(r => key(r.name)));
    for (const a of ov.additions || []) if (!have.has(key(a.name))) referees.push({ name: a.name, level: lv.get(key(a.name)) || a.level, state: a.state || '', wso: true });
    referees.sort((a, b) => a.name.split(' ').slice(-1)[0].localeCompare(b.name.split(' ').slice(-1)[0]) || a.name.localeCompare(b.name));
    status.refereeOverrides = { levels: (ov.levels || []).length, additions: (ov.additions || []).length };
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const file = 'data/referees.json';
  let old = null; try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { }
  const changed = !old || JSON.stringify(old.referees) !== JSON.stringify(referees);
  writeFileSync(file, JSON.stringify({
    source: "USA Weightlifting's public Referees listing on Sport80 (widget 5), filtered to the Pacific Northwest WSO; state from the listing's State filter",
    updated: changed ? today : old.updated, referees
  }, null, 1) + '\n');
  // Optional check (manual run input): are named officials in the listing at all, and which filter drops them?
  const check = (process.env.REFEREE_CHECK || '').split(';').map(x => x.trim()).filter(Boolean).map(n => {
    const last = n.split(' ').slice(-1)[0].toLowerCase();
    const hit = rows => rows.filter(r => r.name.toLowerCase().includes(last)).map(r => `${r.name} (${r.level})`);
    return { name: n, nationwide: hit(res.allRows), wso: res.wso ? hit(res.wso.rows) : null,
      states: Object.fromEntries(Object.entries(res.byState).map(([k, g]) => [k, hit(g.rows)])) };
  });
  if (check.length) status.refereeCheck = { check, wsoCount: res.wsoCount, filters: res.filterInfo };
  status.referees = { ok: true, changed, nationwide: res.nationwide, pnw: referees.length, by: narrowed(res.wso) ? 'WSO filter' : 'state filter',
    states: Object.fromEntries(Object.entries(res.byState).map(([k, g]) => [k, narrowed(g) ? g.rows.length : null])) };
  console.log(`widget 5 (referees): ${res.nationwide} nationwide, ${referees.length} in the PNW`);
} catch (e) {
  failed = true; status.referees = { ok: false, error: String(e.message || e).slice(0, 300) };
  console.error('REFEREES FAILED:', e.message || e);
}

// ---- 2. Rankings + adaptive (with --rankings; the workflow passes it daily) ----
if (doRankings) {
  const dir = mkdtempSync(join(tmpdir(), 'pnw-'));
  let rankPageOk = false, lastSeason = null;
  const [year, month] = today.split('-').map(Number);
  const readRankings = async season => {
    const src = readFileSync('scripts/rankings/fetch.js', 'utf8').trim().replace(/;$/, '');
    return page.evaluate(`(async () => {\n window._pnwSeason = ${season};\n return await ${src}\n})()`);
  };
  try {
    await page.goto(`${BASE}/public/rankings/all`, { waitUntil: 'networkidle', timeout: 90000 });
    // In January, read last season again too: USAW posts results about a week after a meet, so late-December
    // results arrive after the season has changed. Kept in data/history/rankings-<season>.json.
    if (month === 1) {
      try {
        const last = await readRankings(year - 1);
        writeFileSync(join(dir, 'last.txt'), await page.evaluate(() => window._pnwRankS), 'utf8');
        lastSeason = { ok: true, result: run('python3', ['scripts/rankings/assemble.py', 'build-last', String(last.hash), String(last.length), join(dir, 'last.txt')]) };
      } catch (e) {
        failed = true;
        lastSeason = { ok: false, error: String((e.stderr || '') + (e.message || e)).slice(0, 300) };
        console.error('LAST SEASON:', lastSeason.error);
      }
    }
    const res = await readRankings(year);
    rankPageOk = true;
    const check = run('python3', ['scripts/rankings/assemble.py', 'check', String(res.keyHash), String(res.season)]);
    const s = await page.evaluate(() => window._pnwRankS);
    writeFileSync(join(dir, 'rank.txt'), s, 'utf8');
    const out = run('python3', ['scripts/rankings/assemble.py', 'build', String(res.hash), String(res.length), join(dir, 'rank.txt')]);
    console.log(check, '|', out);
    status.rankings = { ok: true, pnwChanged: check === 'CHANGED', result: out };
  } catch (e) {
    const msg = String((e.stderr || '') + (e.message || e)).slice(0, 400);
    try { run('git', ['checkout', 'data/rankings.json']); } catch { }
    // An empty list is expected at the start of a season, until USAW posts its first PNW result: keep showing
    // last season, with any late results. An empty list at any other time is a real failure.
    const savedSeason = JSON.parse(readFileSync('data/rankings.json', 'utf8')).season;
    if (/REFUSING/.test(msg) && savedSeason === year - 1 && month <= 2) {
      if (lastSeason && lastSeason.ok) copyFileSync(`data/history/rankings-${year - 1}.json`, 'data/rankings.json');
      status.rankings = { ok: true, pnwChanged: false, waitingForSeason: year, result: `No ${year} results posted yet; still showing ${year - 1}` };
      console.log(status.rankings.result);
    } else {
      failed = true;
      status.rankings = { ok: false, error: msg };
      console.error('RANKINGS:', msg);
    }
  }
  if (lastSeason) status.rankings.lastSeason = lastSeason;
  try {
    if (!rankPageOk) throw new Error('rankings page unavailable; adaptive list left unchanged');
    const r = await fetch(WEBAPP, { redirect: 'follow' });
    const approved = await r.json();
    if (!Array.isArray(approved.athletes)) throw new Error('approved list: unexpected response');
    const hashes = approved.athletes.map(a => a.member).filter(Boolean);
    const members = await page.evaluate(h => window._pnwMemberIds(h), hashes);
    // An athlete with no result yet this season is looked up in last season's rankings, so they stay listed.
    const missing = hashes.map(h => String(h).toLowerCase()).filter(h => !members[h]);
    if (missing.length) {
      try {
        await readRankings(year - 1);
        const before = await page.evaluate(h => window._pnwMemberIds(h), missing);
        for (const [h, id] of Object.entries(before)) if (id) members[h] = id;
      } catch (e) { console.error('ADAPTIVE: last season not checked:', e.message || e); }
    }
    writeFileSync(join(dir, 'approved.json'), JSON.stringify(approved));
    writeFileSync(join(dir, 'members.json'), JSON.stringify(members));
    const out = run('python3', ['scripts/adaptive/sync.py', join(dir, 'approved.json'), join(dir, 'members.json')]);
    console.log(out);
    const listed = (out.match(/(\d+) adaptive athletes listed/) || [])[1];
    status.adaptive = {
      ok: true, approved: approved.athletes.length, listed: listed ? +listed : null,
      unmatched: (out.match(/^UNMATCHED/gm) || []).length, notRankedYet: (out.match(/no PNW ranked result/g) || []).length
    };
  } catch (e) {
    failed = true; status.adaptive = { ok: false, error: String(e.message || e).slice(0, 300) };
    console.error('ADAPTIVE:', e.message || e);
    try { run('git', ['checkout', 'data/adaptive.json']); } catch { }
  }
}

await browser.close();
writeFileSync('data/cloud-status.json', JSON.stringify(status, null, 1) + '\n');
console.log(JSON.stringify(status));
if (failed) process.exitCode = 1; // GitHub emails the repo owner about failed scheduled runs
