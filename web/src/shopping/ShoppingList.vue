<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import Logo from '../components/Logo.vue'
import { between, keyForMove, newId, sorted, type Item } from './order'
import { openList, type ListStore, type Status } from './store'

const props = defineProps<{ listId: string }>()

const items = shallowRef<Item[]>([])
const status = ref<Status>('connecting')
const ready = ref(false)
const all = computed(() => sorted(items.value))

// Two views of one list. Načrt (plan) holds everything we usually need: ticked = we have it.
// Nakup (shopping) shows only what we don't have: ticked = in the cart.
type Tab = 'shop' | 'plan'
const TAB_KEY = 'kk-seznam:zavihek'
const tab = ref<Tab>(localStorage.getItem(TAB_KEY) === 'plan' ? 'plan' : 'shop')
function setTab(t: Tab) { tab.value = t; localStorage.setItem(TAB_KEY, t) }

const checked = (i: Item) => (tab.value === 'plan' ? i.d : !!i.c)
// Ticked items sink to the bottom (display only: unticking puts an item back in its place).
const list = computed(() => {
  const base = tab.value === 'plan' ? all.value : all.value.filter((i) => !i.d)
  return [...base.filter((i) => !checked(i)), ...base.filter(checked)]
})
const doneCount = computed(() => list.value.filter(checked).length)
const shopCount = computed(() => all.value.filter((i) => !i.d).length)

let store: ListStore | null = null
let unsubscribe = () => {}

onMounted(async () => {
  store = await openList(props.listId)
  unsubscribe = store.subscribe(
    (next) => { items.value = next; ready.value = true },
    (s) => { status.value = s },
  )
  if (!all.value.length && matchMedia('(pointer: fine)').matches) ghostEl.value?.focus()
})
onBeforeUnmount(() => unsubscribe())

const statusText = computed(() => ({
  connecting: 'Povezujem …',
  live: 'V živo · ureja vsak s povezavo',
  offline: 'Brez povezave · shranim, ko se vrne',
  local: 'Shranjeno samo v tem brskalniku',
})[status.value])

/* ------------------------------------------------------------------ editing */

const ghost = ref('')
const ghostEl = ref<HTMLInputElement | null>(null)
const rowsEl = ref<HTMLElement | null>(null)

function inputOf(id: string) {
  return rowsEl.value?.querySelector<HTMLInputElement>(`[data-id="${id}"] input`) ?? null
}
async function focusItem(id: string, caret: 'start' | 'end' = 'end') {
  await nextTick()
  const el = inputOf(id)
  if (!el) return
  el.focus()
  const at = caret === 'start' ? 0 : el.value.length
  el.setSelectionRange(at, at)
}

function addFromGhost() {
  const t = ghost.value.trim()
  if (!t) return
  // New items are needed items: they appear on Nakup and in Načrt.
  const last = all.value.at(-1)
  store?.put({ id: newId(), t, d: false, c: false, o: between(last?.o, undefined) })
  ghost.value = ''
}

function onType(item: Item, e: Event) {
  store?.patch(item.id, { t: (e.target as HTMLInputElement).value })
}

function onKey(item: Item, index: number, e: KeyboardEvent) {
  if (e.isComposing) return
  const el = e.target as HTMLInputElement
  if (e.key === 'Enter') {
    e.preventDefault()
    if (!el.value.trim()) { ghostEl.value?.focus(); return } // blur removes the empty row
    // Like Notes: Enter splits the line at the caret and continues on a new row below.
    const cut = el.selectionStart ?? el.value.length
    const head = el.value.slice(0, cut), tail = el.value.slice(cut)
    if (tail) store?.patch(item.id, { t: head })
    const id = newId()
    const next = list.value[index + 1]
    const after = next && !checked(next) ? next.o : undefined // new rows are unticked
    store?.put({ id, t: tail, d: false, c: false, o: between(item.o, after) })
    focusItem(id, 'start')
  } else if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0) {
    const prev = list.value[index - 1]
    if (!prev) return
    e.preventDefault()
    // Join with the row above, Notes-style; an empty row simply disappears.
    const caret = prev.t.length
    store?.patch(prev.id, { t: prev.t + el.value })
    store?.remove([item.id])
    focusItem(prev.id).then(() => inputOf(prev.id)?.setSelectionRange(caret, caret))
  } else if (e.key === 'ArrowUp' && index > 0) {
    e.preventDefault(); focusItem(list.value[index - 1].id)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    const next = list.value[index + 1]
    next ? focusItem(next.id) : ghostEl.value?.focus()
  }
}

function onGhostKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter') { e.preventDefault(); addFromGhost() }
  else if ((e.key === 'ArrowUp' || (e.key === 'Backspace' && !ghost.value)) && list.value.length) {
    e.preventDefault(); focusItem(list.value.at(-1)!.id)
  }
}

function onBlur(item: Item) {
  if (drag.value?.id === item.id) return
  const live = items.value.find((i) => i.id === item.id)
  if (live && !live.t.trim()) store?.remove([item.id])
}

function toggle(item: Item) {
  if (tab.value === 'plan') store?.patch(item.id, { d: !item.d, c: false })
  else store?.patch(item.id, { c: !item.c })
}

// End of the trip: what went in the cart is now something we have.
function finishTrip() {
  for (const i of list.value) if (i.c) store?.patch(i.id, { d: true, c: false })
}

// Empties the whole list (both tabs) for everyone with the link, so it asks first.
function clearAll() {
  if (!confirm('Počistim cel seznam? Izbrisani bodo vsi izdelki v Nakupu in Načrtu, za vse, ki imajo povezavo.')) return
  store?.remove(all.value.map((i) => i.id))
}

/* ------------------------------------------------------------------ share */

const shared = ref(false)
async function share() {
  const url = location.href
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Nakupovalni seznam', url }); return } catch { /* cancelled */ }
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    shared.value = true
    setTimeout(() => (shared.value = false), 2200)
  } catch {
    prompt('Kopiraj povezavo do seznama:', url)
  }
}

/* ------------------------------------------------------------------ drag to reorder */
// The grabbed row follows the finger; the others slide aside as it passes their middle.
// On release it springs into its slot, and only then is the one new order key written.

interface Drag {
  id: string
  from: number
  to: number
  pointer: number
  startY: number
  startScroll: number
  y: number
  tops: number[]
  heights: number[]
  /** first and last index of the grabbed row's group (unticked or ticked) */
  lo: number
  hi: number
  settling: boolean
}
const drag = ref<Drag | null>(null)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
let raf = 0

function onGrab(index: number, e: PointerEvent) {
  if (drag.value || (e.pointerType === 'mouse' && e.button !== 0)) return
  const rows = [...(rowsEl.value?.querySelectorAll<HTMLElement>('.slot[data-id]') ?? [])]
  if (!rows.length) return
  e.preventDefault()
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const rects = rows.map((r) => r.getBoundingClientRect())
  const on = checked(list.value[index])
  const firstTicked = list.value.findIndex(checked)
  const split = firstTicked === -1 ? list.value.length : firstTicked
  drag.value = {
    id: list.value[index].id,
    from: index,
    to: index,
    pointer: e.pointerId,
    startY: e.clientY,
    startScroll: scrollY,
    y: 0,
    tops: rects.map((r) => r.top + scrollY),
    heights: rects.map((r) => r.height),
    lo: on ? split : 0,
    hi: on ? list.value.length - 1 : split - 1,
    settling: false,
  }
  lastClientY = e.clientY
  navigator.vibrate?.(8)
  raf = requestAnimationFrame(autoScroll)
}

let lastClientY = 0
function onMove(e: PointerEvent) {
  const d = drag.value
  if (!d || d.settling || e.pointerId !== d.pointer) return
  lastClientY = e.clientY
  track(d)
}

