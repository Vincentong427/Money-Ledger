import { setupCalculator } from './calculator.js'
import {
  bankReceiptCurrencyLine, categories, combineReceiptReads, exportStatement, guessCategory, kinds, malaysiaDate, parseDate, parseMoney,
  readReceipt, readStatement, receiptFields, savedMerchantCategory, similarTransaction,
} from './model.js'
import { redactLedgerDescription } from './privacy.js'
import { firebaseEnabled } from './firebase-config.js'
import { signIn, signUp, signOutAccount, syncNow, watchAccount } from './cloud.js'
import { addCategory, allCategories, categoryInUse, normalizeCategoryName, readCustomCategories, removeCustomCategory } from './categories.js'
import { currencies, readBaseCurrency, readRates, recordCentsIn, writeRates } from './currency.js'
import { addFixedExpense, applyFixedExpense, monthlyFixedCents, postedMonths, readFixedExpenses, removeFixedExpense } from './recurring.js'

import { markRecordEdited, parseLedgerState } from './sync.js'

setupCalculator()

const el = (id) => document.getElementById(id)
const storageKey = 'ringgit-ledger.transactions.v1'
const dates = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeZone: 'UTC' })
const monthNames = new Intl.DateTimeFormat('en-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const today = malaysiaDate()
const currentMonth = today.slice(0, 7)
const previewRecords = [
  ['Monthly salary', 365000, 'income', 'Salary', 'Bank', '01'],
  ['Kopi & breakfast', 1450, 'expense', 'Food & drink', 'TNG', '06'],
  ['Weekend groceries', 9670, 'expense', 'Groceries', 'TNG', '05'],
  ['Internet bill', 12900, 'expense', 'Bills', 'Bank', '04'],
  ['Petrol', 7500, 'expense', 'Transport', 'TNG', '03'],
  ['Lunch with friends', 3840, 'expense', 'Food & drink', 'TNG', '02'],
].map(([description, cents, kind, category, source, day], index) => ({
  id: 'sample-' + index, description, cents, kind, category, source, date: currentMonth + '-' + day, currency: 'MYR',
}))

let baseCurrency = readBaseCurrency(localStorage)
let rates = readRates(localStorage)
const formatters = {}
function amount(cents, code = baseCurrency) {
  formatters[code] ??= new Intl.NumberFormat('en-MY', { style: 'currency', currency: code })
  return formatters[code].format(cents / 100)
}
// Amount of a record shown in the table: its own currency, converted to the
// base currency only for totals and the spending chart.
const recordAmount = (item) => amount(item.cents, item.currency === 'SGD' ? 'SGD' : 'MYR')
const baseCents = (item) => recordCentsIn(item, baseCurrency, rates)

const recordDialog = el('record-dialog')
const searchBox = el('search')
const typeFilter = el('filter')
const categoryFilter = el('category-filter')
const recordForm = el('record-form')
const fields = recordForm.elements
const importDialog = el('import-dialog')
const importForm = el('import-form')
const addButton = el('new-record')
const scanButton = el('pick-receipt')
const sampleButton = el('scan-sample')
const receiptInput = el('receipt-file')
const transactionIcons = { income: 'banknote', expense: 'receipt', transfer: 'swap' }
let ledger = []
let edit = null
let staged = null
let duplicateApproved = false
let categoryEdited = false
let deleteConfirmed = false
let screenshotUrl
let scanning = false
let importing = false
let importRows = []

function readLedger() {
  return parseLedgerState(localStorage.getItem(storageKey)).records
}

function saveLedgerState(state) {
  localStorage.setItem(storageKey, JSON.stringify(state.deletedIds.length ? state : state.records))
  ledger = state.records
  render()
}

function storeLedger(change, message, deletedId) {
  try {
    const current = parseLedgerState(localStorage.getItem(storageKey))
    const records = change(current.records, new Set(current.deletedIds))
    if (deletedId && !current.deletedIds.includes(deletedId)) current.deletedIds.push(deletedId)
    saveLedgerState({ records, deletedIds: current.deletedIds })
    showNotice(message)
    if (cloudUser) void runSync()
    return true
  } catch {
    return false
  }
}

function recordCount(count) {
  return count + (count === 1 ? ' transaction' : ' transactions')
}

function updatePeriods(records) {
  const select = el('period')
  const selection = select.value || currentMonth
  const months = [...new Set([currentMonth, ...records.map((item) => item.date.slice(0, 7))])].sort().reverse()
  select.replaceChildren(...months.map((month) => new Option(monthNames.format(new Date(month + '-01')), month)),
    new Option('All dates', 'all'))
  select.value = months.includes(selection) || selection === 'all' ? selection : currentMonth
}

function svgIcon(name) {
  const namespace = 'http://www.w3.org/2000/svg'
  const symbol = document.createElementNS(namespace, 'svg')
  const reference = document.createElementNS(namespace, 'use')
  symbol.classList.add('icon')
  symbol.setAttribute('aria-hidden', 'true')
  symbol.setAttribute('focusable', 'false')
  reference.setAttribute('href', '#icon-' + name)
  symbol.append(reference)
  return symbol
}

function resetTransactionFilters() {
  searchBox.value = ''
  typeFilter.value = 'all'
  categoryFilter.value = 'all'
}

function selectTransactionView(type, category = 'all') {
  const active = typeFilter.value === type && categoryFilter.value === category && !searchBox.value.trim()
  resetTransactionFilters()
  if (!active) {
    typeFilter.value = type
    categoryFilter.value = category
  }
  render()
  if (location.hash !== '#transactions') location.hash = 'transactions'
  else el('transactions').scrollIntoView()
  el('transactions-heading').focus({ preventScroll: true })
}

function updateNavigation() {
  const active = location.hash === '#transactions' ? '#transactions' : '#overview'
  for (const link of document.querySelectorAll('.rail nav a')) {
    if (link.hash === active) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
}

const categoryStyles = {
  'Food & drink': ['dining', '#db753f'],
  Transport: ['train', '#4985b9'],
  Shopping: ['bag', '#9b6bad'],
  Bills: ['receipt', '#6376b9'],
  Groceries: ['basket', '#379977'],
  Health: ['health', '#bc5773'],
  Salary: ['banknote', '#267c71'],
  Other: ['other', '#7e8172']
}

function categoryBadge(category) {
  const [icon, color] = categoryStyles[category] ?? categoryStyles.Other
  const badge = document.createElement('span')
  badge.className = 'category-badge'
  badge.style.setProperty('--category-color', color)
  badge.append(svgIcon(icon))
  return badge
}

function updateSelectIcon(select) {
  const icon = select.value === 'all' ? svgIcon('list') : categoryBadge(select.value)
  select.previousElementSibling.replaceChildren(icon)
}

function buildSpending(records, total) {
  const holder = el('spending')
  el('spending-instruction').hidden = !total
  holder.replaceChildren()
  if (!total) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = 'No expenses in this period.'
    holder.append(empty)
    return
  }

  const sums = new Map()
  for (const item of records) sums.set(item.category, (sums.get(item.category) ?? 0) + baseCents(item))
  const figure = document.createElement('div')
  figure.className = 'donut'
  const ns = 'http://www.w3.org/2000/svg'
  const chart = document.createElementNS(ns, 'svg')
  chart.setAttribute('viewBox', '0 0 120 120')
  chart.setAttribute('aria-hidden', 'true')
  const center = document.createElement('div')
  center.className = 'donut-center'
  const caption = document.createElement('span')
  const figureValue = document.createElement('strong')
  const show = (label, value) => {
    caption.textContent = label
    figureValue.textContent = amount(value)
  }
  show('Total spent', total)
  center.append(caption, figureValue)
  figure.append(chart, center)
  const legend = document.createElement('div')
  legend.className = 'chart-legend'
  holder.append(figure, legend)
  let offset = 0
  for (const [category, cents] of [...sums].sort((a, b) => b[1] - a[1])) {
    const percent = cents / total * 100
    const share = new Intl.NumberFormat('en-MY', {maximumFractionDigits: 1}).format(percent) + '%'
    const segment = document.createElementNS(ns, 'circle')
    for (const [key, value] of Object.entries({
      cx: 60, cy: 60, r: 48, pathLength: 100, fill: 'none',
      stroke: (categoryStyles[category] ?? categoryStyles.Other)[1],
      'stroke-width': 19, 'stroke-dasharray': percent + ' ' + (100 - percent),
      'stroke-dashoffset': -offset, transform: 'rotate(-90 60 60)'
    })) segment.setAttribute(key, value)
    chart.append(segment)
    offset += percent
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'spend-row'
    row.setAttribute('aria-pressed', String(typeFilter.value === 'expense' && categoryFilter.value === category && !searchBox.value.trim()))
    const name = document.createElement('span')
    name.textContent = category
    const values = document.createElement('span')
    const value = document.createElement('strong')
    value.textContent = amount(cents)
    const percentage = document.createElement('small')
    percentage.textContent = share
    values.append(value, percentage)
    row.append(categoryBadge(category), name, values)
    legend.append(row)
    const highlight = (active) => {
      segment.classList.toggle('highlight', active)
      row.classList.toggle('highlight', active)
      show(active ? category : 'Total spent', active ? cents : total)
    }
    for (const control of [row, segment]) {
      control.addEventListener('pointerenter', () => highlight(true))
      control.addEventListener('pointerleave', () => highlight(false))
      control.addEventListener('click', () => selectTransactionView('expense', category))
    }
    row.addEventListener('focus', () => highlight(true))
    row.addEventListener('blur', () => highlight(false))
  }
}

function render() {
  const demo = ledger.length === 0
  const records = demo ? previewRecords : ledger
  el('demo-banner').hidden = !demo
  el('export-ledger').disabled = demo
  updatePeriods(records)
  const period = el('period').value
  const monthRecords = records.filter((item) => period === 'all' || item.date.startsWith(period))
  const income = monthRecords.filter((item) => item.kind === 'income')
  const expenses = monthRecords.filter((item) => item.kind === 'expense')
  const add = (items) => items.reduce((total, item) => total + baseCents(item), 0)
  const earned = add(income)
  const spent = add(expenses)
  el('balance').textContent = amount(earned - spent)
  el('income').textContent = amount(earned)
  el('expense').textContent = amount(spent)
  el('income-count').textContent = recordCount(income.length)
  el('expense-count').textContent = recordCount(expenses.length)
  buildSpending(expenses, spent)

  const type = typeFilter.value
  updateSelectIcon(categoryFilter)
  const categoryFilterValue = categoryFilter.value
  const query = searchBox.value.trim().toLowerCase()
  const filtered = type !== 'all' || categoryFilterValue !== 'all' || Boolean(query)
  el('clear-filters').hidden = !filtered
  for (const button of document.querySelectorAll('.view-type')) {
    button.setAttribute('aria-pressed', String(type === button.dataset.type && categoryFilterValue === 'all' && !query))
  }
  const visible = monthRecords.filter((item) =>
    (type === 'all' || type === item.kind) &&
    (categoryFilterValue === 'all' || categoryFilterValue === item.category) &&
    [item.description, item.category, item.source].join(' ').toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date))

  el('transaction-count').textContent = recordCount(visible.length) + (demo ? ' · sample data' : '')
  el('ledger-scroll').hidden = visible.length === 0
  el('empty').hidden = visible.length > 0
  el('empty').textContent = filtered ? 'No matching transactions. Clear the filters to see more.' : 'No transactions in this period.'
  const rows = document.createDocumentFragment()
  for (const item of visible) {
    const row = document.createElement('tr')
    const description = row.insertCell()
    const title = document.createElement('div')
    title.className = 'tx-name'
    title.textContent = item.description
    const subtitle = document.createElement('div')
    subtitle.className = 'tx-type'
    subtitle.textContent = item.source + ' · ' + item.kind
    const label = document.createElement('div')
    label.className = 'transaction-name'
    const badge = document.createElement('span')
    badge.className = 'transaction-icon'
    const details = document.createElement('div')
    badge.append(svgIcon(transactionIcons[item.kind] ?? 'list'))
    details.append(title, subtitle)
    label.append(badge, details)
    description.append(label)

    const date = row.insertCell()
    date.className = 'table-date'
    date.textContent = dates.format(new Date(item.date))
    const category = row.insertCell()
    category.className = 'table-category'
    const tag = document.createElement('span')
    tag.className = 'category-tag'
    tag.append(categoryBadge(item.category), item.category)
    category.append(tag)
    const compactTag = tag.cloneNode(true)
    compactTag.classList.add('compact-category')
    details.append(compactTag)

    const total = row.insertCell()
    total.className = 'money ' + item.kind
    total.textContent = item.kind === 'income' ? '+' + recordAmount(item)
      : item.kind === 'expense' ? '-' + recordAmount(item) : recordAmount(item)

    const action = row.insertCell()
    action.className = 'tx-action'
    if (!demo) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'edit-transaction'
      button.append(svgIcon('edit'))
      button.title = 'Edit transaction'
      button.setAttribute('aria-label', 'Edit ' + item.description)
      button.addEventListener('click', () => openRecord({ item }))
      action.append(button)
    }
    rows.append(row)
  }
  el('ledger').replaceChildren(rows)
}

