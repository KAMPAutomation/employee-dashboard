import mondaySdk from 'monday-sdk-js';
import { ownActivity } from './activity.js';
import { slideWindow, suggestionText } from './slide.js';
import { createWeekly } from './weekly.js';
const monday = mondaySdk();
const BOARD = '18445759690';
const FORM = 'https://forms.monday.com/forms/6abfcc7117d82a919767dc4ec5d227cb';
const COL = { person: 'text_mmafg4ra', disc: 'text_mmafpmpq', type: 'text_mmafyz2x', stage: 'text_mmafwmwh', dates: 'timerange_mmafm5ny', key: 'text_mmafdb2b' };
// Everyone's counts. Private: monday returns nothing here unless the viewer has been given this board.
const COUNTS = { board: '18445768512', key: 'text_mmag8szt', posts: 'numeric_mmagemj', edits: 'numeric_mmaggeyv' };
const DISCS = ['Mechanical', 'Controls', 'Assembly', 'Application'];

const S = { items: null, error: '', view: 'mine', me: '', login: '', opened: false, seesAll: false, own: null, ownAt: 0, person: '', q: '', disc: '', today: '' };
const root = document.getElementById('app');

const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') { if (tag === 'textarea') el.textContent = v; el.value = v; }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(9)) if (kid != null && kid !== false) el.append(kid);
  return el;
};

