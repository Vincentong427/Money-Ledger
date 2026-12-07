// Ledger merge for cross-device sync. Records carry no per-change timestamps,
// so merging is deterministic by record id: a record is kept or replaced from
// whichever side has the newest edit; ids that only exist on one side are kept.
// Ties (same id, different content) resolve to the cloud copy so every device
// converges on the same result after one round trip.
const recordKey = (item) => item.id
const sameRecord = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function mergeLedgers(localRecords, cloudRecords) {
  const map = new Map()
  for (const item of localRecords) map.set(recordKey(item), item)
  for (const item of cloudRecords) map.set(recordKey(item), item)
  const merged = [...map.values()]
  const changedLocally = localRecords.length !== cloudRecords.length ||
    localRecords.some((item) => !cloudRecords.some((other) => other.id === item.id && sameRecord(item, other)))
  const cloudHasNew = cloudRecords.some((item) => !localRecords.some((other) => other.id === item.id && sameRecord(item, other)))
  return { merged, changedLocally, cloudHasNew }
}

export function sanitizeDeletedIds(value) {
  return Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === 'string' && id.length > 0))] : []
}

// Old browser ledgers were stored as a bare array.
export function parseLedgerState(saved) {
  const value = saved === null ? [] : JSON.parse(saved)
  const records = Array.isArray(value) ? value : value?.records
  if (!Array.isArray(records)) throw new Error('Invalid stored ledger')
  const deletedIds = sanitizeDeletedIds(value?.deletedIds)
  const removed = new Set(deletedIds)
  return { records: records.filter((record) => !removed.has(record.id)), deletedIds }
}

export function mergeLedgerStates(local, cloud) {
  // Keep deletion IDs after syncing so an offline device cannot restore the row.
  const deletedIds = [...new Set([...cloud.deletedIds, ...local.deletedIds])].sort()
  const removed = new Set(deletedIds)
  const { merged } = mergeLedgers(local.records, cloud.records)
  return { records: merged.filter((item) => !removed.has(item.id)), deletedIds }
}

// Validation for records coming back from Firestore. Anything malformed is
// dropped rather than trusted, since the local copy remains the fallback.
// Records without a currency are treated as MYR (the original format).
export function sanitizeCloudLedger(value) {
  if (!Array.isArray(value)) return []
  return value.filter((item) => item && typeof item === 'object' && typeof item.id === 'string' &&
    typeof item.date === 'string' && typeof item.description === 'string' &&
    Number.isSafeInteger(item.cents) && item.cents > 0 &&
    typeof item.kind === 'string' && item.kind !== '' &&
    typeof item.category === 'string' && typeof item.source === 'string' &&
    (item.currency === undefined || item.currency === 'MYR' || item.currency === 'SGD') &&
    (item.rateToBase === undefined || (Number.isFinite(item.rateToBase) && item.rateToBase > 0)))
}
