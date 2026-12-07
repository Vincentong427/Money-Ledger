import Papa from './vendor/papaparse.mjs'
import { redactLedgerDescription } from './privacy.js'

export const kinds = ['expense', 'income', 'transfer']
export const categories = ['Food & drink', 'Transport', 'Shopping', 'Bills', 'Groceries', 'Health', 'Salary', 'Other']

const maxCents = 99_999_999_999
const months = [
  'jan januari january', 'feb februari february', 'mar mac march', 'apr april', 'may mei', 'jun june',
  'jul julai july', 'aug ogos august', 'sep sept september', 'oct okt october oktober',
  'nov november', 'dec dis december disember',
].map((month) => month.split(' '))

export function parseMoney(value) {
  const text = String(value ?? '').trim().replace(/^(?:MYR|RM)\s*/i, '')
  const amount = /^([+-]?)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!amount) return null
  const cents = Number(amount[2].replaceAll(',', '')) * 100 + Number((amount[3] ?? '').padEnd(2, '0'))
  return cents <= maxCents ? (amount[1] === '-' ? -cents : cents) : null
}

export function parseDate(value) {
  const text = String(value ?? '').trim().toLowerCase()
  const iso = /^(\d{4})-(\d\d?)-(\d\d?)(?:\b|t)/.exec(text)
  const numeric = /^(\d\d?)[/.-](\d\d?)[/.-](\d{4})\b/.exec(text)
  const named = /^(\d\d?)[\s-]+([a-z]+)[\s,-]+(\d{4})\b/.exec(text)
  let year, month, day
  if (iso) [, year, month, day] = iso
  else if (numeric) [, day, month, year] = numeric
  else if (named) {
    [, day, , year] = named
    month = months.findIndex((names) => names.includes(named[2])) + 1
  }
  if (Number(year) < 1900 || !month || !day) return ''
  const date = [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
  const timestamp = new Date(date)
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString().slice(0, 10) === date ? date : ''
}

export function malaysiaDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'short' }).format(now)
}

export function guessCategory(name, kind) {
  if (kind === 'income' && /\b(salary|payroll|gaji)\b/i.test(name)) return 'Salary'
  if (kind !== 'expense') return 'Other'
  if (/\b(restaurant|kopi|cafe|coffee|food|makan|warung|restoran|kedai makan)\b/i.test(name)) return 'Food & drink'
  if (/\b(toll|petrol|parking|tng rfid|parkir|minyak)\b/i.test(name)) return 'Transport'
  if (/\b(grocery|groceries|market|mart|supermarket|pasar raya)\b/i.test(name)) return 'Groceries'
  if (/\b(utility|tenaga|tnb|electric|internet|unifi|bil)\b/i.test(name)) return 'Bills'
  if (/\b(pharmacy|farmasi|clinic|klinik)\b/i.test(name)) return 'Health'
  if (/\b(shopee|lazada|retail)\b/i.test(name)) return 'Shopping'
  return 'Other'
}

function labelledValue(lines, pattern) {
  for (const [index, line] of lines.entries()) {
    const match = pattern.exec(line)
    if (match) return match[1]?.trim() || lines[index + 1] || ''
  }
  return ''
}

const moneyToken = /(?:\b(?:MYR|RM)\s*)?([+-]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?!\d)/gi
const dateToken = /\b(?:\d{4}-\d\d?-\d\d?|\d\d?[/.-]\d\d?[/.-]\d{4}|\d\d?[\s-]+[a-z]{3,9}[\s,-]+\d{4})\b/i
const amountLabel = /^(?:total(?: paid| amount)?|amount paid|payment amount|transfer amount|transaction amount|jumlah(?: bayaran| dibayar| transaksi)?)\b\s*[:=-]?\s*(.*)$/i
const generalAmount = /^(?:amount|amaun)\b\s*[:=-]?\s*(.*)$/i

