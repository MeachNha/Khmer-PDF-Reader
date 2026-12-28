import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { dbAll, dbPut } from '../db/indexedDB'
import { exportCollection, exportCollectionCsv, prepareCollectionImport } from '../services/collectionTransferService'

const STORE_BY_CATEGORY = { notes: 'annotations', quotes: 'quotes', bookmarks: 'bookmarks', opinions: 'opinions' }

export default function CollectionTransfer({ category, items, book, csvItems, onImported }) {
  const fileInput = useRef(null)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState(false)
  const scopedItems = items.filter(item => !book || item.book === book)
  const scopedCsvItems = csvItems || scopedItems

  const exportItems = () => {
    try {
      exportCollection(category, scopedItems, book)
      setError(false)
      setMessage(`Exported ${scopedItems.length} ${category}.`)
    } catch (e) {
      setError(true)
      setMessage(`Could not export ${category}: ${e.message}`)
    }
  }

  const exportCsv = () => {
    try {
      exportCollectionCsv(category, scopedCsvItems, book)
      setError(false)
      setMessage(`Exported ${scopedCsvItems.length} ${category} as CSV.`)
    } catch (e) {
      setError(true)
      setMessage(`Could not export ${category} as CSV: ${e.message}`)
    }
  }

  const importItems = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true); setMessage(''); setError(false)
    try {
      const store = STORE_BY_CATEGORY[category]
      const [existing, books] = await Promise.all([dbAll(store), dbAll('books')])
      const result = await prepareCollectionImport(file, category, existing, books)
      if (!result.records.length) {
        setMessage(`No new ${category} to import. Skipped ${result.skipped} already-existing item${result.skipped === 1 ? '' : 's'}.`)
        return
      }
      if (!confirm(`Import ${result.records.length} new ${category} and skip ${result.skipped} existing item${result.skipped === 1 ? '' : 's'}?`)) return

      const writes = await Promise.allSettled(result.records.map(record => dbPut(store, record)))
      const imported = writes.filter(write => write.status === 'fulfilled').length
      const failed = writes.length - imported
      if (imported) await onImported()
      if (failed) {
        setError(true)
        setMessage(`Imported ${imported}; ${failed} ${category} could not be imported. Skipped ${result.skipped} existing item${result.skipped === 1 ? '' : 's'}.`)
      } else {
        setMessage(`Imported ${imported} ${category}; skipped ${result.skipped} existing item${result.skipped === 1 ? '' : 's'}.${result.unmatchedBooks ? ` ${result.unmatchedBooks} item${result.unmatchedBooks === 1 ? '' : 's'} could not be linked to a local book with the same title.` : ''}`)
      }
    } catch (e) {
      setError(true)
      setMessage(`Could not import ${category}: ${e.message}`)
    } finally {
      setBusy(false)
    }
  }

  return <div className="mb-4 flex flex-wrap items-center gap-2">
    <button type="button" disabled={busy || !scopedItems.length} onClick={exportItems}
      className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-40">
      <Download size={16} />Export JSON {book || 'all books'}
    </button>
    <button type="button" disabled={busy || !scopedCsvItems.length} onClick={exportCsv}
      className="flex items-center gap-2 rounded-full bg-indigo-50 px-4 py-2 text-sm text-indigo-700 disabled:opacity-40">
      <Download size={16} />Export CSV {book || 'all books'}
    </button>
    <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}
      className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm text-slate-700 shadow-sm disabled:opacity-50">
      <Upload size={16} />Import {category}
    </button>
    <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={importItems} />
    {message && <p role={error ? 'alert' : 'status'} className={`w-full text-sm ${error ? 'text-red-700' : 'text-slate-600'}`}>{message}</p>}
  </div>
}