const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const utc = (iso) => new Date(iso + 'T12:00:00Z');
const day = (iso) => utc(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const range = (a) => (a.start === a.end ? day(a.start) : `${day(a.start)} to ${day(a.end)}`);
const lastWeek = (today) => {
  const d = utc(today);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { start, end: d.toISOString().slice(0, 10) };
};
const work = (a) => a.type !== 'Time off';
const live = (a) => a.start <= S.today && a.end >= S.today;
const later = (a) => a.start > S.today;
const kindOf = (a) => (!work(a) ? 'away' : live(a) ? 'on' : a.end < S.today ? 'past' : 'next');
// Match a monday account to a schedule name. Falls back to same last name and first initial
// (short names), but only when exactly one person fits.
function matchPerson(account, people) {
  const exact = people.find((p) => norm(p) === norm(account));
  if (exact) return exact;
  const key = (s) => { const w = s.trim().split(/\s+/); return norm(w[0])[0] + '|' + norm(w.slice(1).join('')); };
  const close = people.filter((p) => key(p) === key(account));
  return close.length === 1 ? close[0] : '';
}
const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');

async function api(query, variables) {
  const r = await monday.api(query, { variables });
  if (r.errors && r.errors.length) throw new Error(r.errors[0].message);
  if (!r.data) throw new Error('No data came back');
  return r.data;
}

async function load() {
  try {
    const cols = JSON.stringify(Object.values(COL));
    const f = `cursor items{id name column_values(ids:${cols}){id text}}`;
    const d = await api(`query{me{id name} boards(ids:[${BOARD}]){items_page(limit:500){${f}}}}`);
    if (!d.boards || !d.boards.length) throw new Error('NOACCESS');
    let page = d.boards[0].items_page;
    let raw = page.items;
    while (page.cursor) {
      page = (await api(`query($c:String!){next_items_page(limit:500,cursor:$c){${f}}}`, { c: page.cursor })).next_items_page;
      raw = raw.concat(page.items);
    }
    S.items = raw.map((i) => {
      const v = Object.fromEntries(i.column_values.map((c) => [c.id, c.text || '']));
      const [start, end] = v[COL.dates].split(' - ');
      return { posts: null, edits: null, id: i.id, key: v[COL.key], row: v[COL.key].split(':')[0], project: v[COL.type] === 'Time off' ? 'Vacation' : i.name, person: v[COL.person], disc: v[COL.disc], type: v[COL.type], stage: v[COL.stage], start, end: end || start };
    }).filter((a) => a.person && a.start).sort((a, b) => a.start.localeCompare(b.start) || a.project.localeCompare(b.project));
    S.login = d.me.name;
    S.meId = d.me.id;
    const opening = !S.opened;
    S.me = matchPerson(S.login, names());
    // People with nothing scheduled, such as managers, start on Everyone.
    if (opening && !S.me) S.view = 'people';
    S.opened = true;
    S.error = '';
    await addCounts();
    weekly.load();
  } catch (e) {
    console.error(e);
    S.error = e.message === 'NOACCESS'
      ? "You don't have access to the Employee Schedule board yet. Ask your manager to have you added."
      : "The schedule couldn't be loaded. It will try again in a few minutes.";
  }
  S.today = todayISO();
  render();
}

// Managers get everyone's counts from the private board. Anyone else gets only their own, counted with their own login.
async function addCounts() {
  try {
    const cols = JSON.stringify([COUNTS.key, COUNTS.posts, COUNTS.edits]);
    const { boards } = await api(`query{boards(ids:[${COUNTS.board}]){items_page(limit:500){items{column_values(ids:${cols}){id text}}}}}`);
    S.seesAll = !!(boards && boards.length);
    if (S.seesAll) {
      const byKey = new Map(boards[0].items_page.items.map((i) => {
        const v = Object.fromEntries(i.column_values.map((c) => [c.id, c.text]));
        return [v[COUNTS.key], v];
      }));
      for (const a of S.items) {
        const v = byKey.get(a.key);
        if (v && v[COUNTS.posts]) Object.assign(a, { posts: Number(v[COUNTS.posts]), edits: Number(v[COUNTS.edits]) });
      }
      return;
    }
  } catch (e) {
    console.error(e);
    S.seesAll = false;
  }
  applyOwn();
  if (S.me && Date.now() - S.ownAt > 30 * 60 * 1000) {
    S.ownAt = Date.now();
    // Slower, so the schedule shows first and the numbers fill in.
    ownActivity(api, S.meId, S.items.filter((a) => a.person === S.me).map((a) => ({ ...a, id: a.key })), todayISO())
      .then((own) => { S.own = own; applyOwn(); if (!selected && !(document.activeElement && document.activeElement.type === 'search')) render(); })
      .catch((e) => { console.error(e); S.ownAt = 0; });
  }
}

function applyOwn() {
  if (!S.own) return;
  for (const a of S.items) if (a.person === S.me && S.own[a.key]) Object.assign(a, S.own[a.key]);
}

function suggest(person, a) {
  const p = new URLSearchParams({ r: 'use1', person });
  if (a) {
    p.set('current', [a.project, a.stage, range(a)].filter(Boolean).join(', '));
    p.set('row', a.row);
  }
  monday.execute('openLinkInTab', { url: `${FORM}?${p}` });
}

const detail = (a) => [a.stage, range(a)].filter(Boolean).join(', ');
// Work logged on the project's TT board during the bar's dates. null means it isn't tracked for this bar.
const tally = (a) => (a.posts == null && a.edits == null ? null : (a.posts || 0) + (a.edits || 0));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const tallyWords = (a) => (tally(a) == null ? '' : `${plural(a.posts || 0, 'post', 'posts')} and ${plural(a.edits || 0, 'task edit', 'task edits')} on the TT board`);
const names = () => [...new Set(S.items.map((a) => a.person))].sort((a, b) => a.localeCompare(b));

function panel(title, note, list, empty, person, cls) {
  return h('section', { class: 'panel ' + (cls || '') },
    h('div', { class: 'top' }, h('h3', {}, title), note && h('span', { class: 'soft' }, note)),
    list.length
      ? h('ul', { class: 'rows' }, list.map((a) => h('li', {},
        h('div', { class: 'txt' }, h('div', { class: 'proj' }, a.project), h('div', { class: 'soft' }, detail(a), tally(a) != null && h('div', {}, tallyWords(a)))),
        work(a) && h('button', { class: 'btn', type: 'button', 'aria-label': `Suggest an edit to ${a.project}, ${range(a)}`, onclick: () => select(a) }, 'Suggest an edit'))))
      : h('div', { class: 'soft' }, empty));
}

function picker(label) {
  return h('select', { 'aria-label': label, onchange: (e) => { S.person = e.target.value; render(); } },
    h('option', { value: '' }, label), names().map((n) => h('option', { value: n }, n)));
}

// ---- Timeline ----------------------------------------------------------
const DAY = 864e5;
const LABEL_FONT = '600 13px Figtree, Roboto, "Segoe UI", system-ui, sans-serif';
const pen = document.createElement('canvas').getContext('2d');
const textWidth = (t) => { pen.font = LABEL_FONT; return pen.measureText(t).width; };
const gap = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
const addDays = (iso, n) => new Date(utc(iso).getTime() + n * DAY).toISOString().slice(0, 10);
// Bars show the part of a project name after its number; the full name is in the row label or details.
const shortName = (p) => { const m = p.match(/^(.*?)[\s-]*\d{7}(?:\/\d{7})*\s*(.*)$/); return m ? (m[2] || m[1]).trim() : p; };

let selected = null;
// Vacation can't be changed from here, so its bars don't open.
function select(a) { if (!work(a)) return; selected = selected && selected.id === a.id ? null : a; showDetail(); }

const shut = () => { const id = selected && selected.id; selected = null; showDetail(); const b = [...document.querySelectorAll('.bar')].find((x) => x.dataset.id === id); if (b) b.focus({ preventScroll: true }); };

function showDetail() {
  const old = document.getElementById('shade');
  if (old) old.remove();
  document.querySelectorAll('button.bar').forEach((b) => b.setAttribute('aria-pressed', String(!!selected && b.dataset.id === selected.id)));
  if (!selected) return;
  const a = selected;
  const { box, draw } = slideWindow({
    h, a, today: S.today, title: a.project, kind: kindOf(a), tools: { gap, addDays, day },
    info: h('div', { class: 'soft' }, [a.person, a.stage].filter(Boolean).join(', '), tally(a) != null && h('div', {}, tallyWords(a))),
    send: (change) => post(a, change), form: () => suggest(a.person, a), close: shut,
  });
  document.body.append(h('div', { id: 'shade', onclick: (e) => { if (e.target.id === 'shade') shut(); } }, box));
  draw();
  box.querySelector('.sw-body').focus({ preventScroll: true });
}

// Posts the suggestion as a comment on this schedule row, from the viewer's own monday login.
async function post(a, change) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = suggestionText(esc, [a.person, a.project, a.stage, range(a)].filter(Boolean).join(', '), change);
  await api('mutation($i:ID!,$b:String!){create_update(item_id:$i,body:$b){id}}', { i: a.id, b: body });
}

