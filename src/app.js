import mondaySdk from 'monday-sdk-js';
const monday = mondaySdk();
const BOARD = '18445759690';
const FORM = 'https://forms.monday.com/forms/6abfcc7117d82a919767dc4ec5d227cb';
const COL = { person: 'text_mmafg4ra', disc: 'text_mmafpmpq', type: 'text_mmafyz2x', stage: 'text_mmafwmwh', dates: 'timerange_mmafm5ny' };
const DISCS = ['Mechanical', 'Controls', 'Assembly', 'Application'];

const S = { items: null, error: '', view: 'mine', me: '', person: '', q: '', disc: '', today: '' };
const root = document.getElementById('app');

const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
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
      return { id: i.id, project: i.name, person: v[COL.person], disc: v[COL.disc], type: v[COL.type], stage: v[COL.stage], start, end: end || start };
    }).filter((a) => a.person && a.start).sort((a, b) => a.start.localeCompare(b.start) || a.project.localeCompare(b.project));
    S.me = matchPerson(d.me.name, names());
    S.error = '';
  } catch (e) {
    console.error(e);
    S.error = e.message === 'NOACCESS'
      ? "You don't have access to the Employee Schedule board yet. Ask your manager to have you added."
      : "The schedule couldn't be loaded. It will try again in a few minutes.";
  }
  S.today = todayISO();
  render();
}

function suggest(person, a) {
  const p = new URLSearchParams({ r: 'use1', person });
  if (a) p.set('current', [a.project, a.stage, range(a)].filter(Boolean).join(', '));
  monday.execute('openLinkInTab', { url: `${FORM}?${p}` });
}

const detail = (a) => [a.stage, range(a)].filter(Boolean).join(', ');
const names = () => [...new Set(S.items.map((a) => a.person))].sort((a, b) => a.localeCompare(b));

function panel(title, note, list, empty, person, cls) {
  return h('section', { class: 'panel ' + (cls || '') },
    h('div', { class: 'top' }, h('h3', {}, title), note && h('span', { class: 'soft' }, note)),
    list.length
      ? h('ul', { class: 'rows' }, list.map((a) => h('li', {},
        h('div', { class: 'txt' }, h('div', { class: 'proj' }, a.project), h('div', { class: 'soft' }, detail(a))),
        h('button', { class: 'btn', type: 'button', 'aria-label': `Suggest an edit to ${a.project}, ${range(a)}`, onclick: () => suggest(person, a) }, 'Suggest an edit'))))
      : h('div', { class: 'soft' }, empty));
}

function picker(label) {
  return h('select', { 'aria-label': label, onchange: (e) => { S.person = e.target.value; render(); } },
    h('option', { value: '' }, label), names().map((n) => h('option', { value: n }, n)));
}

function mine() {
  const who = S.person || S.me;
  if (!who) {
    return h('div', { class: 'panel narrow' }, h('h2', {}, "You're not on the schedule right now"),
      h('p', { class: 'soft' }, "Nothing is assigned to your name from last week through the next 60 days. You can still look at someone else's schedule."), picker('Pick a person'));
  }
  const all = S.items.filter((a) => a.person === who);
  const wk = lastWeek(S.today);
  const off = all.filter((a) => !work(a) && a.end >= S.today);
  return h('div', { class: 'narrow' },
    h('div', { class: 'who' }, h('h2', {}, who), off.some(live) && h('span', { class: 'off' }, 'Off today'),
      S.person && S.person !== S.me && h('button', { class: 'link', type: 'button', onclick: () => { S.person = ''; render(); } }, S.me ? 'Back to my schedule' : 'Pick someone else'),
      h('button', { class: 'btn main push', type: 'button', onclick: () => suggest(who) }, 'Something missing?')),
    panel('Now', '', all.filter((a) => work(a) && live(a)), 'Nothing scheduled today.', who, 'now'),
    panel('Last week', `${day(wk.start)} to ${day(wk.end)}. Is this what you worked on?`, all.filter((a) => a.start <= wk.end && a.end >= wk.start), 'Nothing was scheduled last week.', who),
    panel('Coming up', '', all.filter((a) => work(a) && later(a)), 'Nothing else scheduled.', who),
    off.length > 0 && panel('Time off', '', off, '', who),
    h('p', { class: 'soft' }, 'Suggestions are reviewed before anything on the schedule changes.'));
}

