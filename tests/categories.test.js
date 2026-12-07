import assert from 'node:assert/strict'
import test from 'node:test'
import { addCategory, allCategories, categoryInUse, readCustomCategories, removeCustomCategory } from '../src/categories.js'

const storage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  }
}

test('adds personal categories with validation and lists them after the built-ins', () => {
  const store = storage()
  assert.equal(addCategory(store, '  Education  ').ok, true)
  assert.equal(addCategory(store, 'Pets').ok, true)
  assert.deepEqual(allCategories(store).slice(-2), ['Education', 'Pets'])
  assert.equal(addCategory(store, 'education').ok, false)          // duplicate, case-insensitive
  assert.equal(addCategory(store, 'Food & drink').ok, false)       // collides with built-in
  assert.equal(addCategory(store, '   ').ok, false)                // blank
  assert.equal(addCategory(store, 'x'.repeat(25)).ok, false)       // too long
  assert.deepEqual(readCustomCategories(store), ['Education', 'Pets'])
})

test('removes only personal categories and reports categories in use by saved transactions', () => {
  const store = storage()
  addCategory(store, 'Education')
  assert.equal(removeCustomCategory(store, 'Bills').ok, false)             // built-in stays
  assert.equal(removeCustomCategory(store, 'Education').ok, true)
  assert.deepEqual(readCustomCategories(store), [])
  assert.equal(removeCustomCategory(store, 'Education').ok, false)         // already gone
  addCategory(store, 'Pets')
  const ledger = [{ description: 'Cat food', cents: 500, date: '2026-12-07', kind: 'expense', category: 'Pets', source: 'Manual' }]
  assert.equal(categoryInUse(ledger, 'Pets'), true)
  assert.equal(categoryInUse(ledger, 'Education'), false)
})

test('ignores corrupted stored category lists instead of crashing', () => {
  const store = storage()
  store.setItem('ringgit-ledger.categories.v1', '{"not":"an array"}')
  assert.deepEqual(readCustomCategories(store), [])
  store.setItem('ringgit-ledger.categories.v1', '["ok", 5, null, " "]')
  assert.deepEqual(readCustomCategories(store), ['ok'])
})
