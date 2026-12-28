'use strict'
const DEMO = new URLSearchParams(location.search).has('demo')
const app = document.getElementById('app'), toastEl = document.getElementById('toast')
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// Guesses an emoji from the name, in Swedish or English. The first match wins, and your own choice always beats the guess.
const GUESS = [
  ['🌮', /taco/], ['🌯', /burrito|wrap|fajita|kebab|quesadilla|enchilada/], ['🍕', /pizza/], ['🍔', /burgare|burger/], ['🌭', /korv|hot ?dog|sausage/],
  ['🍣', /sushi/], ['🍜', /ramen|nudl|noodle|pho\b|pad thai|udon/], ['🥟', /dumpling|gyoza|pirog/], ['🍛', /curry|gryta|stew|tikka|masala|dal\b|dhal|chili|korma/],
  ['🍲', /soppa|soup|buljong/], ['🍝', /pasta|spag|lasagn|carbonara|gnocchi|makaron|bolognes/], ['🥗', /sallad|salad|bowl/], ['🍤', /räk|shrimp|prawn|tempura|skaldjur/],
  ['🐟', /lax|fisk|torsk|tonfisk|sill|salmon|fish|cod\b|tuna/], ['🍗', /kyckling|chicken|kalkon|turkey/], ['🥩', /biff|kött(?!bull)|stek(?!t)|beef|steak|lamm|lamb|pork|fläsk/], ['🧆', /falafel|köttbull|meatball/],
  ['🥞', /pannkak|pancake|våffl|crepe|crêpe|plätt/], ['🍳', /ägg|omelett|egg(?!plant)|omelet|shakshuka|frukost|breakfast/], ['🍚', /\bris\b|risotto|\brice\b|paella|bibimbap/],
  ['🍄', /svamp|mushroom|kantarell/], ['🍆', /aubergin|eggplant|moussaka/], ['🥔', /potatis|potato|pytt|raggmunk|rösti/], ['🧀', /halloumi|(^|\s)ost|ost(\s|$)|cheese|fondue/], ['🥦', /broccoli/],
  ['🥧', /paj|pie\b|quiche/], ['🥪', /macka|smörgås|sandwich|toast/], ['🫘', /bön|lins|bean|lentil|kikärt|chickpea/], ['🥬', /kål|cabbage|spenat|spinach/], ['🍅', /tomat/], ['🌱', /tofu|vegan/],
  ['🍰', /tårta|kaka|cake|dessert|efterrätt/],
]
const guess = (name) => (GUESS.find(([, words]) => words.test(name.toLowerCase())) || ['🍽️'])[0]
const face = (r) => r.emoji || guess(r.name)
// Keeps the first emoji and ignores anything else that was typed.
const oneEmoji = (s) => { for (const { segment } of new Intl.Segmenter().segment(s)) if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment)) return segment; return '' }

let recipes = [], sb = null, user = null
const STAR = 'M12 2.6L14.9 8.6L21.4 9.5L16.7 14.1L17.8 20.6L12 17.5L6.2 20.6L7.3 14.1L2.6 9.5L9.1 8.6Z'
const star = (r) => `<button type="button" class="star" data-a="star:${r.id}" aria-pressed="${!!r.star}" aria-label="Good values, ${esc(r.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg></button>`
let shown = false, only = false
let picked = null, bag = [], open = null, sure = false // open: null, 'new' or a recipe id
const byName = () => recipes.sort((a, b) => a.name.localeCompare(b.name, 'sv'))
const find = (id) => recipes.find((r) => r.id === id)
let tt = 0
function toast(s) { clearTimeout(tt); toastEl.textContent = s; toastEl.hidden = false; tt = setTimeout(() => { toastEl.hidden = true }, 3500) }

// Works like a shuffled deck: nothing comes back until everything has had its turn.
// With the star on, only starred recipes are dealt.
function pick() {
  const pool = recipes.filter((r) => !only || r.star).map((r) => r.id)
  if (!pool.length) return toast('Star a recipe first.')
  if (!bag.some((id) => pool.includes(id))) {
    const fresh = [...pool]
    for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]] }
    if (fresh.length > 1 && fresh[0] === picked) fresh.push(fresh.shift())
    bag = [...bag.filter(find), ...fresh]
  }
  picked = bag.find((id) => pool.includes(id))
  bag = bag.filter((id) => id !== picked)
}
// Accepts a pasted link with or without https://, or none at all. Null means it isn't a web address.
function cleanLink(s) {
  s = s.trim()
  if (!s) return ''
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null } catch { return null }
}