// How far each view reaches and the narrowest a day may get before the chart scrolls sideways.
const ZOOM = {
  day: { label: 'Days', wide: 74, phone: 46, end: () => addDays(S.today, 60) },
  week: { label: 'Weeks', wide: 14, phone: 16, end: () => addDays(S.today, 60) },
  month: { label: 'Months', wide: 5, phone: 5, end: () => monthEnd(5) },
  quarter: { label: 'Quarters', wide: 2.6, phone: 2.4, end: () => monthEnd(9 + 2 - (utc(S.today).getUTCMonth() % 3)) },
};
const monthEnd = (n) => { const d = utc(S.today); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0, 12)).toISOString().slice(0, 10); };
let zoom = 'week';
try { const z = localStorage.getItem('zoom'); if (ZOOM[z]) zoom = z; } catch { /* storage can be blocked; start on weeks */ }
const zoomPicker = () => h('label', { class: 'zoom soft' }, 'View by', h('select', {
  onchange: (e) => { zoom = e.target.value; try { localStorage.setItem('zoom', zoom); } catch { /* not remembered */ } refreshBody(); const s = document.querySelector('.zoom select'); if (s) s.focus({ preventScroll: true }); },
}, Object.entries(ZOOM).map(([id, z]) => h('option', { value: id, selected: id === zoom }, z.label))));

