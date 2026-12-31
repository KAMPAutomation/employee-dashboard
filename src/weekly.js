// Weekly updates. Each engineer has a private "<name> Project Update" board: one row per project,
// and the weekly update is a comment on a row. monday only returns the boards the viewer can open.
const HR = '45187', FOLDER = '15649944';
const MILES = ['Kickoff', 'CDR', 'BOM', 'FAT', 'SAT'];
export const QUESTIONS = [
  'Can you make the next milestone in the project? If no, why?',
  'Did you work on anything outside of this? Why?',
  'Will you be ready to start your Up Next project on the kickoff date? If no, why?',
];
const READ = `{id name subscribers{id name} items_page(limit:100){items{id name group{title} column_values{text column{title} ... on MirrorValue{display_value}}}}
 updates(limit:40){id item_id text_body created_at creator{id name} replies{id text_body created_at creator{id name}}}}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
const number = (s) => (s.match(/\d{7}/) || [''])[0];

export function updateHtml(date, answers) {
  return `<p>Update for ${date}</p>` + QUESTIONS.map((q, i) => `<p>${q}</p><ul><li>${esc(answers[i].trim())}</li></ul>`).join('');
}

export function createWeekly({ h, api, day, today, me, matchPerson, schedule, weeks, redraw }) {
  let host = null, shown = null;
  const W = { boards: null, data: {}, at: '', done: false, old: false, more: false, busy: false, say: '', sent: '', draft: { item: '', a: ['', '', ''], msg: '' }, reply: {} };
  const local = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const ago = (iso) => Math.round((Date.parse(today() + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 864e5);
  const agoWords = (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

  function parse(b, person) {
    const val = (i, t) => { const c = i.column_values.find((x) => x.column && x.column.title === t); return c ? c.display_value || c.text || '' : ''; };
    const items = b.items_page.items.map((i) => ({ id: i.id, name: i.name, group: i.group.title, done: /complete/i.test(i.group.title), pm: val(i, 'Project Manager'), phase: val(i, 'Phase'),
      miles: MILES.map((t) => ({ t, d: val(i, t).slice(0, 10) })).filter((m) => /^\d{4}-\d\d-\d\d$/.test(m.d)) }));
    const who = (c) => (c && c.name) || 'Someone';
    const updates = b.updates.map((u) => ({ id: u.id, item: u.item_id, text: u.text_body || '', date: local(u.created_at), by: who(u.creator),
      replies: (u.replies || []).map((r) => ({ text: r.text_body || '', date: local(r.created_at), by: who(r.creator) })) }));
    const theirs = updates.find((u) => matchPerson(u.by, [person]) && /^\s*update for/i.test(u.text)) || updates.find((u) => matchPerson(u.by, [person]));
    const user = b.subscribers.find((s) => matchPerson(s.name, [person]));
    return { id: b.id, person, items, updates, last: theirs ? theirs.date : '', userId: user ? user.id : '' };
  }

  async function fetchBoard(x) {
    W.data[x.id] = parse((await api(`query{boards(ids:[${x.id}])${READ}}`)).boards[0], x.person);
  }

  async function load() {
    try {
      const { boards } = await api(`query{boards(workspace_ids:[${HR}],limit:500,state:active){id name type board_folder_id}}`);
      const list = (boards || []).filter((b) => b.type === 'board' && String(b.board_folder_id) === FOLDER && / Project Update$/.test(b.name))
        .map((b) => ({ id: b.id, person: b.name.replace(/ Project Update$/, '') })).sort((a, b) => a.person.localeCompare(b.person));
      W.boards = list;
      await Promise.all(list.map((x) => fetchBoard(x).catch((e) => console.error(e))));
    } catch (e) {
      console.error(e);
      W.boards = W.boards || [];
    }
    if (!typing()) repaint();
  }

  // Redraw only this section when it is on screen, so the schedule above keeps its place.
  function repaint() { if (host && host.isConnected) fill(); else redraw(); }

  const typing = () => !!(W.draft.msg || W.draft.a.some(Boolean) || Object.values(W.reply).some(Boolean));

  async function send(b, run, after) {
    W.busy = true; W.say = 'Sending…'; repaint();
    try { await run(); after(); W.say = ''; W.sent = 'Sent.'; await fetchBoard({ id: b.id, person: b.person }); }
    catch (e) { console.error(e); W.say = "That didn't send. Try again in a minute."; }
    W.busy = false; repaint();
  }

  // The next date still ahead, or the last one if they have all passed.
  const nextMile = (p) => p.miles.find((m) => m.d >= today());
  const onSchedule = (b, p) => { const n = number(p.name); return n ? schedule(b.person).filter((a) => a.project.includes(n) && a.end >= today()).slice(0, 2) : []; };
  const span = (a) => (a.start === a.end ? day(a.start) : `${day(a.start)} to ${day(a.end)}`);

  function project(b, p) {
    const next = nextMile(p), on = onSchedule(b, p);
    return h('li', { class: 'wk-proj' },
      h('div', { class: 'proj' }, p.name),
      h('div', { class: 'soft' }, [p.phase && `Phase: ${p.phase}`, p.pm && `PM: ${p.pm}`].filter(Boolean).join('  ·  ')),
      p.miles.length ? h('ol', { class: 'miles', 'aria-label': 'Milestones' }, p.miles.map((m) => h('li', { class: m === next ? 'up' : m.d < today() ? 'gone' : '' },
        h('span', {}, m.t), h('b', {}, day(m.d)), m === next && h('em', {}, 'Next')))) : null,
      on.length ? h('div', { class: 'soft' }, 'On the schedule: ', on.map((a) => [a.stage, span(a)].filter(Boolean).join(', ')).join('; ')) : null);
  }

  function field(label, value, set, rows) {
    return h('label', { class: 'wk-q' }, h('span', {}, label), h('textarea', { rows: String(rows || 2), maxlength: '2000', value, disabled: W.busy, oninput: (e) => { set(e.target.value); W.sent = ''; const btn = document.querySelector('.wk-send'); if (btn) btn.disabled = !ready(); } }));
  }
  let ready = () => false;

  function composer(b, isMe) {
    const open = b.items.filter((p) => !p.done);
    if (!open.length) return null;
    const wk = weeks();
    const sched = (p) => { const n = number(p.name); return n ? schedule(b.person).filter((a) => a.project.includes(n) && a.start <= wk.end && a.end >= wk.start) : []; };
    const on = open.filter((p) => sched(p).length), rest = open.filter((p) => !on.includes(p));
    const live = on.find((p) => sched(p).some((a) => a.start <= today() && a.end >= today())) || on[0] || open.find((p) => !/up next/i.test(p.group)) || open[0];
    if (!open.some((p) => p.id === W.draft.item)) W.draft.item = live.id;
    const opt = (p) => h('option', { value: p.id, selected: p.id === W.draft.item }, p.name + (sched(p).length ? `  (${sched(p).map((a) => [a.stage, span(a)].filter(Boolean).join(', ')).join('; ')})` : ''));
    const pick = h('label', { class: 'wk-q' }, h('span', {}, 'Project'), h('select', { disabled: W.busy, onchange: (e) => { W.draft.item = e.target.value; } },
      on.length ? [h('optgroup', { label: 'On the schedule last week and this week' }, on.map(opt)), rest.length ? h('optgroup', { label: 'Other projects' }, rest.map(opt)) : null] : open.map(opt)));
    const first = b.person.split(' ')[0];
    ready = () => !W.busy && (isMe ? W.draft.a.every((x) => x.trim()) : !!W.draft.msg.trim());
    const go = () => send(b, () => {
      const d = today().slice(5).split('-').map(Number).join('/');
      return isMe
        ? api('mutation($i:ID!,$b:String!){create_update(item_id:$i,body:$b){id}}', { i: W.draft.item, b: updateHtml(d, W.draft.a) })
        : api(`mutation($i:ID!,$b:String!){create_update(item_id:$i,body:$b${b.userId ? `,mentions_list:[{id:${b.userId},type:User}]` : ''}){id}}`, { i: W.draft.item, b: `<p>${esc(W.draft.msg.trim())}</p>` });
    }, () => { W.draft = { item: W.draft.item, a: ['', '', ''], msg: '' }; });
    return h('section', { class: 'panel wk-form' },
      h('div', { class: 'top' }, h('h3', {}, isMe ? "This week's update" : `Message to ${first}`), h('span', { class: 'soft' }, isMe ? 'Pick the project you worked on. It is saved to your project update board.' : `${first} is notified. It is saved on the project you pick.`)),
      pick,
      isMe ? QUESTIONS.map((q, i) => field(q, W.draft.a[i], (v) => { W.draft.a[i] = v; })) : field('Direction or reply', W.draft.msg, (v) => { W.draft.msg = v; }, 3),
      h('div', { class: 'sw-foot' }, h('div', { class: 'soft sw-say', role: 'status' }, W.say || W.sent), h('button', { type: 'button', class: 'btn main wk-send', disabled: !ready(), onclick: go }, isMe ? 'Send update' : 'Send')));
  }

  function feed(b) {
    const name = Object.fromEntries(b.items.map((p) => [p.id, p.name]));
    const list = W.more ? b.updates : b.updates.slice(0, 6);
    const entry = (u) => h('li', { class: 'wk-post' },
      h('div', { class: 'wk-by' }, h('b', {}, u.by), h('span', { class: 'soft' }, `${day(u.date)}  ·  ${name[u.item] || 'Project'}`)),
      h('div', { class: 'wk-text' }, u.text.trim()),
      u.replies.map((r) => h('div', { class: 'wk-reply' }, h('div', { class: 'wk-by' }, h('b', {}, r.by), h('span', { class: 'soft' }, day(r.date))), h('div', { class: 'wk-text' }, r.text.trim()))),
      h('div', { class: 'wk-answer' }, h('input', { type: 'text', maxlength: '1000', placeholder: 'Reply', 'aria-label': `Reply to ${u.by}`, value: W.reply[u.id] || '', disabled: W.busy, oninput: (e) => { W.reply[u.id] = e.target.value; } }),
        h('button', { type: 'button', class: 'btn', disabled: W.busy, onclick: () => { const t = (W.reply[u.id] || '').trim(); if (t) send(b, () => api('mutation($p:ID!,$b:String!){create_update(parent_id:$p,body:$b){id}}', { p: u.id, b: `<p>${esc(t)}</p>` }), () => { delete W.reply[u.id]; }); } }, 'Reply')));
    return h('section', { class: 'panel' }, h('div', { class: 'top' }, h('h3', {}, 'Updates and direction'), h('span', { class: 'soft' }, 'Newest first')),
      b.updates.length ? h('ul', { class: 'wk-feed' }, list.map(entry)) : h('div', { class: 'soft' }, 'Nothing has been posted yet.'),
      b.updates.length > 6 && h('button', { type: 'button', class: 'link', onclick: () => { W.more = !W.more; repaint(); } }, W.more ? 'Show fewer' : `Show ${b.updates.length - 6} older`));
  }

  function fill() {
    const [b, side] = shown;
    if (W.at !== b.id) { W.at = b.id; W.draft = { item: '', a: ['', '', ''], msg: '' }; W.reply = {}; W.more = false; W.done = false; W.say = ''; W.sent = ''; }
    const isMe = !!matchPerson(me().name, [b.person]);
    const groups = [];
    for (const p of b.items) { let g = groups.find((x) => x.title === p.group); if (!g) groups.push(g = { title: p.group, done: p.done, items: [] }); g.items.push(p); }
    const done = groups.filter((g) => g.done).flatMap((g) => g.items);
    const late = b.last ? ago(b.last) : null;
    host.replaceChildren(
      h('div', { class: 'who' }, h('h2', {}, 'Weekly update'),
        late == null ? h('span', { class: 'soft' }, 'No update yet') : h('span', { class: late > 7 ? 'off' : 'soft' }, `Last update ${day(b.last)}, ${agoWords(late)}`)),
      h('div', { class: 'wk-cols' },
        h('div', {}, composer(b, isMe), feed(b)),
        h('div', {}, side, groups.filter((g) => !g.done).map((g) => h('section', { class: 'panel' }, h('div', { class: 'top' }, h('h3', {}, g.title)), h('ul', { class: 'wk-list' }, g.items.map((p) => project(b, p))))),
          done.length ? h('section', { class: 'panel' }, h('button', { type: 'button', class: 'link', 'aria-expanded': String(W.done), onclick: () => { W.done = !W.done; repaint(); } }, W.done ? 'Hide completed projects' : `Show ${done.length} completed ${done.length === 1 ? 'project' : 'projects'}`),
            W.done && h('ul', { class: 'wk-list' }, done.map((p) => project(b, p)))) : null)));
  }

  const boardOf = (person) => { const x = (W.boards || []).find((v) => matchPerson(person, [v.person])); return x && W.data[x.id]; };

  // The weekly update for one person, or nothing when the viewer can't open that person's board.
  function section(person, side) {
    const b = boardOf(person);
    host = null;
    if (!b) return null;
    host = h('div', { class: 'weekly' });
    shown = [b, side];
    fill();
    return host;
  }

  // For the Everyone list: when this person last posted an update.
  function status(person) {
    const b = boardOf(person);
    if (!b) return null;
    const late = b.last ? ago(b.last) : null;
    return h('span', { class: late == null || late > 7 ? 'late' : '' }, late == null ? 'No update yet' : late > 7 ? `No update since ${day(b.last)}` : `Update ${day(b.last)}`);
  }

  return { load, section, status, typing };
}
