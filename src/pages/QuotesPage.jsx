import { useEffect, useState } from 'react'
import { Search, Volume2, Copy, Pencil, Trash2, BookOpen } from 'lucide-react'
import { dbAll, dbDel, dbGet, dbPut } from '../db/indexedDB'
import { speak, canSpeak } from '../services/speechService'
import CollectionTransfer from '../components/CollectionTransfer'

export default function QuotesPage({ onOpen }) {
  const [items, setItems] = useState([]), [q, setQ] = useState(''), [book, setBook] = useState(''), [expanded, setExpanded] = useState({})
  const load = async () => setItems((await dbAll('quotes')).sort((a, b) => b.date - a.date))
  useEffect(() => { load() }, [])
  const books = [...new Set(items.map(i => i.book).filter(Boolean))]
  const shown = items.filter(i => (!book || i.book === book) && (`${i.text} ${i.km}`.toLowerCase().includes(q.toLowerCase())))
  const open = async i => { const meta = await dbGet('books', i.bookId); if (meta) { await dbPut('books', { ...meta, page: i.page }); onOpen(i.bookId, i.page) } else alert('Book was deleted.') }
  const ib = 'flex items-center gap-1 rounded-full px-3 py-2 text-sm text-slate-600 active:bg-indigo-50'
  return <div className="p-4"><div className="mb-4 flex flex-wrap gap-2"><div className="flex min-w-[10rem] flex-1 items-center gap-2 rounded-full bg-white px-4 py-2 shadow-sm"><Search size={18} className="text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search English or Khmer" className="flex-1 outline-none" /></div><select value={book} onChange={e => setBook(e.target.value)} className="max-w-[10rem] rounded-full bg-white px-3 shadow-sm"><option value="">All books</option>{books.map(b => <option key={b}>{b}</option>)}</select></div>
    <CollectionTransfer category="quotes" items={items} book={book} csvItems={shown} onImported={load} />
    {!shown.length && <p className="mt-20 text-center text-slate-400">No quotes yet. Select a sentence in a book and tap Quote.</p>}
    <div className="space-y-3">{shown.map(i => <article key={i.id} className="rounded-2xl bg-white p-4 shadow-sm"><div className="font-semibold">{i.text}</div>{i.km && <div className="text-lg text-indigo-700">{i.km}</div>}{i.explanation && <><button className="my-1 text-sm text-indigo-600" onClick={() => setExpanded(x => ({ ...x, [i.id]: !x[i.id] }))}>{expanded[i.id] ? 'Hide explanation' : 'Show explanation'}</button>{expanded[i.id] && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{i.explanation}</p>}</>}{i.note && <div className="mt-1 text-sm text-slate-600">Note: {i.note}</div>}<div className="mt-2 text-xs text-slate-400">{i.book || 'Unknown book'} · p.{i.page} · {new Date(i.date).toLocaleDateString()}</div><div className="mt-1 flex flex-wrap">{canSpeak() && <button className={ib} onClick={() => speak(i.text)}><Volume2 size={16} />Listen</button>}<button className={ib} onClick={() => navigator.clipboard?.writeText(`${i.text}\n${i.km || ''}\n${i.explanation || ''}`)}><Copy size={16} />Copy</button><button className={ib} onClick={async () => { const note = prompt('Edit note', i.note || ''); if (note !== null) { await dbPut('quotes', { ...i, note }); load() } }}><Pencil size={16} />Note</button><button className={ib} onClick={() => open(i)}><BookOpen size={16} />Open in book</button><button className={ib + ' ml-auto text-red-500'} onClick={async () => { if (confirm('Delete this quote?')) { await dbDel('quotes', i.id); load() } }}><Trash2 size={16} /></button></div></article>)}</div></div>
}
