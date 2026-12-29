// The small window that opens from a bar: slide the bar, or either end of it, to the right dates and send it.
// Dates are plain YYYY-MM-DD strings throughout.
export function slideWindow({ h, a, today, title, info, kind, tools: { gap, addDays, day }, send, form, close }) {
  const size = gap(a.start, a.end);
  const days = Math.max(28, Math.ceil((size + 15) / 7) * 7);
  const monday = (iso) => addDays(iso, -((new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7));
  let s = a.start, e = a.end, from = addDays(monday(a.start), -7), grab = null, pan = 0, busy = false;

  const words = (x, y) => (x === y ? day(x) : `${day(x)} to ${day(y)}`);
  const moved = () => s !== a.start || e !== a.end;
  const width = () => strip.clientWidth / days;

  const weeks = h('div', { class: 'sw-weeks', 'aria-hidden': 'true' });
  const was = h('div', { class: 'sw-was', 'aria-hidden': 'true' });
  const line = h('div', { class: 'sw-today', 'aria-hidden': 'true' });
  const left = h('button', { type: 'button', class: 'sw-end l' });
  const right = h('button', { type: 'button', class: 'sw-end r' });
  const body = h('button', { type: 'button', class: `sw-body ${kind}` });
  const bar = h('div', { class: 'sw-bar' }, body, left, right);
  const strip = h('div', { class: 'sw-strip' }, was, line, bar);
  const read = h('div', { class: 'sw-read', 'aria-live': 'polite' });
  const reset = h('button', { type: 'button', class: 'link', onclick: () => { s = a.start; e = a.end; from = addDays(monday(a.start), -7); draw(); } }, 'Put it back');
  const note = h('input', { type: 'text', maxlength: '500', placeholder: 'Add a note (optional)', 'aria-label': 'Add a note (optional)', oninput: () => draw() });
  const go = h('button', { type: 'button', class: 'btn main', onclick: submit }, 'Suggest this');
  const say = h('div', { class: 'soft sw-say', role: 'status' });
  const page = (n) => { from = addDays(from, n); draw(); };

  function draw() {
    const w = width();
    strip.style.setProperty('--day', w + 'px');
    strip.style.setProperty('--week', w * 7 + 'px');
    // The view can start mid-week after a slide past the edge, so keep the weekend shading on the weekends.
    const off = gap(from, monday(from));
    strip.style.backgroundPositionX = off * w + 'px';
    weeks.replaceChildren(...Array.from({ length: days / 7 + 1 }, (_, i) => off + i * 7).filter((d) => d >= 0 && d <= days - 4)
      .map((d) => h('span', { style: `left:${d * w}px` }, day(addDays(from, d)))));
    const put = (el, x, y) => { el.style.left = gap(from, x) * w + 'px'; el.style.width = (gap(x, y) + 1) * w + 'px'; };
    put(was, a.start, a.end);
    put(bar, s, e);
    was.hidden = !moved();
    line.style.left = (gap(from, today) + 0.5) * w + 'px';
    const n = gap(s, e) + 1;
    read.replaceChildren(...(moved()
      ? [h('s', { class: 'soft' }, words(a.start, a.end)), ' ', h('b', {}, words(s, e)), h('span', { class: 'soft' }, ` ${n} ${n === 1 ? 'day' : 'days'}`)]
      : [h('b', {}, words(s, e)), h('div', { class: 'soft' }, 'Slide the bar to the right dates. Pull an end to make it longer or shorter.')]));
    reset.hidden = !moved();
    body.setAttribute('aria-label', `${words(s, e)}. Use the arrow keys to move it.`);
    left.setAttribute('aria-label', `Starts ${day(s)}. Use the arrow keys to change it.`);
    right.setAttribute('aria-label', `Ends ${day(e)}. Use the arrow keys to change it.`);
    go.disabled = busy || (!moved() && !note.value.trim());
  }

  function shift(mode, base, n) {
    if (mode === 'l') { s = addDays(base.s, n); if (s > base.e) s = base.e; e = base.e; }
    else if (mode === 'r') { e = addDays(base.e, n); if (e < base.s) e = base.s; s = base.s; }
    else { s = addDays(base.s, n); e = addDays(base.e, n); }
  }

  // Days from the left edge of the first view, so sliding keeps working while the view moves underneath.
  const at = (x) => gap(a.start, from) + (x - strip.getBoundingClientRect().left) / width();
  const follow = () => { shift(grab.mode, grab, Math.round(at(grab.x) - grab.at)); draw(); };
  strip.addEventListener('pointerdown', (ev) => {
    if (busy || ev.button) return;
    const mode = ev.target === left ? 'l' : ev.target === right ? 'r' : 'move';
    grab = { mode, s, e, x: ev.clientX, at: at(ev.clientX) };
    try { strip.setPointerCapture(ev.pointerId); } catch { /* the slide still works without it */ }
    strip.classList.add('held');
    clearInterval(pan);
    pan = setInterval(() => {
      if (!strip.isConnected) return drop();
      const box = strip.getBoundingClientRect();
      const n = grab.x > box.right - 14 ? 1 : grab.x < box.left + 14 ? -1 : 0;
      const stuck = s === e && ((grab.mode === 'l' && n > 0) || (grab.mode === 'r' && n < 0));
      if (n && !stuck && Math.abs(at(grab.x) - grab.at) > 1) { from = addDays(from, n); follow(); }
    }, 110);
  });
  strip.addEventListener('pointermove', (ev) => { if (grab) { grab.x = ev.clientX; follow(); } });
  const drop = () => { grab = null; clearInterval(pan); strip.classList.remove('held'); };
  strip.addEventListener('pointerup', drop);
  strip.addEventListener('pointercancel', drop);
  strip.addEventListener('keydown', (ev) => {
    const n = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (!n || busy) return;
    ev.preventDefault();
    shift(ev.target === left ? 'l' : ev.target === right ? 'r' : 'move', { s, e }, n);
    if (s < from) from = addDays(from, -7);
    if (gap(from, e) >= days) from = addDays(from, 7);
    draw();
  });

  async function submit() {
    busy = true; draw(); note.disabled = true; say.textContent = 'Sending…';
    try {
      await send({ start: s, end: e, moved: moved(), note: note.value.trim() });
      box.replaceChildren(h('div', { class: 'proj' }, 'Thanks, your suggestion was sent'),
        h('div', { class: 'soft' }, 'The schedule stays the same until someone reviews it.'),
        h('div', { class: 'sw-foot' }, h('button', { type: 'button', class: 'btn', onclick: close }, 'Close')));
      box.querySelector('button').focus();
    } catch (x) {
      console.error(x);
      busy = false; note.disabled = false; draw();
      say.replaceChildren("That didn't send. Try again, or ", h('button', { type: 'button', class: 'link', onclick: form }, 'use the form'), '.');
    }
  }

  const box = h('div', { id: 'detail', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Suggest different dates for ${title}` },
    h('div', { class: 'sw-top' }, h('div', { class: 'txt' }, h('div', { class: 'proj' }, title), info), h('button', { type: 'button', class: 'sw-x', 'aria-label': 'Close', onclick: close }, '×')),
    h('div', { class: 'sw-move' }, h('button', { type: 'button', class: 'sw-page', 'aria-label': 'Earlier', onclick: () => page(-7) }, '‹'),
      h('div', { class: 'sw-chart' }, weeks, strip), h('button', { type: 'button', class: 'sw-page', 'aria-label': 'Later', onclick: () => page(7) }, '›')),
    h('div', { class: 'sw-line' }, read, reset), note,
    h('div', { class: 'sw-foot' }, say, go));
  return { box, draw };
}

// What gets posted on the schedule row. The hourly job reads these labels, so keep the two in step.
export function suggestionText(esc, says, { start, end, moved, note }) {
  return ['<b>Schedule suggestion</b>', `Schedule says: ${esc(says)}`, moved && `Should be: ${start} to ${end}`, note && `Note: ${esc(note)}`].filter(Boolean).join('<br>');
}
