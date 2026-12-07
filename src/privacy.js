const labelledIdentifier = /\b(?:(?:account|acct|card)\s*(?:number|no\.?|id)|(?:payment|transaction)\s*(?:reference|ref\.?|id)|(?:no\.?|nombor)\s*(?:akaun|kad)|rujukan\s*(?:bayaran|transaksi)|mykad)\s*[:#-]?\s*[A-Z0-9][A-Z0-9-]*(?:[ -]\d{2,})*/gi
const groupedDigits = /\b\d+(?:[ -]\d+)*\b/g

export function redactLedgerDescription(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(groupedDigits, (group) => group.replace(/\D/g, '').length >= 10 ? '[redacted]' : group)
    .replace(labelledIdentifier, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
}