function recordFeedback(message) {
  const feedback = el('record-feedback')
  feedback.textContent = message
  feedback.hidden = message.length === 0
}

const receiptLabels = { description: 'merchant', amount: 'amount', date: 'date', kind: 'transaction type' }
const reviewList = new Intl.ListFormat('en-MY', { style: 'long', type: 'conjunction' })

function updateReceiptReview() {
  const notice = el('receipt-review')
  const pending = staged ? receiptFields.filter((field) => !fields[field].value.trim()) : []
  const disputed = pending.filter((field) => staged.conflicts.includes(field))
  const missing = pending.filter((field) => !staged.conflicts.includes(field))
  const names = (items) => reviewList.format(items.map((field) => receiptLabels[field]))
  notice.textContent = [
    disputed.length ? 'The readings disagree on the ' + names(disputed) + '. Check the screenshot.' : '',
    missing.length ? 'Fill in the ' + names(missing) + ' from the screenshot.' : '',
  ].filter(Boolean).join(' ')
  notice.hidden = pending.length === 0
}

function updateRateField() {
  const rateBox = el('record-rate-box')
  if (!rateBox) return
  const isSgd = fields.currency.value === 'SGD'
  rateBox.hidden = !isSgd
  if (isSgd && fields.rate && !fields.rate.value) fields.rate.value = String(rates.SGD)
}

