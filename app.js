'use strict'
// ---------------------------------------------------------------- the basics
const MOODS = ['No.', 'Over it', 'Fine', 'Cute', 'Serving', 'Iconic'] // lowest to highest
const WORKOUTS = { gym: 'Gym', dance: 'Dance', other: 'Other', rest: 'Rest' }
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const EMPTY = { water: null, workout: null, workout_note: '', mood: null, mood_note: '', period: false, ovulation: false, spicy: false }
const DEFAULTS = {
  water_goal: 8, workout_goal: 4, theme: 'auto', timezone: 'Europe/Stockholm',
  reminders: { water: { on: true, time: '14:00' }, workout: { on: true, time: '17:30', days: [0, 1, 3, 5] }, evening: { on: true, time: '21:00' } },
}
const DEMO = new URLSearchParams(location.search).has('demo')

// Dates are plain 'YYYY-MM-DD' text, so time zones can't shift a day.
const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const utc = (s) => new Date(s + 'T00:00:00Z')
const add = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const gap = (a, b) => Math.round((utc(b) - utc(a)) / 864e5)
const weekday = (s) => (utc(s).getUTCDay() + 6) % 7
const num = (s) => +s.slice(8)
const longDate = (s) => `${WEEKDAYS[weekday(s)]} ${num(s)} ${MONTHS[+s.slice(5, 7) - 1]}`
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// ---------------------------------------------------------------- shapes
const blob = (n, a) => {
  const p = []
  for (let i = 0; i < 144; i++) {
    const t = (i / 144) * Math.PI * 2, r = (49 / (1 + a)) * (1 + a * Math.cos(n * t))
    p.push((50 + r * Math.sin(t)).toFixed(1) + ' ' + (50 - r * Math.cos(t)).toFixed(1))
  }
  return 'M' + p.join('L') + 'Z'
}
const DOT = blob(0, 0)
const SHAPES = [DOT, blob(3, 0.1), blob(4, 0.13), blob(5, 0.15), blob(8, 0.12), blob(14, 0.12)]
const WSHAPES = {
  gym: 'M22 4H78Q96 4 96 22V78Q96 96 78 96H22Q4 96 4 78V22Q4 4 22 4Z', dance: blob(5, 0.2), other: blob(3, 0.12),
  rest: 'M50 24A26 26 0 1 0 50 76A26 26 0 1 0 50 24Z',
}
const CHILI = 'M15 6C19.6 6.6 21.8 11 19.8 15.6C17 21.6 9 23.6 1.5 20.6C7.8 19.8 10.8 17 11.4 12.2C11.8 8.8 12.6 6.2 15 6ZM14.6 7.6C14.8 4.4 16 2 18.6 0.8L20.6 3C18.8 3.8 18 5.2 18.2 8.2C17 7.2 15.8 7 14.6 7.6Z'
const shape = (d, color, cls = '') => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><path d="${d}" fill="${color}"/></svg>`
const mood = (m, cls) => m == null ? shape(DOT, 'var(--empty)', cls) : shape(SHAPES[m], `var(--m${m})`, cls)
const chili = '<svg class="chili" viewBox="0 0 24 24" aria-hidden="true"><path d="' + CHILI + '"/></svg>'
const DROP = '<svg viewBox="0 0 30 39" aria-hidden="true"><path d="M15 2C15 2 3 16 3 25a12 12 0 0 0 24 0C27 16 15 2 15 2Z"/></svg>'
const arrow = (dir) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${dir < 0 ? 'M12.5 4L6.5 10L12.5 16' : 'M7.5 4L13.5 10L7.5 16'}"/></svg>`

// ---------------------------------------------------------------- state
let days = new Map(), settings = structuredClone(DEFAULTS), user = null, sb = null
let view = 'today', shownToday = today(), loadedAt = 0
let cursor = add(shownToday, -1), stripEnd = cursor
let year = +shownToday.slice(0, 4), tab = 'mood'
let month = shownToday.slice(0, 7), picked = shownToday
let phone = 'unknown'
const dirty = new Set()
let settingsDirty = false, saving = false, timer = 0
const get = (d) => days.get(d) || EMPTY
const logged = (e) => e.mood != null || e.water != null || e.workout != null || e.period || e.ovulation || e.spicy || !!e.mood_note || !!e.workout_note
const app = document.getElementById('app'), toastEl = document.getElementById('toast')

let toastTimer = 0
function toast(text, stay) {
  clearTimeout(toastTimer)
  toastEl.textContent = text || ''
  toastEl.hidden = !text
  if (text && !stay) toastTimer = setTimeout(() => { toastEl.hidden = true }, 3500)
}

