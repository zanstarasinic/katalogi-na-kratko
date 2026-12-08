import type { Item } from './order'
import { firebaseConfig } from './firebase-config'

export type Status = 'connecting' | 'live' | 'offline' | 'local'

export interface ListStore {
  /** Called with every item each time anything changes (local edits included). */
  subscribe(onItems: (items: Item[]) => void, onStatus: (s: Status) => void): () => void
  put(item: Item): void
  patch(id: string, fields: Partial<Omit<Item, 'id'>>): void
  remove(ids: string[]): void
}

type Row = Omit<Item, 'id'>

export async function openList(listId: string): Promise<ListStore> {
  return firebaseConfig ? firebaseStore(listId) : localStore(listId)
}

/* ------------------------------------------------------------------ shared (Firebase) */

async function firebaseStore(listId: string): Promise<ListStore> {
  const [{ initializeApp }, db] = await Promise.all([import('firebase/app'), import('firebase/database')])
  const database = db.getDatabase(initializeApp(firebaseConfig!))
  const itemsRef = db.ref(database, `lists/${listId}/items`)
  const at = (id: string) => db.child(itemsRef, id)

  return {
    subscribe(onItems, onStatus) {
      onStatus('connecting')
      const offData = db.onValue(itemsRef, (snap) => {
        const val = (snap.val() ?? {}) as Record<string, Row>
        onItems(Object.entries(val).map(([id, r]) => ({ id, t: r.t ?? '', d: !!r.d, c: !!r.c, o: r.o ?? 0 })))
      })
      const offConn = db.onValue(db.ref(database, '.info/connected'), (snap) => {
        onStatus(snap.val() ? 'live' : 'offline')
      })
      // Stamp the list so abandoned ones can be found and cleaned up later.
      db.set(db.ref(database, `lists/${listId}/seen`), db.serverTimestamp()).catch(() => {})
      return () => { offData(); offConn() }
    },
    put({ id, ...row }) { db.set(at(id), row) },
    patch(id, fields) { db.update(at(id), fields) },
    remove(ids) {
      db.update(itemsRef, Object.fromEntries(ids.map((id) => [id, null])))
    },
  }
}

/* ------------------------------------------------------------------ this browser only */

function localStore(listId: string): ListStore {
  const key = `kk-seznam:${listId}`
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(key) : null
  let items: Record<string, Row> = {}
  try { items = JSON.parse(localStorage.getItem(key) ?? '{}') } catch { items = {} }
  let emit: (items: Item[]) => void = () => {}

  const out = () => Object.entries(items).map(([id, r]) => ({ id, ...r }))
  const commit = () => {
    localStorage.setItem(key, JSON.stringify(items))
    channel?.postMessage(items)
    emit(out())
  }

  return {
    subscribe(onItems, onStatus) {
      emit = onItems
      onStatus('local')
      onItems(out())
      // Other tabs of this browser stay in step, so the page behaves like the shared version.
      if (channel) channel.onmessage = (e) => { items = e.data; onItems(out()) }
      return () => { emit = () => {}; channel?.close() }
    },
    put({ id, ...row }) { items[id] = row; commit() },
    patch(id, fields) { if (items[id]) { items[id] = { ...items[id], ...fields }; commit() } },
    remove(ids) { for (const id of ids) delete items[id]; commit() },
  }
}