function updateBaseCurrency(next) {
  if (!currencies.includes(next) || next === baseCurrency) return
  baseCurrency = next
  localStorage.setItem('ringgit-ledger.base.v1', next)
  render()
}

recordForm.addEventListener('input', (event) => {
  if (event.target === fields.currency) updateRateField()
})

fields.currency?.addEventListener('change', updateRateField)

function updateCategorySuggestion() {
  const hint = el('category-suggestion')
  if (categoryEdited) {
    updateSelectIcon(fields.category)
    hint.hidden = true
    return
  }
  const merchant = fields.description.value
  const kind = fields.kind.value
  const saved = savedMerchantCategory(ledger, merchant, kind)
  const category = saved || guessCategory(merchant, kind || 'expense')
  fields.category.value = category
  updateSelectIcon(fields.category)
  hint.textContent = saved ? 'Based on your saved transactions for this merchant.' : 'Suggested from the merchant name.'
  hint.hidden = !saved && category === 'Other'
}

function setReceiptExpanded(expanded) {
  const button = el('receipt-size')
  el('receipt-preview').classList.toggle('expanded', expanded)
  button.setAttribute('aria-expanded', String(expanded))
  button.querySelector('span').textContent = expanded ? 'Shrink receipt' : 'Enlarge receipt'
}

