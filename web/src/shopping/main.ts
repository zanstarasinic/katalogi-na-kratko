import { createApp } from 'vue'
import ShoppingList from './ShoppingList.vue'
import { LIST_ID, newListId } from './order'
import '../style.css'

// The list lives in the link: /shopping-list/#<id>. Opening the page without one reopens
// your last list on this device, or starts a new one.
const LAST = 'kk-seznam:zadnji'
let id = location.hash.slice(1)
if (!LIST_ID.test(id)) {
  const last = localStorage.getItem(LAST)
  id = last && LIST_ID.test(last) ? last : newListId()
  history.replaceState(null, '', `#${id}`)
}
localStorage.setItem(LAST, id)

// Someone pastes a different list link into the same tab.
addEventListener('hashchange', () => location.reload())

createApp(ShoppingList, { listId: id }).mount('#app')