// Lines and names along the top: every day, every Monday, or the first of every month.
function ticksFor(first, days, phone) {
  const out = [];
  for (let d = 0; d < days; d++) {
    const iso = addDays(first, d), date = utc(iso);
    const say = (o) => date.toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
    if (zoom === 'day') out.push({ d, text: say(phone ? { month: 'numeric', day: 'numeric' } : { weekday: 'short', month: 'numeric', day: 'numeric' }).replace(',', '') });
    else if (zoom === 'week') { if (d % 7 === 0) out.push({ d, text: day(iso) }); }
    else if (d === 0 || iso.endsWith('-01')) out.push({ d, text: say(zoom === 'month' && (d === 0 || iso.slice(5, 7) === '01') ? { month: 'short', year: 'numeric' } : { month: 'short' }), quarter: `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}` });
  }
  return out;
}

// rows: [{ label, sub, open, items }], text(a) gives the words on a bar
function timeline(rows, text, corner) {
  const first = lastWeek(S.today).start;
  const last = ZOOM[zoom].end();
  const far = zoom === 'month' || zoom === 'quarter';
  const days = gap(first, last) + 1;
  const room = root.clientWidth || innerWidth;
  const phone = room < 700;
  const side = phone ? 128 : 250;
  const inner = Math.min(room, 1500) - (phone ? 32 : 48) - side - 2;
  const w = Math.max(phone ? ZOOM[zoom].phone : ZOOM[zoom].wide, inner / days);
  const width = days * w;
  const LANE = 32;

  const beyond = rows.flatMap((r) => r.items).filter((a) => a.start > last).length;
  rows = rows.map((r) => ({ ...r, items: r.items.filter((a) => a.start <= last && a.end >= first) })).filter((r) => r.items.length);
  const ticks = ticksFor(first, days, phone);
  const fits = (list, key) => list.filter((k, i) => (((list[i + 1] ? list[i + 1].d : days) - k.d) * w) > textWidth(k[key]) + 5);
  const quarters = zoom === 'quarter' ? ticks.filter((k, i) => !i || k.quarter !== ticks[i - 1].quarter) : [];
  const head = quarters.length ? 68 : 46;
  const now = gap(first, S.today);

  const track = (items) => {
    const lanes = [];
    const placed = items.slice().sort((x, y) => x.start.localeCompare(y.start) || y.end.localeCompare(x.end)).map((a) => {
      const from = Math.max(0, gap(first, a.start));
      const to = Math.min(days - 1, gap(first, a.end));
      const words = text(a);
      const count = tally(a);
      const chip = count == null ? 0 : textWidth(String(count)) + 16;
      const need = textWidth(words) + 14 + chip;
      const barW = Math.max(4, (to - from + 1) * w - 2);
      // Keep room beside a short bar for its words, so current and coming work, and any bar with activity, is always labelled.
      // Zoomed out there isn't room for every name, so only the activity number is kept.
      const held = need <= barW || (a.end < S.today && !count) ? to : to + Math.ceil((far ? chip : Math.min(need, 170)) / w);
      let n = lanes.findIndex((l) => l[l.length - 1].held < from);
      if (n < 0) { n = lanes.length; lanes.push([]); }
      const p = { a, from, to, held, n, words, count, chip, need, barW };
      lanes[n].push(p);
      return p;
    });
    const bars = placed.map((p) => {
      const { a, need, barW, count, chip } = p;
      const lane = lanes[p.n], i = lane.indexOf(p);
      const right = ((lane[i + 1] ? lane[i + 1].from : days) - p.to - 1) * w - 4;
      const left = p.from * w - (lane[i - 1] ? lane[i - 1].used : 0) - 6; // room left over after the previous bar and its words
      let at = '', size = 0;
      if (need <= barW) { at = 'in'; size = barW; }
      else if (right >= need) { at = 'after'; size = need; }
      else if (left >= need) { at = 'before'; size = need; }
      else if (barW >= 44 + chip && barW >= right) { at = 'in'; size = barW; }
      else if (right >= 44 + chip) { at = 'after'; size = right; }
      else if (chip && barW >= chip - 2) { at = 'in only'; size = barW; }
      else if (chip && right >= chip - 6) { at = 'after only'; size = chip; }
      p.used = p.from * w + barW + (at.startsWith('after') ? size : 0);
      const kind = kindOf(a);
      const full = [a.person, a.project, a.stage, range(a), tallyWords(a)].filter(Boolean).join(', ');
      return h(work(a) ? 'button' : 'div', { class: `bar ${kind}`, ...(work(a) ? { type: 'button', 'aria-pressed': 'false' } : { role: 'img' }), 'data-id': a.id, title: full, 'aria-label': full, style: `left:${p.from * w + 1}px;top:${p.n * LANE + 7}px;width:${barW}px`, onclick: () => select(a) },
        at && h('span', { class: `words ${at}`, style: `width:${size}px` }, !at.endsWith('only') && h('span', { class: 't' }, p.words), count != null && h('span', { class: 'n' }, String(count))));
    });
    return h('div', { class: far ? 'track far' : 'track', style: `width:${width}px;min-height:${Math.max(1, lanes.length) * LANE + 8}px;--week:${7 * w}px;--day:${w}px` }, bars);
  };

  const box = h('div', { class: 'gantt', style: `--side:${side}px;--head:${head}px`, tabindex: '0', role: 'group', 'aria-label': 'Schedule timeline' },
    h('div', { class: 'inner', style: `width:${side + width}px` },
      h('div', { class: 'grow ghead' }, h('div', { class: 'side' }, corner),
        h('div', { class: 'track', style: `width:${width}px` },
          quarters.length ? fits(quarters, 'quarter').map((k) => h('span', { class: 'wk q', style: `left:${k.d * w}px` }, k.quarter)) : null,
          fits(ticks, 'text').map((k) => h('span', { class: 'wk', style: `left:${k.d * w}px` }, k.text)),
          h('span', { class: 'pill', style: `left:${(now + 0.5) * w}px` }, 'Today'))),
      rows.map((r) => h('div', { class: 'grow' },
        h('div', { class: 'side' }, r.open ? h('button', { class: 'name', type: 'button', onclick: r.open }, r.label) : h('span', { class: 'name' }, r.label), r.sub && h('span', { class: 'soft sub' }, r.sub)),
        track(r.items))),
      far && ticks.slice(1).map((k) => h('div', { class: quarters.includes(k) ? 'tick q' : 'tick', style: `left:${side + k.d * w}px` })),
      h('div', { class: 'today', style: `left:${side + (now + 0.5) * w}px` })));
  // When it doesn't all fit, start at today instead of last week.
  if (inner < width - 1) requestAnimationFrame(() => { box.scrollLeft = Math.max(0, now * w - Math.max(w, 40)); });
  return h('div', {}, rows.length ? box : h('div', { class: 'panel msg soft' }, `Nothing is scheduled through ${day(last)}.`),
    beyond > 0 && h('p', { class: 'soft more' }, `${plural(beyond, 'assignment starts', 'assignments start')} after ${day(last)}. ${zoom === 'quarter' ? '' : `View by ${far ? 'quarters' : 'months or quarters'} to see further ahead.`}`));
}