function openRecord({ item, scan, file, sample = false } = {}) {
  edit = item ?? null
  categoryEdited = Boolean(item)
  staged = scan ? { source: scan.source, sample, conflicts: scan.conflicts } : null
  duplicateApproved = false
  deleteConfirmed = false
  el('record-save').textContent = 'Save transaction'
  el('record-save').disabled = sample
  el('remove-record').hidden = !item
  el('remove-record').textContent = 'Delete transaction'
  el('record-title').textContent = item ? 'Edit transaction' : file ? 'Review receipt' : 'Add transaction'
  let guidance = file ? 'Check the description, amount, date and type before saving.' : 'Choose Transfer for wallet top-ups and payments between your own accounts.'
  if (scan?.pending) guidance = 'The receipt may be pending or unsuccessful. Confirm it was completed before saving.'
  if (scan?.foreignCurrency) guidance = 'This receipt may use another currency. Enter only its confirmed amount and choose the currency.'
  if (sample) guidance = 'Fictional receipt. Check the extracted fields here, then scan your own receipt to save a transaction.'
  el('record-hint').textContent = guidance
  fields.description.value = item?.description ?? scan?.description ?? ''
  fields.amount.value = item ? (item.cents / 100).toFixed(2) : scan?.amount ?? ''
  fields.date.value = item?.date ?? scan?.date ?? (file ? '' : today)
  fields.kind.value = item?.kind ?? scan?.kind ?? 'expense'
  fields.category.value = item?.category ?? 'Other'
  fields.currency.value = item?.currency ?? scan?.currency ?? 'MYR'
  updateRateField()
  updateCategorySuggestion()
  updateReceiptReview()
  recordFeedback('')
  setReceiptExpanded(false)
  recordDialog.classList.toggle('receipt-open', Boolean(file))
  el('receipt-preview').hidden = !file
  if (file) {
    screenshotUrl = URL.createObjectURL(file)
    el('receipt-image').src = screenshotUrl
  }
  recordDialog.showModal()
}

el('receipt-size').addEventListener('click', (event) => {
  setReceiptExpanded(event.currentTarget.getAttribute('aria-expanded') !== 'true')
})

recordDialog.addEventListener('close', () => {
  if (screenshotUrl) URL.revokeObjectURL(screenshotUrl)
  screenshotUrl = undefined
  el('receipt-image').removeAttribute('src')
})

recordForm.addEventListener('input', (event) => {
  if (event.target === fields.category) categoryEdited = true
  if ([fields.category, fields.description, fields.kind].includes(event.target)) updateCategorySuggestion()
  if (staged && receiptFields.some((field) => event.target === fields[field])) updateReceiptReview()
  if (!duplicateApproved) return
  duplicateApproved = false
  el('record-save').textContent = 'Save transaction'
  recordFeedback('')
})

recordForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (staged?.sample) return
  const description = redactLedgerDescription(fields.description.value)
  const parsed = parseMoney(fields.amount.value)
  const date = parseDate(fields.date.value)
  const kind = fields.kind.value
  const currency = fields.currency.value === 'SGD' ? 'SGD' : 'MYR'
  if (!description || !parsed || parsed.cents <= 0 || !date || !kinds.includes(kind)) {
    recordFeedback('Enter a description, a valid date, an amount greater than zero, and a transaction type.')
    return
  }
  // A plain number is an amount in the selected currency. An explicit RM/S$
  // prefix that disagrees with the selection is converted at the current rate.
  let cents = Math.abs(parsed.cents)
  if (parsed.currency !== currency && (fields.amount.value.trim().match(/rm|myr|sgd|s\$/i))) {
    cents = recordCentsIn({ cents, currency: parsed.currency }, currency, rates)
  }
  const rateToBase = currency === 'MYR' ? undefined
    : Number.isFinite(Number(fields.rate?.value)) && Number(fields.rate.value) > 0 ? Number(fields.rate.value) : undefined
  const entry = {
    id: edit?.id ?? crypto.randomUUID(), description, cents, date, kind, currency,
    ...(rateToBase !== undefined ? { rateToBase } : {}),
    source: edit?.source ?? staged?.source ?? 'Manual', category: fields.category.value,
  }
  let latest
  try { latest = readLedger() } catch {
    recordFeedback('The browser could not read your ledger. Your entry is still open.')
    return
  }
  if (!duplicateApproved && latest.some((item) => item.id !== entry.id && similarTransaction(item, entry))) {
    duplicateApproved = true
    el('record-save').textContent = 'Save anyway'
    recordFeedback('A matching transaction already exists. Save anyway if this is a separate payment.')
    return
  }
  if (storeLedger((items) => {
    if (edit && !items.some((item) => item.id === edit.id)) throw new Error('Edited record was removed')
    return edit ? items.map((item) => item.id === edit.id ? markRecordEdited(entry, item) : item) : [entry, ...items]
  }, edit ? 'Transaction updated.' : 'Transaction saved.')) {
    const select = el('period')
    if (select.value !== 'all') select.value = date.slice(0, 7)
    resetTransactionFilters()
    render()
    recordDialog.close()
  } else recordFeedback('Could not save this transaction. Check browser storage and try again.')
})

