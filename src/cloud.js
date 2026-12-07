// Firebase-backed account sync. The SDK is loaded from the gstatic CDN as
// classic scripts, so the static GitHub Pages build needs no bundler; the
// modules attach to window.firebase and this layer imports them lazily.
import { firebaseConfig } from './firebase-config.js'
import { mergeLedgers, sanitizeCloudLedger } from './sync.js'

const sdk = (name) => `https://www.gstatic.com/firebasejs/13.4.0/${name}.js`

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load ' + src))
    document.head.append(script)
  })
}

const loaded = new Map()

async function loadSdk() {
  if (window.firebase?.app?.initialized) return window.firebase
  await Promise.all([
    loadScript(sdk('firebase-app')),
    loadScript(sdk('firebase-auth')),
    loadScript(sdk('firebase-firestore')),
  ])
  // The classic-script CDN build registers each module under
  // window.firebase.<module> once loaded; initializeApp is idempotent.
  const app = window.firebase.app.initializeApp(firebaseConfig)
  window.firebase.auth = window.firebase.auth ?? {}
  window.firebase.firestore = window.firebase.firestore ?? {}
  loaded.set('app', app)
  return window.firebase
}

// Account state changes are delivered to the app through this handler.
let onAccountChange = () => {}
export function setAccountHandler(handler) {
  onAccountChange = handler
}

// Progress messages keep the UI honest without leaking internal detail.
let onSyncMessage = () => {}
export function setSyncMessageHandler(handler) {
  onSyncMessage = handler
}

const cloudDocPath = (uid) => ['ledgers', uid, 'private', 'transactions']

async function readCloudLedger(uid) {
  const { getFirestore, doc, getDoc } = window.firebase.firestore
  const store = getFirestore()
  const snapshot = await getDoc(doc(store, ...cloudDocPath(uid)))
  return sanitizeCloudLedger(snapshot.exists() ? snapshot.data().records : [])
}

async function writeCloudLedger(uid, records) {
  const { getFirestore, doc, setDoc } = window.firebase.firestore
  const store = getFirestore()
  await setDoc(doc(store, ...cloudDocPath(uid)), { records, savedAt: Date.now() })
}

// Pull remote changes, merge with the caller's local copy, and push the
// result. Returns the merged ledger so the caller can adopt it.
export async function syncNow(user, localRecords) {
  const cloudRecords = await readCloudLedger(user.uid)
  const { merged } = mergeLedgers(localRecords, cloudRecords)
  if (JSON.stringify(merged) !== JSON.stringify(cloudRecords)) {
    await writeCloudLedger(user.uid, merged)
  }
  return merged
}

export async function signIn(email, password) {
  const fb = await loadSdk()
  const { getAuth, signInWithEmailAndPassword } = fb.auth
  return signInWithEmailAndPassword(getAuth(), email, password)
}

export async function signUp(email, password) {
  const fb = await loadSdk()
  const { getAuth, createUserWithEmailAndPassword } = fb.auth
  return createUserWithEmailAndPassword(getAuth(), email, password)
}

export async function signOutAccount() {
  const fb = await loadSdk()
  const { getAuth, signOut } = fb.auth
  await signOut(getAuth())
}

export function watchAccount(onChange) {
  // Wire Firebase's observer lazily: the app calls this only when sign-in is
  // used, so an unconfigured deployment never loads the SDK at all.
  setAccountHandler(onChange)
  return {
    async start() {
      const fb = await loadSdk()
      const { getAuth, onAuthStateChanged } = fb.auth
      onAuthStateChanged(getAuth(), (user) => onAccountChange(user))
    },
  }
}