function track(d: Drag) {
  // A row moves only within its own group: ticked rows always stay below unticked ones.
  const min = d.tops[d.lo] - d.tops[d.from]
  const max = d.tops[d.hi] + d.heights[d.hi] - (d.tops[d.from] + d.heights[d.from])
  d.y = Math.min(max + 12, Math.max(min - 12, lastClientY - d.startY + (scrollY - d.startScroll)))
  const center = d.tops[d.from] + d.y + d.heights[d.from] / 2
  let to = d.from
  while (to + 1 <= d.hi && d.tops[to + 1] + d.heights[to + 1] / 2 < center) to++
  while (to - 1 >= d.lo && d.tops[to - 1] + d.heights[to - 1] / 2 > center) to--
  d.to = to
}

// Long lists on a phone: hold the row near the screen edge and the page scrolls with it.
function autoScroll() {
  const d = drag.value
  if (!d || d.settling) return
  const edge = 72
  const speed = lastClientY < edge ? -(edge - lastClientY) / 4 : lastClientY > innerHeight - edge ? (lastClientY - innerHeight + edge) / 4 : 0
  if (speed) { scrollBy(0, speed); track(d) }
  raf = requestAnimationFrame(autoScroll)
}

function onDrop(e: PointerEvent) {
  const d = drag.value
  if (!d || d.settling || e.pointerId !== d.pointer) return
  cancelAnimationFrame(raf)
  d.settling = true
  const target = d.to > d.from
    ? d.tops[d.to] + d.heights[d.to] - (d.tops[d.from] + d.heights[d.from])
    : d.tops[d.to] - d.tops[d.from]
  const finish = () => {
    // Neighbours come from the row's own group, so a row of the other group never sets its key.
    const group = list.value.slice(d.lo, d.hi + 1)
    if (d.to !== d.from) store?.patch(d.id, { o: keyForMove(group, d.from - d.lo, d.to - d.lo) })
    drag.value = null
  }
  if (reduced) { finish(); return }
  // Slightly under-damped spring: the row lands with a whisper of overshoot.
  let x = d.y, v = 0, prev = performance.now()
  const k = 520, c = 2 * Math.sqrt(k) * 0.72
  const step = (now: number) => {
    const dt = Math.min(0.032, (now - prev) / 1000)
    prev = now
    v += (-k * (x - target) - c * v) * dt
    x += v * dt
    d.y = x
    if (Math.abs(x - target) < 0.4 && Math.abs(v) < 6) { d.y = target; finish(); return }
    raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
}

function rowStyle(index: number) {
  const d = drag.value
  if (!d) return undefined
  if (index === d.from) return { transform: `translate3d(0, ${d.y}px, 0)` }
  const h = d.heights[d.from]
  if (d.from < d.to && index > d.from && index <= d.to) return { transform: `translate3d(0, ${-h}px, 0)` }
  if (d.from > d.to && index < d.from && index >= d.to) return { transform: `translate3d(0, ${h}px, 0)` }
  return { transform: 'translate3d(0, 0, 0)' }
}
</script>

<template>
  <header class="bar">
    <div class="sl-bar">
      <a class="brand" href="../" aria-label="Katalogi na kratko, nazaj na akcije">
        <Logo :size="30" />
        <span class="word">Katalogi <em>na kratko</em></span>
      </a>
      <button type="button" class="share" :class="{ ok: shared }" @click="share">
        <svg v-if="!shared" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9.5 14.5 14.5 9.5M8 11l-2 2a3.5 3.5 0 0 0 5 5l2-2M16 13l2-2a3.5 3.5 0 0 0-5-5l-2 2" />
        </svg>
        <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
        <span aria-live="polite">{{ shared ? 'Povezava kopirana' : 'Deli seznam' }}</span>
      </button>
    </div>
  </header>

  <main class="sheet" :class="{ dragging: drag }" @pointermove="onMove" @pointerup="onDrop" @pointercancel="onDrop">
    <div class="head">
      <h1>Nakupovalni seznam</h1>
      <p class="meta">
        <span class="pulse" :class="status" aria-hidden="true" />
        <span>{{ statusText }}</span>
        <span v-if="list.length" class="tally"><b>{{ doneCount }}</b>/{{ list.length }}</span>
      </p>
      <div class="tabs" role="tablist" aria-label="Pogled" :data-tab="tab">
        <span class="thumb" aria-hidden="true" />
        <button type="button" role="tab" :aria-selected="tab === 'shop'" @click="setTab('shop')">
          Nakup <span class="n">{{ shopCount }}</span>
        </button>
        <button type="button" role="tab" :aria-selected="tab === 'plan'" @click="setTab('plan')">
          Načrt <span class="n">{{ all.length }}</span>
        </button>
      </div>
    </div>

    <ul ref="rowsEl" class="rows" :aria-busy="!ready">
      <TransitionGroup :key="tab" name="row">
        <!-- The li is what TransitionGroup animates; the drag moves the inner row only. -->
        <li v-for="(item, i) in list" :key="item.id" :data-id="item.id" class="slot">
         <div class="row" :class="{ done: checked(item), struck: tab === 'shop' && item.c, lifted: drag?.id === item.id, settling: drag?.id === item.id && drag.settling }"
          :style="rowStyle(i)">
          <button type="button" class="tick" role="checkbox" :aria-checked="checked(item)"
            :aria-label="item.t || 'Prazna vrstica'" @click="toggle(item)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 12.5 3.2 3.2L17 8.8" /></svg>
          </button>
          <label class="field">
            <input :value="item.t" type="text" enterkeyhint="next" autocomplete="off" spellcheck="false"
              aria-label="Izdelek" @input="onType(item, $event)" @keydown="onKey(item, i, $event)" @blur="onBlur(item)" />
            <span class="strike" aria-hidden="true">{{ item.t }}</span>
          </label>
          <span class="grip" aria-hidden="true" title="Povleci za premik" @pointerdown="onGrab(i, $event)">
            <svg width="14" height="20" viewBox="0 0 14 20"><circle cx="4" cy="4" r="1.6" /><circle cx="10" cy="4" r="1.6" />
              <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="4" cy="16" r="1.6" /><circle cx="10" cy="16" r="1.6" /></svg>
          </span>
         </div>
        </li>
      </TransitionGroup>
      <li class="slot"><div class="row ghost">
        <span class="tick" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 7.5v9M7.5 12h9" /></svg>
        </span>
        <label class="field">
          <input ref="ghostEl" v-model="ghost" type="text" enterkeyhint="enter" autocomplete="off" spellcheck="false"
            :placeholder="tab === 'plan' ? 'Dodaj v načrt' : 'Dodaj izdelek'" aria-label="Dodaj izdelek" @keydown="onGhostKey" @blur="addFromGhost" />
        </label>
      </div></li>
    </ul>

    <footer class="foot">
      <p v-if="!all.length && ready" class="hint">Napiši izdelek in pritisni Enter. Kdor ima povezavo, lahko dodaja s tabo.</p>
      <p v-else-if="tab === 'shop' && !list.length && ready" class="hint">Vse imamo. Ko kaj zmanjka, ga odkljukaj v Načrtu.</p>
      <p v-else-if="tab === 'plan' && ready" class="hint">Obkljukano pomeni, da imamo. Ostalo je na seznamu Nakup.</p>
      <template v-if="tab === 'shop' && doneCount">
        <button type="button" class="finish" @click="finishTrip">
          Zaključi nakup <span class="n">{{ doneCount }}</span>
        </button>
        <p class="hint">Obkljukano gre v Načrt kot »imamo«.</p>
      </template>
      <button v-if="all.length" type="button" class="clear" @click="clearAll">Počisti seznam</button>
    </footer>
  </main>
</template>

<style scoped>
.sl-bar {
  max-width: 640px;
  margin: 0 auto;
  min-height: var(--bar-h);
  padding: 10px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.share {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px 0 13px;
  border: 0;
  border-radius: 999px;
  background: #2c3531;
  color: #fff;
  font-weight: 700;
  font-size: .88rem;
  white-space: nowrap;
  transition: background .2s, color .2s;
}
.share:hover { background: #3a4540; }
.share.ok { background: var(--yolk); color: var(--slate-900); }

/* ------------------------------------------------------------------ the sheet */
.sheet {
  max-width: 640px;
  margin: 28px auto 96px;
  padding: 0 20px;
}
.head { padding: 8px 4px 18px; }
h1 {
  margin: 0;
  font-weight: 900;
  font-stretch: 72%;
  font-size: clamp(2.2rem, 7vw, 3rem);
  line-height: .95;
  letter-spacing: -.02em;
  text-wrap: balance;
}
.meta {
  margin: 12px 0 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: .8rem;
  font-weight: 600;
  color: var(--slate-500);
}
.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--stone-300); flex-shrink: 0; transition: background .3s, box-shadow .3s; }
.pulse.live { background: var(--fresh); box-shadow: 0 0 0 3px rgb(76 194 107 / .22); }
.pulse.offline { background: var(--paprika); box-shadow: 0 0 0 3px rgb(214 49 31 / .18); }
.pulse.connecting { animation: breathe 1.2s ease-in-out infinite alternate; }
@keyframes breathe { to { opacity: .35; } }
.tally { margin-left: auto; font-variant-numeric: tabular-nums; }
.tally b { color: var(--slate-900); font-weight: 800; }

.rows {
  list-style: none;
  margin: 0;
  padding: 6px 0;
  position: relative;
  background: var(--paper);
  border-radius: 14px;
  box-shadow: 0 1px 2px rgb(29 36 33 / .05), 0 10px 30px -18px rgb(29 36 33 / .25);
}

/* ------------------------------------------------------------------ a row */
.slot { position: relative; }
.row {
  --ink: var(--slate-900);
  position: relative;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 44px;
  align-items: center;
  min-height: 52px;
  background: var(--paper);
  border-radius: 10px;
}
/* Hairline that starts at the text, like Notes. */
.slot + .slot > .row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 52px;
  right: 16px;
  height: 1px;
  background: var(--stone-150);
}
.dragging .row { transition: transform .26s cubic-bezier(.2, .9, .25, 1); }
.dragging .slot > .row::before { opacity: 0; }
.row.lifted {
  z-index: 2;
  transition: box-shadow .2s ease-out, scale .2s ease-out;
  scale: 1.025;
  box-shadow: 0 2px 4px rgb(29 36 33 / .06), 0 18px 34px -12px rgb(29 36 33 / .32);
}
.row.lifted.settling { scale: 1; box-shadow: 0 1px 2px rgb(29 36 33 / 0); }

