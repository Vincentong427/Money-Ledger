import assert from 'node:assert/strict'
import test from 'node:test'
import { calculate } from '../src/calculator.js'

test('calculates all four operations with standard precedence', () => {
  assert.equal(calculate('2 + 3'), '5')
  assert.equal(calculate('3 − 5'), '-2')
  assert.equal(calculate('4 × 5'), '20')
  assert.equal(calculate('9 ÷ 4'), '2.25')
  assert.equal(calculate('2 + 3 * 4 - 8 / 2'), '10')
  assert.equal(calculate('12 / 3 / 2'), '2')
})

test('handles decimals and signed operands, and rejects incomplete or undefined calculations', () => {
  assert.equal(calculate('0.1 + 0.2'), '0.3')
  assert.equal(calculate('-.5 × −4'), '2')
  assert.throws(() => calculate('9 / 0'), /divide by zero/)
  assert.throws(() => calculate('2 +'), /Enter a calculation/)
  assert.throws(() => calculate('2 ** 3'), /Enter a calculation/)
  assert.throws(() => calculate('1 2'), /between numbers/)
})