el('remove-record').addEventListener('click', () => {
  if (!edit) return
  if (!deleteConfirmed) {
    deleteConfirmed = true
    el('remove-record').textContent = 'Confirm deletion'
    recordFeedback('Confirm deletion to remove this transaction from your ledger.')
    return
  }
  if (storeLedger((items) => items.filter((item) => item.id !== edit.id), 'Transaction deleted.', edit.id)) {
    recordDialog.close()
    el('transactions-heading').focus()
  } else recordFeedback('Could not remove the transaction.')
})

async function readAlternateText(worker, canvas, mode, rectangle) {
  let timeout
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Second scan timed out')), 12_000)
  })
  try {
    const read = worker
      .setParameters({
        tessedit_pageseg_mode: mode,
        tessedit_char_whitelist: rectangle ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz$' : '',
      })
      .then(() => worker.recognize(canvas, { rectangle }, { text: true, blocks: !rectangle }))
    return await Promise.race([deadline, read])
  } finally {
    clearTimeout(timeout)
  }
}

async function readReceiptResult(worker, canvas, { text, blocks }) {
  const draft = readReceipt(text)
  if (draft.amount || draft.foreignCurrency || draft.conflicts.includes('amount')) return draft

  const amountLine = bankReceiptCurrencyLine(text)
  if (!amountLine) return draft
  const rows = blocks?.flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines))
  const box = rows?.find((line) => line.text.trim() === amountLine)?.words[0]?.bbox
  if (!box) return draft

  // The currency is printed smaller than the amount and can be misread when
  // OCR treats them as one line. Read just the currency word at its own scale.
  const left = Math.max(0, box.x0 - 8)
  const top = Math.max(0, box.y0 - 7)
  const rectangle = {
    left, top,
    width: Math.min(canvas.width, box.x1 + 8) - left,
    height: Math.min(canvas.height, box.y1 + 7) - top,
  }
  try {
    const result = await readAlternateText(worker, canvas, globalThis.Tesseract.PSM.SINGLE_WORD, rectangle)
    const code = result.data.text.trim().toUpperCase()
    if (!/^(?:[A-Z]{3}|RM|S\$)$/.test(code)) return draft
    const corrected = text.split(/\r?\n/).map((line) =>
      line.trim() === amountLine ? amountLine.replace(/^\S+/, code) : line)
    return readReceipt(corrected.join('\n'))
  } catch {
    return draft
  }
}

async function scanReceipt(file, sample = false) {
  if (!file || scanning || recordDialog.open) return
  const status = el('scan-status')
  if (!sample && !receiptIsRedacted()) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) {
    status.textContent = 'Choose a PNG, JPEG or WebP file under 16 MB.'
    return
  }

  const scanProgress = el('scan-progress')
  scanProgress.hidden = false
  scanProgress.removeAttribute('value')
  scanning = true
  scanButton.disabled = sampleButton.disabled = true
  status.textContent = 'Preparing the screenshot…'
  let scan = readReceipt('')
  let secondPass = false
  let worker
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 2500 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    const asset = (path) => new URL('./ocr/' + path, document.baseURI).href
    worker = await globalThis.Tesseract.createWorker('eng+msa', 1, {
      workerPath: asset('worker.min.js'), corePath: asset(''), langPath: asset(''),
      workerBlobURL: false,
      logger: ({ status: phase, progress }) => {
        if (phase === 'recognizing text') {
          const message = secondPass ? 'Checking another layout… ' : 'Reading screenshot… '
          scanProgress.value = Math.round(progress * 100)
          status.textContent = message + Math.round(progress * 100) + '%'
        }
      },
    })
    const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
    let hasText = Boolean(result.data.text.trim())
    scan = await readReceiptResult(worker, canvas, result.data)
    if (!scan.foreignCurrency && receiptFields.some((field) => !scan[field])) {
      secondPass = true
      status.textContent = 'Checking another layout…'
      scanProgress.removeAttribute('value')
      try {
        const alternative = await readAlternateText(worker, canvas, globalThis.Tesseract.PSM.SPARSE_TEXT)
        hasText ||= Boolean(alternative.data.text.trim())
        scan = combineReceiptReads(scan, await readReceiptResult(worker, canvas, alternative.data))
      } catch {
        // The first scan still provides a draft if the second one cannot finish.
      }
    }
    status.textContent = hasText ? 'Screenshot read. Review the extracted details.' : 'No text found. Enter the details yourself.'
  } catch {
    status.textContent = 'Could not read this screenshot. You can enter the details yourself.'
  } finally {
    try { await worker?.terminate() } catch { /* A failed worker is already unusable. */ }
    scanning = false
    scanButton.disabled = sampleButton.disabled = false
    scanProgress.hidden = true
    if (!recordDialog.open && !importDialog.open) openRecord({ scan, file, sample })
  }
}