const legend = () => h('div', { class: 'legend soft' },
  h('span', {}, h('i', { class: 'on' }), 'On it now'), h('span', {}, h('i', { class: 'next' }), 'Coming up'),
  h('span', {}, h('i', { class: 'past' }), 'Finished'), h('span', {}, h('i', { class: 'away' }), 'Vacation'),
  (S.seesAll || S.me) && h('span', {}, h('b', { class: 'n' }, '12'), S.seesAll ? "Posts and task edits on the project's TT board during the bar's dates" : "Your posts and task edits on the project's TT board. Only you and managers see these."),
  h('span', {}, matchMedia('(pointer: coarse)').matches ? 'Tap a project bar to see details or suggest different dates.' : 'Click a project bar to see details or suggest different dates.'));

const byProject = (list, make) => {
  const map = new Map();
  for (const a of list) map.set(a.project, [...(map.get(a.project) || []), a]);
  return [...map].map(make);
};

function mine() {
  const who = S.person || S.me;
  if (!who) {
    return h('div', {}, h('div', { class: 'panel narrow' }, h('h2', {}, `${S.login}, you're not on the schedule right now`),
      h('p', { class: 'soft' }, "Nothing is assigned to your name right now. You can still look at someone else's schedule."),
      h('div', { class: 'tools' }, picker('Pick a person'), h('button', { class: 'btn', type: 'button', onclick: () => { S.view = 'people'; render(); } }, 'See everyone'))), weekly.section(S.login, null));
  }
  const all = S.items.filter((a) => a.person === who);
  const wk = lastWeek(S.today);
  const on = all.filter((a) => work(a) && live(a));
  const rows = byProject(all.filter(work), ([label, items]) => ({ label, items }));
  const off = all.filter((a) => !work(a));
  if (off.length) rows.push({ label: 'Vacation', items: off });
  const last = panel('Last week', `${day(wk.start)} to ${day(wk.end)}. Is this what you worked on?`, all.filter((a) => a.start <= wk.end && a.end >= wk.start), 'Nothing was scheduled last week.', who);
  const note = h('p', { class: 'soft' }, 'Suggestions are reviewed before anything on the schedule changes.');
  // Engineers with a project update board post their weekly update here, next to their schedule.
  const update = weekly.section(who, h('div', {}, last, note));
  return h('div', {},
    h('div', { class: 'who' }, h('h2', {}, who), off.some(live) && h('span', { class: 'off' }, 'On vacation today'),
      S.person && S.person !== S.me && h('button', { class: 'link', type: 'button', onclick: () => { S.person = ''; render(); } }, S.me ? 'Back to my schedule' : 'Pick someone else'),
      h('button', { class: 'btn main push', type: 'button', onclick: () => suggest(who) }, 'Something missing?')),
    h('div', { class: 'zoomrow' }, h('p', { class: 'nowline' }, on.length ? ['Today: ', h('b', {}, on.map((a) => a.project + (a.stage ? ` (${a.stage})` : '')).join(', '))] : 'Nothing scheduled today.'), zoomPicker()),
    timeline(rows, (a) => (work(a) ? a.stage || shortName(a.project) : 'Vacation'), 'Project'),
    legend(),
    update || h('div', { class: 'narrow' }, last, note));
}