const title = (r) => r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>` : esc(r.name)
const form = (r) => `<form class="edit" data-id="${r ? r.id : ''}"><label>Name<input name="name" maxlength="120" required autocomplete="off" value="${r ? esc(r.name) : ''}"></label>
<label>Link<input name="link" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Recipe page or video (optional)" value="${r ? esc(r.link) : ''}"></label>
<label>Emoji<input name="emoji" autocomplete="off" placeholder="${r ? guess(r.name) + ' ' : ''}Chosen for you, or type your own" value="${r ? esc(r.emoji) : ''}"></label>
<label class="values">Good values<input type="checkbox" name="star" ${r?.star ? 'checked' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg></label>
<div class="pills"><button class="big">Save</button><button type="button" class="big line" data-a="close">${r ? 'Cancel' : 'Done'}</button></div>
${r ? `<button type="button" class="link" data-a="remove:${r.id}">${sure ? 'Tap again to delete' : 'Delete'}</button>` : ''}</form>`
const PLUS = '<div class="corner"><button type="button" class="plus" data-a="add" aria-label="Add a recipe"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3V17M3 10H17"/></svg></button></div>'
function draw() {
  const keep = document.activeElement?.dataset?.a
  if (open === 'new') { app.innerHTML = `<main><h1>New recipe</h1>${form()}</main>`; return }
  const r = find(picked)
  app.innerHTML = `<main class="${shown ? '' : 'calm'}"><h1 class="mid">What to eat?</h1>
  <section class="pick"><div class="emoji" aria-hidden="true">${r ? face(r) : '🍽️'}</div>
  <div class="name" aria-live="polite">${r ? `<span>${title(r)}</span>${star(r)}` : recipes.length ? 'Let me pick' : 'Add your first favourite'}</div>
  ${recipes.length ? `<div class="go"><button type="button" class="big" data-a="pick">${r ? 'Something else' : 'Pick for me'}</button><button type="button" class="only" data-a="only" aria-pressed="${only}" aria-label="Only pick recipes with good values"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg></button></div>` : ''}</section>
  <section class="bank">${PLUS}<button type="button" class="fold" data-a="fold" aria-expanded="${shown}"><span>My recipes <span class="muted" style="font-weight:500">${recipes.length}</span></span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${shown ? 'M4 12.5L10 6.5L16 12.5' : 'M4 7.5L10 13.5L16 7.5'}"/></svg></button>
  ${shown ? `<ul class="list">${recipes.map((x) => open === x.id ? `<li class="open">${form(x)}</li>` : `<li><span class="mini" aria-hidden="true">${face(x)}</span><span class="what">${title(x)}</span>${star(x)}<button type="button" class="link" data-a="edit:${x.id}" aria-label="Edit ${esc(x.name)}">Edit</button></li>`).join('')}</ul>${recipes.length ? '' : '<p class="muted">Nothing here yet. Tap + to add a recipe.</p>'}` : ''}</section></main>`
  if (keep) app.querySelector(`[data-a="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true })
}
function gate(kind, msg = '') {
  app.innerHTML = '<main class="gate">' + ({
    setup: '<h1>Almost there</h1><p>Put this folder inside the Habits folder, so it can use the same config.js.</p>',
    wait: '<p class="muted">Loading your recipes...</p>',
    offline: '<h1>No connection</h1><p>Your recipes couldn’t be loaded.</p><button type="button" class="big" data-a="retry">Try again</button>',
    table: '<h1>One step left</h1><p>Run recipes.sql in Supabase, then try again.</p><button type="button" class="big" data-a="retry">Try again</button>',
    login: `<h1>Recipes</h1><p class="muted">Use the same login as in Habits.</p><form id="login"><label>Email<input name="email" type="email" autocomplete="username" autocapitalize="none" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label>${msg ? `<p class="bad" role="alert">${esc(msg)}</p>` : ''}<button class="big">Log in</button></form>`,
  })[kind] + '</main>'
}

async function store(id, row) { // returns the saved recipe
  if (DEMO) return { ...find(id), id: id || crypto.randomUUID(), ...row }
  const q = id ? sb.from('recipes').update(row).eq('id', id) : sb.from('recipes').insert({ ...row, user_id: user.id })
  const { data, error } = await q.select('id,name,link,emoji,star').single()
  if (error) throw error
  return data
}
const actions = {
  only() { only = !only; draw() },
  async star(id) {
    const x = find(id), was = x.star
    x.star = !was; draw()
    try { await store(id, { star: x.star }) } catch (e) { console.error(e); const y = find(id); if (y) y.star = was; draw(); toast('Not saved. Try again.') }
  },
  fold() { shown = !shown; draw() },
  pick() { pick(); draw() },
  add() { open = 'new'; draw(); scrollTo(0, 0); app.querySelector('[name=name]').focus() },
  edit(id) { open = id; sure = false; draw() },
  close() { open = null; sure = false; draw() },
  retry() { start() },
  async remove(id) {
    if (!sure) { sure = true; app.querySelector(`[data-a="remove:${id}"]`).textContent = 'Tap again to delete'; return }
    try { if (!DEMO) { const { error } = await sb.from('recipes').delete().eq('id', id); if (error) throw error } } catch (e) { console.error(e); return toast('Couldn’t delete it. Try again.') }
    recipes = recipes.filter((r) => r.id !== id); if (picked === id) picked = null
    open = null; sure = false; draw(); toast('Deleted')
  },
}
app.addEventListener('click', (ev) => { const el = ev.target.closest('[data-a]'); if (el) { const [n, ...a] = el.dataset.a.split(':'); actions[n](...a) } })
app.addEventListener('input', (ev) => { // shows the guess while you type the name
  if (ev.target.name === 'name') ev.target.form.emoji.placeholder = guess(ev.target.value) + ' Chosen for you, or type your own'
})
app.addEventListener('submit', async (ev) => {
  ev.preventDefault()
  const el = ev.target, f = new FormData(el), b = el.querySelector('button')
  if (el.id === 'login') {
    b.disabled = true
    const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('password') })
    if (error) gate('login', error.status === 400 ? 'Wrong email or password.' : 'Couldn’t log in. Check your connection and try again.')
    return
  }
  const name = f.get('name').trim(), link = cleanLink(f.get('link')), emoji = oneEmoji(f.get('emoji')), id = el.dataset.id
  if (!name) return toast('Give it a name first.')
  if (link === null) return toast('That link doesn’t look right.')
  b.disabled = true
  try {
    const saved = await store(id, { name, link, emoji, star: f.get('star') === 'on' })
    recipes = recipes.filter((r) => r.id !== saved.id).concat(saved); byName()
    open = id ? null : 'new' // stays open, so you can add several in a row
    draw(); toast('Saved')
    if (!id) app.querySelector('[name=name]').focus()
  } catch (e) { console.error(e); b.disabled = false; toast('Not saved. Try again.') }
})

