// Firebase web app configuration. Replace the placeholders below with the
// values from your Firebase console (Project settings → General → Your apps).
// With placeholders left in place, the app stays fully local and sign-in is
// hidden, so the published demo keeps its original privacy behaviour.
export const firebaseConfig = {
  apiKey: 'REPLACE_WITH_YOUR_API_KEY',
  authDomain: 'REPLACE_WITH_YOUR_PROJECT.firebaseapp.com',
  projectId: 'REPLACE_WITH_YOUR_PROJECT_ID',
  storageBucket: 'REPLACE_WITH_YOUR_PROJECT.appspot.com',
  messagingSenderId: 'REPLACE_WITH_YOUR_SENDER_ID',
  appId: 'REPLACE_WITH_YOUR_APP_ID',
}

export const firebaseEnabled = !Object.values(firebaseConfig).some((value) => String(value).startsWith('REPLACE_WITH_'))
