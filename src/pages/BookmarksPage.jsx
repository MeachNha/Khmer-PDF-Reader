import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { dbAll, dbDel, dbGet, dbPut } from '../db/indexedDB'
import CollectionTransfer from '../components/CollectionTransfer'

export default function BookmarksPage({ onOpen }) {
  const [items, setItems] = useState([]), [book, setBook] = useState('')
  const load = async () => setItems((await dbAll('bookmarks')).sort((a, b) => b.date - a.date))
  useEffect(() => { load() }, [])
  const books = [...new Set(items.map(item => item.book).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const shown = items.filter(item => !book || item.book === book)
  const open = async (b) => { const m = await dbGet('books', b.bookId); if (m) { await dbPut('books', { ...m, page: b.page }); onOpen(b.bookId) } else alert('Book was deleted.') }
  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Bookmarks</h1>
        <select aria-label="Filter bookmarks by book" value={book} onChange={e => setBook(e.target.value)} className="max-w-[12rem] rounded-full bg-white px-3 py-2 shadow-sm">
          <option value="">All books</option>{books.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
      <CollectionTransfer category="bookmarks" items={items} book={book} onImported={load} />
      {!shown.length && <p className="mt-20 text-center text-slate-400">No bookmarks yet.</p>}
      {shown.map(b => (
        <div key={b.id} className="flex items-center rounded-2xl bg-white p-4 shadow-sm">
          <button className="flex-1 text-left" onClick={() => open(b)}>
            <div className="font-semibold">{b.book} · page {b.page}</div>
            {b.note && <div className="text-sm text-slate-600">{b.note}</div>}
            <div className="text-xs text-slate-400">{new Date(b.date).toLocaleString()}</div>
          </button>
          <button className="p-2 text-red-500" onClick={async () => { await dbDel('bookmarks', b.id); load() }}><Trash2 size={18} /></button>
        </div>))}
    </div>
  )
}