function exampleReceipt() {
  const canvas = document.createElement('canvas')
  canvas.width = 760
  canvas.height = 580
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#182c39'
  ctx.font = '700 36px Arial'
  ctx.fillText('TNG eWallet sample', 62, 79)
  ctx.font = '31px Arial'
  const lines = ['Payment successful', 'Total paid: RM 24.50', 'Merchant: Kopi Contoh', 'Date: ' + today, 'Status: Completed', 'Fictional example']
  lines.forEach((line, index) => ctx.fillText(line, 62, 151 + index * 62))
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(new File([blob], 'sample-receipt.png', { type: 'image/png' }))))
}

function saveCsv(csv, filename) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

function showImport() {
  importRows = []
  el('csv-safe').checked = false
  importForm.hidden = true
  el('import-status').textContent = 'For signed amounts, a minus sign means expense and a positive amount means income.'
  el('import-preview').replaceChildren()
  importDialog.showModal()
}

async function reviewCSV(file) {
  if (importing || !file) return
  const status = el('import-status')
  if (file.size > 2 * 1024 * 1024) {
    status.textContent = 'Choose a CSV file smaller than 2 MB.'
    return
  }
  importing = true
  importForm.hidden = true
  try {
    const { records, skipped } = readStatement(await file.text())
    if (records.length > 2_000) throw new Error('Import up to 2,000 rows at a time.')
    const current = readLedger()
    importRows = []
    const list = document.createDocumentFragment()
    for (const [index, item] of records.entries()) {
      const exact = current.some((saved) => saved.id === item.id) || importRows.some((row) => row.item.id === item.id)
      const similar = !exact && (current.some((saved) => similarTransaction(item, saved)) ||
        importRows.some((row) => similarTransaction(item, row.item)))
      const label = document.createElement('label')
      label.className = 'import-row'
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.name = 'import-row'
      check.value = String(index)
      check.checked = !exact && !similar
      check.disabled = exact
      const content = document.createElement('span')
      const detail = document.createElement('small')
      content.textContent = item.description
      detail.textContent = [item.date, item.kind, amount(item.cents, item.currency === 'SGD' ? 'SGD' : 'MYR'), exact ? 'Already present' : similar ? 'Possible duplicate' : '']
        .filter(Boolean).join(' · ')
      content.append(detail)
      label.append(check, content)
      list.append(label)
      importRows.push({ item, check })
    }
    if (!importDialog.open) return
    el('import-preview').replaceChildren(list)
    status.textContent = recordCount(records.length) + ' ready for review.' + (skipped ? ' ' + skipped + ' invalid rows skipped.' : '')
    importForm.hidden = records.length === 0
  } catch (error) {
    status.textContent = error.message || 'Could not read this CSV file.'
  } finally {
    importing = false
  }
}

importForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const selected = importRows.filter(({ check }) => check.checked && !check.disabled).map(({ item }) => item)
  if (!selected.length) {
    el('import-status').textContent = 'Choose at least one transaction to import.'
    return
  }
  const saved = storeLedger((items, deletedIds) => {
    const ids = new Set(items.map((item) => item.id))
    const imported = selected.filter((item) => !ids.has(item.id)).map((item) =>
      deletedIds.has(item.id) ? { ...item, id: crypto.randomUUID() } : item)
    return [...imported, ...items]
  }, 'CSV imported. Choose All dates to see transactions across months.')
  if (saved) {
    el('period').value = 'all'
    resetTransactionFilters()
    render()
    importDialog.close()
    el('transactions-heading').focus()
  } else el('import-status').textContent = 'Could not save the imported transactions.'
})

// ---- Category management -----------------------------------------------
const categoryDialog = el('category-dialog')
const categoryForm = el('category-form')

function currentCategories() {
  return allCategories(localStorage)
}

function refreshCategorySelects() {
  const list = currentCategories()
  const keepRecord = fields.category.value
  const keepFilter = categoryFilter.value
  fields.category.replaceChildren(...list.map((category) => new Option(category, category)))
  categoryFilter.replaceChildren(new Option('All categories', 'all'), ...list.map((category) => new Option(category, category)))
  fields.category.value = list.includes(keepRecord) ? keepRecord : 'Other'
  categoryFilter.value = list.includes(keepFilter) ? keepFilter : 'all'
  updateSelectIcon(categoryFilter)
  updateSelectIcon(fields.category)
}

function buildCategoryList() {
  const custom = readCustomCategories(localStorage)
  const holder = el('category-list')
  holder.replaceChildren()
  if (custom.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = 'No personal categories yet. Add one above.'
    holder.append(empty)
    return
  }
  for (const name of custom) {
    const row = document.createElement('div')
    row.className = 'import-row'
    const label = document.createElement('span')
    label.textContent = name
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'danger'
    button.textContent = 'Remove'
    button.setAttribute('aria-label', 'Remove ' + name)
    button.disabled = categoryInUse(ledger, name)
    button.addEventListener('click', () => {
      const result = removeCustomCategory(localStorage, name)
      if (!result.ok) {
        categoryFeedback(result.reason)
        return
      }
      refreshCategorySelects()
      buildCategoryList()
      render()
    })
    row.append(label, button)
    holder.append(row)
  }
}

function categoryFeedback(message) {
  const feedback = el('category-feedback')
  feedback.textContent = message
  feedback.hidden = message.length === 0
}

