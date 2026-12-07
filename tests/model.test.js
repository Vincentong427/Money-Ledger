import assert from 'node:assert/strict'
import test from 'node:test'
import Papa from 'papaparse'
import { redactLedgerDescription } from '../src/privacy.js'
globalThis.Papa = Papa
const { exportStatement, parseDate, parseMoney, readReceipt, readStatement, similarTransaction } = await import('../src/model.js')

test('validates MYR amounts and Malaysian date formats without rounding', () => {
  assert.equal(parseMoney('RM 1,200.05'), 120005)
  assert.equal(parseMoney('MYR -24.50'), -2450)
  assert.equal(parseMoney('SGD 24.50'), null)
  assert.equal(parseMoney('24.507'), null)
  assert.equal(parseDate('07 Disember 2026'), '2026-12-07')
  assert.equal(parseDate('07/12/2026'), '2026-12-07')
  assert.equal(parseDate('31/02/2026'), '')
})

test('reads a receipt total without confusing it with balance or fees', () => {
  const result = readReceipt('TNG eWallet\nPayment successful\nTotal paid: RM 24.50\nBalance: RM 149.50\nMerchant: Kopi Contoh\nDate: 07 Dec 2026')
  assert.deepEqual(result, { amount: '24.50', date: '2026-12-07', description: 'Kopi Contoh', kind: 'expense', category: 'Food & drink', source: 'TNG', pending: false, foreignCurrency: false })
  assert.equal(readReceipt('TNG Reload\nAmount: RM 50.00').kind, 'transfer')
  assert.equal(readReceipt('DuitNow\nPayment received\nReceived from: Example Employer').kind, 'income')
  assert.equal(readReceipt('Payment successful\nAmount: SGD 24.50').amount, '')
  assert.equal(readReceipt('Status: Pending').pending, true)
  assert.equal(readReceipt('RM 15.00\nRM 20.00').amount, '')
})

test('imports quoted statements with separate debit and credit', () => {
  const { records, skipped } = readStatement('Date,Description,Debit,Credit\n07/12/2026,"Kopi, Muar",24.50,\n2026-12-07,Salary,,1000.00\nwrong,Bad,55.00,')
  assert.equal(skipped, 1)
  assert.deepEqual(records.map((x) => [x.description, x.cents, x.kind]), [['Kopi, Muar', 2450, 'expense'], ['Salary', 100000, 'income']])
})

test('retains transfer type and IDs across a CSV backup round trip', () => {
  const original = readStatement('Date,Description,Amount,Type\n2026-12-07,TNG reload,50.00,transfer').records[0]
  const restored = readStatement(exportStatement([original])).records[0]
  assert.deepEqual(restored, original)
  assert.ok(similarTransaction(original, { ...restored, description: 'TNG  RELOAD' }))
  assert.ok(!similarTransaction(original, { ...restored, kind: 'expense' }))
  assert.match(exportStatement([{ ...original, description: '=1+1' }]), /"'=1\+1"/)
})

test('removes labeled and grouped account identifiers but keeps ordinary merchant text and dates', () => {
  assert.equal(redactLedgerDescription('7-Eleven, 07/12/2026, amount RM 45.20'), '7-Eleven, 07/12/2026, amount RM 45.20')
  assert.equal(redactLedgerDescription(null), '')
  assert.equal(redactLedgerDescription('Coffee Payment reference: AB123XZ'), 'Coffee [redacted]')
  assert.equal(redactLedgerDescription('Bil No. Akaun: 1234 5678'), 'Bil [redacted]')
  assert.equal(redactLedgerDescription('Contoh 4200-1111-2222-3333'), 'Contoh [redacted]')
})

test('redacts statement descriptions before import preview or storage', () => {
  const result = readStatement('Date,Description,Amount,Type\n2026-12-07,Contoh 018888888888,5.00,expense')
  assert.equal(result.records[0].description, 'Contoh [redacted]')
})
