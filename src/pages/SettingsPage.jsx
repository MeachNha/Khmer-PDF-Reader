import { useEffect, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { dbAll, dbPut } from '../db/indexedDB'
import { getSettings, saveSettings, clearCache, testGeminiTranslationConnection, testOpenRouterTranslationConnection, DEFAULT_OPENROUTER_TRANSLATION_MODEL } from '../services/translationService'
import { clearExplanationCache, defaultModel, testAIConnection } from '../services/aiService'
import { clearSharedBackup, readSharedBackup } from '../services/sharedBackup'

const links = { gemini: ['Google AI Studio', 'https://aistudio.google.com/app/apikey'], groq: ['Groq console', 'https://console.groq.com/keys'], openrouter: ['OpenRouter', 'https://openrouter.ai/keys'] }
const BACKUP_FORMAT = 'khmer-reader-backup'
const BACKUP_VERSION = 1

function isRecordList(value) {
  return Array.isArray(value) && value.every(record =>
    record && typeof record === 'object' && !Array.isArray(record) && typeof record.id === 'string'
  )
}

const normalize = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

function recordKey(store, record) {
  const book = normalize(record.book) || String(record.bookId || '')
  const text = normalize(record.text)
  if (store === 'annotations') {
    const note = record.kind === 'auto-note' ? normalize(record.meaning || record.note) : normalize(record.note)
    return JSON.stringify([record.kind, book, record.page ?? '', text, normalize(record.level), note])
  }
  if (store === 'quotes') return JSON.stringify([book, text])
  if (store === 'opinions') return JSON.stringify([book, normalize(record.title), text])
  return JSON.stringify([book, record.page ?? '', normalize(record.note)])
}

function getNewRecords(incoming, existing, store, linkToLocalBook) {
  const ids = new Set(existing.map(record => record.id))
  const keys = new Set(existing.map(record => recordKey(store, record)))
  const records = []
  let skipped = 0
  for (const item of incoming) {
    const record = linkToLocalBook(item)
    const key = recordKey(store, record)
    if (ids.has(record.id) || keys.has(key)) {
      skipped++
      continue
    }
    ids.add(record.id)
    keys.add(key)
    records.push(record)
  }
  return { records, skipped }
}

export default function SettingsPage() {
  const [s, setS] = useState(() => {
    const current = getSettings()
    const migrated = { ...current }
    let hasChanges = false
    if (current.aiProvider === 'groq' && current.aiModel === 'llama-3.3-70b-versatile') {
      migrated.aiModel = defaultModel('groq')
      hasChanges = true
    }
    if (current.openrouterTranslateModel === 'meta-llama/llama-3.3-70b-instruct:free') {
      migrated.openrouterTranslateModel = DEFAULT_OPENROUTER_TRANSLATION_MODEL
      hasChanges = true
    }
    if (hasChanges) saveSettings(migrated)
    return hasChanges ? migrated : current
  }), [ok, setOk] = useState(''), [showKey, setShowKey] = useState(false), [showTranslationKey, setShowTranslationKey] = useState(false), [testing, setTesting] = useState(false)
  const [backupMessage, setBackupMessage] = useState(''), [backupError, setBackupError] = useState(false), [backupBusy, setBackupBusy] = useState(false)
  const [sharedBackupFile, setSharedBackupFile] = useState(null)
  const [testingTranslationKey, setTestingTranslationKey] = useState(false), [translationKeyMessage, setTranslationKeyMessage] = useState(''), [translationKeyError, setTranslationKeyError] = useState(false)
  const [exportSelection, setExportSelection] = useState({ notes: true, opinions: true, quotes: true, bookmarks: true, settings: true })
  const fileInput = useRef(null)
  const set = p => { const n = { ...s, ...p }; setS(n); saveSettings(n) }
  useEffect(() => {
    const url = new URL(window.location.href)
    const shared = url.searchParams.get('sharedBackup') === '1'
    const shareError = url.searchParams.get('sharedBackupError')
    if (!shared && !shareError) return

    url.searchParams.delete('sharedBackup')
    url.searchParams.delete('sharedBackupError')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)

    if (shareError) {
      setBackupError(true)
      setBackupMessage(shareError === 'invalid'
        ? 'The shared file was not a single, non-empty JSON file. Choose a Khmer Reader backup to import.'
        : 'Could not receive the shared file. Please share it again or choose the backup file here.')
      return
    }

    let active = true
    const loadSharedBackup = async () => {
      try {
        const file = await readSharedBackup()
        if (!file) throw new Error('No shared backup was found. Please share it again or choose the file here.')
        if (active) {
          setSharedBackupFile(file)
          setBackupError(false)
          setBackupMessage(`${file.name} received. Tap “Import shared backup” to review and import it.`)
        }
      } catch (error) {
        if (active) {
          setBackupError(true)
          setBackupMessage(`Could not open the shared backup: ${error.message}`)
        }
      }
    }
    void loadSharedBackup()
    return () => { active = false }
  }, [])
  const provider = s.aiProvider || 'gemini', field = 'w-full rounded-xl border bg-white p-3'
  const test = async () => { setTesting(true); setOk('Testing…'); try { await testAIConnection(); setOk('Connection successful.') } catch (e) { setOk(e.message) } finally { setTesting(false) } }
  const testTranslationKey = async () => {
    setTestingTranslationKey(true); setTranslationKeyMessage(`Testing ${s.provider === 'openrouter' ? 'OpenRouter' : 'Gemini'} translation key…`); setTranslationKeyError(false)
    try {
      const testConnection = s.provider === 'openrouter' ? testOpenRouterTranslationConnection : testGeminiTranslationConnection
      setTranslationKeyMessage(await testConnection())
    } catch (e) {
      setTranslationKeyError(true)
      setTranslationKeyMessage(e.message)
    } finally {
      setTestingTranslationKey(false)
    }
  }
  const exportBackup = async () => {
    setBackupBusy(true); setBackupMessage(''); setBackupError(false)
    try {
      const selected = Object.entries(exportSelection).filter(([, include]) => include).map(([name]) => name)
      if (!selected.length) throw new Error('Select at least one data type to export.')
      const stores = selected.some(name => name !== 'settings')
        ? await Promise.all([dbAll('annotations'), dbAll('opinions'), dbAll('quotes'), dbAll('bookmarks')])
        : [[], [], [], []]
      const [annotations, opinions, quotes, bookmarks] = stores
      const backup = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString()
      }
      if (exportSelection.notes) backup.notes = annotations.filter(item => item.kind === 'auto-note' || item.kind === 'note' || (item.kind === 'highlight' && item.note))
      if (exportSelection.opinions) backup.opinions = opinions
      if (exportSelection.quotes) backup.quotes = quotes
      if (exportSelection.bookmarks) backup.bookmarks = bookmarks
      if (exportSelection.settings) backup.settings = getSettings()
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `khmer-reader-${selected.join('-')}-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setBackupMessage(`Exported ${selected.map(name => name === 'notes' ? `${backup.notes.length} notes` : name === 'opinions' ? `${backup.opinions.length} opinions` : name === 'quotes' ? `${backup.quotes.length} quotes` : name === 'bookmarks' ? `${backup.bookmarks.length} bookmarks` : 'settings').join(', ')}.`)
    } catch (e) {
      setBackupError(true)
      setBackupMessage(`Could not export backup: ${e.message}`)
    } finally {
      setBackupBusy(false)
    }
  }
  const importBackupFile = async (file, isShared = false) => {
    setBackupBusy(true); setBackupMessage(''); setBackupError(false)
    let clearReceivedFile = false
    try {
      const backup = JSON.parse(await file.text())
      if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
        throw new Error('This file is not a supported Khmer Reader backup.')
      }
      const validNotes = backup.notes === undefined || (
        isRecordList(backup.notes) && backup.notes.every(item => item.kind === 'auto-note' || item.kind === 'note' || (item.kind === 'highlight' && item.note))
      )
      const validOpinions = backup.opinions === undefined || (
        isRecordList(backup.opinions) && backup.opinions.every(item => typeof item.text === 'string' && item.text.trim() && (item.title === undefined || typeof item.title === 'string'))
      )
      if (backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION || !validNotes ||
        !validOpinions ||
        (backup.quotes !== undefined && !isRecordList(backup.quotes)) ||
        (backup.bookmarks !== undefined && !isRecordList(backup.bookmarks)) ||
        (backup.settings !== undefined && (!backup.settings || typeof backup.settings !== 'object' || Array.isArray(backup.settings))) ||
        !['notes', 'opinions', 'quotes', 'bookmarks', 'settings'].some(name => backup[name] !== undefined)) {
        throw new Error('This file is not a supported Khmer Reader backup.')
      }
      const [books, existingNotes, existingOpinions, existingQuotes, existingBookmarks] = await Promise.all([
        dbAll('books'), dbAll('annotations'), dbAll('opinions'), dbAll('quotes'), dbAll('bookmarks')
      ])
      const linkToLocalBook = item => {
        if (!item.book) return item
        const localBook = books.find(book => book.name === item.book)
        return localBook ? { ...item, bookId: localBook.id } : item
      }
      const newNotes = getNewRecords(backup.notes || [], existingNotes, 'annotations', linkToLocalBook)
      const newOpinions = getNewRecords(backup.opinions || [], existingOpinions, 'opinions', linkToLocalBook)
      const newQuotes = getNewRecords(backup.quotes || [], existingQuotes, 'quotes', linkToLocalBook)
      const newBookmarks = getNewRecords(backup.bookmarks || [], existingBookmarks, 'bookmarks', linkToLocalBook)
      const newRecords = [
        ...newNotes.records.map(record => ({ store: 'annotations', category: 'notes', record })),
        ...newOpinions.records.map(record => ({ store: 'opinions', category: 'opinions', record })),
        ...newQuotes.records.map(record => ({ store: 'quotes', category: 'quotes', record })),
        ...newBookmarks.records.map(record => ({ store: 'bookmarks', category: 'bookmarks', record }))
      ]
      const skipped = newNotes.skipped + newOpinions.skipped + newQuotes.skipped + newBookmarks.skipped
      const summary = [
        backup.notes && `${newNotes.records.length} new notes`,
        backup.opinions && `${newOpinions.records.length} new opinions`,
        backup.quotes && `${newQuotes.records.length} new quotes`,
        backup.bookmarks && `${newBookmarks.records.length} new bookmarks`,
        skipped && `${skipped} existing item${skipped === 1 ? '' : 's'} will be skipped`,
        backup.settings && 'settings will replace current settings'
      ].filter(Boolean).join(', ')
      if (!newRecords.length && !backup.settings) {
        setBackupMessage(`No new items to import. Skipped ${skipped} existing item${skipped === 1 ? '' : 's'}.`)
        clearReceivedFile = true
        return
      }
      if (!confirm(`Import backup: ${summary}?${backup.settings ? ' The backup may contain AI API keys.' : ''}`)) return

      const results = await Promise.allSettled(newRecords.map(({ store, record }) => dbPut(store, record)))
      const failed = results.filter(result => result.status === 'rejected').length
      if (backup.settings) {
        saveSettings(backup.settings)
        setS(backup.settings)
      }
      const unmatchedBooks = newRecords.filter(({ record }) =>
        record.book && record.bookId && !books.some(book => book.name === record.book)
      ).length
      const importedCounts = { notes: 0, opinions: 0, quotes: 0, bookmarks: 0 }
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') importedCounts[newRecords[index].category]++
      })
      if (failed) {
        setBackupError(true)
        setBackupMessage(`Imported ${importedCounts.notes} notes, ${importedCounts.opinions} opinions, ${importedCounts.quotes} quotes, and ${importedCounts.bookmarks} bookmarks; ${failed} item${failed === 1 ? '' : 's'} failed. ${skipped} existing item${skipped === 1 ? '' : 's'} skipped.`)
      } else {
        setBackupMessage(`Imported ${importedCounts.notes} notes, ${importedCounts.opinions} opinions, ${importedCounts.quotes} quotes, and ${importedCounts.bookmarks} bookmarks; skipped ${skipped} existing item${skipped === 1 ? '' : 's'}.${backup.settings ? ' Settings restored.' : ''}${unmatchedBooks ? ` ${unmatchedBooks} item${unmatchedBooks === 1 ? '' : 's'} could not be linked to a book with the same title.` : ''}`)
        clearReceivedFile = true
      }
    } catch (e) {
      setBackupError(true)
      setBackupMessage(`Could not import backup: ${e.message}`)
    } finally {
      if (isShared && clearReceivedFile) {
        try {
          await clearSharedBackup()
          setSharedBackupFile(null)
        } catch (error) {
          setBackupError(true)
          setBackupMessage(`Import finished, but the received backup could not be cleared: ${error.message}`)
        }
      }
      setBackupBusy(false)
    }
  }
  const importBackup = event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void importBackupFile(file)
  }
  return <div className="mx-auto max-w-xl space-y-5 p-4"><h1 className="text-xl font-semibold">Settings</h1>
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm"><h2 className="font-semibold">AI explanations</h2><label className="block"><span className="text-sm text-slate-500">Provider</span><select className={field} value={provider} onChange={e => { const aiProvider = e.target.value; set({ aiProvider, aiModel: defaultModel(aiProvider) }) }}><option value="gemini">Gemini (Google AI Studio)</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option></select></label>
      <label className="block"><span className="text-sm text-slate-500">API key</span><div className="flex gap-2"><input className={field} type={showKey ? 'text' : 'password'} autoComplete="off" value={s.aiKey || ''} onChange={e => set({ aiKey: e.target.value })} placeholder="Paste your key" /><button className="rounded-xl border px-3" onClick={() => setShowKey(x => !x)}>{showKey ? 'Hide' : 'Show'}</button></div></label>
      <label className="block"><span className="text-sm text-slate-500">Model name</span><input className={field} value={s.aiModel || defaultModel(provider)} onChange={e => set({ aiModel: e.target.value })} /></label>
      <div className="text-sm text-slate-500">Get a free key: <a className="text-indigo-600 underline" href={links[provider][1]} target="_blank" rel="noreferrer">{links[provider][0]}</a>. Free-tier limits can change. Your key is stored only on this device.</div>
      <div className="flex flex-wrap gap-2"><button disabled={testing} className="rounded-full bg-indigo-600 px-4 py-2 text-white disabled:opacity-50" onClick={test}>{testing ? 'Testing…' : 'Test connection'}</button><button className="rounded-full bg-slate-100 px-4 py-2" onClick={() => { clearExplanationCache(); setOk('Explanation cache cleared.') }}>Clear explanation cache</button></div>{ok && <p className="text-sm text-slate-600">{ok}</p>}
    </section>
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm"><label className="block"><span className="text-sm text-slate-500">Translation provider (English → Khmer)</span><select className={field} value={s.provider} onChange={e => { set({ provider: e.target.value }); setTranslationKeyMessage('') }}><option value="mymemory">MyMemory (free, default)</option><option value="libre">LibreTranslate (custom URL)</option><option value="gemini">Gemini 3.5 Flash-Lite (free tier, low latency)</option><option value="openrouter">OpenRouter (choose an AI model)</option></select></label>{s.provider === 'libre' && <label className="block"><span className="text-sm text-slate-500">LibreTranslate URL</span><input className={field} value={s.libreUrl} onChange={e => set({ libreUrl: e.target.value })} /></label>}{s.provider === 'gemini' && <><label className="block"><span className="text-sm text-slate-500">Gemini translation API key</span><div className="flex gap-2"><input className={field} type={showTranslationKey ? 'text' : 'password'} autoComplete="off" value={s.geminiTranslateKey || ''} onChange={e => { set({ geminiTranslateKey: e.target.value }); setTranslationKeyMessage('') }} placeholder="Paste a separate Gemini API key" /><button type="button" className="rounded-xl border px-3" onClick={() => setShowTranslationKey(value => !value)}>{showTranslationKey ? 'Hide' : 'Show'}</button></div></label><div className="flex flex-wrap items-center gap-3"><button type="button" disabled={testingTranslationKey || !s.geminiTranslateKey?.trim()} className="rounded-full bg-indigo-600 px-4 py-2 text-white disabled:opacity-50" onClick={testTranslationKey}>{testingTranslationKey ? 'Testing…' : 'Test Gemini key'}</button><p className="text-sm text-slate-500">Gemini Flash-Lite has a free tier with usage limits; Google may use free-tier data to improve products. This key is separate from the AI explanations key. <a className="text-indigo-600 underline" href={links.gemini[1]} target="_blank" rel="noreferrer">Get a Gemini key</a>.</p></div>{translationKeyMessage && <p role={translationKeyError ? 'alert' : 'status'} className={`text-sm ${translationKeyError ? 'text-red-700' : 'text-slate-600'}`}>{translationKeyMessage}</p>}</>}{s.provider === 'openrouter' && <><label className="block"><span className="text-sm text-slate-500">OpenRouter translation API key</span><div className="flex gap-2"><input className={field} type={showTranslationKey ? 'text' : 'password'} autoComplete="off" value={s.openrouterTranslateKey || ''} onChange={e => { set({ openrouterTranslateKey: e.target.value }); setTranslationKeyMessage('') }} placeholder="Paste a separate OpenRouter API key" /><button type="button" className="rounded-xl border px-3" onClick={() => setShowTranslationKey(value => !value)}>{showTranslationKey ? 'Hide' : 'Show'}</button></div></label><label className="block"><span className="text-sm text-slate-500">OpenRouter model ID</span><input className={field} value={s.openrouterTranslateModel || DEFAULT_OPENROUTER_TRANSLATION_MODEL} onChange={e => { set({ openrouterTranslateModel: e.target.value }); setTranslationKeyMessage('') }} placeholder="provider/model-id" /></label><div className="flex flex-wrap items-center gap-3"><button type="button" disabled={testingTranslationKey || !s.openrouterTranslateKey?.trim() || !(s.openrouterTranslateModel || DEFAULT_OPENROUTER_TRANSLATION_MODEL).trim()} className="rounded-full bg-indigo-600 px-4 py-2 text-white disabled:opacity-50" onClick={testTranslationKey}>{testingTranslationKey ? 'Testing…' : 'Test OpenRouter'}</button><p className="text-sm text-slate-500">Default: {DEFAULT_OPENROUTER_TRANSLATION_MODEL}. Free-model availability and limits can change. Choose other IDs from <a className="text-indigo-600 underline" href="https://openrouter.ai/models" target="_blank" rel="noreferrer">OpenRouter models</a>.</p></div>{translationKeyMessage && <p role={translationKeyError ? 'alert' : 'status'} className={`text-sm ${translationKeyError ? 'text-red-700' : 'text-slate-600'}`}>{translationKeyMessage}</p>}</>}<label className="block"><span className="text-sm text-slate-500">Reading background</span><select className={field} value={s.theme} onChange={e => set({ theme: e.target.value })}><option value="white">White</option><option value="cream">Warm cream</option><option value="dark">Dark</option></select></label><button className="rounded-full bg-slate-800 px-5 py-2 text-white" onClick={() => { clearCache(); setOk('Translation cache cleared.') }}>Clear translation cache</button></section>
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">Export and import</h2>
      <p className="text-sm text-slate-500">Choose what to export. Imported items already on this device are skipped. PDFs are not included; add the books on the other device first so saved items can be linked by book title. When Settings is selected, the backup may include your AI API keys, so keep the file private.</p>
      <p className="text-sm text-slate-500">After installing Khmer Reader on a supported Android device, share a JSON backup from Telegram to the app. On iPhone or iPad, choose Share → Save to Files in Telegram, then import the saved JSON here.</p>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {Object.entries(exportSelection).map(([name, selected]) => <label key={name} className="flex items-center gap-2 capitalize">
          <input type="checkbox" checked={selected} onChange={event => setExportSelection(current => ({ ...current, [name]: event.target.checked }))} />
          {name}
        </label>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={backupBusy} onClick={exportBackup} className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"><Download size={16} />Export backup</button>
        {sharedBackupFile && <button type="button" disabled={backupBusy} onClick={() => void importBackupFile(sharedBackupFile, true)} className="flex items-center gap-2 rounded-full bg-indigo-100 px-4 py-2 text-indigo-700 disabled:opacity-50"><Upload size={16} />Import shared backup</button>}
        <button type="button" disabled={backupBusy} onClick={() => fileInput.current?.click()} className="flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-slate-700 disabled:opacity-50"><Upload size={16} />Import backup</button>
        <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={importBackup} />
      </div>
      {backupMessage && <p role={backupError ? 'alert' : 'status'} className={`text-sm ${backupError ? 'text-red-700' : 'text-slate-600'}`}>{backupMessage}</p>}
    </section>
  </div>
}