.tick {
  justify-self: center;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  background: none;
  border-radius: 50%;
}
.tick svg {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.75px var(--stone-300);
  fill: none;
  stroke: var(--slate-900);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: background .18s ease-out, box-shadow .18s ease-out, scale .3s cubic-bezier(.3, 1.6, .5, 1);
}
.tick path { stroke-dasharray: 16; stroke-dashoffset: 16; transition: stroke-dashoffset .22s ease-out; }
.tick:hover svg { box-shadow: inset 0 0 0 1.75px var(--slate-500); }
.done .tick svg { background: var(--yolk); box-shadow: inset 0 0 0 1.75px var(--yolk); scale: 1.06; }
.done .tick path { stroke-dashoffset: 0; transition-delay: .06s; }
.tick:active svg { scale: .88; }

.field {
  display: grid;
  align-items: center;
  min-width: 0;
  height: 100%;
}
.field > * { grid-area: 1 / 1; }
.field input {
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 14px 4px 14px 0;
  border: 0;
  outline: 0;
  background: none;
  font-size: 1.06rem;
  font-weight: 560;
  color: var(--ink);
  text-overflow: ellipsis;
  transition: color .25s;
}
.field input::placeholder { color: var(--slate-500); font-weight: 500; }
/* An invisible copy of the text that is exactly as wide as the words: its line is the strike. */
.strike {
  justify-self: start;
  max-width: 100%;
  overflow: hidden;
  white-space: pre;
  font-size: 1.06rem;
  font-weight: 560;
  color: transparent;
  pointer-events: none;
  position: relative;
  visibility: hidden;
}
.strike::after {
  content: '';
  visibility: visible;
  position: absolute;
  left: -2px;
  right: -2px;
  top: 52%;
  height: 2px;
  border-radius: 2px;
  background: var(--slate-500);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform .32s cubic-bezier(.65, 0, .35, 1);
}
.done { --ink: var(--slate-500); }
.struck .strike::after { transform: scaleX(1); }

