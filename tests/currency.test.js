import assert from 'node:assert/strict'
import test from 'node:test'
import { convertCents, readBaseCurrency, readRates, recordCentsIn, writeBaseCurrency, writeRates } from '../src/currency.js'

const storage = () => {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  }
}

test('converts SGD cents to MYR and back using stored or captured rates', () => {
  const rates = { MYR: 1, SGD: 3.30 }
  assert.equal(convertCents(1000, 'SGD', 'MYR', rates), 3300)
  assert.equal(convertCents(3300, 'MYR', 'SGD', rates), 1000)
  // Captured per-record rate wins over the global rate.
  assert.equal(recordCentsIn({ cents: 1000, currency: 'SGD', rateToBase: 3.32 }, 'MYR', rates), 3320)
  // Records without a captured rate fall back to the global rate.
  assert.equal(recordCentsIn({ cents: 1000, currency: 'SGD' }, 'MYR', rates), 3300)
  // Unknown currency is treated as MYR.
  assert.equal(recordCentsIn({ cents: 500, currency: 'USD' }, 'MYR', rates), 500)
})

test('stores base currency and rates in storage with validation', () => {
  const store = storage()
  assert.equal(readBaseCurrency(store), 'MYR')
  writeBaseCurrency(store, 'SGD')
  assert.equal(readBaseCurrency(store), 'SGD')
  writeBaseCurrency(store, 'USD')
  assert.equal(readBaseCurrency(store), 'SGD')
  writeRates(store, { SGD: 3.45 })
  assert.equal(readRates(store).SGD, 3.45)
  writeRates(store, { SGD: -1 })
  assert.equal(readRates(store).SGD, 3.45)
})
