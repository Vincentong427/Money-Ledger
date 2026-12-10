import Papa from './vendor/papaparse.mjs'
import { redactLedgerDescription } from './privacy.js'

export const receiptFields = ['description', 'amount', 'date', 'kind']
export const kinds = ['expense', 'income', 'transfer']
export const categories = ['Food & drink', 'Transport', 'Shopping', 'Bills', 'Groceries', 'Health', 'Salary', 'Other']
export const currencies = ['MYR', 'SGD']

const maxCents = 99_999_999_999
const months = [
  'jan januari january', 'feb februari february', 'mar mac march', 'apr april', 'may mei', 'jun june',
  'jul julai july', 'aug ogos august', 'sep sept september', 'oct okt october oktober',
  'nov november', 'dec dis december disember',
].map((month) => month.split(' '))

function plainMinus(text) {
  return text.replace(/[\u2212\u2013\u2014]/g, '-')
}

const amountDigits = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)`
// Optional currency prefix: MYR/RM or S$/SGD (case-insensitive).
const moneyValue = new RegExp(String.raw`^([+-]?)\s*(?:(MYR|RM|S\$|SGD)\s*([+-]?)\s*)?(${amountDigits})(?:\.(\d{1,2}))?$`, 'i')

export function parseMoney(value) {
  const text = plainMinus(String(value ?? '').trim())
  const amount = moneyValue.exec(text)
  if (!amount || (amount[1] && amount[3])) return null
  const [, before, symbol, after, whole, decimals = ''] = amount
  const cents = Number(whole.replaceAll(',', '')) * 100 + Number(decimals.padEnd(2, '0'))
  const currency = symbol && /^s/i.test(symbol) ? 'SGD' : 'MYR'
  return cents <= maxCents ? { cents: (before || after) === '-' ? -cents : cents, currency } : null
}

// Legacy helper for code that only wants the number.
export function parseMoneyCents(value) {
  const parsed = parseMoney(value)
  return parsed ? parsed.cents : null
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

// Strong merchant prefixes also identify names printed without spaces.
const foodMerchantPrefix = /^(?:restaurant|rest[o0]ran|kedai\s*makan|kopitiam|warung|kafe|caf[eé]|coffeehouse)/i
const foodWords = /\b(?:restaurant|rest[o0]ran|kedai makan|kopitiam|warung|kafe|cafe|coffee|kopi|food|dining|makan|mamak|bistro|bakery|bakeri|patisserie|catering|pizza|burger|breakfast|dessert|bubble tea|nasi lemak)\b/

function merchantWords(name) {
  return String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function merchantKey(name) {
  return merchantWords(name).replaceAll(' ', '')
}

export function savedMerchantCategory(records, description, kind) {
  const key = merchantKey(description)
  if (key.length < 3 || !kind) return ''

  const matching = new Set(records
    .filter((record) => record.kind === kind && categories.includes(record.category) && merchantKey(record.description) === key)
    .map((record) => record.category))
  return matching.size === 1 ? [...matching][0] : ''
}

export function guessCategory(name, kind) {
  const words = merchantWords(name)
  if (kind === 'income' && /\b(?:salary|payroll|gaji)\b/.test(words)) return 'Salary'
  if (kind !== 'expense') return 'Other'
  if (foodMerchantPrefix.test(words) || foodWords.test(words)) return 'Food & drink'
  if (/\b(?:toll|petrol|parking|tng rfid|parkir|minyak|causeway\s?link|smrt|mrt|bus(?:es)?|trains?)\b/.test(words)) return 'Transport'
  if (/\b(?:grocery|groceries|market|mart|supermarket|pasar raya)\b/.test(words)) return 'Groceries'
  if (/\b(?:utility|tenaga|tnb|electric|internet|unifi|bil)\b/.test(words)) return 'Bills'
  if (/\b(?:pharmacy|farmasi|clinic|klinik)\b/.test(words)) return 'Health'
  if (/\b(?:shopee|lazada|retail)\b/.test(words)) return 'Shopping'
  return 'Other'
}

function labelledValue(lines, pattern) {
  for (const [index, line] of lines.entries()) {
    const match = pattern.exec(line)
    if (match) return match[1]?.trim() || lines[index + 1] || ''
  }
  return ''
}

const currencyAmount = new RegExp(String.raw`(?<![\w.])(?:[+-]\s*)?(?:S\$|SGD|MYR|RM)\s*[+-]?\s*${amountDigits}\.\d{2}(?![\d.])`, 'gi')
const bareAmount = new RegExp(String.raw`(?<![\w.])[+-]?\s*${amountDigits}\.\d{2}(?![\d.])`, 'g')
const dateToken = /\b(?:\d{4}-\d\d?-\d\d?|\d\d?[/.-]\d\d?[/.-]\d{4}|\d\d?[\s-]+[a-z]{3,9}[\s,-]+\d{4})\b/i
const dateLabel = /^(?:transaction date(?:\s*(?:&|and)\s*time)?|payment date|date(?:\s*(?:&|and)\s*time)?|tarikh(?: transaksi)?)\b\s*[:=-]?\s*(.*)$/i
const amountLabel = /^(?:total(?: paid| amount)?|amount paid|payment amount|transfer amount|transaction amount|jumlah(?: bayaran| dibayar| transaksi)?)\b\s*[:=]?\s*(.*)$/i
const generalAmount = /^(?:amount|amaun)\b\s*[:=]?\s*(.*)$/i
const otherAmount = /\b(?:balance|baki|fee|caj|tax|sst|change|per unit)\b/i
const merchantLabel = /^(?:merchant(?: name)?|paid to|payee(?: name)?|recipient(?: name)?|penerima|nama peniaga|received from|diterima daripada)\b\s*[:=-]?\s*(.*)$/i
const bankDescription = /^description\b\s*[:=-]?\s*(.*)$/i
const pointOfSale = /\bpoint[- ]+of[- ]+sale\b|^pos$/i
const foreignCurrencyCode = 'USD|IDR|EUR|GBP|THB|JPY|CNY|AED|AUD'
const foreignAmount = new RegExp(String.raw`\b(?:${foreignCurrencyCode})\s*[+-]?\s*\d`, 'i')
const knownCurrency = new RegExp(String.raw`^(?:SGD|S\$|MYR|RM|${foreignCurrencyCode})$`, 'i')
const unlabelledBankAmount = new RegExp(String.raw`^([a-z$]{2,4})\s+([+-]?\s*${amountDigits}\.\d{2})$`, 'i')
const qrHeading = /\bduit\s*now\s*qr\b/i
const qrReference = /(?:^|\s)(?:[a-z0-9]\s*[*•]\s*)?qr\s*[-:#]?\s*\d[a-z0-9-]{3,}\b/i
const receiptMetadata = /^(?:\W*[\d*•]|(?:payments?|expenses?|income|transaction|reference|ref|rujukan|date|tarikh|(?:savings?|current)\s+account|account|akaun|status|split bill|edit transaction|other (?:expenses|income))\b)/i

function merchantName(value) {
  const name = value.split(qrReference)[0].split(currencyAmount)[0].trim()
  if (!/\p{L}{2}/u.test(name) || receiptMetadata.test(name) || name.includes('*')) return ''
  return redactLedgerDescription(name)
    .replace(/^(rest[o0]ran|restaurant|kopitiam)(?=\p{L})/iu, '$1 ')
    .slice(0, 100)
}

function readMerchant(lines) {
  const named = merchantName(labelledValue(lines, merchantLabel))
  if (named) return named

  const qrIndex = lines.findIndex((line) => qrHeading.test(line))
  if (qrIndex >= 0) {
    const title = lines[qrIndex].split(qrHeading)[1]?.trim() ?? ''
    for (const line of [title, ...lines.slice(qrIndex + 1, qrIndex + 5)]) {
      const candidate = merchantName(line)
      if (candidate) return candidate
      if (line.match(currencyAmount)) break
    }
  }

  // Cash receipts often put the restaurant's name in the heading.
  return merchantName(lines.slice(0, 5).find((line) => foodMerchantPrefix.test(line)) ?? '')
}

function receiptLines(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

function bankPosHeader(lines) {
  const title = lines.findIndex((line) => /^transaction details\b/i.test(line))
  const details = lines.findIndex((line) => bankDescription.test(line))
  return title >= 0 && details > title && lines.some((line) => pointOfSale.test(line))
    ? lines.slice(title + 1, details) : null
}

export function bankReceiptCurrencyLine(text) {
  const header = bankPosHeader(receiptLines(text))
  return header?.find((line) => {
    const match = unlabelledBankAmount.exec(line)
    return match && !knownCurrency.test(match[1])
  }) ?? ''
}

function readBankMerchant(header, lines) {
  const amountRow = header.findIndex((line) => line.match(currencyAmount) || unlabelledBankAmount.test(line))
  const display = merchantName(header[amountRow - 1] ?? '')
  if (display.length > 3) return display

  // Card statements can append terminal IDs, country codes and short dates.
  const memo = labelledValue(lines, bankDescription).replace(/^umc[- ]+s\s+/i, '')
    .split(/\s+(?=\d{5,}\b|\d{4}(?:[- ]\d{4}){2,}\b|\d{1,2}[a-z]{3}\b|(?:[a-z]{2,3}\s+)?(?:mys|sgp)\b)/i)[0]
  const name = merchantName(memo) || display
  return /^causeway\s*link(?:-hq)?$/i.test(name) ? 'Causeway Link' : name
}

function readAmount(lines) {
  const label = [labelledValue(lines, amountLabel), labelledValue(lines, generalAmount)]
    .find((value) => value && !otherAmount.test(value) && value.match(bareAmount))
  const candidates = label ? [label] : lines.filter((line) => !otherAmount.test(line))
  const values = new Map()
  for (const line of candidates) {
    const money = line.match(currencyAmount) ?? (label ? line.match(bareAmount) : null) ?? []
    for (const value of money) {
      const parsed = parseMoney(value)
      if (!parsed?.cents) continue
      const key = parsed.currency + ':' + parsed.cents
      values.set(key, { ...parsed, credit: values.get(key)?.credit || value.includes('+') })
    }
  }
  const amount = values.size === 1 ? values.values().next().value : null
  const text = label || lines.join('\n')
  // Supported currencies read directly; other foreign currencies are flagged
  // for manual entry rather than silently mis-tagged as ringgit.
  const sgd = /(?:^|[^a-z])S\$|(?:^|\s)SGD\s*[+-]?\s*\d/i.test(text)
  const foreign = !sgd && foreignAmount.test(text)
  return { cents: foreign ? null : amount?.cents ?? null, currency: amount?.currency ?? (sgd ? 'SGD' : 'MYR'), credit: !foreign && amount?.credit === true, foreign, ambiguous: values.size > 1 }
}

export function readReceipt(receipt) {
  const text = plainMinus(receipt.normalize('NFKC'))
  const lines = receiptLines(text)
  const bankHeader = bankPosHeader(lines)
  const source = bankHeader ? 'Bank' : /touch\s*['’]?\s*n\s*['’]?\s*go\b|\btng\b/i.test(text) ? 'TNG'
    : /\b(?:bank|duit\s*now|maybank|cimb|rhb|hong leong|public bank|bsn)\b/i.test(text) || qrHeading.test(text) ? 'Bank' : 'Receipt'
  // The transaction summary contains the account charge. The memo can contain
  // the original-currency amount and a different purchase date.
  const summary = bankHeader ?? lines
  const { cents, currency, credit, foreign, ambiguous } = readAmount(summary)
  const dated = labelledValue(summary, dateLabel)
  const dates = new Set((dated ? [dated] : summary).map((line) => parseDate(line.match(dateToken)?.[0])).filter(Boolean))
  const description = bankHeader ? readBankMerchant(bankHeader, lines) : readMerchant(lines)
  const kind = /\b(?:top[- ]?up|reload|own account|akaun sendiri)\b/i.test(text) ? 'transfer'
    : cents < 0 ? 'expense'
    : credit || /\b(?:payment received|money received|received from|refund(?:ed)?|bayaran diterima|diterima daripada|wang diterima)\b/i.test(text) ? 'income'
    : bankHeader || /\b(?:paid to|payment successful|purchase|payee|debit|transfer to|sent to|dibayar|bayaran berjaya|pembelian|dihantar kepada|other expenses|expenses|perbelanjaan)\b/i.test(text) ? 'expense' : ''
  return {
    amount: cents === null ? '' : (Math.abs(cents) / 100).toFixed(2),
    currency,
    date: dates.size === 1 ? [...dates][0] : '',
    description,
    kind,
    category: guessCategory(description, kind || 'expense'),
    source,
    pending: /^(?:(?:status|transaction status)\s*[:=-]?\s*)?(?:pending|failed|declined|unsuccessful|cancelled|gagal|dalam proses)\s*$/im.test(text),
    foreignCurrency: foreign,
    conflicts: [...(ambiguous ? ['amount'] : []), ...(dates.size > 1 ? ['date'] : [])],
  }
}

export function combineReceiptReads(first, second) {
  const conflicts = new Set([...first.conflicts, ...second.conflicts])
  const draft = { ...first, pending: first.pending || second.pending, foreignCurrency: first.foreignCurrency || second.foreignCurrency }
  if (first.source !== second.source) {
    draft.source = first.source === 'Receipt' ? second.source : second.source === 'Receipt' ? first.source : 'Receipt'
  }
  // Conflicting currencies (SGD vs MYR) are treated as an amount conflict for review.
  if (first.amount && second.amount && first.currency !== second.currency) conflicts.add('amount')

  for (const field of receiptFields) {
    const initial = first[field]
    const alternative = second[field]
    const agrees = field === 'description' ? merchantKey(initial) === merchantKey(alternative) : initial === alternative
    if (initial && alternative && !agrees) conflicts.add(field)
    draft[field] = conflicts.has(field) ? '' : initial || alternative
  }
  if (conflicts.has('amount')) draft.currency = ''
  else if (!first.amount && second.amount) draft.currency = second.currency

  if (draft.foreignCurrency) draft.amount = ''
  draft.category = guessCategory(draft.description, draft.kind || 'expense')
  draft.conflicts = [...conflicts]
  return draft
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
    const debit = parseMoneyCents(item.debit ?? item.expense)
    const credit = parseMoneyCents(item.credit ?? item.income)
    const signed = parseMoneyCents(item.amount ?? item.amaun)
    const cents = Math.abs(debit || credit || signed || 0)
    const declaredKind = (item.type ?? item.direction ?? '').trim().toLowerCase()
    const kind = kinds.includes(declaredKind) ? declaredKind
      : debit ? 'expense' : credit ? 'income' : signed < 0 ? 'expense' : 'income'

    if (problemRows.has(index) || !date || !description || description.length > 100 || !cents ||
      (debit && credit) || (declaredKind && !kinds.includes(declaredKind)) ||
      (item.currency && !/^(?:myr|rm|sgd)$/i.test(String(item.currency).trim()))) {
      skipped += 1
      return
    }
    const currency = /^(?:sgd)$/i.test(String(item.currency ?? '').trim()) ? 'SGD' : 'MYR'
    const id = recordId(item.id)
    const rate = Number(item.ratetobase ?? item.rate)
    const rateToBase = currency === 'MYR' ? undefined : Number.isFinite(rate) && rate > 0 ? rate : undefined
    records.push({
      id: id || globalThis.crypto.randomUUID(),
      date, description, cents, kind, currency,
      ...(rateToBase !== undefined ? { rateToBase } : {}),
      category: categories.includes(item.category) ? item.category : guessCategory(description, kind),
      source: ['TNG', 'Bank', 'Receipt', 'Manual', 'CSV'].includes(item.source) ? item.source : 'CSV',
    })
  })
  return { records, skipped }
}

export function exportStatement(records) {
  return Papa.unparse({
    fields: ['Date', 'Description', 'Amount', 'Type', 'Category', 'Source', 'Currency', 'Rate', 'ID'],
    data: records.map((item) => [
      item.date, item.description, (item.cents / 100).toFixed(2),
      item.kind, item.category, item.source, item.currency ?? 'MYR',
      item.rateToBase ?? '', item.id,
    ]),
  }, { escapeFormulae: true })
}

export function similarTransaction(a, b) {
  const name = (x) => x.trim().toLowerCase().replace(/\s+/g, ' ')
  const currency = (x) => x.currency === 'SGD' ? 'SGD' : 'MYR'
  return a.date === b.date && a.cents === b.cents && a.kind === b.kind &&
    currency(a) === currency(b) && name(a.description) === name(b.description)
}