.grip {
  justify-self: center;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  fill: var(--stone-300);
  cursor: grab;
  touch-action: none;
  transition: fill .15s;
}
.row:hover .grip, .lifted .grip { fill: var(--slate-500); }
.dragging, .dragging * { cursor: grabbing !important; user-select: none; }

.ghost .tick svg { box-shadow: none; stroke: var(--slate-500); stroke-width: 2; }
.ghost .tick path { stroke-dasharray: none; stroke-dashoffset: 0; }
.ghost:focus-within .tick svg { stroke: var(--paprika); }

/* ------------------------------------------------------------------ live arrivals */
/* Rows added here or on someone else's phone settle in from a soft blur. */
.row-enter-active { transition: opacity .32s ease-out, transform .38s cubic-bezier(.2, .9, .25, 1), filter .32s ease-out; }
.row-enter-from { opacity: 0; transform: translateY(-8px); filter: blur(4px); }
.row-leave-active { position: absolute; left: 0; right: 0; transition: opacity .2s ease-in, transform .2s ease-in; }
.row-leave-to { opacity: 0; transform: translateX(12px); }
.row-move { transition: transform .34s cubic-bezier(.2, .9, .25, 1); }

/* ------------------------------------------------------------------ foot */
.foot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding-top: 18px;
}
.hint { margin: 0; max-width: 34ch; text-align: center; font-size: .86rem; line-height: 1.4; color: var(--slate-500); }
.finish {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 22px;
  border: 0;
  border-radius: 999px;
  background: var(--slate-900);
  color: #fff;
  font-size: .95rem;
  font-weight: 800;
  transition: background .15s, scale .2s cubic-bezier(.3, 1.6, .5, 1);
}
.finish .n { color: var(--slate-900); background: var(--yolk); border-radius: 999px; padding: 2px 8px; font-size: .8rem; font-weight: 800; }
.finish:hover { background: var(--slate-700); }
.finish:active { scale: .96; }
.foot .hint + .finish { margin-top: 4px; }
.clear {
  height: 44px;
  padding: 0 20px;
  border: 0;
  border-radius: 999px;
  background: none;
  box-shadow: inset 0 0 0 1.5px var(--stone-300);
  color: var(--paprika);
  font-size: .9rem;
  font-weight: 750;
  transition: box-shadow .15s;
}
.clear:hover { box-shadow: inset 0 0 0 1.5px var(--paprika); }

