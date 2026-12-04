import { useEffect, useRef, useState } from 'react'
import { Volume2, BookmarkPlus, Copy, X, Check, Loader2, Quote, Settings, RotateCw, Highlighter, StickyNote, Languages } from 'lucide-react'
import { translate } from '../services/translationService'
import { explain, explainGrammar, explainWord } from '../services/aiService'
import { speak, canSpeak } from '../services/speechService'

export default function TranslationPopup({ sel, compact = false, onExpand, onInteract, onSave, onQuote, onHighlight, onNote, onClose, onSettings }) {
  const [tab, setTab] = useState('translate'), [state, setState] = useState({ loading: true }), [ai, setAi] = useState({}), [wordDetails, setWordDetails] = useState({}), [grammar, setGrammar] = useState({}), [note, setNote] = useState(''), [color, setColor] = useState('yellow'), [done, setDone] = useState('')
  const box = useRef(); const [pos, setPos] = useState({ top: -999, left: 0 })
  const isSingleWord = /^[A-Za-z]+(?:[-'’][A-Za-z]+)*$/.test(sel.text)
  const hasGrammarInput = sel.text.trim().split(/\s+/).length > 1
  useEffect(() => {
    let dead = false; setState({ loading: true }); translate(sel.text).then(km => !dead && setState({ km })).catch(e => !dead && setState({ error: e.message })); return () => { dead = true }
  }, [sel.text])
  useEffect(() => {
    setTab('translate'); setAi({}); setWordDetails({}); setGrammar({}); setDone('')
  }, [sel.text])
  useEffect(() => {
    const h = box.current?.offsetHeight || 300, w = box.current?.offsetWidth || 350, r = sel.rect, m = 8
    const viewportWidth = document.documentElement.clientWidth || innerWidth
    const viewportHeight = window.visualViewport?.height || innerHeight
    let top = r.bottom + m
    if (top + h > viewportHeight - m) top = Math.max(m, r.top - h - m)
    setPos({
      top: Math.max(m, Math.min(top, viewportHeight - h - m)),
      left: Math.max(m, Math.min(r.left + r.width / 2 - w / 2, Math.max(m, viewportWidth - w - m)))
    })
  }, [sel, state, ai, wordDetails, grammar, tab, compact])
  const flash = (k, msg) => { setDone(k); if (msg) setTimeout(() => setDone(''), 1500); else setTimeout(() => setDone(''), 1200) }
  const runExplain = async (regenerate = false) => { setTab('explain'); setAi({ loading: true }); try { setAi({ text: await explain({ text: sel.text, context: sel.context, regenerate }) }) } catch (e) { setAi({ error: e.message }) } }
  const runWordDetails = async () => {
    setTab('word')
    if (wordDetails.text || wordDetails.loading) return
    setWordDetails({ loading: true })
    try { setWordDetails({ text: await explainWord({ word: sel.text, context: sel.context }) }) } catch (e) { setWordDetails({ error: e.message }) }
  }
  const runGrammar = async (regenerate = false) => {
    setTab('grammar')
    if (grammar.loading || (grammar.text && !regenerate)) return
    setGrammar({ loading: true })
    try { setGrammar({ text: await explainGrammar({ text: sel.text, context: sel.context, regenerate }) }) } catch (e) { setGrammar({ error: e.message }) }
  }
  const activeDetails = tab === 'word' ? wordDetails : tab === 'grammar' ? grammar : ai
  const detailsText = activeDetails.text
  const btn = 'flex items-center gap-1 px-3 py-2 rounded-full text-sm bg-indigo-50 text-indigo-700 active:bg-indigo-100 disabled:opacity-40'
  const copy = async text => { await navigator.clipboard?.writeText(text); flash('copy', 'Copied') }
  if (compact) return <div ref={box} onMouseDown={e => { e.stopPropagation(); onInteract?.() }} onTouchStart={e => { e.stopPropagation(); onInteract?.() }} className="fixed z-50 flex max-w-[calc(100vw-1rem)] items-center gap-1" style={pos}>
    <button onClick={onExpand} className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xl active:bg-indigo-700"><Languages size={17} />Translate</button>
    <button aria-label="Cancel translation" title="Cancel" onClick={onClose} className="rounded-full bg-slate-800 p-2 text-white shadow-xl active:bg-slate-700"><X size={17} /></button>
  </div>
  return <div ref={box} onMouseDown={e => { e.stopPropagation(); onInteract?.() }} onTouchStart={e => { e.stopPropagation(); onInteract?.() }} className="fixed z-50 flex max-h-[70vh] w-[min(92vw,22rem)] min-w-0 flex-col overflow-hidden rounded-2xl bg-white p-4 text-slate-800 shadow-2xl ring-1 ring-black/5" style={pos}>
    <button onClick={onClose} className="absolute right-2 top-2 p-1 text-slate-400"><X size={18} /></button>
    <div className="pr-6 text-xs uppercase tracking-wide text-slate-400">English</div><div className="mb-2 max-h-[18vh] overflow-y-auto overscroll-contain break-words pr-6 font-medium [overflow-wrap:anywhere]" style={{ WebkitOverflowScrolling: 'touch' }}>{sel.text}</div>
    <div className="mb-3 flex max-w-full overflow-x-auto border-b text-sm"><button className={`shrink-0 px-3 py-2 ${tab === 'translate' ? 'border-b-2 border-indigo-600 text-indigo-700' : ''}`} onClick={() => setTab('translate')}>Translate</button><button className={`shrink-0 px-3 py-2 ${tab === 'explain' ? 'border-b-2 border-indigo-600 text-indigo-700' : ''}`} onClick={() => ai.text ? setTab('explain') : runExplain()} >Explain</button><button className={`shrink-0 px-3 py-2 ${tab === 'word' ? 'border-b-2 border-indigo-600 text-indigo-700' : ''}`} disabled={!isSingleWord || wordDetails.loading} title={isSingleWord ? 'Look up this word' : 'Select one English word'} onClick={runWordDetails}>Word</button><button className={`shrink-0 px-3 py-2 ${tab === 'grammar' ? 'border-b-2 border-indigo-600 text-indigo-700' : ''}`} disabled={!hasGrammarInput || grammar.loading} title={hasGrammarInput ? 'Analyze sentence grammar' : 'Select a sentence or phrase'} onClick={() => runGrammar()}>Grammar</button></div>
    <div className="min-h-0 min-w-0 max-h-[35vh] flex-1 overflow-x-hidden overflow-y-auto overscroll-contain" style={{ WebkitOverflowScrolling: 'touch' }}>
      {tab === 'translate' ? <><div className="text-xs uppercase tracking-wide text-slate-400">Khmer</div><div className="mb-3 min-h-[1.5rem] break-words text-lg [overflow-wrap:anywhere]">{state.loading && <Loader2 className="animate-spin text-indigo-500" size={20} />}{state.km}{state.error && <span className="break-words text-sm text-red-600">{state.error}</span>}</div></> : <div className="break-words whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{activeDetails.loading && <Loader2 className="animate-spin text-indigo-500" size={20} />}{activeDetails.error && <div className="break-words text-red-600">{activeDetails.error}{activeDetails.error.includes('Settings') && <button className="ml-2 underline" onClick={onSettings}><Settings size={14} className="inline" /> Settings</button>}</div>}{activeDetails.text}</div>}
    </div>
    <label className="my-2 block text-xs text-slate-500">Note (optional)<input value={note} onChange={e => setNote(e.target.value)} placeholder="Personal note" className="mt-1 w-full rounded-lg border px-2 py-1 text-sm" /></label>
    {(tab === 'explain' || tab === 'grammar') && <div className="mb-2 flex gap-2"><button className={btn} disabled={!detailsText} onClick={() => tab === 'grammar' ? runGrammar(true) : runExplain(true)}><RotateCw size={15} />Regenerate</button><button className={btn} disabled={!detailsText} onClick={() => copy(detailsText)}><Copy size={15} />Copy</button>{canSpeak() && <button className={btn} onClick={() => speak(sel.text)}><Volume2 size={15} />Listen</button>}</div>}
    <div className="mb-2 flex flex-wrap items-center gap-2">{(['yellow', 'green', 'pink']).map(c => <button key={c} aria-label={`${c} highlight`} title={`${c} highlight`} onClick={() => setColor(c)} className={`h-6 w-6 rounded-full border ${color === c ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}`} style={{ backgroundColor: { yellow: '#fde047', green: '#86efac', pink: '#f9a8d4' }[c] }} />)}<button className={btn} onClick={async () => { await onHighlight(color, note); flash('highlight') }}><Highlighter size={15} />Highlight</button><button className={btn} disabled={!note.trim()} onClick={async () => { await onNote(note); flash('note') }}><StickyNote size={15} />Save note</button>{done === 'highlight' && <span className="text-xs text-green-700">Highlighted</span>}{done === 'note' && <span className="text-xs text-green-700">Note saved</span>}</div>
    <div className="flex flex-wrap gap-2">{tab !== 'explain' && tab !== 'grammar' && canSpeak() && <button className={btn} onClick={() => speak(sel.text)}><Volume2 size={16} />Listen</button>}<button className={btn} disabled={!state.km} onClick={async () => { await onSave(state.km, detailsText || '', note); flash('save') }}>{done === 'save' ? <Check size={16} /> : <BookmarkPlus size={16} />}Save</button><button className={btn} onClick={async () => { const saved = await onQuote({ km: state.km || '', explanation: detailsText || '', note }); flash(saved ? 'quote' : 'duplicate') }}>{done === 'quote' || done === 'duplicate' ? <Check size={16} /> : <Quote size={16} />}{done === 'quote' ? 'Saved' : done === 'duplicate' ? 'Already saved' : 'Quote'}</button><button className={btn} onClick={() => copy(`${sel.text}${state.km ? `\n${state.km}` : ''}${detailsText ? `\n\n${detailsText}` : ''}`)}>{done === 'copy' ? <Check size={16} /> : <Copy size={16} />}{done === 'copy' ? 'Copied' : 'Copy'}</button></div>
    {(done === 'quote' || done === 'duplicate') && <div className="pt-1 text-xs text-green-700">{done === 'quote' ? 'Quote saved.' : 'Already saved.'}</div>}
  </div>
}
