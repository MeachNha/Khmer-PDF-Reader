import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TextLayer } from 'pdfjs-dist'
import { Trash2, Volume2, X } from 'lucide-react'
import { canSpeak, speak } from '../services/speechService'
import 'pdfjs-dist/web/pdf_viewer.css'

const cefrColors = {
  A1: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  B1: 'bg-sky-100 text-sky-800 ring-sky-200',
  C1: 'bg-violet-100 text-violet-800 ring-violet-200'
}

function getWordDetails(annotation) {
  const synonyms = Array.isArray(annotation.synonyms) ? annotation.synonyms.join(', ') || 'None' : annotation.synonyms
  const antonyms = Array.isArray(annotation.antonyms) ? annotation.antonyms.join(', ') || 'None' : annotation.antonyms
  return [
    ['IPA', annotation.ipa?.replace(/^\/|\/$/g, '')],
    ['Part of speech', annotation.partOfSpeech],
    ['Meaning', annotation.meaning],
    ['Khmer', annotation.khmerTranslation],
    ['Example', annotation.example],
    ['Synonyms', synonyms],
    ['Antonyms', antonyms]
  ].filter(([, value]) => value)
}

// Renders one page: a canvas for looks + a real PDF.js text layer for selection.
export default function PDFPage({ pdf, n, scale, dim, annotations = [], onDeleteAnnotation }) {
  const wrap = useRef(), canvas = useRef(), text = useRef()
  const noteCard = useRef()
  const [vis, setVis] = useState(false)
  const [activeNote, setActiveNote] = useState()
  const [notePosition, setNotePosition] = useState()
  const [deletingNote, setDeletingNote] = useState(false)

  useEffect(() => {
    const near = new IntersectionObserver(([e]) => setVis(e.isIntersecting), { rootMargin: '800px' })
    near.observe(wrap.current)
    return () => near.disconnect()
  }, [n])

  useEffect(() => {
    if (!vis) return
    let task, tl, dead = false
    ;(async () => {
      const page = await pdf.getPage(n)
      const vp = page.getViewport({ scale }), r = window.devicePixelRatio || 1, c = canvas.current
      c.width = vp.width * r; c.height = vp.height * r
      c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px'
      task = page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: r !== 1 ? [r, 0, 0, r, 0, 0] : null })
      await task.promise.catch(() => {})
      if (dead) return
      const t = text.current; t.innerHTML = ''; t.style.setProperty('--scale-factor', scale)
      tl = new TextLayer({ textContentSource: page.streamTextContent(), container: t, viewport: vp })
      await tl.render()
    })().catch(() => {})
    return () => { dead = true; task?.cancel(); tl?.cancel() }
  }, [vis, pdf, n, scale])

  const noteDetails = activeNote ? getWordDetails(activeNote.annotation) : []

  useLayoutEffect(() => {
    if (!activeNote) return
    const position = () => {
      const margin = 8
      const viewport = window.visualViewport
      const viewportWidth = viewport?.width || innerWidth
      const viewportHeight = viewport?.height || innerHeight
      const offsetLeft = viewport?.offsetLeft || 0
      const offsetTop = viewport?.offsetTop || 0
      const mobile = viewportWidth <= 420
      const card = noteCard.current?.getBoundingClientRect()
      const width = card?.width || Math.min(viewportWidth * 0.9, 288)
      const maxHeight = Math.max(120, mobile ? viewportHeight * 0.72 : viewportHeight - margin * 2)
      const height = Math.min(card?.height || 160, maxHeight)
      const left = mobile
        ? offsetLeft + margin
        : offsetLeft + Math.max(margin, Math.min(activeNote.left - width / 2, viewportWidth - width - margin))
      const below = activeNote.top + margin
      const above = activeNote.top - height - margin
      const top = mobile
        ? offsetTop + viewportHeight - height - margin
        : below + height <= viewportHeight - margin
          ? below
          : above >= margin
            ? above
            : Math.max(offsetTop + margin, Math.min(below, offsetTop + viewportHeight - height - margin))
      setNotePosition({ left, top, maxHeight, mobile })
    }
    position()
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('resize', position)
    }
  }, [activeNote])

  const deleteActiveNote = async () => {
    if (!onDeleteAnnotation || deletingNote || !confirm(`Delete the saved note for "${activeNote.annotation.text}"?`)) return
    setDeletingNote(true)
    try {
      const deleted = await onDeleteAnnotation(activeNote.annotation)
      if (deleted) setActiveNote(null)
    } finally {
      setDeletingNote(false)
    }
  }

  return (
    <div ref={wrap} data-page={n} className="relative mx-auto mb-3 bg-white shadow-md"
      style={{ width: dim.w * scale, height: dim.h * scale }}>
      <canvas ref={canvas} />
      <div className="pointer-events-none absolute inset-0 z-[3]">
        {annotations.filter(a => a.kind === 'highlight' || a.kind === 'note' || a.kind === 'auto-note').flatMap(a => (a.rects || []).map((r, i) => <span key={`${a.id}-${i}`} title={a.note || a.text} className="absolute rounded-sm" style={{
          left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`,
          backgroundColor: a.kind === 'note' ? 'rgba(59,130,246,.10)' : { yellow: 'rgba(250,204,21,.38)', green: 'rgba(74,222,128,.35)', pink: 'rgba(244,114,182,.35)' }[a.color] || 'rgba(250,204,21,.38)',
          boxShadow: a.kind === 'note' ? 'inset 0 -2px 0 rgba(37,99,235,.45)' : undefined
        }} />))}
      </div>
      <div ref={text} className="textLayer" onClick={event => {
        const pageRect = wrap.current.getBoundingClientRect()
        const x = (event.clientX - pageRect.left) / pageRect.width
        const y = (event.clientY - pageRect.top) / pageRect.height
        const annotation = annotations.find(a =>
          (a.kind === 'note' || a.kind === 'auto-note') &&
          (a.rects || []).some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
        )
        if (annotation) setActiveNote({ annotation, left: event.clientX, top: event.clientY })
      }} />
      {activeNote && <div role="dialog" aria-label={`Meaning of ${activeNote.annotation.text}`} className="fixed z-[60]" style={{
        left: notePosition?.left ?? 8,
        top: notePosition?.top ?? 8
      }} onClick={event => event.stopPropagation()}>
        <button type="button" aria-label="Close word meaning" title="Close" className="absolute -right-2 -top-2 z-20 rounded-full bg-slate-900 p-2 text-white shadow-lg ring-2 ring-white transition hover:scale-105 hover:bg-indigo-600" onClick={() => setActiveNote(null)}><X size={16} /></button>
        <div ref={noteCard} className="w-[min(90vw,22rem)] overflow-y-auto overscroll-contain rounded-2xl border border-white bg-gradient-to-b from-white to-slate-50 p-4 text-slate-800 shadow-[0_20px_55px_-15px_rgba(15,23,42,0.45)] ring-1 ring-slate-900/10" style={{
          maxHeight: notePosition?.maxHeight ?? 'calc(100dvh - 1rem)',
          WebkitOverflowScrolling: 'touch'
        }}>
          <div className="sticky top-0 z-10 mb-3 flex items-start justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-b from-white to-slate-50 pb-3 pt-1">
            <div className="min-w-0">
              <div className="mb-2 inline-flex rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">{activeNote.annotation.kind === 'note' ? 'Personal note' : 'Word meaning'}</div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {activeNote.annotation.level && <span title="CEFR group" className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold shadow-sm ring-1 ${cefrColors[activeNote.annotation.level.toUpperCase()] || 'bg-slate-100 text-slate-700 ring-slate-200'}`}>{activeNote.annotation.level.toUpperCase()}</span>}
                <strong className="min-w-0 break-words text-lg font-bold leading-snug tracking-tight text-slate-900">{activeNote.annotation.text}</strong>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {activeNote.annotation.kind === 'auto-note' && canSpeak() && <button type="button" aria-label={`Listen to ${activeNote.annotation.text}`} title="Listen to word" className="rounded-xl bg-indigo-50 p-2 text-indigo-700 transition hover:bg-indigo-100 active:scale-95" onClick={() => speak(activeNote.annotation.text)}><Volume2 size={18} /></button>}
              {onDeleteAnnotation && <button type="button" disabled={deletingNote} aria-label={`Delete note for ${activeNote.annotation.text}`} title="Delete note" className="flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" onClick={deleteActiveNote}><Trash2 size={15} />Delete</button>}
            </div>
          </div>
          {activeNote.annotation.kind === 'auto-note' && noteDetails.length > 0
            ? <div className="space-y-2">{noteDetails.map(([label, value]) => <div key={label} className="rounded-xl border border-slate-100 bg-white/90 px-3 py-2.5 shadow-sm">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
              <div className="break-words text-sm leading-relaxed text-slate-700">{value}</div>
            </div>)}</div>
            : <p className="whitespace-pre-wrap break-words rounded-xl border border-slate-100 bg-white/90 p-3 text-sm leading-relaxed text-slate-700 shadow-sm">{activeNote.annotation.note}</p>}
        </div>
      </div>}
    </div>
  )
}