function everyone(list) {
  const q = S.q.trim().toLowerCase();
  const rows = [...new Set(list.map((a) => a.person))].sort((a, b) => a.localeCompare(b)).map((n) => {
    const items = list.filter((a) => a.person === n);
    if (!items.some((a) => a.end >= S.today)) return null;
    if (q && !n.toLowerCase().includes(q) && !items.some((a) => a.end >= S.today && a.project.toLowerCase().includes(q))) return null;
    return { label: n, sub: [(items.find((a) => a.disc) || {}).disc, weekly.status(n)], items, open: () => { S.person = n; S.view = 'mine'; render(); scrollTo(0, 0); } };
  }).filter(Boolean);
  return rows.length ? h('div', {}, h('div', { class: 'zoomrow' }, legend(), zoomPicker()), timeline(rows, (a) => (work(a) ? shortName(a.project) : 'Vacation'), 'Person')) : h('div', { class: 'panel msg soft' }, 'No one matches that search.');
}

function projects(list) {
  const q = S.q.trim().toLowerCase();
  const rows = byProject(list.filter(work), ([label, items]) => ({ label, items }))
    .filter((r) => r.items.some((a) => a.end >= S.today))
    .filter((r) => !q || r.label.toLowerCase().includes(q) || r.items.some((a) => a.person.toLowerCase().includes(q)))
    .sort((a, b) => a.label.localeCompare(b.label));
  return rows.length ? h('div', {}, h('div', { class: 'zoomrow' }, legend(), zoomPicker()), timeline(rows, (a) => [a.person, a.stage].filter(Boolean).join(', '), 'Project')) : h('div', { class: 'panel msg soft' }, 'No projects match that search.');
}

