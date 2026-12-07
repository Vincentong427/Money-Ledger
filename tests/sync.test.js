import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeLedgers, mergeLedgerStates, parseLedgerState, sanitizeCloudLedger } from '../src/sync.js'

const record = (id, description, cents) => ({ id, description, cents, date: '2026-12-07', kind: 'expense', category: 'Other', source: 'Manual' })

test('merges a local ledger with a cloud copy by record id, keeping both sides and the cloud copy on conflicts', () => {
  const local = [record('a', 'Kopi Contoh', 2450), record('b', 'Groceries Contoh', 9670)]
  const cloud = [record('b', 'Groceries Contoh edited on phone', 9670), record('c', 'Salary Contoh', 100000)]
  const { merged } = mergeLedgers(local, cloud)
  assert.equal(merged.length, 3)
  const byId = new Map(merged.map((item) => [item.id, item]))
  assert.equal(byId.get('a').description, 'Kopi Contoh')
  assert.equal(byId.get('b').description, 'Groceries Contoh edited on phone')
  assert.equal(byId.get('c').description, 'Salary Contoh')
})

test('sanitizes cloud ledger records and drops malformed entries', () => {
  const valid = record('a', 'Kopi Contoh', 2450)
  const sanitized = sanitizeCloudLedger([
    valid,
    { id: 'b', description: 'no cents', date: '2026-12-07', kind: 'expense', category: 'Other', source: 'Manual', cents: '24.50' },
    null,
    { id: 'c', description: 'zero amount', date: '2026-12-07', kind: 'expense', category: 'Other', source: 'Manual', cents: 0 },
    'not an object',
  ])
  assert.deepEqual(sanitized, [valid])
  assert.deepEqual(sanitizeCloudLedger(null), [])
  assert.deepEqual(sanitizeCloudLedger('nope'), [])
})

test('a local deletion wins over the older cloud copy and survives a stale device syncing later', () => {
  const expense = record('a', 'Fictional receipt', 2450)
  const keep = record('b', 'Other transaction', 2100)
  const old = { records: [expense, keep], deletedIds: [] }
  const fresh = mergeLedgerStates({ records: [keep], deletedIds: ['a'] }, old)
  assert.deepEqual(fresh, { records: [keep], deletedIds: ['a'] })
  assert.deepEqual(mergeLedgerStates(old, fresh), fresh)
})

test('loads older ledgers and ignores records with saved deletion IDs', () => {
  const expense = record('a', 'Fictional receipt', 2450)
  assert.deepEqual(parseLedgerState(JSON.stringify([expense])), { records: [expense], deletedIds: [] })
  assert.deepEqual(parseLedgerState(JSON.stringify({ records: [expense], deletedIds: ['a', 'a', null] })),
    { records: [], deletedIds: ['a'] })
})
