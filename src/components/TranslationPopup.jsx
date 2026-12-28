import { useEffect, useRef, useState } from 'react'
import { Volume2, BookmarkPlus, Copy, X, Check, Loader2, Quote, Settings, RotateCw, Highlighter, StickyNote, List } from 'lucide-react'
import { translate } from '../services/translationService'
import { explain, explainGrammar, explainImportantWords, explainParagraph, explainWord } from '../services/aiService'
import { speak, canSpeak } from '../services/speechService'

function formatWordDetails(data) {
  return [
    `${data.level} · ${data.ipa.replace(/^\/|\/$/g, '')} · ${data.partOfSpeech}`,
    `Meaning: ${data.meaning}`, `Khmer: ${data.khmerTranslation}`,
    `Ex: ${data.example}`,
    `Synonyms: ${data.synonyms.join(', ') || 'None'}`, `Antonyms: ${data.antonyms.join(', ') || 'None'}`
  ].join('\n')
}

function WordDetailsView({ data }) {
  const rows = [
    ['Meaning', data.meaning], ['Khmer', data.khmerTranslation], ['Ex', data.example],
    ['Synonyms', data.synonyms.join(', ') || 'None'],
    ['Antonyms', data.antonyms.join(', ') || 'None']
  ]
  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-700">{data.level}</span><span>{data.ipa.replace(/^\/|\/$/g, '')}</span><span>{data.partOfSpeech}</span></div>
    {rows.map(([label, value]) => <div key={label} className="break-words"><span className="font-medium text-slate-600">{label}: </span>{value}</div>)}
  </div>
}

