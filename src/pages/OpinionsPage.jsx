import { useEffect, useState } from 'react'
import { BookOpen, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { dbAll, dbDel, dbPut, uid } from '../db/indexedDB'
import CollectionTransfer from '../components/CollectionTransfer'

export default function OpinionsPage() {
  const [items, setItems] = useState([])
  const [books, setBooks] = useState([])
  const [bookFilter, setBookFilter] = useState('')
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [editorBookId, setEditorBookId] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      const [opinions, bookRecords] = await Promise.all([dbAll('opinions'), dbAll('books')])
      setItems(opinions.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)))
      setBooks(bookRecords.sort((a, b) => a.name.localeCompare(b.name)))
      setError('')
    } catch (e) {
      setError(`Could not load opinions: ${e.message}`)
    }
  }

  useEffect(() => { load() }, [])

  const selectedBook = books.find(book => book.id === editorBookId)
  const shown = items.filter(item =>
    (!bookFilter || item.book === bookFilter) &&
    `${item.title || ''} ${item.text || ''} ${item.book || ''}`.toLowerCase().includes(search.trim().toLowerCase())
  )

  const resetEditor = () => {
    setEditingId('')
    setTitle('')
    setText('')
    setEditorBookId('')
  }

  const saveOpinion = async event => {
    event.preventDefault()
    if (!text.trim()) {
      setError('Write your opinion before saving.')
      return
    }
    setSaving(true)
    try {
      const previous = items.find(item => item.id === editingId)
      const now = Date.now()
      const opinion = {
        id: previous?.id || uid(),
        title: title.trim(),
        text: text.trim(),
        bookId: selectedBook?.id || '',
        book: selectedBook?.name || '',
        createdAt: previous?.createdAt || now,
        updatedAt: now
      }
      await dbPut('opinions', opinion)
      setItems(current => [opinion, ...current.filter(item => item.id !== opinion.id)]
        .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)))
      resetEditor()
      setError('')
    } catch (e) {
      setError(`Could not save opinion: ${e.message}`)
    } finally {
      setSaving(false)
    }
  }

  const editOpinion = opinion => {
    setEditingId(opinion.id)
    setTitle(opinion.title || '')
    setText(opinion.text || '')
    setEditorBookId(opinion.bookId || '')
    setError('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const deleteOpinion = async opinion => {
    if (!confirm(`Delete this opinion${opinion.title ? ` "${opinion.title}"` : ''}?`)) return
    try {
      await dbDel('opinions', opinion.id)
      setItems(current => current.filter(item => item.id !== opinion.id))
      if (editingId === opinion.id) resetEditor()
      setError('')
    } catch (e) {
      setError(`Could not delete opinion: ${e.message}`)
    }
  }

  return <div className="mx-auto max-w-3xl space-y-4 p-4">
    <h1 className="text-xl font-bold">My Opinion</h1>
    <form onSubmit={saveOpinion} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{editingId ? 'Edit your opinion' : 'Write your opinion'}</h2>
      <input value={title} onChange={event => setTitle(event.target.value)} maxLength={120}
        placeholder="Title (optional)" aria-label="Opinion title"
        className="w-full rounded-xl border p-3 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
      <select value={editorBookId} onChange={event => setEditorBookId(event.target.value)} aria-label="Link opinion to a book"
        className="w-full rounded-xl border bg-white p-3">
        <option value="">Not linked to a book</option>
        {books.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
      </select>
      <textarea value={text} onChange={event => setText(event.target.value)} required rows={5}
        placeholder="What do you think about what you read?"
        aria-label="Your opinion"
        className="w-full resize-y rounded-xl border p-3 leading-relaxed outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">
          {editingId ? <Pencil size={16} /> : <Plus size={16} />}{saving ? 'Saving…' : editingId ? 'Update opinion' : 'Save opinion'}
        </button>
        {editingId && <button type="button" onClick={resetEditor} className="flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-700"><X size={16} />Cancel</button>}
      </div>
    </form>

    <CollectionTransfer category="opinions" items={items} book={bookFilter} onImported={load} />
    <div className="flex flex-wrap gap-2">
      <label className="flex min-w-[10rem] flex-1 items-center gap-2 rounded-full bg-white px-4 py-2 shadow-sm">
        <Search size={18} className="shrink-0 text-slate-400" />
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search opinions"
          className="min-w-0 flex-1 outline-none" />
      </label>
      <select value={bookFilter} onChange={event => setBookFilter(event.target.value)} aria-label="Filter opinions by book"
        className="max-w-[14rem] rounded-full bg-white px-3 shadow-sm">
        <option value="">All books</option>
        {books.map(book => <option key={book.id} value={book.name}>{book.name}</option>)}
      </select>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!shown.length && <div className="mt-12 text-center text-slate-400"><BookOpen className="mx-auto mb-2" size={36} />No opinions found. Write down what you think about your reading.</div>}
    <div className="space-y-3">
      {shown.map(opinion => <article key={opinion.id} className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 break-words font-semibold">{opinion.title || 'My opinion'}</h2>
          <div className="flex shrink-0 gap-1">
            <button type="button" aria-label="Edit opinion" onClick={() => editOpinion(opinion)} className="rounded-lg p-2 text-indigo-600 hover:bg-indigo-50"><Pencil size={16} /></button>
            <button type="button" aria-label="Delete opinion" onClick={() => deleteOpinion(opinion)} className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
          </div>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{opinion.text}</p>
        <div className="mt-3 text-xs text-slate-400">{opinion.book || 'Not linked to a book'} · {new Date(opinion.updatedAt || opinion.createdAt).toLocaleString()}</div>
      </article>)}
    </div>
  </div>
}