/* ------------------------------------------------------------------ Nakup / Načrt switch */
.tabs {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin-top: 18px;
  padding: 4px;
  border-radius: 12px;
  background: var(--stone-150);
}
.tabs button {
  position: relative;
  z-index: 1;
  height: 40px;
  border: 0;
  background: none;
  border-radius: 9px;
  font-size: .95rem;
  font-weight: 750;
  color: var(--slate-500);
  transition: color .2s;
}
.tabs button[aria-selected='true'] { color: var(--slate-900); }
.tabs .n { margin-left: 4px; }
.thumb {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc(50% - 4px);
  border-radius: 9px;
  background: var(--paper);
  box-shadow: 0 1px 2px rgb(29 36 33 / .08), 0 4px 12px -6px rgb(29 36 33 / .25);
  transition: translate .42s cubic-bezier(.3, 1.35, .5, 1);
}
.tabs[data-tab='plan'] .thumb { translate: 100% 0; }

@media (max-width: 520px) {
  .sl-bar { padding: 8px 14px; }
  .word { font-size: 1.12rem; }
  .sheet { margin-top: 18px; padding: 0 10px; }
  .head { padding-inline: 8px; }
}
@media (max-width: 380px) {
  .word { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .row, .row *, .row::after, .strike::after { transition-duration: 0s !important; }
  .row-enter-active, .row-leave-active, .row-move { transition: none; }
}
</style>