export default function TranslationPopup({ sel, savedNote, compact = false, onExpand, onInteract, onSave, onQuote, onHighlight, onNote, onAutoNote, onSaveWordNote, onClose, onSettings }) {
  const [tab, setTab] = useState('translate'), [state, setState] = useState({}), [ai, setAi] = useState({}), [paragraph, setParagraph] = useState({}), [autoNote, setAutoNote] = useState({}), [wordAutoNote, setWordAutoNote] = useState({}), [wordDetails, setWordDetails] = useState({}), [grammar, setGrammar] = useState({}), [note, setNote] = useState(''), [color, setColor] = useState('yellow'), [done, setDone] = useState('')
  const box = useRef(); const [pos, setPos] = useState({ top: -999, left: 0 })
  const translationRequest = useRef(0), autoNoteRequest = useRef(0)
  const isSingleWord = /^[A-Za-z]+(?:[-'’][A-Za-z]+)*$/.test(sel.text)
  const hasGrammarInput = sel.text.trim().split(/\s+/).length > 1
  const hasParagraphInput = hasGrammarInput
  useEffect(() => {
    translationRequest.current++
    autoNoteRequest.current++
    setTab('translate'); setState({}); setAi({}); setParagraph({}); setAutoNote({}); setWordAutoNote({}); setWordDetails({}); setGrammar({}); setNote(''); setDone('')
  }, [sel.text])
  useEffect(() => {
    const position = () => {
      const h = box.current?.offsetHeight || 300, w = box.current?.offsetWidth || 350, r = sel.rect, m = 8
      const viewportWidth = document.documentElement.clientWidth || innerWidth
      const viewportHeight = window.visualViewport?.height || innerHeight
      let top = r.bottom + m
      if (top + h > viewportHeight - m) top = Math.max(m, r.top - h - m)
      setPos({
        top: Math.max(m, Math.min(top, viewportHeight - h - m)),
        left: Math.max(m, Math.min(r.left + r.width / 2 - w / 2, Math.max(m, viewportWidth - w - m)))
      })
    }
    position()
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('resize', position)
    }
  }, [sel, state, ai, paragraph, autoNote, wordAutoNote, wordDetails, grammar, tab, compact])
  const flash = (k, msg) => { setDone(k); if (msg) setTimeout(() => setDone(''), 1500); else setTimeout(() => setDone(''), 1200) }
  const runTranslate = async () => {
    setTab('translate')
    if (state.loading || state.km) return
    const request = ++translationRequest.current
    setState({ loading: true })
    try {
      const km = await translate(sel.text)
      if (request === translationRequest.current) setState({ km })
    } catch (e) {
      if (request === translationRequest.current) setState({ error: e.message })
    }
  }
  const runExplain = async (regenerate = false) => { setTab('explain'); setAi({ loading: true }); try { setAi({ text: await explain({ text: sel.text, context: sel.context, regenerate }) }) } catch (e) { setAi({ error: e.message }) } }
  const runParagraph = async (regenerate = false) => {
    setTab('paragraph')
    if (paragraph.loading || (paragraph.text && !regenerate)) return
    setParagraph({ loading: true })
    try { setParagraph({ text: await explainParagraph({ text: sel.text, context: sel.context, regenerate }) }) } catch (e) { setParagraph({ error: e.message }) }
  }
  const runAutoNote = async () => {
    if (autoNote.loading || autoNote.count || autoNote.alreadySaved) return
    const request = ++autoNoteRequest.current
    setAutoNote({ loading: true })
    try {
      const { words, unmatched } = await explainImportantWords({ text: sel.text, context: sel.context })
      const result = await onAutoNote(words, unmatched)
      if (request === autoNoteRequest.current) setAutoNote(result)
    } catch (e) {
      if (request === autoNoteRequest.current) setAutoNote({ error: e.message })
    }
  }
  const runWordDetails = async (regenerate = false) => {
    setTab('word')
    if (!regenerate && (wordDetails.data || wordDetails.loading)) return
    setWordDetails({ loading: true })
    try { setWordDetails({ data: await explainWord({ word: sel.text, context: sel.context, regenerate }) }) } catch (e) { setWordDetails({ error: e.message }) }
  }
  const runWordAutoNote = async () => {
    if (wordAutoNote.loading || wordAutoNote.saved || !wordDetails.data) return
    setWordAutoNote({ loading: true })
    try {
      setWordAutoNote(await onSaveWordNote({ word: sel.text, ...wordDetails.data }))
    } catch (e) { setWordAutoNote({ error: e.message }) }
  }
  const runGrammar = async (regenerate = false) => {
    setTab('grammar')
    if (grammar.loading || (grammar.text && !regenerate)) return
    setGrammar({ loading: true })
    try { setGrammar({ text: await explainGrammar({ text: sel.text, context: sel.context, regenerate }) }) } catch (e) { setGrammar({ error: e.message }) }
  }
  const activeDetails = tab === 'word' ? wordDetails : tab === 'grammar' ? grammar : tab === 'paragraph' ? paragraph : ai
  const detailsText = activeDetails.text || (tab === 'word' && wordDetails.data ? formatWordDetails(wordDetails.data) : '')
  const btn = 'flex items-center gap-1 px-3 py-2 rounded-full text-sm bg-indigo-50 text-indigo-700 active:bg-indigo-100 disabled:opacity-40'
  const copy = async text => { await navigator.clipboard?.writeText(text); flash('copy', 'Copied') }
  if (compact) return <div ref={box} data-translation-popup onMouseDown={e => { e.stopPropagation(); onInteract?.() }} onTouchStart={e => { e.stopPropagation(); onInteract?.() }} className="fixed z-50 flex max-w-[calc(100vw-1rem)] items-center gap-1" style={pos}>
    <button aria-label="Open text actions" title="Open text actions" onClick={onExpand} className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xl active:bg-indigo-700"><List size={17} />Actions</button>
    {canSpeak() && <button aria-label="Listen to selected text" title="Listen to selected text" onClick={() => speak(sel.text)} className="flex items-center gap-2 rounded-full bg-white px-3 py-2 text-sm font-medium text-indigo-700 shadow-xl ring-1 ring-indigo-100 active:bg-indigo-50"><Volume2 size={17} />Listen</button>}
    <button aria-label="Cancel translation" title="Cancel" onClick={onClose} className="rounded-full bg-slate-800 p-2 text-white shadow-xl active:bg-slate-700"><X size={17} /></button>
  </div>
  return <div ref={box} data-translation-popup onMouseDown={e => { e.stopPropagation(); onInteract?.() }} onTouchStart={e => { e.stopPropagation(); onInteract?.() }} className="fixed z-50 flex h-[min(82vh,48rem)] h-[min(82dvh,48rem)] max-h-[calc(100vh-1rem)] max-h-[calc(100dvh-1rem)] min-h-0 w-[min(92vw,26rem)] min-w-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 text-slate-800 shadow-2xl ring-1 ring-black/5" style={pos}>
    <div className="sticky top-0 z-20 -mx-4 -mt-4 mb-1 shrink-0 bg-white px-4 pt-4">
      <button onClick={onClose} aria-label="Close text actions" className="absolute right-4 top-3 rounded-full p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      <div className="shrink-0 pr-6 text-xs uppercase tracking-wide text-slate-400">English</div><div className="mb-2 max-h-[18vh] shrink-0 overflow-y-auto overscroll-contain break-words pr-6 font-medium [overflow-wrap:anywhere]" style={{ WebkitOverflowScrolling: 'touch' }}>{sel.text}</div>
      <div className="flex max-w-full shrink-0 flex-wrap gap-1 border-b pb-2 text-sm">
        {[
          ['translate', 'Translate', !state.loading, runTranslate],
          ['explain', 'Explain', true, () => ai.text ? setTab('explain') : runExplain()],
          ['paragraph', 'Paragraph', hasParagraphInput && !paragraph.loading, () => runParagraph()],
          ['word', 'Word', isSingleWord && !wordDetails.loading, runWordDetails],
          ['grammar', 'Grammar', hasGrammarInput && !grammar.loading, () => runGrammar()]
        ].map(([id, label, enabled, onClick]) => (
          <button key={id} className={`shrink-0 rounded-lg px-2.5 py-2 text-xs sm:text-sm ${tab === id ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600'} disabled:cursor-not-allowed disabled:opacity-40`} disabled={!enabled} title={id === 'paragraph' ? (hasParagraphInput ? 'Explain the selected paragraph in simple English' : 'Select a paragraph or passage') : id === 'word' ? (isSingleWord ? 'Look up this word' : 'Select one English word') : id === 'grammar' ? (hasGrammarInput ? 'Analyze sentence grammar' : 'Select a sentence or phrase') : undefined} onClick={onClick}>{label}</button>
        ))}
      </div>
    </div>
    <div className="my-2 flex min-h-[35vh] min-w-0 flex-none flex-col overflow-x-hidden rounded-xl border border-slate-200 bg-slate-50 p-3">
      {tab === 'translate' ? <><div className="mb-1 shrink-0 text-xs uppercase tracking-wide text-slate-400">Khmer translation</div><div className="min-w-0 break-words text-base leading-relaxed [overflow-wrap:anywhere]">{state.loading && <Loader2 className="animate-spin text-indigo-500" size={20} />}{state.km}{state.error && <span className="break-words text-sm text-red-600">{state.error}{state.error.includes('Settings') && <button className="ml-2 underline" onClick={onSettings}><Settings size={14} className="inline" /> Settings</button>}</span>}{!state.loading && !state.km && !state.error && <span className="text-sm text-slate-500">Choose an action above to translate or explain this text.</span>}</div></> : tab === 'word' ? <>{wordDetails.loading && <Loader2 className="animate-spin text-indigo-500" size={20} />}{wordDetails.error && <div className="break-words text-sm text-red-600">{wordDetails.error}{wordDetails.error.includes('Settings') && <button className="ml-2 underline" onClick={onSettings}><Settings size={14} className="inline" /> Settings</button>}</div>}{wordDetails.data && <WordDetailsView data={wordDetails.data} />}{wordAutoNote.error && <div className="mt-2 text-sm text-red-600">{wordAutoNote.error}</div>}</> : <div className="min-w-0 break-words whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{activeDetails.loading && <Loader2 className="animate-spin text-indigo-500" size={20} />}{activeDetails.error && <div className="break-words text-red-600">{activeDetails.error}{activeDetails.error.includes('Settings') && <button className="ml-2 underline" onClick={onSettings}><Settings size={14} className="inline" /> Settings</button>}</div>}{activeDetails.text}{autoNote.error && tab === 'paragraph' && <div className="mt-2 text-sm text-red-600">{autoNote.error}</div>}</div>}
      {savedNote && <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm"><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-blue-700">Your saved note · {savedNote.text}</div><div className="whitespace-pre-wrap break-words text-slate-700">{savedNote.note}</div></div>}
    </div>
    <label className="my-2 block shrink-0 text-xs text-slate-500">Personal note (optional)<textarea aria-label="Personal note" rows={1} value={note} onFocus={onInteract} onChange={e => setNote(e.target.value)} placeholder="Type a note to remember this text" className="mt-1 max-h-12 w-full resize-y rounded-lg border px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
    {(tab === 'explain' || tab === 'paragraph' || tab === 'grammar' || tab === 'word') && <div className="mb-2 flex shrink-0 flex-wrap gap-2">{tab === 'paragraph' && <button className={btn} disabled={autoNote.loading || !!autoNote.count || autoNote.alreadySaved} title="Highlight important words and save their meanings as notes" onClick={runAutoNote}>{autoNote.loading ? <Loader2 className="animate-spin" size={15} /> : <Highlighter size={15} />}{autoNote.count ? `Saved ${autoNote.count} word notes` : autoNote.alreadySaved ? 'Already saved' : 'Auto note'}</button>}{tab === 'word' && <button className={btn} disabled={!wordDetails.data || wordDetails.loading || wordAutoNote.loading || wordAutoNote.saved || wordAutoNote.alreadySaved} title="Save this word and its details to Notes" onClick={runWordAutoNote}>{wordAutoNote.loading ? <Loader2 className="animate-spin" size={15} /> : <StickyNote size={15} />}{wordAutoNote.alreadySaved ? 'Already in Notes' : wordAutoNote.saved ? 'Saved to Notes' : 'Auto note'}</button>}<button className={btn} disabled={!detailsText} onClick={() => tab === 'grammar' ? runGrammar(true) : tab === 'paragraph' ? runParagraph(true) : tab === 'word' ? runWordDetails(true) : runExplain(true)}><RotateCw size={15} />Regenerate</button><button className={btn} disabled={!detailsText} onClick={() => copy(detailsText)}><Copy size={15} />Copy</button>{canSpeak() && <button className={btn} onClick={() => speak(sel.text)}><Volume2 size={15} />{tab === 'word' ? 'Listen word' : 'Listen'}</button>}</div>}
    <div className="mb-2 flex shrink-0 flex-wrap items-center gap-2">{(['yellow', 'green', 'pink']).map(c => <button key={c} aria-label={`${c} highlight`} title={`${c} highlight`} onClick={() => setColor(c)} className={`h-6 w-6 rounded-full border ${color === c ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}`} style={{ backgroundColor: { yellow: '#fde047', green: '#86efac', pink: '#f9a8d4' }[c] }} />)}<button className={btn} onClick={async () => { await onHighlight(color, note); flash('highlight') }}><Highlighter size={15} />Highlight</button><button className={btn} disabled={!note.trim()} onClick={async () => { await onNote(note); flash('note') }}><StickyNote size={15} />Save note</button>{done === 'highlight' && <span className="text-xs text-green-700">Highlighted</span>}{done === 'note' && <span className="text-xs text-green-700">Note saved</span>}</div>
    <div className="flex shrink-0 flex-wrap gap-2">{tab !== 'explain' && tab !== 'paragraph' && tab !== 'grammar' && canSpeak() && <button className={btn} onClick={() => speak(sel.text)}><Volume2 size={16} />Listen</button>}<button className={btn} disabled={!state.km} onClick={async () => { await onSave(state.km, detailsText || '', note); flash('save') }}>{done === 'save' ? <Check size={16} /> : <BookmarkPlus size={16} />}Save</button><button className={btn} onClick={async () => { const saved = await onQuote({ km: state.km || '', explanation: detailsText || '', note }); flash(saved ? 'quote' : 'duplicate') }}>{done === 'quote' || done === 'duplicate' ? <Check size={16} /> : <Quote size={16} />}{done === 'quote' ? 'Saved' : done === 'duplicate' ? 'Already saved' : 'Quote'}</button><button className={btn} onClick={() => copy(`${sel.text}${state.km ? `\n${state.km}` : ''}${detailsText ? `\n\n${detailsText}` : ''}`)}>{done === 'copy' ? <Check size={16} /> : <Copy size={16} />}{done === 'copy' ? 'Copied' : 'Copy'}</button></div>
    {(done === 'quote' || done === 'duplicate') && <div className="pt-1 text-xs text-green-700">{done === 'quote' ? 'Quote saved.' : 'Already saved.'}</div>}
  </div>
}
