import assert from 'node:assert/strict'
import test from 'node:test'
import { markRecordEdited, mergeLedgers, mergeLedgerStates, parseLedgerState, sanitizeCloudLedger } from '../src/sync.js'

const record = (id, description, cents) => ({ id, description, cents, date: '2026-12-07', kind: 'expense', category: 'Other', source: 'Manual' })

test('merges records by id and keeps the cloud copy for a legacy conflict', () => {
  const local = [record('a', 'Kopi Contoh', 2450), record('b', 'Groceries Contoh', 9670)]
  const cloud = [record('b', 'Groceries Contoh edited on phone', 9670), record('c', 'Salary Contoh', 100000)]
  const { merged } = mergeLedgers(local, cloud)
  assert.equal(merged.length, 3)
  const byId = new Map(merged.map((item) => [item.id, item]))
  assert.equal(byId.get('a').description, 'Kopi Contoh')
  assert.equal(byId.get('b').description, 'Groceries Contoh edited on phone')
  assert.equal(byId.get('c').description, 'Salary Contoh')
})

test('sync preserves an edit against an older cloud copy and a stale device', () => {
  const original = record('a', 'Fictional lunch', 2450)
  const old = { records: [original], deletedIds: [] }
  const edited = markRecordEdited({ ...original, cents: 2600, category: 'Food & drink' }, original, 100)
  const fresh = { records: [edited], deletedIds: [] }

  assert.deepEqual(mergeLedgerStates(fresh, old), fresh)
  assert.deepEqual(mergeLedgerStates(old, fresh), fresh)
  assert.deepEqual(sanitizeCloudLedger(fresh.records), [edited])
})

test('successive edits advance the timestamp even when the device clock is behind', () => {
  const original = { ...record('a', 'Fictional lunch', 2450), updatedAt: 100 }
  const edited = markRecordEdited({ ...original, description: 'Fictional dinner' }, original, 90)

  assert.equal(edited.updatedAt, 101)
  assert.deepEqual(mergeLedgers([edited], [original]).merged, [edited])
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
  const expense = { ...record('a', 'Fictional receipt', 2450), updatedAt: 100 }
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
