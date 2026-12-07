// Multi-currency support: each record stores an amount in its own currency
// (cents, 1/100 units), plus the rate to the base currency captured at entry
// time. Totals convert through the per-record rate, so historical totals stay
// stable even if today's rate moves. Rates are user-entered; nothing is
// fetched from an external service, keeping the app offline-friendly.

export const currencies = ['MYR', 'SGD']
export const defaultRate = { MYR: 1, SGD: 3.30 } // 1 unit of currency -> MYR reference
const rateKey = 'ringgit-ledger.rates.v1'
const baseKey = 'ringgit-ledger.base.v1'

export function readRates(storage) {
  const saved = storage.getItem(rateKey)
  let parsed
  try { parsed = saved === null ? {} : JSON.parse(saved) } catch { parsed = {} }
  const rates = { ...defaultRate }
  for (const code of currencies) {
    const value = Number(parsed?.[code])
    if (Number.isFinite(value) && value > 0) rates[code] = value
  }
  return rates
}

export function writeRates(storage, rates) {
  const next = { ...readRates(storage) }
  for (const code of currencies) {
    const value = Number(rates?.[code])
    if (Number.isFinite(value) && value > 0) next[code] = value
  }
  storage.setItem(rateKey, JSON.stringify(next))
  return next
}

export function readBaseCurrency(storage) {
  const value = storage.getItem(baseKey)
  return currencies.includes(value) ? value : 'MYR'
}

export function writeBaseCurrency(storage, code) {
  if (currencies.includes(code)) storage.setItem(baseKey, code)
}

// Convert a record's cents into the base currency using the per-record rate
// when present, falling back to the stored global rate.
export function convertCents(cents, from, base, rates) {
  if (from === base) return cents
  const rate = Number(rates?.[from])
  const inverse = Number(rates?.[base])
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(inverse) || inverse <= 0) return cents
  const inMyr = cents * (from === 'MYR' ? 1 : rate)
  return base === 'MYR' ? Math.round(inMyr) : Math.round(inMyr / inverse)
}

export function recordCentsIn(record, base, rates) {
  const from = currencies.includes(record?.currency) ? record.currency : 'MYR'
  const cents = record?.cents
  if (!Number.isFinite(cents)) return 0
  const captured = Number(record.rateToBase)
  const rate = Number.isFinite(captured) && captured > 0 ? captured : null
  if (rate !== null) {
    // Captured rate is relative to MYR (1 unit of `from` -> rate MYR).
    if (base === 'MYR') return Math.round(cents * rate)
    const baseRate = base === 'MYR' ? 1 : Number(rates?.[base])
    if (Number.isFinite(baseRate) && baseRate > 0) return Math.round((cents * rate) / baseRate)
    return Math.round(cents * rate)
  }
  return convertCents(cents, from, base, rates)
}

export function currencySymbol(code) {
  return code === 'SGD' ? 'S$' : 'RM'
}

export function formatAmount(cents, code, base, rates) {
  if (code === base) {
    const formatter = new Intl.NumberFormat('en-MY', { style: 'currency', currency: code })
    return formatter.format(cents / 100)
  }
  const converted = recordCentsIn({ cents, currency: code }, base, rates)
  const formatter = new Intl.NumberFormat('en-MY', { style: 'currency', currency: base })
  return formatter.format(converted / 100)
}