// ---------------------------------------------------------------- saving
function change(d, patch) {
  days.set(d, { ...get(d), ...patch })
  dirty.add(d)
  queue()
}
function changeSettings(patch) {
  settings = { ...settings, ...patch }
  settingsDirty = true
  queue()
}
function queue(ms = 500) { clearTimeout(timer); timer = setTimeout(save, ms) }
async function save() {
  if (saving || (!dirty.size && !settingsDirty)) return
  if (DEMO) { dirty.clear(); settingsDirty = false; return }
  if (!user) return
  saving = true
  clearTimeout(timer)
  const batch = [...dirty], withSettings = settingsDirty
  dirty.clear()
  settingsDirty = false
  let failed = null
  try {
    if (batch.length) {
      const rows = batch.map((d) => ({ user_id: user.id, day: d, ...get(d), updated_at: new Date().toISOString() }))
      const { error } = await sb.from('days').upsert(rows, { onConflict: 'user_id,day' })
      if (error) failed = error
    }
    if (withSettings && !failed) {
      const { error } = await sb.from('settings').upsert({ user_id: user.id, ...settings })
      if (error) failed = error
    }
  } catch (e) { failed = e }
  saving = false
  if (failed) {
    console.error(failed)
    batch.forEach((d) => dirty.add(d))
    settingsDirty = settingsDirty || withSettings
    toast('Not saved yet. Trying again. Keep the app open.', true)
    queue(5000)
  } else {
    if (toastEl.textContent.startsWith('Not saved')) toast('Saved')
    if (dirty.size || settingsDirty) queue(100)
  }
}
async function load() {
  if (DEMO) return
  const all = new Map(), size = 1000
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from('days').select('day,water,workout,workout_note,mood,mood_note,period,ovulation,spicy').order('day').range(from, from + size - 1)
    if (error) throw error
    for (const { day, ...rest } of data) all.set(day, rest)
    if (data.length < size) break
  }
  const { data, error } = await sb.from('settings').select('water_goal,workout_goal,theme,timezone,reminders').maybeSingle()
  if (error) throw error
  if (dirty.size || settingsDirty || saving) return // never overwrite something you just changed
  days = all
  settings = data ? { ...DEFAULTS, ...data } : structuredClone(DEFAULTS)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!data || (zone && zone !== settings.timezone)) changeSettings({ timezone: zone || DEFAULTS.timezone })
  loadedAt = Date.now()
}

// ---------------------------------------------------------------- pieces shared by screens
const btn = (action, label, extra = '') => `<button type="button" data-a="${action}" ${extra}>${label}</button>`
const pill = (action, label, on) => btn(action, label, `class="pill" aria-pressed="${!!on}"`)
const chip = (action, icon, label, on) => btn(action, `<span>${icon}${label}</span>`, `class="chip" aria-pressed="${!!on}"`)
const arrows = (action, back, on, a, b) => `<div class="arrows">${btn(action + ':-1', arrow(-1), `aria-label="${a}" ${back ? '' : 'disabled'}`)}${btn(action + ':1', arrow(1), `aria-label="${b}" ${on ? '' : 'disabled'}`)}</div>`
const note = (d, field, label) => `<textarea class="note" rows="1" maxlength="2000" data-note="${d}|${field}" aria-label="${label}" placeholder="${label}">${esc(get(d)[field])}</textarea>`

const moodPart = (d) => {
  const e = get(d)
  return `<section>
  <div class="row"><h2>Mood</h2><div class="chips">${chip('flag:period', '<i class="bar"></i>', 'Period', e.period)}${chip('flag:ovulation', '<i class="ring"></i>', 'Ovulation', e.ovulation)}</div></div>
  <div class="moods">${MOODS.map((n, i) => btn('mood:' + i, `<span>${mood(i)}</span>${n}`, `aria-pressed="${e.mood === i}"`)).join('')}</div>
  <div class="notes">${note(d, 'mood_note', 'Comment on mood')}${chip('flag:spicy', chili, 'Spicy', e.spicy)}</div></section>`
}
const waterPart = (d) => {
  const w = get(d).water, goal = settings.water_goal, n = Math.max(goal, w || 0)
  return `<section style="gap:6px"><div class="row base"><h2>Water</h2><span class="muted small">${w == null ? 'Not filled in' : `${w} of ${goal} glasses`}</span></div>
  <div class="drops">${Array.from({ length: n }, (_, i) => btn('water:' + (i + 1), DROP, `aria-label="Glass ${i + 1}" aria-pressed="${i < (w || 0)}"`)).join('')}</div></section>`
}
const workoutPills = (d) => `<div class="pills">${Object.entries(WORKOUTS).map(([k, n]) => pill('workout:' + k, n, get(d).workout === k)).join('')}</div>`
const isWorkout = (e) => !!e.workout && e.workout !== 'rest'
const editing = () => (view === 'days' ? cursor : view === 'month' ? picked : shownToday)

