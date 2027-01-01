import { useEffect, useState } from 'react'
import { Check, Pencil, Search, Trash2, Volume2, X } from 'lucide-react'
import { dbAll, dbDel, dbPut } from '../db/indexedDB'
import CollectionTransfer from '../components/CollectionTransfer'
import { canSpeak, speak } from '../services/speechService'
import { formatWordNote } from '../services/annotationService'

const FILTERS = [
  ['all', 'All notes'], ['A1', 'A1 · Beginner'], ['B1', 'B1 · Intermediate'],
  ['C1', 'C1 · Advanced'], ['personal', 'Personal']
]

export default function NotesPage() {
  const [items, setItems] = useState([]), [filter, setFilter] = useState('all'), [search, setSearch] = useState(''), [book, setBook] = useState(''), [error, setError] = useState(''), [status, setStatus] = useState(''), [deleting, setDeleting] = useState(false)
  const [editingId, setEditingId] = useState(null), [editedNote, setEditedNote] = useState(''), [editedWordDetails, setEditedWordDetails] = useState(null)
  const load = async () => {
    try {
      const records = await dbAll('annotations')
      setItems(records.filter(item => item.kind === 'auto-note' || item.kind === 'note' || (item.kind === 'highlight' && item.note)).sort((a, b) => b.date - a.date))
      setError('')
    } catch (e) {
      setError(`Could not load notes: ${e.message}`)
    }
  }
  useEffect(() => { load() }, [])

  const books = [...new Set(items.map(item => item.book).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const query = search.trim().toLowerCase()
  const shown = items.filter(item => {
    const matchesLevel = filter === 'all' || (filter === 'personal' ? item.kind !== 'auto-note' : item.level === filter)
    const searchable = [item.text, item.note, item.meaning, item.ipa, item.partOfSpeech, item.example, ...(item.synonyms || []), ...(item.antonyms || [])].filter(Boolean).join(' ').toLowerCase()
    return matchesLevel && (!book || item.book === book) && searchable.includes(query)
  })
  const remove = async item => {
    try {
      await dbDel('annotations', item.id)
      setItems(current => current.filter(note => note.id !== item.id))
      setError('')
    } catch (e) {
      setError(`Could not delete note: ${e.message}`)
    }
  }
  const startEditing = item => {
    setStatus('')
    setEditingId(item.id)
    if (item.kind === 'auto-note') {
      setEditedWordDetails({
        word: item.text || '', level: item.level || 'A1', ipa: item.ipa || '',
        partOfSpeech: item.partOfSpeech || '', meaning: item.meaning || '',
        khmerTranslation: item.khmerTranslation || '', example: item.example || '',
        synonyms: (Array.isArray(item.synonyms) ? item.synonyms : []).join(', '),
        antonyms: (Array.isArray(item.antonyms) ? item.antonyms : []).join(', ')
      })
    } else {
      setEditedNote(item.note || '')
      setEditedWordDetails(null)
    }
  }
  const cancelEditing = () => {
    setEditingId(null)
    setEditedNote('')
    setEditedWordDetails(null)
  }
  const saveEdit = async item => {
    const updated = item.kind === 'auto-note'
      ? {
        ...item, ...editedWordDetails, text: editedWordDetails.word,
        synonyms: editedWordDetails.synonyms.split(',').map(value => value.trim()).filter(Boolean),
        antonyms: editedWordDetails.antonyms.split(',').map(value => value.trim()).filter(Boolean)
      }
      : { ...item, note: editedNote }
    if (item.kind === 'auto-note') updated.note = formatWordNote(updated)
    try {
      await dbPut('annotations', updated)
      setItems(current => current.flatMap(note => note.id === item.id
        ? updated.kind === 'highlight' && !updated.note ? [] : [updated]
        : [note]))
      cancelEditing()
      setError('')
      setStatus('Note updated.')
    } catch (e) {
      setStatus('')
      setError(`Could not update note: ${e.message}`)
    }
  }
  const removeAll = async () => {
    if (deleting || !items.length || !confirm(`Delete all ${items.length} notes? This cannot be undone.`)) return
    setDeleting(true)
    const results = await Promise.allSettled(items.map(item => dbDel('annotations', item.id)))
    const failedIds = new Set()
    results.forEach((result, index) => {
      if (result.status === 'rejected') failedIds.add(items[index].id)
    })
    setItems(current => current.filter(item => failedIds.has(item.id)))
    setError(failedIds.size
      ? `Could not delete ${failedIds.size} note${failedIds.size === 1 ? '' : 's'}. Please try again.`
      : '')
    setDeleting(false)
  }

  return <div className="p-4">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-bold">Notes</h1>
      {items.length > 0 && <button type="button" disabled={deleting} onClick={removeAll}
        className="flex items-center gap-2 rounded-full bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:cursor-wait disabled:opacity-60">
        <Trash2 size={16} />{deleting ? 'Deleting…' : 'Delete all notes'}
      </button>}
    </div>
    <CollectionTransfer category="notes" items={items} book={book} onImported={load} />
    <div className="mb-4 flex flex-wrap gap-2">
      <div className="flex min-w-[10rem] flex-1 items-center gap-2 rounded-full bg-white px-4 py-2 shadow-sm">
        <Search size={18} className="text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notes or words" className="flex-1 outline-none" />
      </div>
      <select aria-label="Filter notes by book" value={book} onChange={e => setBook(e.target.value)} className="max-w-[12rem] rounded-full bg-white px-3 shadow-sm">
        <option value="">All books</option>{books.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
    </div>
    <div className="mb-4 flex flex-wrap gap-2">
      {FILTERS.map(([id, label]) => <button key={id} onClick={() => setFilter(id)}
        className={`rounded-full px-3 py-2 text-sm ${filter === id ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 shadow-sm'}`}>{label}</button>)}
    </div>
    {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {status && <p role="status" className="mb-3 text-sm text-green-700">{status}</p>}
    {!shown.length && <p className="mt-16 text-center text-slate-400">No notes in this group yet. Save a Word auto note or a personal note while reading.</p>}
    <div className="space-y-3">
      {shown.map(item => {
        const wordNote = item.kind === 'auto-note'
        const fields = [
          ['IPA', item.ipa?.replace(/^\/|\/$/g, '')], ['Part of speech', item.partOfSpeech],
          ['Meaning', item.meaning || item.note],
          ['Khmer', item.khmerTranslation], ['Ex', item.example],
          ['Synonyms', item.synonyms?.join(', ') || (item.synonyms ? 'None' : '')],
          ['Antonyms', item.antonyms?.join(', ') || (item.antonyms ? 'None' : '')]
        ].filter(([, value]) => value)
        return <article key={item.id} className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-1">
              <h2 className="min-w-0 break-words font-semibold">{item.text}</h2>
              {canSpeak() && <button type="button" aria-label={`Listen to ${item.text}`} title="Listen to word"
                className="shrink-0 rounded-lg p-1 text-indigo-700 transition hover:bg-indigo-50 active:scale-95"
                onClick={() => speak(item.text)}><Volume2 size={18} /></button>}
            </div>
            {item.level && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">{item.level}</span>}
          </div>
          {editingId === item.id
            ? <div className="space-y-2">
              {wordNote
                ? <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-600">CEFR level
                    <select aria-label="Edit CEFR level" value={editedWordDetails.level} onChange={event => setEditedWordDetails(current => ({ ...current, level: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm">
                      {['A1', 'B1', 'C1'].map(level => <option key={level} value={level}>{level}</option>)}
                    </select>
                  </label>
                  {[
                    ['word', 'Word'], ['ipa', 'IPA'], ['partOfSpeech', 'Part of speech'], ['meaning', 'Meaning'],
                    ['khmerTranslation', 'Khmer translation'], ['example', 'Example'],
                    ['synonyms', 'Synonyms (comma-separated)'], ['antonyms', 'Antonyms (comma-separated)']
                  ].map(([field, label]) => <label key={field} className="block text-xs font-medium text-slate-600">{label}
                    <textarea aria-label={`Edit ${label}`} value={editedWordDetails[field]} onChange={event => setEditedWordDetails(current => ({ ...current, [field]: event.target.value }))} rows={field === 'meaning' || field === 'khmerTranslation' || field === 'example' ? 2 : 1} className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
                  </label>)}
                </div>
                : <label className="block text-xs font-medium text-slate-600">Note
                  <textarea aria-label={`Edit note for ${item.text}`} value={editedNote} onChange={event => setEditedNote(event.target.value)} rows={3} className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
                </label>}
              <div className="flex gap-2">
                <button type="button" className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white" onClick={() => void saveEdit(item)}><Check size={14} />Save</button>
                <button type="button" className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600" onClick={cancelEditing}><X size={14} />Cancel</button>
              </div>
            </div>
            : wordNote
              ? <dl className="space-y-1 text-sm">{fields.map(([label, value]) => <div key={label} className="break-words"><dt className="inline font-medium text-slate-600">{label}: </dt><dd className="inline whitespace-pre-wrap">{value}</dd></div>)}</dl>
              : item.note && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{item.note}</p>}
          <div className="mt-3 flex items-center text-xs text-slate-400">{item.book || 'Unknown book'} · page {item.page} · {item.date ? new Date(item.date).toLocaleDateString() : ''}
            {editingId !== item.id && <button type="button" aria-label={`Edit ${wordNote ? 'word details' : 'note'} for ${item.text}`} className="ml-auto rounded p-2 text-indigo-700 hover:bg-indigo-50" onClick={() => startEditing(item)}><Pencil size={16} /></button>}
            <button type="button" aria-label={`Delete note for ${item.text}`} className="rounded p-2 text-red-500 hover:bg-red-50" onClick={() => remove(item)}><Trash2 size={16} /></button>
          </div>
        </article>
      })}
    </div>
  </div>
}
