// Firebase-backed account sync. The SDK loads from the gstatic CDN as ES
// modules via dynamic import() — firebase@13 ships ESM there, so classic
// script tags would expose no globals. Nothing here runs unless a Firebase
// project is configured and the user opens sign-in.
import { firebaseConfig } from './firebase-config.js'
import { mergeLedgers, sanitizeCloudLedger } from './sync.js'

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

async function readCloudLedger(firestoreApi, uid) {
  const { getFirestore, doc, getDoc } = firestoreApi
  const store = getFirestore()
  const snapshot = await getDoc(doc(store, ...cloudDocPath(uid)))
  return sanitizeCloudLedger(snapshot.exists() ? snapshot.data().records : [])
}

async function writeCloudLedger(firestoreApi, uid, records) {
  const { getFirestore, doc, setDoc } = firestoreApi
  const store = getFirestore()
  await setDoc(doc(store, ...cloudDocPath(uid)), { records, savedAt: Date.now() })
}

// Pull remote changes, merge with the caller's local copy, and push the
// result. Returns the merged ledger so the caller can adopt it.
export async function syncNow(user, localRecords) {
  const { firestoreApi } = await loadSdk()
  const cloudRecords = await readCloudLedger(firestoreApi, user.uid)
  const { merged } = mergeLedgers(localRecords, cloudRecords)
  if (JSON.stringify(merged) !== JSON.stringify(cloudRecords)) {
    await writeCloudLedger(firestoreApi, user.uid, merged)
  }
  return merged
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