// ---------------------------------------------------------------- screens
const screens = {
  today() {
    const d = shownToday, monday = add(d, -weekday(d)), week = Array.from({ length: 7 }, (_, i) => add(monday, i))
    return `<div class="screen-clip">${mood(get(d).mood, 'hero')}</div>
    <div class="top"><h1>${WEEKDAYS[weekday(d)]}</h1><span class="muted">${num(d)} ${MONTHS[+d.slice(5, 7) - 1]}</span></div>
    ${moodPart(d)}${waterPart(d)}
    <section><div class="row base"><h2>Workout</h2><span class="muted small">${week.filter((x) => isWorkout(get(x))).length} of ${settings.workout_goal} this week</span></div>
    <div class="week">${week.map((x) => `<span class="${isWorkout(get(x)) ? 'done' : x === d ? 'now' : ''}" aria-label="${WEEKDAYS[weekday(x)]}${isWorkout(get(x)) ? ', done' : ''}">${WEEKDAYS[weekday(x)][0]}</span>`).join('')}</div>
    ${workoutPills(d)}${note(d, 'workout_note', 'Comment on workout')}</section>`
  },
  days() {
    const strip = Array.from({ length: 7 }, (_, i) => add(stripEnd, i - 6))
    const next = nextGap()
    return `<div class="row"><h1>Earlier days</h1>${arrows('strip', true, stripEnd < add(shownToday, -1), 'Earlier week', 'Later week')}</div>
    <div class="strip">${strip.map((x) => { const m = get(x).mood; return btn('day:' + x, `${WEEKDAYS[weekday(x)].slice(0, 3)}${m == null ? `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="hollow" d="${DOT}"/></svg>` : mood(m)}<b>${num(x)}</b>`, `aria-label="${longDate(x)}" aria-pressed="${x === cursor}"`) }).join('')}</div>
    <p class="sub">${longDate(cursor)}</p>
    ${moodPart(cursor)}${waterPart(cursor)}
    <section><h2>Workout</h2>${workoutPills(cursor)}${note(cursor, 'workout_note', 'Comment on workout')}</section>
    ${btn('gap', next ? 'Next gap: ' + WEEKDAYS[weekday(next)] : 'No other gaps this week', `class="big" ${next ? '' : 'disabled'}`)}`
  },
  year() {
    const g = settings.water_goal, half = Math.ceil(g / 2)
    const L = {
      mood: MOODS.map((n, i) => [n, SHAPES[i], `var(--m${i})`]),
      water: [[`0–${half - 1} glasses`, DOT, 'var(--w0)'], [g - 1 > half ? `${half}–${g - 1}` : `${half}`, DOT, 'var(--w1)'], [`${g} or more`, DOT, 'var(--w2)']],
      workout: Object.entries(WORKOUTS).map(([k, n]) => [n, WSHAPES[k], `var(--${k})`]),
    }[tab]
    const level = (e) => tab === 'mood' ? e.mood : tab === 'workout' ? (e.workout ? Object.keys(WORKOUTS).indexOf(e.workout) : null)
      : e.water == null ? null : e.water >= g ? 2 : e.water >= half ? 1 : 0
    const counts = L.map(() => 0)
    let spicy = 0
    const months = MONTHS.map((name, m) => {
      const first = `${year}-${pad(m + 1)}-01`, off = weekday(first)
      let out = ''
      for (let i = 0; i < daysIn(year, m); i++) {
        const e = get(add(first, i)), k = level(e), x = ((off + i) % 7) * 14.8, y = Math.floor((off + i) / 7) * 14.8
        if (k == null) out += `<circle cx="${x + 6.6}" cy="${y + 6.6}" r="1.9" fill="var(--line)"/>`
        else {
          counts[k]++
          out += `<path d="${L[k][1]}" fill="${L[k][2]}" transform="translate(${x} ${y}) scale(.132)"/>`
        }
        if (tab === 'mood' && e.spicy) { spicy++; out += `<circle cx="${x + 6.6}" cy="${y + 6.6}" r="2.4" fill="var(--${k == null ? 'ink' : 'bg'})"/>` }
      }
      return btn(`month:${year}-${pad(m + 1)}`, `${name.slice(0, 3)}<svg viewBox="0 0 102 88" aria-hidden="true">${out}</svg>`, `aria-label="${name}"`)
    }).join('')
    const any = counts.some(Boolean)
    let line = 'Nothing logged yet this year.'
    if (any && tab === 'mood') line = `Mostly ${MOODS[counts.indexOf(Math.max(...counts))]} · ${spicy} spicy ${spicy === 1 ? 'day' : 'days (dot in the shape)'}`
    if (any && tab === 'water') line = `You reached ${g} glasses on ${counts[2]} ${counts[2] === 1 ? 'day' : 'days'}`
    if (any && tab === 'workout') { const [hit, all] = weeksReached(); line = all ? `You reached ${settings.workout_goal} workouts in ${hit} of ${all} ${all === 1 ? 'week' : 'weeks'}` : 'Your first full week will show up here.' }
    const firstYear = Math.min(+shownToday.slice(0, 4), +([...days.keys()].sort()[0] || shownToday).slice(0, 4))
    return `<div class="row"><h1>${year}</h1>${arrows('year', year > firstYear, year < +shownToday.slice(0, 4), 'Previous year', 'Next year')}</div>
    <div class="pills">${pill('tab:mood', 'Mood', tab === 'mood')}${pill('tab:water', 'Water', tab === 'water')}${pill('tab:workout', 'Workout', tab === 'workout')}</div>
    <p class="small">${line}</p><div class="months">${months}</div>
    <div class="legend">${L.map(([n, d, c], i) => `<span>${shape(d, c)}${n}<b>${counts[i]}</b></span>`).join('')}</div>`
  },
  month() {
    const [y, m] = month.split('-').map(Number), first = month + '-01', n = daysIn(y, m - 1), e = get(picked)
    const list = Array.from({ length: n }, (_, i) => add(first, i)), hot = list.filter((x) => get(x).spicy).length
    const cells = list.map((x) => {
      const v = get(x), future = x > shownToday
      const say = [longDate(x), v.mood != null && MOODS[v.mood], v.period && 'period', v.ovulation && 'ovulation', v.spicy && 'spicy'].filter(Boolean).join(', ')
      return btn('pick:' + x, `${v.mood != null ? mood(v.mood, 'shape') : logged(v) ? mood(null, 'shape') : ''}<span class="num" style="${v.mood != null ? `color:var(--i${v.mood})` : ''}">${i(x)}</span>${v.period ? '<i class="mark"></i>' : ''}${v.ovulation ? '<i class="oval"></i>' : ''}${v.spicy ? `<svg class="hot" viewBox="-3 -3 30 30" aria-hidden="true"><path class="halo" d="${CHILI}"/><path d="${CHILI}"/></svg>` : ''}`,
        `aria-label="${esc(say)}" aria-pressed="${x === picked}" ${future ? 'disabled' : ''} ${x === first ? `style="grid-column-start:${weekday(first) + 1}"` : ''}`)
    }).join('')
    function i(x) { return num(x) }
    const tags = [e.mood == null ? 'No mood logged' : MOODS[e.mood], e.period && 'Period', e.ovulation && 'Ovulation'].filter(Boolean).join(' · ')
    return `<div><div class="row"><h1>${MONTHS[m - 1]}</h1><div class="row" style="gap:6px">${btn('go:year', 'Whole year', 'class="link"')}${arrows('month', true, month < shownToday.slice(0, 7), 'Previous month', 'Next month')}</div></div>
    <div class="keys" style="gap:8px;font-size:16px" aria-live="polite">${chili}<span><b>${hot}</b>spicy ${hot === 1 ? 'day' : 'days'} this month</span></div></div>
    <div class="cal">${WEEKDAYS.map((w) => `<small>${w.slice(0, 3)}</small>`).join('')}${cells}</div>
    <div class="keys"><span><i class="bar"></i>Period</span><span><i class="ring"></i>Ovulation</span><span>${chili}Spicy</span></div>
    <section class="day"><div class="row"><div class="row">${mood(e.mood, 'shape')}<div><h2>${longDate(picked)}</h2><span class="muted small">${tags}</span></div></div>${chip('flag:spicy', chili, 'Spicy', e.spicy)}</div>
    <p class="text ${e.mood_note ? '' : 'muted'}">${esc(e.mood_note) || 'No comment on mood'}</p>
    <div class="facts"><span class="muted">Water</span><span>${e.water == null ? 'Not logged' : `${e.water} of ${settings.water_goal} glasses`}</span>
    <span class="muted">Workout</span><span class="text">${e.workout ? WORKOUTS[e.workout] : 'Not logged'}${e.workout_note ? '. ' + esc(e.workout_note) : ''}</span></div>
    <div>${btn('edit', 'Edit this day', 'class="link"')}</div></section>`
  },
  cycle() {
    const c = cycleStats()
    const legend = `<div class="legend flat">${MOODS.map((n, i) => `<span>${mood(i)}${n}</span>`).join('')}</div>`
    const splits = [['Period', (e) => e.period], ['Ovulation', (e) => !e.period && e.ovulation], ['Other days', (e) => !e.period && !e.ovulation]].map(([name, test]) => {
      const k = MOODS.map(() => 0)
      for (const e of days.values()) if (e.mood != null && test(e)) k[e.mood]++
      return `<div class="split"><span>${name}</span><div role="img" aria-label="${k.some(Boolean) ? k.map((v, i) => v && `${MOODS[i]} ${v}`).filter(Boolean).join(', ') : 'No days yet'}">${k.map((v, i) => v ? `<span style="flex:${v} 0 0;background:var(--m${i})"></span>` : '').join('')}</div></div>`
    }).join('')
    return `<div style="display:grid;gap:8px"><h1>Mood and cycle</h1><p class="muted">${c.count ? `Average mood for each day of your cycle, from ${c.count} logged ${c.count === 1 ? 'cycle' : 'cycles'}.` : 'Your mood for each day of your cycle shows up here once you have logged the start of two periods.'}</p></div>
    ${c.count ? chart(c) : ''}
    <section style="gap:14px"><h2>How your days were split</h2>${splits}${legend}</section>`
  },
  settings() {
    const r = settings.reminders
    const step = (k, label, unit, units) => `<div class="row"><b style="font-weight:600">${label}</b><div class="step">${btn(`step:${k}:-1`, '−', `aria-label="Less, ${label}"`)}<output>${settings[k]} ${settings[k] === 1 ? unit : units}</output>${btn(`step:${k}:1`, '+', `aria-label="More, ${label}"`)}</div></div>`
    const rem = (k, label, sub) => `<div class="rem"><label for="t-${k}">${label}<small>${sub}</small></label><input type="time" id="t-${k}" data-time="${k}" value="${esc(r[k].time)}">${btn('rem:' + k, '<span></span>', `class="switch" role="switch" aria-checked="${!!r[k].on}" aria-label="${label} reminder"`)}</div>`
    const P = {
      on: '<p class="small muted">Notifications are on for this phone.</p>' + btn('test', 'Send a test', 'class="big line"'),
      off: btn('notify', 'Turn on notifications', 'class="big"'),
      home: '<p class="small muted">To get notifications, first add this app to your Home Screen and open it from there.</p>',
      blocked: '<p class="small muted">Notifications are blocked. You can allow them in your phone’s settings, under Notifications.</p>',
      busy: '<p class="small muted">One moment...</p>', unknown: '',
    }[phone]
    return `<h1>Settings</h1>
    <section><h2>Goals</h2>${step('water_goal', 'Daily water', 'glass', 'glasses')}${step('workout_goal', 'Weekly workouts', 'time', 'times')}</section>
    <section style="gap:16px"><div><h2>Reminders</h2><p class="small muted">You only get one if it’s needed.</p></div>
    ${rem('water', 'Water', 'If under half your goal')}${rem('workout', 'Workout', 'If not logged')}
    <div class="dots">${WEEKDAYS.map((w, i) => btn('wday:' + i, w[0], `aria-label="${w}" aria-pressed="${r.workout.days.includes(i)}"`)).join('')}</div>
    ${rem('evening', 'Evening', 'If something is missing')}${P}</section>
    <section><h2>Theme</h2><div class="pills">${[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([k, n]) => pill('theme:' + k, n, settings.theme === k)).join('')}</div></section>
    <section><h2>Your data</h2>${btn('export', 'Export as CSV', 'class="big line"')}${DEMO ? '' : btn('logout', 'Log out', 'class="link" style="align-self:flex-start"')}</section>`
  },
}

