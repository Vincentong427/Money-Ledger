// Firebase web app configuration for the money-ledger project.
// With placeholders left in place, the app stays fully local and sign-in is
// hidden, so the published demo keeps its original privacy behaviour.
export const firebaseConfig = {
  apiKey: 'AIzaSyDu131KG1bE8TZSBtKJOzjOyY-IDxtN3VI',
  authDomain: 'money-ledger-6adca.firebaseapp.com',
  projectId: 'money-ledger-6adca',
  storageBucket: 'money-ledger-6adca.firebasestorage.app',
  messagingSenderId: '453398622057',
  appId: '1:453398622057:web:3892a52acc096855f917f8',
}

export const firebaseEnabled = !Object.values(firebaseConfig).some((value) => String(value).startsWith('REPLACE_WITH_'))
