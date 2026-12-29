// Counts one person's own posts and task edits on their projects' TT boards, using that person's own monday login.
// The hourly job counts the same way for the managers' board; keep the two in step.
const ACTIVE_PROJECTS = '44350';
const EDITS = new Set(['update_column_value', 'create_pulse', 'update_name', 'batch_change_pulses_column_value']);
const numbers = (s) => s.match(/\d{7}/g) || [];
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = (ms) => fmt.format(new Date(ms));

// api(query, variables) returns data. Returns { [assignment id]: { posts, edits } }.
export async function ownActivity(api, me, assignments, today) {
  const floor = dayOf(Date.parse(today + 'T18:00:00Z') - 90 * 864e5);
  const mine = assignments.filter((a) => a.type === 'Project' && a.start <= today && numbers(a.project).length);
  if (!mine.length) return {};
  const wanted = new Set(mine.flatMap((a) => numbers(a.project)));
  const byNumber = {};
  for (let page = 1; ; page++) {
    const { boards } = await api(`query($p:Int){boards(workspace_ids:[${ACTIVE_PROJECTS}],limit:500,page:$p,state:active){id name}}`, { p: page });
    for (const b of boards) {
      if (/^(Subitems of )?TT\s*-/.test(b.name)) for (const n of new Set(numbers(b.name))) if (wanted.has(n)) (byNumber[n] = byNumber[n] || []).push(b.id);
    }
    if (boards.length < 500) break;
  }
  const boardsFor = (a) => [...new Set(numbers(a.project).flatMap((n) => byNumber[n] || []))];
  const since = {};
  for (const a of mine) for (const id of boardsFor(a)) since[id] = [since[id] || '9999', a.start > floor ? a.start : floor].sort()[0];

  const found = {};
  const read = async (id) => {
    const posts = new Map(), edits = new Set();
    const from = since[id] + 'T00:00:00Z', to = new Date(Date.parse(today + 'T00:00:00Z') + 2 * 864e5).toISOString();
    for (let page = 1; page <= 20; page++) {
      const logs = (await api('query($b:[ID!],$u:[ID!],$p:Int,$f:ISO8601DateTime,$t:ISO8601DateTime){boards(ids:$b){activity_logs(user_ids:$u,from:$f,to:$t,limit:1000,page:$p){event user_id created_at data}}}', { b: [id], u: [me], p: page, f: from, t: to })).boards[0].activity_logs;
      for (const x of logs) {
        if (!EDITS.has(x.event) || String(x.user_id) !== String(me)) continue;
        const d = JSON.parse(x.data || '{}');
        if (d.column_id === 'subitems' || d.is_undo_action) continue;
        // One edit = one task touched in one day, however many fields were changed.
        for (const task of d.pulse_ids || [d.pulse_id]) edits.add(dayOf(Number(x.created_at) / 1e4) + '|' + task);
      }
      if (logs.length < 1000) break;
    }
    for (let page = 1; page <= 30; page++) {
      const ups = (await api('query($b:[ID!],$p:Int){boards(ids:$b){updates(limit:100,page:$p){id created_at creator_id replies{id created_at creator_id}}}}', { b: [id], p: page })).boards[0].updates;
      for (const u of ups) for (const x of [u, ...(u.replies || [])]) if (String(x.creator_id) === String(me)) posts.set(x.id, dayOf(Date.parse(x.created_at)));
      if (ups.length < 100 || dayOf(Date.parse(ups[ups.length - 1].created_at)) < since[id]) break;
    }
    found[id] = { posts: [...posts.values()], edits: [...edits].map((e) => e.split('|')[0]) };
  };
  const queue = Object.keys(since);
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await read(queue.pop()); }));

  const out = {};
  for (const a of mine) {
    const ids = boardsFor(a);
    if (!ids.length) continue;
    const start = a.start > floor ? a.start : floor;
    const count = (kind) => ids.reduce((sum, id) => sum + found[id][kind].filter((d) => d >= start && d <= a.end && d <= today).length, 0);
    out[a.id] = { posts: count('posts'), edits: count('edits') };
  }
  return out;
}
