// Firebase web config for the shared shopping list.
//
// Paste the object from Firebase console → Project settings → Your apps → Web app.
// These values are public by design (they identify the project, they are not secrets);
// access is controlled by database.rules.json in the repository root.
//
// While this is null the list still works, but it is saved only in this browser.
import type { FirebaseOptions } from 'firebase/app'

export const firebaseConfig: FirebaseOptions | null = {
  apiKey: 'AIzaSyA9tE8EMo-EgJUAxpacpG8GKWMUZsC0lY8',
  authDomain: 'katalogi-na-kratko-seznam.firebaseapp.com',
  databaseURL: 'https://katalogi-na-kratko-seznam-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'katalogi-na-kratko-seznam',
  appId: '1:435286139549:web:020eb982ac9179326f2a74',
}