el('nav-categories').addEventListener('click', () => {
  categoryFeedback('')
  categoryForm.elements.name.value = ''
  buildCategoryList()
  categoryDialog.showModal()
  categoryForm.elements.name.focus()
})

categoryForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const result = addCategory(localStorage, categoryForm.elements.name.value)
  if (!result.ok) {
    categoryFeedback(result.reason)
    return
  }
  categoryForm.elements.name.value = ''
  categoryFeedback('')
  refreshCategorySelects()
  buildCategoryList()
})

// ---- Fixed monthly expenses ---------------------------------------------
const fixedDialog = el('fixed-dialog')
const fixedForm = el('fixed-form')
const fixedCategorySelect = el('fixed-category')

function fixedFeedback(message) {
  const feedback = el('fixed-feedback')
  feedback.textContent = message
  feedback.hidden = message.length === 0
}

function refreshFixedCategoryOptions() {
  const list = currentCategories()
  const keep = fixedCategorySelect.value
  fixedCategorySelect.replaceChildren(...list.map((category) => new Option(category, category)))
  fixedCategorySelect.value = list.includes(keep) ? keep : 'Bills'
}

function buildFixedList() {
  const items = readFixedExpenses(localStorage)
  const holder = el('fixed-list')
  holder.replaceChildren()
  if (items.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = 'No fixed expenses yet. Add rent, insurance or subscriptions above.'
    holder.append(empty)
    return
  }
  for (const item of items) {
    const months = postedMonths(ledger, item)
    const row = document.createElement('div')
    row.className = 'import-row'
    const label = document.createElement('span')
    const name = document.createElement('strong')
    name.textContent = item.name
    const detail = document.createElement('small')
    detail.textContent = amount(item.cents, item.currency) + ' monthly · ' + item.category +
      (months.has(currentMonth) ? ' · posted this month' : '')
    label.append(name, detail)
    const actions = document.createElement('span')
    actions.className = 'fixed-actions'
    const post = document.createElement('button')
    post.type = 'button'
    post.className = 'primary'
    post.textContent = months.has(currentMonth) ? 'Posted' : 'Post this month'
    post.disabled = months.has(currentMonth)
    post.addEventListener('click', () => {
      if (storeLedger((items2, deletedIds) => applyFixedExpense(items2, item, currentMonth, deletedIds).records, 'Fixed expense posted to ' + monthNames.format(new Date(currentMonth + '-01')) + '.')) {
        buildFixedList()
      }
    })
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'danger'
    remove.textContent = 'Remove'
    remove.setAttribute('aria-label', 'Remove ' + item.name)
    remove.addEventListener('click', () => {
      const result = removeFixedExpense(localStorage, item.id)
      if (!result.ok) {
        fixedFeedback(result.reason)
        return
      }
      buildFixedList()
    })
    actions.append(post, remove)
    row.append(label, actions)
    holder.append(row)
  }
}

el('nav-fixed').addEventListener('click', () => {
  fixedFeedback('')
  fixedForm.elements.name.value = ''
  fixedForm.elements.amount.value = ''
  refreshFixedCategoryOptions()
  buildFixedList()
  fixedDialog.showModal()
  fixedForm.elements.name.focus()
})

fixedForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const parsed = parseMoney(fixedForm.elements.amount.value)
  const cents = parsed ? Math.abs(parsed.cents) : 0
  const result = addFixedExpense(localStorage, {
    name: fixedForm.elements.name.value,
    cents,
    currency: fixedForm.elements.currency.value === 'SGD' ? 'SGD' : 'MYR',
    category: fixedCategorySelect.value,
  })
  if (!result.ok) {
    fixedFeedback(result.reason)
    return
  }
  fixedForm.elements.name.value = ''
  fixedForm.elements.amount.value = ''
  fixedFeedback('')
  buildFixedList()
})

fields.category.replaceChildren(...categories.map((category) => new Option(category, category)))
categoryFilter.replaceChildren(new Option('All categories', 'all'), ...categories.map((category) => new Option(category, category)))
function receiptIsRedacted() {
  if (el('receipt-safe').checked) return true
  el('scan-status').textContent = 'Cover personal and account details, then tick the box before scanning.'
  el('receipt-safe').focus()
  return false
}

scanButton.addEventListener('click', () => {
  if (receiptIsRedacted()) receiptInput.click()
})
receiptInput.addEventListener('change', () => {
  void scanReceipt(receiptInput.files[0])
  receiptInput.value = ''
  el('receipt-safe').checked = false
})
sampleButton.addEventListener('click', async () => scanReceipt(await exampleReceipt(), true))
scanButton.addEventListener('dragover', (event) => {
  event.preventDefault()
  scanButton.classList.add('drag')
})
scanButton.addEventListener('dragleave', () => scanButton.classList.remove('drag'))
scanButton.addEventListener('drop', (event) => {
  event.preventDefault()
  scanButton.classList.remove('drag')
  void scanReceipt(event.dataTransfer.files[0])
  el('receipt-safe').checked = false
})
addButton.addEventListener('click', () => openRecord())
el('nav-import').addEventListener('click', showImport)
function statementIsRedacted() {
  if (el('csv-safe').checked) return true
  el('import-status').textContent = 'Remove personal and account details, then tick the box before choosing a CSV.'
  el('csv-safe').focus()
  return false
}

