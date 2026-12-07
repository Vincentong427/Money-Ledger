// Firebase-backed account sync. The SDK loads from the gstatic CDN as ES
// modules via dynamic import() — firebase@13 ships ESM there, so classic
// script tags would expose no globals. Nothing here runs unless a Firebase
// project is configured and the user opens sign-in.
import { firebaseConfig } from './firebase-config.js'
import { mergeLedgerStates, sanitizeCloudLedger, sanitizeDeletedIds } from './sync.js'

const VERSION = '13.4.0'
const module = (name) => import(`https://www.gstatic.com/firebasejs/${VERSION}/firebase-${name}.js`)

let authApi
let firestoreApi

async function loadSdk() {
  if (authApi) return { authApi, firestoreApi }
  const [app, auth, firestore] = await Promise.all([module('app'), module('auth'), module('firestore')])
  const firebaseApp = app.initializeApp(firebaseConfig)
  authApi = auth.getAuth(firebaseApp)
  firestoreApi = firestore
  return { authApi, firestoreApi }
}

// Account state changes are delivered to the app through this handler.
let onAccountChange = () => {}
export function setAccountHandler(handler) {
  onAccountChange = handler
}

const cloudDocPath = (uid) => ['ledgers', uid, 'private', 'transactions']

export async function syncNow(user, local) {
  const { firestoreApi } = await loadSdk()
  const { getFirestore, doc, runTransaction } = firestoreApi
  const store = getFirestore()
  const ref = doc(store, ...cloudDocPath(user.uid))

  return runTransaction(store, async (transaction) => {
    const snapshot = await transaction.get(ref)
    const saved = snapshot.data() ?? {}
    const cloud = {
      records: sanitizeCloudLedger(saved.records),
      deletedIds: sanitizeDeletedIds(saved.deletedIds),
    }
    const merged = mergeLedgerStates(local, cloud)
    if (JSON.stringify(merged) !== JSON.stringify(cloud)) {
      transaction.set(ref, { ...merged, savedAt: Date.now() }, { merge: true })
    }
    return merged
  })
}

export async function signIn(email, password) {
  const { authApi } = await loadSdk()
  const { signInWithEmailAndPassword } = await module('auth')
  return signInWithEmailAndPassword(authApi, email, password)
}

export async function signUp(email, password) {
  const { authApi } = await loadSdk()
  const { createUserWithEmailAndPassword } = await module('auth')
  return createUserWithEmailAndPassword(authApi, email, password)
}

export async function signOutAccount() {
  const { authApi } = await loadSdk()
  const { signOut } = await module('auth')
  await signOut(authApi)
}

export function watchAccount(onChange) {
  // Wire Firebase's observer lazily: the app calls this only when a Firebase
  // project is configured, so an unconfigured deployment never loads the SDK.
  setAccountHandler(onChange)
  return {
    async start() {
      const { authApi } = await loadSdk()
      const { onAuthStateChanged } = await module('auth')
      onAuthStateChanged(authApi, (user) => onAccountChange(user))
    },
  }
}
