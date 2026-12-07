import assert from 'node:assert/strict'
import test from 'node:test'
import { addFixedExpense, applyFixedExpense, monthlyFixedCents, postFixedExpense, postedMonths, readFixedExpenses, removeFixedExpense } from '../src/recurring.js'

const storage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  }
}

test('adds and removes fixed expenses with validation', () => {
  const store = storage()
  const rent = addFixedExpense(store, { name: '  House rental ', cents: 120000, currency: 'MYR', category: 'Bills' })
  assert.equal(rent.ok, true)
  assert.equal(rent.item.name, 'House rental')
  const insurance = addFixedExpense(store, { name: 'Medical insurance', cents: 35000, currency: 'MYR', category: 'Health' })
  assert.equal(insurance.ok, true)
  assert.equal(addFixedExpense(store, { name: '', cents: 100, currency: 'MYR' }).ok, false)
  assert.equal(addFixedExpense(store, { name: 'Bad', cents: 0, currency: 'MYR' }).ok, false)
  assert.equal(addFixedExpense(store, { name: 'Bad', cents: -5, currency: 'MYR' }).ok, false)
  assert.deepEqual(readFixedExpenses(store).map((item) => item.name), ['House rental', 'Medical insurance'])
  assert.equal(removeFixedExpense(store, rent.item.id).ok, true)
  assert.equal(removeFixedExpense(store, rent.item.id).ok, false)
  assert.equal(readFixedExpenses(store).length, 1)
})

test('posts a fixed expense into a month once, with a stable record id', () => {
  const store = storage()
  const rent = addFixedExpense(store, { name: 'House rental', cents: 120000, currency: 'MYR', category: 'Bills' }).item
  const entry = postFixedExpense(rent, '2026-12')
  assert.deepEqual(
    { id: entry.id, description: entry.description, cents: entry.cents, date: entry.date, kind: entry.kind, currency: entry.currency, category: entry.category, source: entry.source },
    { id: 'fixed-' + rent.id + '-2026-12', description: 'House rental', cents: 120000, date: '2026-12-01', kind: 'expense', currency: 'MYR', category: 'Bills', source: 'Fixed' },
  )
  assert.equal(postFixedExpense(rent, 'December'), null)

  const first = applyFixedExpense([], rent, '2026-12')
  assert.equal(first.added, true)
  assert.equal(first.records.length, 1)
  const second = applyFixedExpense(first.records, rent, '2026-12')
  assert.equal(second.added, false)
  assert.equal(second.records.length, 1)
  const january = applyFixedExpense(first.records, rent, '2027-01')
  assert.equal(january.added, true)
  assert.equal(january.records.length, 2)

  const months = postedMonths(january.records, rent)
  assert.ok(months.has('2026-12') && months.has('2027-01') && !months.has('2027-02'))
})

test('monthly fixed totals sum only MYR items and corrupted storage is ignored', () => {
  const store = storage()
  addFixedExpense(store, { name: 'House rental', cents: 120000, currency: 'MYR', category: 'Bills' })
  addFixedExpense(store, { name: 'SGD insurance', cents: 80000, currency: 'SGD', category: 'Health' })
  assert.equal(monthlyFixedCents(readFixedExpenses(store)), 120000)
  store.setItem('ringgit-ledger.fixed-expenses.v1', 'not json')
  assert.deepEqual(readFixedExpenses(store), [])
  store.setItem('ringgit-ledger.fixed-expenses.v1', '[{"id":"x"}]')
  assert.deepEqual(readFixedExpenses(store), [])
})

test('re-posting a deleted fixed expense creates a fresh ID for the same month', () => {
  const rent = addFixedExpense(storage(), { name: 'Fictional rental', cents: 120000, currency: 'MYR', category: 'Bills' }).item
  const month = '2026-12'
  const deleted = new Set([postFixedExpense(rent, month).id])
  const retry = applyFixedExpense([], rent, month, deleted)
  assert.equal(retry.added, true)
  assert.ok(!deleted.has(retry.records[0].id))
  assert.ok(postedMonths(retry.records, rent).has(month))
  assert.equal(applyFixedExpense(retry.records, rent, month, deleted).added, false)
})