// ---------------------------------------------------------------- sums
const hasGap = (d) => { const e = get(d); return e.mood == null || e.water == null || e.workout == null }
function nextGap() {
  const strip = Array.from({ length: 7 }, (_, i) => add(stripEnd, i - 6)), at = strip.indexOf(cursor)
  return [1, 2, 3, 4, 5, 6].map((s) => strip[(at + s) % 7]).find(hasGap)
}
function weeksReached() { // full weeks that are over, starting with the first Monday you had begun logging
  const first = [...days.keys()].filter((d) => logged(get(d))).sort()[0]
  if (!first) return [0, 0]
  let monday = `${year}-01-01`
  if (first > monday) monday = first
  monday = add(monday, (7 - weekday(monday)) % 7)
  let hit = 0, all = 0
  for (; monday.startsWith(String(year)) && add(monday, 6) < shownToday; monday = add(monday, 7)) {
    all++
    let n = 0
    for (let i = 0; i < 7; i++) if (isWorkout(get(add(monday, i)))) n++
    if (n >= settings.workout_goal) hit++
  }
  return [hit, all]
}
// Only counts what you have logged. A cycle runs from the first day of one period to the day before the next.
function cycleStats() {
  const marked = [...days].filter(([, e]) => e.period).map(([d]) => d).sort()
  const starts = marked.filter((d, i) => !i || gap(marked[i - 1], d) > 7)
  const sum = [], n = [], ov = [], len = []
  let count = 0, longest = 0
  for (let i = 0; i + 1 < starts.length; i++) {
    const size = gap(starts[i], starts[i + 1])
    if (size > 90) continue // a long break in logging, not a cycle
    count++
    longest = Math.max(longest, size)
    let lastPeriod = 0
    for (let k = 0; k < size; k++) {
      const e = get(add(starts[i], k))
      if (e.mood != null) { sum[k] = (sum[k] || 0) + e.mood; n[k] = (n[k] || 0) + 1 }
      if (e.period) lastPeriod = k + 1
      if (e.ovulation) ov.push(k + 1)
    }
    len.push(lastPeriod)
  }
  const mean = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0
  const points = []
  for (let k = 0; k < longest; k++) if (n[k]) points.push([k + 1, sum[k] / n[k]])
  return { count, longest, points, period: mean(len), ovulation: mean(ov) }
}
function chart({ points, longest, period, ovulation }) {
  const X = (d) => 44 + (d - 1) * (291 / Math.max(1, longest - 1)), Y = (m) => 230 - m * 41.6
  const put = (d, color, x, y, s) => `<path d="${d}" fill="${color}" transform="translate(${(x - s / 2).toFixed(1)} ${(y - s / 2).toFixed(1)}) scale(${s / 100})"/>`
  const ticks = [1, ...[7, 14, 21, 28, 35, 42, 56, 70, 84].filter((t) => t <= longest - 2), longest].filter((t, i, a) => a.indexOf(t) === i)
  return `<div><svg class="chart" viewBox="0 0 342 304" role="img" aria-label="Average mood by cycle day: ${points.map(([d, v]) => `day ${d} ${MOODS[Math.round(v)]}`).join(', ')}">
  ${MOODS.map((_, i) => `<path d="M36 ${Y(i)}H342" stroke="var(--line)"/>${put(SHAPES[i], `var(--m${i})`, 12, Y(i), 24)}`).join('')}
  <path d="M${points.map(([d, v]) => X(d).toFixed(1) + ' ' + Y(v).toFixed(1)).join('L')}" fill="none" stroke="var(--ink)" stroke-width="1.5"/>
  ${points.map(([d, v]) => put(SHAPES[Math.round(v)], `var(--m${Math.round(v)})`, X(d), Y(v), 15)).join('')}
  ${period ? `<path d="M${X(1)} 268H${X(period) + 0.1}" stroke="var(--ink)" stroke-width="4" stroke-linecap="round"/>` : ''}
  ${ovulation ? `<circle cx="${X(ovulation)}" cy="268" r="4" fill="var(--bg)" stroke="var(--ink)" stroke-width="2"/>` : ''}
  ${ticks.map((t) => `<text x="${X(t)}" y="296" text-anchor="middle">${t}</text>`).join('')}</svg>
  <div class="row small" style="margin-top:8px"><div class="keys"><span><i class="bar"></i>Period</span><span><i class="ring"></i>Ovulation</span></div><span class="muted" style="font-size:14px">Cycle day</span></div></div>`
}
function csv() {
  const q = (v) => v == null ? '' : /[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v)
  const rows = [...days].filter(([, e]) => logged(e)).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([d, e]) => [d, e.mood == null ? '' : MOODS[e.mood], e.mood == null ? '' : e.mood + 1, e.mood_note, e.water, e.workout, e.workout_note, +e.period, +e.ovulation, +e.spicy].map(q).join(','))
  return '\ufeff' + ['date,mood,mood_level_1_to_6,mood_comment,water_glasses,workout,workout_comment,period,ovulation,spicy', ...rows].join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------- drawing