el('choose-csv').addEventListener('click', () => {
  if (statementIsRedacted()) el('csv-file').click()
})
el('csv-file').addEventListener('change', (event) => {
  if (statementIsRedacted()) void reviewCSV(event.target.files[0])
  event.target.value = ''
})
el('csv-template').addEventListener('click', () => saveCsv(
  'Date,Description,Amount,Type,Category\n' + today + ',Example receipt,24.50,expense,Food & drink\n',
  'money-ledger-template.csv',
))
el('export-ledger').addEventListener('click', () => saveCsv(exportStatement(ledger), 'money-ledger.csv'))
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close())
for (const control of [el('period'), searchBox, typeFilter, categoryFilter]) control.addEventListener('input', render)
const baseCurrencySelect = el('base-currency')
baseCurrencySelect.value = baseCurrency
baseCurrencySelect.addEventListener('change', () => updateBaseCurrency(baseCurrencySelect.value))
for (const button of document.querySelectorAll('.view-type')) {
  button.addEventListener('click', () => selectTransactionView(button.dataset.type))
}
el('clear-filters').addEventListener('click', () => {
  resetTransactionFilters()
  render()
  searchBox.focus()
})
window.addEventListener('hashchange', updateNavigation)
updateNavigation()
window.addEventListener('storage', (event) => {
  if (event.key !== null && event.key !== storageKey) return
  try {
    ledger = readLedger()
    render()
  } catch {
    el('notice').textContent = 'Your browser could not refresh the ledger.'
    el('notice').hidden = false
  }
})

// ---- Account sync (Firebase) -------------------------------------------
// Sign-in stays optional: with no Firebase project configured the app behaves
// exactly as before, local-only, and the account controls stay hidden.
const accountDialog = el('account-dialog')
const accountForm = el('account-form')
let creatingAccount = false
let cloudUser = null
let syncing = false

function showNotice(message) {
  const status = el('notice')
  status.textContent = message
  status.hidden = false
}

function updateAccountUi() {
  const signedIn = Boolean(cloudUser)
  el('nav-account').hidden = !firebaseEnabled || signedIn
  el('account-box').hidden = !signedIn
  el('cloud-privacy').hidden = !signedIn
  el('local-privacy').hidden = signedIn
  if (signedIn) el('account-email').textContent = cloudUser.email
}

async function runSync(message) {
  if (!cloudUser || syncing) return
  syncing = true
  try {
    while (cloudUser) {
      const user = cloudUser
      const snapshot = localStorage.getItem(storageKey)
      const synced = await syncNow(user, parseLedgerState(snapshot))
      // A save or delete during this request may have changed the local ledger.
      if (cloudUser?.uid !== user.uid || localStorage.getItem(storageKey) !== snapshot) continue
      saveLedgerState(synced)
      if (message) showNotice(message)
      break
    }
  } catch {
    showNotice('Could not reach the sync service. Your ledger is still saved in this browser.')
  } finally {
    syncing = false
  }
}

async function handleAccountChange(user) {
  cloudUser = user
  updateAccountUi()
  if (user) {
    await runSync('Signed in as ' + user.email + '. Ledger synced across your devices.')
    accountDialog.close()
  }
}

function setCreating(next) {
  creatingAccount = next
  el('account-save').textContent = next ? 'Create account' : 'Sign in'
  el('account-toggle').textContent = next ? 'Sign in instead' : 'Create account instead'
  accountForm.elements.password.autocomplete = next ? 'new-password' : 'current-password'
}

el('nav-account').addEventListener('click', () => {
  setCreating(false)
  recordFeedback('')
  el('account-feedback').hidden = true
  accountDialog.showModal()
  accountForm.elements.email.focus()
})

el('account-toggle').addEventListener('click', () => setCreating(!creatingAccount))

accountForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const feedback = el('account-feedback')
  const email = accountForm.elements.email.value.trim()
  const password = accountForm.elements.password.value
  const action = creatingAccount ? signUp : signIn
  // The auth state watcher in watchAccount() picks up the session change.
  action(email, password).catch((error) => {
    feedback.textContent = readableAuthError(error?.code)
    feedback.hidden = false
  })
})

function readableAuthError(code) {
  const messages = {
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/missing-password': 'Enter your password.',
    'auth/weak-password': 'Choose a password of at least 8 characters.',
    'auth/email-already-in-use': 'An account with this email already exists. Try signing in.',
    'auth/invalid-credential': 'The email or password is incorrect.',
    'auth/wrong-password': 'The email or password is incorrect.',
    'auth/user-not-found': 'The email or password is incorrect.',
    'auth/too-many-requests': 'Too many attempts. Try again later.',
    'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection.',
  }
  return messages[code] ?? 'Could not sign in. Check your email and password and try again.'
}

el('account-signout').addEventListener('click', async () => {
  try {
    await signOutAccount()
  } catch {
    showNotice('Could not sign out. Try again.')
  }
})

if (firebaseEnabled) {
  watchAccount(handleAccountChange).start()
}
try {
  ledger = readLedger()
} catch {
  el('notice').textContent = 'Browser storage could not be opened. Use a browser profile with storage enabled to save transactions.'
  el('notice').hidden = false
}
render()