async function start() {
  gate('wait')
  const { data, error } = await sb.from('recipes').select('id,name,link,emoji,star').limit(1000)
  if (error) { console.error(error); return gate(/^(42P01|42703|PGRST204|PGRST205)$/.test(error.code) ? 'table' : 'offline') }
  recipes = data; byName(); draw()
}
const dark = matchMedia('(prefers-color-scheme: dark)')
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]').content = dark.matches ? '#170C26' : '#FFFFFF' }
dark.addEventListener('change', theme); theme()
if (DEMO) { recipes = ['Tomato pasta', 'Halloumi tacos', 'Lentil soup', 'Salmon bowl', 'Mushroom risotto', 'Shakshuka'].map((name, i) => ({ id: String(i), name, link: 'https://example.com/' + i, emoji: '', star: [1, 2, 3].includes(i) })); byName(); draw() }
else if (!/^https:\/\//.test(window.HABITS?.url || '') || /^PASTE/.test(window.HABITS.key)) gate('setup')
else {
  sb = supabase.createClient(window.HABITS.url.replace(/\/+$/, ''), window.HABITS.key)
  sb.auth.onAuthStateChange((_, session) => {
    const before = user?.id
    user = session?.user || null
    if (!user) { recipes = []; picked = null; open = null; return gate('login') }
    if (user.id !== before) setTimeout(start)
  })
}
