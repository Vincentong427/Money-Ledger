import assert from 'node:assert/strict'
import test from 'node:test'
import Papa from 'papaparse'
import { redactLedgerDescription } from '../src/privacy.js'
globalThis.Papa = Papa
const { bankReceiptCurrencyLine, combineReceiptReads, exportStatement, parseDate, parseMoney, readReceipt, readStatement, savedMerchantCategory, similarTransaction } = await import('../src/model.js')

test('validates MYR and SGD amounts and Malaysian date formats without rounding', () => {
  assert.deepEqual(parseMoney('RM 1,200.05'), { cents: 120005, currency: 'MYR' })
  assert.deepEqual(parseMoney('MYR -24.50'), { cents: -2450, currency: 'MYR' })
  assert.deepEqual(parseMoney('SGD 24.50'), { cents: 2450, currency: 'SGD' })
  assert.deepEqual(parseMoney('S$12.00'), { cents: 1200, currency: 'SGD' })
  assert.deepEqual(parseMoney('24.507'), null)
  assert.equal(parseDate('07 Disember 2026'), '2026-12-07')
  assert.equal(parseDate('07/12/2026'), '2026-12-07')
  assert.equal(parseDate('31/02/2026'), '')
})

test('reads a receipt total without confusing it with balance or fees', () => {
  const result = readReceipt('TNG eWallet\nPayment successful\nTotal paid: RM 24.50\nBalance: RM 149.50\nMerchant: Kopi Contoh\nDate: 07 Dec 2026')
  assert.deepEqual(result, { amount: '24.50', currency: 'MYR', date: '2026-12-07', description: 'Kopi Contoh', kind: 'expense', category: 'Food & drink', source: 'TNG', pending: false, foreignCurrency: false, conflicts: [] })
  assert.equal(readReceipt('TNG Reload\nAmount: RM 50.00').kind, 'transfer')
  assert.equal(readReceipt('DuitNow\nPayment received\nReceived from: Example Employer').kind, 'income')
  assert.equal(readReceipt('Payment successful\nAmount: SGD 24.50').amount, '24.50')
  assert.equal(readReceipt('Payment successful\nAmount: SGD 24.50').currency, 'SGD')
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

test('reads a DuitNow QR bank screenshot with a compact restaurant name and signed ringgit amount', () => {
  const receipt = [
    'Other expenses', '02 Dec 2026, 6:19pm', 'DUITNOW QR',
    'RESTORANCONTOHMUAR O* QR12345678', '−RM 18.20',
    'Payment', 'SAVING ACCOUNT', '**** **** 1234',
  ].join('\n')
  assert.deepEqual(readReceipt(receipt), {
    amount: '18.20', currency: 'MYR', date: '2026-12-02', kind: 'expense', description: 'RESTORAN CONTOHMUAR',
    category: 'Food & drink', source: 'Bank', pending: false, foreignCurrency: false, conflicts: [],
  })
  assert.equal(parseMoney('-RM 18.20').cents, -1820)
  assert.equal(parseMoney('RM − 18.20').cents, -1820)
  assert.equal(parseMoney('+MYR 18.20').cents, 1820)
  assert.equal(parseMoney('-RM -18.20'), null)
})

test('recognizes an inline bank merchant and withholds a description made only of account metadata', () => {
  const credit = readReceipt('DuitNow QR\nReceived from: Example Employer\n+ MYR 80.00')
  assert.equal(credit.kind, 'income')
  assert.equal(credit.amount, '80.00')
  assert.equal(readReceipt('DUIT NOW QR Café Contoh\n-RM9.00').category, 'Food & drink')
  assert.equal(readReceipt('DUITNOW QR\nO* QR12345678\nSAVING ACCOUNT 4321\n-RM 9.00').description, '')
  assert.equal(readReceipt('Example Bank\nTotal paid\nAvailable balance RM 23.40').amount, '')
})

test('uses merchant cues from shop receipt headings and leaves unfamiliar stores editable as Other', () => {
  const expense = readReceipt('KEDAI MAKAN CONTOH\nTarikh: 3 Dis 2026\nJumlah bayaran RM 23.40\nBayaran berjaya')
  assert.equal(expense.description, 'KEDAI MAKAN CONTOH')
  assert.equal(expense.date, '2026-12-03')
  assert.equal(expense.category, 'Food & drink')
  assert.equal(readReceipt('DUITNOW QR\nCONTOH STATIONERY\n-RM 7.50').category, 'Other')
  const unsigned = readReceipt('Restoran Contoh\nTotal RM 12.00')
  assert.equal(unsigned.kind, '')
  assert.equal(unsigned.category, 'Food & drink')
  assert.equal(readReceipt('Example Bank\nTransfer amount:\nPayment details\n-RM 23.40').amount, '23.40')
})

test('a second layout can fill a missing field without discarding the first scan', () => {
  const first = readReceipt('Payment successful\nMerchant: Café Contoh\nDate: 07 Dec 2026')
  const second = readReceipt('Total paid: RM 18.60\nMerchant: CafeContoh')
  const draft = combineReceiptReads(first, second)
  assert.equal(draft.description, 'Café Contoh')
  assert.equal(draft.date, '2026-12-07')
  assert.equal(draft.amount, '18.60')
  assert.equal(draft.kind, 'expense')
  assert.equal(draft.category, 'Food & drink')
  assert.deepEqual(draft.conflicts, [])
})

test('conflicting amounts and dates need confirmation, even if another layout reads just one candidate', () => {
  const first = readReceipt('RM 18.60\nRM 31.75\n07 Dec 2026')
  const second = readReceipt('Total: RM 18.60\n08 Dec 2026')
  const draft = combineReceiptReads(first, second)
  assert.equal(draft.amount, '')
  assert.equal(draft.date, '')
  assert.deepEqual(draft.conflicts, ['amount', 'date'])

  // SGD is now supported: RM vs SGD is an amount conflict, not a foreign-currency flag.
  const mixed = combineReceiptReads(readReceipt('Total: RM 18.60'), readReceipt('Total: SGD 18.60'))
  assert.equal(mixed.amount, '')
  assert.equal(mixed.foreignCurrency, false)
  assert.ok(mixed.conflicts.includes('amount'))
})

test('reads a Singapore receipt with an S$ total and keeps the SGD currency through the draft', () => {
  const scan = readReceipt('Payment successful\nTotal paid: S$ 12.80\nMerchant: Kopi Contoh SG\nDate: 07 Dec 2026')
  assert.equal(scan.amount, '12.80')
  assert.equal(scan.currency, 'SGD')
  assert.equal(scan.foreignCurrency, false)
  const draft = combineReceiptReads(scan, readReceipt('Total: S$12.80'))
  assert.equal(draft.amount, '12.80')
  assert.equal(draft.currency, 'SGD')
})

test('reads the account charge and displayed date on a cross-currency card transaction', () => {
  const receipt = [
    'Transaction details X', 'SGD 5.64', 'Yesterday, 9 Dec 2026', 'Settled',
    'Description', 'UMC-S CAUSEWAYLINK-HQ JO MYS 07DEC', 'MYR17.25',
    'Purchase date: 07 Dec 2026', 'Transaction Type', 'Point-of-Sale Transaction', 'POS',
    "You may see more details like the", "merchant's name, logo and category",
  ].join('\n')
  assert.deepEqual(readReceipt(receipt), {
    amount: '5.64', currency: 'SGD', date: '2026-12-09', description: 'Causeway Link',
    kind: 'expense', category: 'Transport', source: 'Bank', pending: false, foreignCurrency: false, conflicts: [],
  })

  const unclear = receipt.replace('SGD 5.64', 'seo 5.64')
  assert.equal(bankReceiptCurrencyLine(unclear), 'seo 5.64')
  assert.equal(readReceipt(unclear).amount, '')
  assert.equal(bankReceiptCurrencyLine(receipt), '')
  assert.equal(combineReceiptReads(readReceipt(unclear), readReceipt(receipt)).currency, 'SGD')
})

test('prefers the displayed transit merchant to card statement codes', () => {
  const receipt = [
    'Transaction details', 'SMRT Buses / trains', 'SGD 18.60', 'Tuesday, 8 Dec 2026', 'Settled',
    'Description', 'UMC-S BUS/MRT 000123456 SI SGP 29NOV',
    'Transaction Type', 'Point-of-Sale Transaction', 'POS', 'Category', 'Transportation',
  ].join('\n')
  assert.deepEqual(readReceipt(receipt), {
    amount: '18.60', currency: 'SGD', date: '2026-12-08', description: 'SMRT Buses / trains',
    kind: 'expense', category: 'Transport', source: 'Bank', pending: false, foreignCurrency: false, conflicts: [],
  })
  assert.equal(readReceipt(receipt.replace('SGD 18.60', 'USD 18.60')).foreignCurrency, true)
  assert.equal(bankReceiptCurrencyLine('Some receipt\nsep 18.60'), '')
})

test('does not guess the currency when two receipt totals have the same number', () => {
  const receipt = readReceipt('RM 18.60\nSGD 18.60')
  assert.equal(receipt.amount, '')
  assert.deepEqual(receipt.conflicts, ['amount'])
})

test('round-trips SGD records with currency and rate through CSV export and import', () => {
  const records = [{
    id: '01234567-89ab-cdef-0123-456789abcdef', date: '2026-12-07', description: 'Kopi Contoh SG',
    cents: 1280, kind: 'expense', currency: 'SGD', rateToBase: 3.32, category: 'Food & drink', source: 'Manual',
  }]
  const csv = exportStatement(records)
  assert.match(csv, /SGD/)
  assert.match(csv, /3\.32/)
  const restored = readStatement(csv).records[0]
  assert.equal(restored.currency, 'SGD')
  assert.equal(restored.rateToBase, 3.32)
  assert.equal(restored.cents, 1280)
  // Legacy MYR rows without a currency column still import as MYR.
  assert.equal(readStatement('Date,Description,Amount,Type\n2026-12-07,Kopi,24.50,expense').records[0].currency, 'MYR')
})

test('reuses a consistent saved category for the same merchant and transaction type', () => {
  const ledger = [
    { description: 'Café Contoh', kind: 'expense', category: 'Shopping' },
    { description: 'Cafe-Contoh', kind: 'expense', category: 'Shopping' },
    { description: 'Café Contoh', kind: 'income', category: 'Salary' },
  ]
  assert.equal(savedMerchantCategory(ledger, 'CAFECONTOH', 'expense'), 'Shopping')
  assert.equal(savedMerchantCategory(ledger, 'Cafe Contoh', 'income'), 'Salary')
  assert.equal(savedMerchantCategory(ledger, 'Cafe Contoh Muar', 'expense'), '')
  assert.equal(savedMerchantCategory(ledger, 'Cafe Contoh', ''), '')
  assert.equal(savedMerchantCategory([...ledger, { description: 'Cafe Contoh', kind: 'expense', category: 'Food & drink' }], 'CAFECONTOH', 'expense'), '')
})
