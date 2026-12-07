// Monthly fixed expenses (rent, insurance, subscriptions). A fixed expense
// is stored once and "posted" into the ledger as a normal transaction each
// month, carrying the id `fixed-<itemId>-<month>` so re-posting the same
// month is a no-op and cross-device sync treats it like any other record.

const storeKey = 'ringgit-ledger.fixed-expenses.v1'
const maxItems = 30
const maxNameLength = 40

export const currencies = ['MYR', 'SGD']

const validName = (name) => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= maxNameLength

export function normalizeFixedName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ')
}

export function readFixedExpenses(storage) {
  const saved = storage.getItem(storeKey)
  let list
  try { list = saved === null ? [] : JSON.parse(saved) } catch { return [] }
  if (!Array.isArray(list)) return []
  return list.filter((item) => item && typeof item === 'object' &&
    typeof item.id === 'string' && item.id.length > 0 &&
    validName(item.name) && Number.isSafeInteger(item.cents) && item.cents > 0 &&
    currencies.includes(item.currency))
}

export function addFixedExpense(storage, { name, cents, currency, category }) {
  const clean = normalizeFixedName(name)
  if (!validName(clean)) return { ok: false, reason: 'Enter a name between 1 and 40 characters.' }
  if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, reason: 'Enter an amount greater than zero.' }
  const code = currencies.includes(currency) ? currency : 'MYR'
  const list = readFixedExpenses(storage)
  if (list.length >= maxItems) return { ok: false, reason: 'The fixed expense list is full. Remove one first.' }
  const id = crypto.randomUUID()
  const item = { id, name: clean, cents, currency: code, category: typeof category === 'string' && category ? category : 'Bills' }
  list.push(item)
  storage.setItem(storeKey, JSON.stringify(list))
  return { ok: true, item }
}

export function removeFixedExpense(storage, id) {
  const list = readFixedExpenses(storage)
  const next = list.filter((item) => item.id !== id)
  if (next.length === list.length) return { ok: false, reason: 'This fixed expense is not in your list.' }
  storage.setItem(storeKey, JSON.stringify(next))
  return { ok: true }
}

export function monthlyFixedCents(items) {
  return items.reduce((total, item) => {
    if (item.currency !== 'MYR') return total
    return total + item.cents
  }, 0)
}

// The transaction record a fixed expense becomes when posted to a month.
export function postFixedExpense(item, month) {
  if (!/^\d{4}-\d{2}$/.test(month ?? '')) return null
  return {
    id: 'fixed-' + item.id + '-' + month,
    description: item.name,
    cents: item.cents,
    date: month + '-01',
    kind: 'expense',
    currency: item.currency,
    category: item.category ?? 'Bills',
    source: 'Fixed',
  }
}

// Which months is this item already posted for? Derived from existing records.
export function postedMonths(records, item) {
  const prefix = 'fixed-' + item.id + '-'
  return new Set(records.filter((record) => record.id.startsWith(prefix)).map((record) => record.id.slice(prefix.length, prefix.length + 7)))
}

// Post the item into the given month unless it already exists there.
export function applyFixedExpense(records, item, month, deletedIds = new Set()) {
  const entry = postFixedExpense(item, month)
  if (!entry || postedMonths(records, item).has(month)) return { records, added: false }

  // A deliberate re-post gets a new ID without reviving a deleted copy.
  const baseId = entry.id
  for (let revision = 1; deletedIds.has(entry.id); revision++) {
    entry.id = baseId + '-' + revision
  }
  return { records: [entry, ...records], added: true }
}
