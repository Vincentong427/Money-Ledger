// User-managed transaction categories. The built-in list stays the default;
// personal additions are stored in localStorage and survive CSV export/import
// unchanged, since categories are plain strings on each record.
import { categories as defaultCategories } from './model.js'

const storeKey = 'ringgit-ledger.categories.v1'
const maxCategories = 30
const maxNameLength = 24

const validName = (name) => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= maxNameLength

export function normalizeCategoryName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ')
}

export function readCustomCategories(storage) {
  const saved = storage.getItem(storeKey)
  let list
  try { list = saved === null ? [] : JSON.parse(saved) } catch { return [] }
  if (!Array.isArray(list)) return []
  return list.filter(validName).map(normalizeCategoryName)
}

export function allCategories(storage) {
  return [...defaultCategories, ...readCustomCategories(storage)]
}

export function addCategory(storage, name) {
  const clean = normalizeCategoryName(name)
  if (!validName(clean)) return { ok: false, reason: 'Enter a category name between 1 and 24 characters.' }
  if (allCategories(storage).some((category) => category.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, reason: 'This category already exists.' }
  }
  const list = readCustomCategories(storage)
  if (list.length + defaultCategories.length >= maxCategories) {
    return { ok: false, reason: 'Category list is full. Remove one before adding another.' }
  }
  list.push(clean)
  storage.setItem(storeKey, JSON.stringify(list))
  return { ok: true, categories: [...defaultCategories, ...list] }
}

export function removeCustomCategory(storage, name) {
  const clean = normalizeCategoryName(name)
  if (defaultCategories.includes(clean)) return { ok: false, reason: 'Built-in categories cannot be removed.' }
  const list = readCustomCategories(storage)
  const next = list.filter((category) => category !== clean)
  if (next.length === list.length) return { ok: false, reason: 'This category is not in your list.' }
  storage.setItem(storeKey, JSON.stringify(next))
  return { ok: true, categories: [...defaultCategories, ...next] }
}

export function categoryInUse(records, name) {
  const clean = normalizeCategoryName(name)
  return records.some((item) => item.category === clean)
}
