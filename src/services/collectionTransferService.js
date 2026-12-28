const FORMAT = 'khmer-reader-collection'
const VERSION = 1

const normalize = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

function getRecordKey(category, record) {
  const book = normalize(record.book) || String(record.bookId || '')
  const text = normalize(record.text)
  if (category === 'notes') {
    const note = record.kind === 'auto-note' ? normalize(record.meaning || record.note) : normalize(record.note)
    return JSON.stringify([record.kind, book, record.page ?? '', text, normalize(record.level), note])
  }
  if (category === 'quotes') return JSON.stringify([book, text])
  if (category === 'opinions') return JSON.stringify([book, normalize(record.title), text])
  return JSON.stringify([book, record.page ?? '', normalize(record.note)])
}

function isValidRecordList(category, records) {
  return Array.isArray(records) && records.every(record =>
    record && typeof record === 'object' && !Array.isArray(record) &&
    typeof record.id === 'string' &&
    (category === 'opinions'
      ? typeof record.text === 'string' && !!record.text.trim() && (record.title === undefined || typeof record.title === 'string')
      : category !== 'notes' || record.kind === 'auto-note' || record.kind === 'note' || (record.kind === 'highlight' && record.note))
  )
}

export function exportCollection(category, records, book) {
  const payload = {
    format: FORMAT,
    version: VERSION,
    category,
    exportedAt: new Date().toISOString(),
    book: book || null,
    items: records
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  const scope = (book || 'all-books').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '')
  link.href = url
  link.download = `khmer-reader-${category}-${scope}-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportCollectionCsv(category, records, book) {
  const columns = {
    notes: {
      headers: ['Text', 'Type', 'CEFR', 'IPA', 'Part of speech', 'Meaning', 'Khmer', 'Example', 'Synonyms', 'Antonyms', 'Note', 'Book', 'Page', 'Date'],
      row: item => [item.text, item.kind, item.level, item.ipa?.replace(/^\/|\/$/g, ''), item.partOfSpeech, item.meaning, item.khmerTranslation, item.example, item.synonyms, item.antonyms, item.note, item.book, item.page, item.date]
    },
    quotes: {
      headers: ['English', 'Khmer', 'Explanation', 'Note', 'Book', 'Page', 'Date'],
      row: item => [item.text, item.km, item.explanation, item.note, item.book, item.page, item.date]
    },
    bookmarks: {
      headers: ['Book', 'Page', 'Note', 'Date'],
      row: item => [item.book, item.page, item.note, item.date]
    },
    opinions: {
      headers: ['Title', 'Opinion', 'Book', 'Created', 'Updated'],
      row: item => [item.title, item.text, item.book, item.createdAt, item.updatedAt]
    }
  }[category]
  const escape = value => `"${String(Array.isArray(value) ? value.join(', ') : value ?? '').replace(/"/g, '""')}"`
  const rows = [columns.headers, ...records.map(columns.row)]
  const contents = '\ufeff' + rows.map(row => row.map(escape).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  const scope = (book || 'all-books').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '')
  link.href = url
  link.download = `khmer-reader-${category}-${scope}-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function prepareCollectionImport(file, category, existing, books) {
  const payload = JSON.parse(await file.text())
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
    payload.format !== FORMAT || payload.version !== VERSION || payload.category !== category ||
    !isValidRecordList(category, payload.items)) {
    throw new Error(`Choose a valid ${category} export file.`)
  }

  const ids = new Set(existing.map(record => record.id))
  const keys = new Set(existing.map(record => getRecordKey(category, record)))
  const records = []
  let skipped = 0
  let unmatchedBooks = 0

  for (const item of payload.items) {
    const localBook = item.book && books.find(book => normalize(book.name) === normalize(item.book))
    const record = localBook ? { ...item, bookId: localBook.id } : item
    const key = getRecordKey(category, record)
    if (ids.has(record.id) || keys.has(key)) {
      skipped++
      continue
    }
    ids.add(record.id)
    keys.add(key)
    records.push(record)
    if (record.book && record.bookId && !localBook) unmatchedBooks++
  }
  return { records, skipped, unmatchedBooks }
}