export function readReceipt(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const source = /touch\s*['’]?\s*n\s*['’]?\s*go\b|\btng\b/i.test(text) ? 'TNG'
    : /\b(bank|duitnow|maybank|cimb|rhb|hong leong|public bank|bsn)\b/i.test(text) ? 'Bank' : 'Receipt'
  const namedPrice = labelledValue(lines, amountLabel) || labelledValue(lines, generalAmount)
  const currencyLines = lines.filter((line) => /\b(?:RM|MYR)\s*[+-]?\s*\d/i.test(line) &&
    !/\b(?:balance|baki|fee|caj|tax|sst|change|per unit)\b/i.test(line))
  const candidates = namedPrice ? [namedPrice] : currencyLines
  const amounts = new Set(candidates.flatMap((line) =>
    [...line.matchAll(moneyToken)].map((match) => parseMoney(match[1])).filter((amount) => amount !== null && amount !== 0)))
  const amount = amounts.size === 1 ? [...amounts][0] : null
  const foreignCurrency = /\b(?:USD|SGD|IDR|EUR|GBP|THB|JPY|CNY)\s*[+-]?\s*\d/i.test(namedPrice || text)
  const dated = labelledValue(lines, /^(?:transaction date(?:\s*(?:&|and)\s*time)?|payment date|date(?:\s*(?:&|and)\s*time)?|tarikh(?: transaksi)?)\b\s*[:=-]?\s*(.*)$/i)
  const dates = (dated ? [dated] : lines).map((line) => parseDate(line.match(dateToken)?.[0])).filter(Boolean)
  const target = labelledValue(lines, /^(?:merchant(?: name)?|paid to|payee|recipient|penerima|nama peniaga|received from|diterima daripada)\b\s*[:=-]?\s*(.*)$/i)
  const kind = /\b(?:top[- ]?up|reload|own account|akaun sendiri)\b/i.test(text) ? 'transfer'
    : /\b(?:payment received|money received|received from|refund(?:ed)?|bayaran diterima|diterima daripada|wang diterima)\b/i.test(text) ? 'income'
    : /\b(?:paid to|payment successful|purchase|payee|debit|transfer to|sent to|dibayar|bayaran berjaya|pembelian|dihantar kepada)\b/i.test(text)
      || (amount ?? 0) < 0 ? 'expense' : ''
  return {
    amount: amount !== null && !foreignCurrency ? (Math.abs(amount) / 100).toFixed(2) : '',
    date: new Set(dates).size === 1 ? dates[0] : '',
    description: redactLedgerDescription(target).slice(0, 100),
    kind,
    category: guessCategory(target, kind),
    source,
    pending: /^(?:(?:status|transaction status)\s*[:=-]?\s*)?(?:pending|failed|declined|unsuccessful|cancelled|gagal|dalam proses)\s*$/im.test(text),
    foreignCurrency,
  }
}

function normaliseHeader(header) {
  return header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, '')
}

function recordId(value) {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value ?? '') ? value : ''
}

export function readStatement(csv) {
  const parsed = Papa.parse(csv, { header: true, skipEmptyLines: 'greedy', transformHeader: normaliseHeader })
  const fields = parsed.meta.fields ?? []
  const has = (...names) => names.some((name) => fields.includes(name))
  if (!has('date', 'transactiondate', 'tarikh') || !has('description', 'merchant', 'details', 'keterangan') ||
    !has('amount', 'amaun', 'debit', 'credit', 'expense', 'income')) {
    throw new Error('The CSV needs Date, Description and Amount, or Debit and Credit columns. Download the template for an example.')
  }
  const problemRows = new Set(parsed.errors.filter((error) => Number.isInteger(error.row)).map((error) => error.row))
  if (parsed.errors.some((error) => error.code === 'MissingQuotes')) throw new Error('A quote in the CSV is unfinished. Check the file and try again.')
  const records = []
  let skipped = 0
  parsed.data.forEach((item, index) => {
    const date = parseDate(item.date ?? item.transactiondate ?? item.tarikh)
    const description = redactLedgerDescription(item.description ?? item.merchant ?? item.details ?? item.keterangan ?? '')
    const debit = parseMoney(item.debit ?? item.expense)
    const credit = parseMoney(item.credit ?? item.income)
    const signed = parseMoney(item.amount ?? item.amaun)
    const cents = Math.abs(debit || credit || signed || 0)
    const declaredKind = (item.type ?? item.direction ?? '').trim().toLowerCase()
    const kind = kinds.includes(declaredKind) ? declaredKind
      : debit ? 'expense' : credit ? 'income' : signed < 0 ? 'expense' : 'income'

    if (problemRows.has(index) || !date || !description || description.length > 100 || !cents ||
      (debit && credit) || (declaredKind && !kinds.includes(declaredKind)) ||
      (item.currency && !/^(?:myr|rm)$/i.test(item.currency.trim()))) {
      skipped += 1
      return
    }
    const id = recordId(item.id)
    records.push({
      id: id || globalThis.crypto.randomUUID(),
      date, description, cents, kind,
      category: categories.includes(item.category) ? item.category : guessCategory(description, kind),
      source: ['TNG', 'Bank', 'Receipt', 'Manual', 'CSV'].includes(item.source) ? item.source : 'CSV',
    })
  })
  return { records, skipped }
}

export function exportStatement(records) {
  return Papa.unparse({
    fields: ['Date', 'Description', 'Amount', 'Type', 'Category', 'Source', 'ID'],
    data: records.map((item) => [
      item.date, item.description, (item.cents / 100).toFixed(2),
      item.kind, item.category, item.source, item.id,
    ]),
  }, { escapeFormulae: true })
}

export function similarTransaction(a, b) {
  const name = (x) => x.trim().toLowerCase().replace(/\s+/g, ' ')
  return a.date === b.date && a.cents === b.cents && a.kind === b.kind && name(a.description) === name(b.description)
}