const TABS = [['today', 'Today'], ['days', 'Days'], ['year', 'Year'], ['cycle', 'Cycle'], ['settings', 'Settings']]
function draw(top) {
  const keep = document.activeElement?.dataset?.a
  const now = view === 'month' ? 'year' : view
  app.innerHTML = `<main>${screens[view]()}</main><nav aria-label="Main"><div>${TABS.map(([k, n]) => btn('go:' + k, n, k === now ? 'aria-current="page"' : '')).join('')}</div></nav>`
  app.querySelectorAll('.note').forEach(grow)
  if (keep) app.querySelector(`[data-a="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true })
  if (top) scrollTo(0, 0)
}
const grow = (t) => { t.style.height = 'auto'; t.style.height = Math.max(46, t.scrollHeight + 1) + 'px' }
const darkMode = matchMedia('(prefers-color-scheme: dark)')
function theme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && darkMode.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = dark ? '#170C26' : '#FFFFFF'
}
darkMode.addEventListener('change', theme)

function gate(kind, message = '') {
  app.innerHTML = `<main class="gate">${shape(SHAPES[4], 'var(--m4)', '').replace('<svg', '<svg width="96" height="96"')}` + ({
    setup: '<h1>Almost there</h1><p>The app isn’t connected to your database yet. Fill in the two values in config.js.</p>',
    wait: '<p class="muted">Loading your days...</p>',
    offline: `<h1>No connection</h1><p>Your days couldn’t be loaded.</p>${btn('retry', 'Try again', 'class="big"')}`,
    login: `<h1>Habits</h1><form id="login"><label>Email<input name="email" type="email" autocomplete="username" autocapitalize="none" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label>${message ? `<p class="bad" role="alert">${esc(message)}</p>` : ''}<button class="big">Log in</button></form>`,
  })[kind] + '</main>'
}

// ---------------------------------------------------------------- taps
const actions = {
  go(v) { view = v; if (v === 'days') { stripEnd = add(shownToday, -1); cursor = stripEnd } if (v === 'settings') checkPhone(); draw(true) },
  mood(i) { const d = editing(); change(d, { mood: get(d).mood === +i ? null : +i }); draw() },
  water(n) { const d = editing(); change(d, { water: get(d).water === +n ? n - 1 : +n }); draw() },
  workout(k) { const d = editing(); change(d, { workout: get(d).workout === k ? null : k }); draw() },
  flag(k) { const d = editing(); change(d, { [k]: !get(d)[k] }); draw() },
  day(d) { cursor = d; draw() },
  strip(n) { const max = add(shownToday, -1), next = add(stripEnd, 7 * n); stripEnd = next > max ? max : next; cursor = stripEnd; draw() },
  gap() { const g = nextGap(); if (g) { cursor = g; draw(true) } },
  tab(t) { tab = t; draw() },
  year(n) { year += +n; draw() },
  month(m) {
    if (m === '1' || m === '-1') { const d = utc(month + '-01'); d.setUTCMonth(d.getUTCMonth() + +m); m = d.toISOString().slice(0, 7) }
    month = m; year = +m.slice(0, 4); view = 'month'
    const inMonth = [...days.keys()].filter((d) => d.startsWith(m) && logged(get(d)) && d <= shownToday).sort()
    picked = m === shownToday.slice(0, 7) ? shownToday : inMonth.pop() || m + '-01'
    draw(true)
  },
  pick(d) { picked = d; draw() },
  edit() { if (picked === shownToday) view = 'today'; else { view = 'days'; cursor = picked; const max = add(shownToday, -1), end = add(picked, 6 - weekday(picked)); stripEnd = end > max ? max : end } draw(true) },
  step(k, n) { const max = k === 'water_goal' ? 12 : 7; changeSettings({ [k]: Math.min(max, Math.max(1, settings[k] + +n)) }); draw() },
  rem(k) { const r = structuredClone(settings.reminders); r[k].on = !r[k].on; changeSettings({ reminders: r }); draw() },
  wday(i) { const r = structuredClone(settings.reminders), s = new Set(r.workout.days); s.has(+i) ? s.delete(+i) : s.add(+i); r.workout.days = [...s].sort(); changeSettings({ reminders: r }); draw() },
  theme(t) { changeSettings({ theme: t }); theme(); draw() },
  async export() {
    const file = new File([csv()], `habits-${shownToday}.csv`, { type: 'text/csv' })
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ files: [file] }) } catch (e) { if (e.name !== 'AbortError') toast('The export didn’t work.') }
      return
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file); a.download = file.name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  },
  async logout() { await save(); if (dirty.size || settingsDirty) return toast('Wait until everything is saved.'); await sb.auth.signOut({ scope: 'local' }) },
  retry() { start() },
  notify: turnOnNotifications,
  async test() {
    if (DEMO) return toast('Not available in the demo.')
    try { const { sent } = await callReminders('test'); toast(sent ? 'Sent. It should arrive in a moment.' : 'No notification could be sent.') } catch { toast('The test didn’t work.') }
  },
}
app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]')
  if (!el || el.disabled) return
  const [name, ...args] = el.dataset.a.split(':')
  actions[name](...args)
})
app.addEventListener('input', (ev) => {
  const t = ev.target
  if (t.dataset.note) { const [d, field] = t.dataset.note.split('|'); change(d, { [field]: t.value }); grow(t) }
})
app.addEventListener('change', (ev) => {
  const t = ev.target
  if (t.dataset.time && t.value) { const r = structuredClone(settings.reminders); r[t.dataset.time].time = t.value.slice(0, 5); changeSettings({ reminders: r }) }
})
app.addEventListener('submit', async (ev) => {
  ev.preventDefault()
  const f = new FormData(ev.target), b = ev.target.querySelector('button')
  b.disabled = true
  const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('password') })
  if (error) gate('login', error.status === 400 ? 'Wrong email or password.' : 'Couldn’t log in. Check your connection and try again.')
})

// ---------------------------------------------------------------- notifications
async function callReminders(action) {
  const { data: { session } } = await sb.auth.getSession()
  const res = await fetch(`${window.HABITS.url}/functions/v1/reminders`, {
    method: 'POST', body: JSON.stringify({ action }),
    headers: { 'Content-Type': 'application/json', apikey: window.HABITS.key, Authorization: `Bearer ${session.access_token}`, 'x-region': 'eu-central-1' },
  })
  if (!res.ok) throw new Error('reminders ' + res.status)
  return res.json()
}
async function checkPhone() {
  let now = 'off'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) now = 'home'
  else if (Notification.permission === 'denied') now = 'blocked'
  else if (Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker.getRegistration()
    if (await reg?.pushManager.getSubscription()) now = 'on'
  }
  if (now !== phone) { phone = now; if (view === 'settings') draw() }
}
async function turnOnNotifications() {
  if (DEMO) return toast('Not available in the demo.')
  // iPhone only shows its question right after a tap, so ask before anything else.
  if (await Notification.requestPermission() !== 'granted') return checkPhone()
  phone = 'busy'; draw()
  try {
    const { publicKey } = await callReminders('key')
    const reg = await navigator.serviceWorker.ready
    const raw = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const sub = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw })).toJSON()
    const { error } = await sb.from('push_subscriptions').upsert({ endpoint: sub.endpoint, user_id: user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth })
    if (error) throw error
    settingsDirty = true; queue(0) // makes sure your reminder times are in the database
    phone = 'on'; toast('Notifications are on.')
  } catch (e) { console.error(e); phone = 'off'; toast('Couldn’t turn on notifications. Is the reminders function set up?') }
  draw()
}

// ---------------------------------------------------------------- coming and going
async function newDay() { // keeps an open app right after midnight, and picks up changes from another device
  if (!user && !DEMO) return
  const now = today(), rolled = now !== shownToday
  if (rolled) { shownToday = now; month = now.slice(0, 7); year = +now.slice(0, 4); picked = now; if (view !== 'settings') view = 'today' }
  if (!DEMO && Date.now() - loadedAt > 120000 && !dirty.size && !document.activeElement?.dataset?.note) { try { await load(); theme(); draw() } catch { if (rolled) draw() } } else if (rolled) draw(true)
}
document.addEventListener('visibilitychange', () => (document.hidden ? save() : newDay()))
addEventListener('pagehide', save)
addEventListener('online', () => queue(0))
setInterval(() => { if (!document.hidden && today() !== shownToday) newDay() }, 30000)

async function start() {
  gate('wait')
  try { await load(); theme(); draw(true) } catch (e) { console.error(e); gate('offline') }
}
theme()
if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(console.error)
if (DEMO) { window.demoData?.(days, add, today()); draw() }
else if (!/^https:\/\//.test(window.HABITS?.url || '') || /^PASTE/.test(window.HABITS.key)) gate('setup')
else {
  window.HABITS.url = window.HABITS.url.replace(/\/+$/, '')
  // keepalive lets a save finish even if you close the app right after a tap
  sb = supabase.createClient(window.HABITS.url, window.HABITS.key, { global: { fetch: (u, o) => fetch(u, { ...o, keepalive: (o?.body?.length || 0) < 60000 }) } })
  sb.auth.onAuthStateChange((event, session) => {
    const before = user?.id
    user = session?.user || null
    if (!user) { days = new Map(); dirty.clear(); settingsDirty = false; return gate('login') }
    if (user.id !== before) setTimeout(start) // outside the callback, as Supabase asks
  })
}