const thisWeek = () => { const w = lastWeek(S.today); return { start: w.start, end: addDays(w.end, 7) }; };
const weekly = createWeekly({ h, api, day, today: () => S.today, weeks: thisWeek, me: () => ({ id: S.meId, name: S.login }), matchPerson, schedule: (p) => { const n = matchPerson(p, names()); return S.items.filter((a) => a.person === n && work(a)); }, redraw: () => { if (selected || !S.items) return; if (S.view === 'mine') render(); else if (S.view === 'people' && !(document.activeElement && document.activeElement.type === 'search')) refreshBody(); } });

function body() {
  if (!S.items) return h('div', { class: 'panel msg soft' }, S.error || 'Loading the schedule…');
  if (S.view === 'mine') return mine();
  const list = S.items.filter((a) => !S.disc || a.disc.startsWith(S.disc));
  return S.view === 'people' ? everyone(list) : projects(list);
}

let out;
function refreshBody() { selected = null; const b = body(); out.replaceWith(b); out = b; showDetail(); }

function render() {
  selected = null;
  const tab = (id, label) => h('button', { type: 'button', 'data-tab': id, 'aria-current': String(S.view === id), onclick: () => { S.view = id; S.person = ''; render(); } }, label);
  out = body();
  root.replaceChildren(h('div', { class: 'wrap' },
    h('header', {}, h('h1', {}, 'Employee Dashboard'),
      h('span', { class: 'date' }, S.today ? utc(S.today).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : ''),
      h('span', { class: 'soft push' }, 'Updated hourly')),
    h('nav', { 'aria-label': 'Views' }, tab('mine', 'My schedule'), tab('people', 'Everyone'), tab('projects', 'Projects')),
    S.items && S.error && h('div', { class: 'panel soft' }, S.error),
    S.items && S.view !== 'mine' && h('div', { class: 'tools' },
      h('input', { type: 'search', placeholder: 'Search name or project', 'aria-label': 'Search name or project', value: S.q, oninput: (e) => { S.q = e.target.value; refreshBody(); } }),
      h('select', { 'aria-label': 'Discipline', onchange: (e) => { S.disc = e.target.value; refreshBody(); } },
        h('option', { value: '' }, 'All disciplines'), DISCS.map((d) => h('option', { value: d, selected: S.disc === d }, d === 'Application' ? 'Application Engineering' : d)))),
    out));
  showDetail();
}

monday.listen('context', (r) => { document.documentElement.dataset.theme = r.data && /dark|black/.test(r.data.theme || '') ? 'dark' : 'light'; });
S.today = todayISO();
render();
load();
// Don't redraw while someone is typing in the search box or has a bar open.
setInterval(() => { if (!selected && !weekly.typing() && !(document.activeElement && document.activeElement.type === 'search')) load(); }, 10 * 60 * 1000);
let lastWidth = innerWidth, resizing;
addEventListener('resize', () => { if (innerWidth === lastWidth) return; lastWidth = innerWidth; clearTimeout(resizing); resizing = setTimeout(() => { if (S.items) refreshBody(); }, 150); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected) shut(); });