const lines = (list, empty) => (list.length ? list.map((a) => h('div', { class: 'item' }, h('span', { class: 'proj' }, a.project), h('span', { class: 'soft' }, detail(a)))) : h('div', { class: 'soft' }, empty));

function everyone(list) {
  const q = S.q.trim().toLowerCase();
  const cards = [...new Set(list.map((a) => a.person))].sort((a, b) => a.localeCompare(b)).map((n) => {
    const all = list.filter((a) => a.person === n);
    if (!all.some((a) => a.end >= S.today)) return null;
    if (q && !n.toLowerCase().includes(q) && !all.some((a) => a.end >= S.today && a.project.toLowerCase().includes(q))) return null;
    const off = all.filter((a) => !work(a) && a.end >= S.today);
    return h('button', { class: 'card', type: 'button', onclick: () => { S.person = n; S.view = 'mine'; render(); scrollTo(0, 0); } },
      h('div', { class: 'hd' }, h('b', {}, n), h('span', { class: 'soft' }, (all.find((a) => a.disc) || {}).disc), off.some(live) && h('span', { class: 'off' }, 'Off today')),
      h('div', { class: 'lab' }, 'Now'), lines(all.filter((a) => work(a) && live(a)), 'Nothing scheduled today'),
      h('div', { class: 'lab' }, 'Next'), lines(all.filter((a) => work(a) && later(a)).slice(0, 2), 'Nothing else scheduled'),
      off.length > 0 && [h('div', { class: 'lab' }, 'Time off'), h('div', { class: 'soft' }, off.map(range).join(', '))]);
  }).filter(Boolean);
  return cards.length ? h('div', { class: 'grid' }, cards) : h('div', { class: 'panel msg soft' }, 'No one matches that search.');
}

function projects(list) {
  const q = S.q.trim().toLowerCase();
  const cur = list.filter((a) => work(a) && a.end >= S.today);
  const row = (a) => h('div', { class: 'item' }, h('span', { class: 'proj' }, a.person), h('span', { class: 'soft' }, detail(a)));
  const cards = [...new Set(cur.map((a) => a.project))].sort((a, b) => a.localeCompare(b)).map((n) => {
    const all = cur.filter((a) => a.project === n);
    if (q && !n.toLowerCase().includes(q) && !all.some((a) => a.person.toLowerCase().includes(q))) return null;
    const on = all.filter(live), next = all.filter(later);
    return h('section', { class: 'card' }, h('div', { class: 'hd' }, h('b', {}, n)),
      h('div', { class: 'lab' }, 'On it now'), on.length ? on.map(row) : h('div', { class: 'soft' }, 'No one today'),
      next.length > 0 && [h('div', { class: 'lab' }, 'Coming up'), next.map(row)]);
  }).filter(Boolean);
  return cards.length ? h('div', { class: 'grid' }, cards) : h('div', { class: 'panel msg soft' }, 'No projects match that search.');
}

function body() {
  if (!S.items) return h('div', { class: 'panel msg soft' }, S.error || 'Loading the schedule…');
  if (S.view === 'mine') return mine();
  const list = S.items.filter((a) => !S.disc || a.disc.startsWith(S.disc));
  return S.view === 'people' ? everyone(list) : projects(list);
}

let out;
function refreshBody() { const b = body(); out.replaceWith(b); out = b; }

function render() {
  const tab = (id, label) => h('button', { type: 'button', 'aria-current': String(S.view === id), onclick: () => { S.view = id; S.person = ''; render(); } }, label);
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
}

monday.listen('context', (r) => { document.documentElement.dataset.theme = r.data && /dark|black/.test(r.data.theme || '') ? 'dark' : 'light'; });
S.today = todayISO();
render();
load();
// Don't redraw while someone is typing in the search box.
setInterval(() => { if (!(document.activeElement && document.activeElement.type === 'search')) load(); }, 10 * 60 * 1000);
