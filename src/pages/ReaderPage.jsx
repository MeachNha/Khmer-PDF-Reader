import { useEffect, useRef, useState, useCallback } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ArrowLeft, ZoomIn, ZoomOut, Bookmark, Palette, Rows3, Square, ChevronLeft, ChevronRight, StickyNote, Trash2, Search, X, Volume2, Pencil, Check } from 'lucide-react'
import PDFPage from '../components/PDFPage'
import TranslationPopup from '../components/TranslationPopup'
import { dbGet, dbPut, dbDel, dbAll, uid } from '../db/indexedDB'
import { getSettings, saveSettings } from '../services/translationService'
import { canSpeak, speak } from '../services/speechService'
import { formatWordNote } from '../services/annotationService'
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const BG = { white: 'bg-slate-200', cream: 'bg-amber-100', dark: 'bg-neutral-900' }
const NOTE_FILTERS = [
  ['all', 'All notes'], ['A1', 'A1 · Beginner'], ['B1', 'B1 · Intermediate'],
  ['C1', 'C1 · Advanced'], ['personal', 'Personal']
]

function wordRectsInSelection(selection, word, pageNode) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const boundary = `(^|[^A-Za-z0-9_])(${escaped})(?=$|[^A-Za-z0-9_])`
  if (!new RegExp(boundary, 'i').test(selection.text)) return []

  const pageRect = pageNode.getBoundingClientRect()
  const selectedRects = selection.rects.map(r => ({
    left: pageRect.left + r.x * pageRect.width, right: pageRect.left + (r.x + r.w) * pageRect.width,
    top: pageRect.top + r.y * pageRect.height, bottom: pageRect.top + (r.y + r.h) * pageRect.height
  }))
  const layer = pageNode.querySelector('.textLayer')
  if (!layer || !selectedRects.length) return []
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  const rects = []
  let node
  while ((node = walker.nextNode())) {
    const pattern = new RegExp(boundary, 'gi')
    let match
    while ((match = pattern.exec(node.textContent || ''))) {
      const start = match.index + match[1].length
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + match[2].length)
      for (const rect of range.getClientRects()) {
        const xCenter = rect.left + rect.width / 2, yCenter = rect.top + rect.height / 2
        if (!selectedRects.some(r => xCenter >= r.left && xCenter <= r.right && yCenter >= r.top && yCenter <= r.bottom)) continue
        const x = Math.max(0, (rect.left - pageRect.left) / pageRect.width)
        const y = Math.max(0, (rect.top - pageRect.top) / pageRect.height)
        const right = Math.min(1, (rect.right - pageRect.left) / pageRect.width)
        const bottom = Math.min(1, (rect.bottom - pageRect.top) / pageRect.height)
        if (right > x && bottom > y) rects.push({ x, y, w: right - x, h: bottom - y })
      }
    }
  }
  return rects
}

function findSavedNote(annotations, selection, bookId) {
  const text = selection.text.trim().replace(/\s+/g, ' ').toLowerCase()
  return annotations.find(annotation => {
    if (annotation.kind !== 'note' || annotation.bookId !== bookId || annotation.page !== selection.page) return false
    if (annotation.text.trim().replace(/\s+/g, ' ').toLowerCase() === text) return true
    return (annotation.rects || []).some(saved => selection.rects.some(current =>
      saved.x < current.x + current.w && saved.x + saved.w > current.x &&
      saved.y < current.y + current.h && saved.y + saved.h > current.y
    ))
  })
}

export default function ReaderPage({ bookId, initialPage, onBack, onSettings }) {
  const [book, setBook] = useState(), [pdf, setPdf] = useState(), [dim, setDim] = useState()
  const [page, setPage] = useState(1), [zoom, setZoom] = useState(1), [single, setSingle] = useState(false)
  const [pageInput, setPageInput] = useState('1')
  const pageInputRef = useRef()
  const [popupOpen, setPopupOpen] = useState(false)
  const [theme, setTheme] = useState(getSettings().theme), [sel, setSel] = useState(), [width, setWidth] = useState(360)
  const selectionRef = useRef(sel)
  selectionRef.current = sel
  const [scanned, setScanned] = useState(false), [msg, setMsg] = useState(''), [err, setErr] = useState(''), [annotations, setAnnotations] = useState([]), [showNotes, setShowNotes] = useState(false), [notesSearch, setNotesSearch] = useState(''), [notesFilter, setNotesFilter] = useState('all')
  const [editingAnnotationId, setEditingAnnotationId] = useState(null), [editedAnnotationNote, setEditedAnnotationNote] = useState('')
  const [editedWordDetails, setEditedWordDetails] = useState(null)
  const scroller = useRef(), timer = useRef(), pinch = useRef(), pinchFrame = useRef(), pendingPinch = useRef(), zoomAnchor = useRef(), zoomRef = useRef(zoom), popupInteraction = useRef(0)
  const readingPosition = useRef({ page: 1, offset: 0 }), positionSaveTimer = useRef(), mounted = useRef(true)
  zoomRef.current = zoom

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    (async () => {
      try {
        const meta = await dbGet('books', bookId), file = await dbGet('files', bookId)
        const doc = await pdfjs.getDocument({ data: await file.blob.arrayBuffer() }).promise
        const p1 = await doc.getPage(1), vp = p1.getViewport({ scale: 1 })
        let chars = 0
        for (let i = 1; i <= Math.min(3, doc.numPages); i++)
          chars += (await (await doc.getPage(i)).getTextContent()).items.length
        const startPage = Math.max(1, Math.min(doc.numPages, initialPage || meta.page || 1))
        const savedOffset = Number(meta.pageOffset)
        readingPosition.current = {
          page: startPage,
          offset: initialPage ? 0 : Number.isFinite(savedOffset) ? Math.max(0, Math.min(1, savedOffset)) : 0
        }
        setScanned(chars === 0)
        setBook(meta); setPdf(doc); setDim({ w: vp.width, h: vp.height }); setPage(startPage)
        setAnnotations((await dbAll('annotations')).filter(a => a.bookId === bookId).sort((a, b) => b.date - a.date))
      } catch { setErr('Could not open this PDF.') }
    })()
  }, [bookId, initialPage])

  useEffect(() => {
    const f = () => setWidth(scroller.current?.clientWidth || 360)
    f(); addEventListener('resize', f); return () => removeEventListener('resize', f)
  }, [pdf])

  const scale = dim ? ((width - 16) / dim.w) * zoom : 1

  const saveReadingPosition = useCallback(async position => {
    if (!book) return
    try {
      await dbPut('books', {
        ...book, page: position.page, pageOffset: position.offset,
        total: pdf?.numPages, lastRead: Date.now()
      })
    } catch (error) {
      if (mounted.current) {
        setMsg(`Could not save reading position: ${error.message}`)
        setTimeout(() => setMsg(''), 2500)
      }
    }
  }, [book, pdf])

  const schedulePositionSave = useCallback(position => {
    readingPosition.current = position
    clearTimeout(positionSaveTimer.current)
    positionSaveTimer.current = setTimeout(() => saveReadingPosition(position), 500)
  }, [saveReadingPosition])

  useEffect(() => {
    if (!book) return
    return () => {
      clearTimeout(positionSaveTimer.current)
      saveReadingPosition(readingPosition.current)
    }
  }, [book, saveReadingPosition])

  useEffect(() => {
    if (document.activeElement !== pageInputRef.current) setPageInput(String(page))
  }, [page])

  const anchorAt = (x, y) => {
    const container = scroller.current
    if (!container) return
    const pageNode = document.elementFromPoint(x, y)?.closest('[data-page]') || container.querySelector(`[data-page="${page}"]`)
    if (!pageNode) return
    const r = pageNode.getBoundingClientRect()
    zoomAnchor.current = { page: pageNode.dataset.page, x: (x - r.left) / r.width, y: (y - r.top) / r.height, clientX: x, clientY: y }
  }

  // Keep the content under the fingers in the same screen position as the page grows.
  useEffect(() => {
    const anchor = zoomAnchor.current
    if (!anchor || !scroller.current) return
    const frame = requestAnimationFrame(() => {
      const node = scroller.current?.querySelector(`[data-page="${anchor.page}"]`)
      if (!node) return
      const r = node.getBoundingClientRect()
      scroller.current.scrollLeft += r.left + anchor.x * r.width - anchor.clientX
      scroller.current.scrollTop += r.top + anchor.y * r.height - anchor.clientY
    })
    return () => cancelAnimationFrame(frame)
  }, [zoom, scale])

  // Two-finger pinch zoom for touch screens. One-finger PDF scrolling stays native.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const distance = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
    const midpoint = touches => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 })
    const applyPinch = () => {
      pinchFrame.current = null
      const start = pinch.current, next = pendingPinch.current
      if (!start || !next) return
      anchorAt(next.midpoint.x, next.midpoint.y)
      setZoom(Math.max(.5, Math.min(3, start.zoom * next.distance / start.distance)))
    }
    const start = e => {
      if (e.touches.length !== 2) return
      const mid = midpoint(e.touches)
      anchorAt(mid.x, mid.y)
      pinch.current = { distance: distance(e.touches), zoom: zoomRef.current }
    }
    const move = e => {
      if (!pinch.current || e.touches.length !== 2) return
      e.preventDefault()
      pendingPinch.current = { distance: distance(e.touches), midpoint: midpoint(e.touches) }
      if (!pinchFrame.current) pinchFrame.current = requestAnimationFrame(applyPinch)
    }
    const end = e => {
      if (e.touches.length < 2) {
        if (pinchFrame.current) {
          cancelAnimationFrame(pinchFrame.current)
          applyPinch()
        }
        pinch.current = null
        pendingPinch.current = null
        setTimeout(() => { zoomAnchor.current = null }, 80)
      }
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end, { passive: true })
    el.addEventListener('touchcancel', end, { passive: true })
    return () => {
      if (pinchFrame.current) cancelAnimationFrame(pinchFrame.current)
      pinchFrame.current = null
      pendingPinch.current = null
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [pdf, page])

  const zoomBy = amount => {
    const x = innerWidth / 2, y = innerHeight / 2
    anchorAt(x, y)
    setZoom(z => Math.max(.5, Math.min(3, z + amount)))
  }

  // Restore the last reading point once the PDF page elements are mounted.
  const restoredPosition = useRef(false)
  useEffect(() => {
    if (!pdf || !dim || restoredPosition.current) return
    const timeout = setTimeout(() => {
      const container = scroller.current
      const target = container?.querySelector(`[data-page="${readingPosition.current.page}"]`)
      if (!container || !target) {
        restoredPosition.current = true
        return
      }
      const containerRect = container.getBoundingClientRect()
      const pageRect = target.getBoundingClientRect()
      const offset = readingPosition.current.offset
      if (offset === 0) {
        container.scrollTop += pageRect.top - containerRect.top
      } else {
        const targetY = pageRect.top + pageRect.height * offset
        container.scrollTop += targetY - (containerRect.top + container.clientHeight / 2)
      }
      restoredPosition.current = true
      container.dispatchEvent(new Event('scroll'))
    }, 120)
    return () => clearTimeout(timeout)
  }, [pdf, dim, single, scale])

  const goTo = (n) => {
    n = Math.max(1, Math.min(pdf.numPages, n)); readingPosition.current = { page: n, offset: 0 }; setPage(n)
    if (!single) scroller.current.querySelector(`[data-page="${n}"]`)?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    const container = scroller.current
    if (!container || !pdf) return
    let frame = 0
    const updateCurrentPage = () => {
      frame = 0
      if (!restoredPosition.current) return
      const bounds = container.getBoundingClientRect()
      const centerY = bounds.top + container.clientHeight / 2
      const nodes = container.querySelectorAll('[data-page]')
      let closestPage = 0, closestNode = null, closestDistance = Infinity
      for (const node of nodes) {
        const rect = node.getBoundingClientRect()
        const distance = centerY < rect.top ? rect.top - centerY : centerY > rect.bottom ? centerY - rect.bottom : 0
        if (distance < closestDistance) {
          closestDistance = distance
          closestPage = Number(node.dataset.page)
          closestNode = node
          if (distance === 0) break
        }
      }
      if (closestPage && closestNode) {
        const rect = closestNode.getBoundingClientRect()
        const offset = rect.height <= container.clientHeight ? 0.5 : Math.max(0, Math.min(1, (centerY - rect.top) / rect.height))
        schedulePositionSave({ page: closestPage, offset })
        setPage(current => current === closestPage ? current : closestPage)
      }
    }
    const scheduleUpdate = () => {
      if (!frame) frame = requestAnimationFrame(updateCurrentPage)
    }
    container.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    scheduleUpdate()
    return () => {
      container.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [pdf, single, scale, schedulePositionSave])

  useEffect(() => {
    if (!book) return
    const position = { ...readingPosition.current, page }
    readingPosition.current = position
    saveReadingPosition(position)
  }, [book, page, saveReadingPosition])

  // Selection detection (mouse + touch both fire selectionchange)
  const check = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (Date.now() < popupInteraction.current || document.activeElement?.closest('[data-translation-popup]')) return
      const s = getSelection(); const text = s?.toString().trim().replace(/\s+/g, ' ')
      if (!text || !s.rangeCount) return
      const node = s.anchorNode?.parentElement?.closest('[data-page]')
      if (!node) return
      const anchor = s.anchorNode?.parentElement
      const layer = anchor?.closest('.textLayer')
      const spans = [...(layer?.querySelectorAll('span') || [])]
      const lineTop = anchor?.getBoundingClientRect().top
      const nearby = spans.filter(el => Math.abs(el.getBoundingClientRect().top - lineTop) < 90).map(el => el.textContent)
      const context = (nearby.join(' ') || node.innerText || text).replace(/\s+/g, ' ').slice(0, 500)
      const range = s.getRangeAt(0), pageRect = node.getBoundingClientRect(), selectedRect = range.getBoundingClientRect()
      const rects = [...range.getClientRects()].map(r => ({ x: Math.max(0, (r.left - pageRect.left) / pageRect.width), y: Math.max(0, (r.top - pageRect.top) / pageRect.height), w: Math.min(1, r.width / pageRect.width), h: Math.min(1, r.height / pageRect.height) }))
      const next = { text, context, rect: selectedRect, rects, page: +node.dataset.page }
      const previous = selectionRef.current
      if (previous?.text === next.text && previous.page === next.page &&
        previous.rect.left === selectedRect.left && previous.rect.top === selectedRect.top &&
        previous.rect.width === selectedRect.width && previous.rect.height === selectedRect.height) return
      selectionRef.current = next
      setSel(next)
      setPopupOpen(false)
    }, 450)
  }, [])
  useEffect(() => {
    document.addEventListener('selectionchange', check)
    return () => document.removeEventListener('selectionchange', check)
  }, [check])

  const saveWord = async (km, explanation = '', note = '') => {
    const all = await dbAll('vocab'), key = sel.text.toLowerCase()
    const dup = all.find(v => v.text.toLowerCase() === key && v.bookId === bookId)
    await dbPut('vocab', dup ? { ...dup, km, explanation, note } : { id: uid(), text: sel.text, km, explanation, note, bookId, book: book.name, page: sel.page, date: Date.now() })
  }
  const saveQuote = async ({ km, explanation, note }) => {
    const all = await dbAll('quotes')
    if (all.some(q => q.text === sel.text && q.bookId === bookId)) return false
    await dbPut('quotes', { id: uid(), text: sel.text, km, explanation, note, book: book.name, bookId, page: sel.page, date: Date.now() })
    return true
  }
  const saveAnnotation = async (kind, note, color = 'yellow') => {
    const rec = { id: uid(), kind, text: sel.text, note, color, rects: sel.rects, bookId, book: book.name, page: sel.page, date: Date.now() }
    await dbPut('annotations', rec)
    setAnnotations(items => [rec, ...items])
    setMsg(kind === 'highlight' ? 'Highlight saved' : 'Note saved'); setTimeout(() => setMsg(''), 1400)
  }
  const saveAutoNotes = async (words, unmatched = []) => {
    const pageNode = scroller.current?.querySelector(`[data-page="${sel.page}"]`)
    if (!pageNode) throw new Error('Could not find the selected page. Select the paragraph again and retry.')
    const notes = words.map(word => ({
      ...word, id: uid(), kind: 'auto-note', text: word.word, note: formatWordNote(word), color: 'yellow',
      rects: wordRectsInSelection(sel, word.word, pageNode), bookId, book: book.name, page: sel.page, date: Date.now()
    }))
    const located = notes.filter(item => item.rects.length)
    const skipped = notes.filter(item => !item.rects.length).map(item => item.text)
    if (!located.length) throw new Error('Could not locate the important words in the selected paragraph. Select the text again and retry.')
    const newNotes = located.filter(item => !annotations.some(existing =>
      existing.kind === 'auto-note' && existing.bookId === bookId && existing.page === sel.page &&
      existing.text.toLowerCase() === item.text.toLowerCase() && existing.level === item.level && existing.meaning === item.meaning
    ))
    if (newNotes.length) {
      await Promise.all(newNotes.map(item => dbPut('annotations', item)))
      setAnnotations(items => [...newNotes, ...items])
    }
    const status = []
    if (newNotes.length) status.push(`Saved ${newNotes.length} word note${newNotes.length === 1 ? '' : 's'}`)
    if (located.length > newNotes.length) status.push(`${located.length - newNotes.length} already saved`)
    if (skipped.length) status.push(`could not locate ${skipped.join(', ')}`)
    if (unmatched.length) status.push(`not found in selection: ${unmatched.join(', ')}`)
    setMsg(status.join('; '))
    setTimeout(() => setMsg(''), 2200)
    return { count: newNotes.length, alreadySaved: newNotes.length === 0 }
  }
  const saveWordAutoNote = async word => {
    const pageNode = scroller.current?.querySelector(`[data-page="${sel.page}"]`)
    if (!pageNode) throw new Error('Could not find the selected page. Select the word again and retry.')
    const rects = wordRectsInSelection(sel, word.word, pageNode)
    if (!rects.length) throw new Error('Could not locate this word on the page. Select it again and retry.')
    const existing = annotations.find(item =>
      item.kind === 'auto-note' && item.bookId === bookId && item.page === sel.page &&
      item.text.toLowerCase() === word.word.toLowerCase() && item.level === word.level
    )
    if (existing) return { saved: true, alreadySaved: true }
    const record = {
      ...word, id: uid(), kind: 'auto-note', text: word.word, note: formatWordNote(word), color: 'yellow',
      rects, bookId, book: book.name, page: sel.page, date: Date.now()
    }
    await dbPut('annotations', record)
    setAnnotations(items => [record, ...items])
    setMsg(`Saved ${word.word} to Notes`); setTimeout(() => setMsg(''), 1800)
    return { saved: true }
  }
  const deleteAnnotation = async item => {
    try {
      await dbDel('annotations', item.id)
      setAnnotations(items => items.filter(a => a.id !== item.id))
      setMsg('Note deleted'); setTimeout(() => setMsg(''), 1400)
      return true
    } catch (e) {
      setMsg(`Could not delete note: ${e.message}`); setTimeout(() => setMsg(''), 2200)
      return false
    }
  }
  const saveAnnotationNote = async item => {
    const updated = item.kind === 'auto-note'
      ? {
        ...item, ...editedWordDetails, text: editedWordDetails.word,
        synonyms: editedWordDetails.synonyms.split(',').map(value => value.trim()).filter(Boolean),
        antonyms: editedWordDetails.antonyms.split(',').map(value => value.trim()).filter(Boolean)
      }
      : { ...item, note: editedAnnotationNote }
    if (item.kind === 'auto-note') updated.note = formatWordNote(updated)
    try {
      await dbPut('annotations', updated)
      setAnnotations(items => items.map(annotation => annotation.id === item.id ? updated : annotation))
      setEditingAnnotationId(null)
      setEditedAnnotationNote('')
      setEditedWordDetails(null)
      setMsg('Note updated'); setTimeout(() => setMsg(''), 1400)
    } catch (e) {
      setMsg(`Could not update note: ${e.message}`); setTimeout(() => setMsg(''), 2200)
    }
  }
  const addBookmark = async () => {
    const note = prompt('Add a note (optional)') ?? ''
    await dbPut('bookmarks', { id: uid(), bookId, book: book.name, page, note, date: Date.now() })
    setMsg('Bookmarked page ' + page); setTimeout(() => setMsg(''), 1500)
  }
  const cycle = () => {
    const n = { white: 'cream', cream: 'dark', dark: 'white' }[theme]; setTheme(n); saveSettings({ ...getSettings(), theme: n })
  }
  const ib = 'shrink-0 rounded-full p-1.5 sm:p-2 active:bg-black/10'
  const dark = theme === 'dark'
  const savedNote = sel && findSavedNote(annotations, sel, bookId)
  const noteQuery = notesSearch.trim().toLowerCase()
  const filteredAnnotations = annotations.filter(annotation => {
    const matchesLevel = notesFilter === 'all' || (notesFilter === 'personal' ? annotation.kind !== 'auto-note' : annotation.level === notesFilter)
    const searchable = [annotation.text, annotation.note, annotation.meaning, annotation.ipa, annotation.partOfSpeech, annotation.example, ...(annotation.synonyms || []), ...(annotation.antonyms || [])].filter(Boolean).join(' ').toLowerCase()
    return matchesLevel && searchable.includes(noteQuery)
  })

  if (err) return <div className="p-6">{err} <button className="underline" onClick={onBack}>Back</button></div>
  return (
    <div className={`fixed inset-0 flex flex-col ${BG[theme]} ${dark ? 'text-white pdf-dark' : 'text-slate-800'}`}>
      <div className={`flex items-center gap-0.5 px-1 py-1 shadow sm:gap-1 sm:px-2 ${dark ? 'bg-neutral-800' : 'bg-white/90'}`}>
        <button className={ib} onClick={onBack}><ArrowLeft size={20} /></button>
        <div className="mx-1 min-w-0 flex-1 truncate text-sm font-medium">{book?.name}</div>
        <label className={`flex min-h-9 shrink-0 items-center gap-0 rounded-lg border px-1 shadow-sm transition focus-within:ring-2 focus-within:ring-indigo-400/40 sm:min-h-10 sm:gap-1 sm:rounded-xl sm:px-2 ${dark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-gradient-to-b from-white to-slate-50'}`}>
          <input ref={pageInputRef} type="number" min="1" max={pdf?.numPages} aria-label="Go to page"
            value={pageInput} onChange={e => setPageInput(e.target.value)}
            onBlur={() => { const target = Number(pageInput); if (Number.isInteger(target) && target >= 1 && target <= pdf?.numPages) goTo(target); else setPageInput(String(page)) }}
            onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur() } }}
            inputMode="numeric" style={{ width: `max(2.25rem, ${String(pdf?.numPages ?? 1).length + 0.6}ch)` }}
            className={`appearance-none bg-transparent px-0 text-center text-base font-bold tabular-nums outline-none ${dark ? 'text-white' : 'text-slate-800'}`} />
          <span className={`whitespace-nowrap text-[9px] font-medium sm:text-xs ${dark ? 'text-slate-400' : 'text-slate-400'}`}>/ {pdf?.numPages}</span>
        </label>
        <button className={ib} aria-label="Zoom out" onClick={() => zoomBy(-.2)}><ZoomOut size={18} /></button>
        <button className={ib} aria-label="Zoom in" onClick={() => zoomBy(.2)}><ZoomIn size={18} /></button>
        <button className={ib} onClick={() => setSingle(s => !s)}>{single ? <Square size={18} /> : <Rows3 size={18} />}</button>
        <button className={ib} onClick={cycle}><Palette size={18} /></button>
        <button className={ib} aria-label="Notes and highlights" onClick={() => setShowNotes(v => !v)}><StickyNote size={18} /></button>
        <button className={ib} onClick={addBookmark}><Bookmark size={18} /></button>
      </div>
      {scanned && <div className="bg-amber-200 p-2 text-center text-sm text-amber-900">This PDF looks scanned (no selectable text). It needs OCR, which isn't supported.</div>}
      <div ref={scroller} className="flex-1 overflow-auto p-2" style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
        {!pdf && <div className="p-8 text-center">Loading…</div>}
        {pdf && (single
          ? <PDFPage key={page + '-' + scale} pdf={pdf} n={page} scale={scale} dim={dim} annotations={annotations.filter(a => a.page === page)} onDeleteAnnotation={deleteAnnotation} />
          : Array.from({ length: pdf.numPages }, (_, i) =>
              <PDFPage key={i} pdf={pdf} n={i + 1} scale={scale} dim={dim} annotations={annotations.filter(a => a.page === i + 1)} onDeleteAnnotation={deleteAnnotation} />))}
      </div>
      {single && pdf && zoom <= 1 && <div className="flex justify-center gap-6 bg-white/90 p-1 text-slate-800">
        <button className={ib} onClick={() => goTo(page - 1)}><ChevronLeft /></button>
        <button className={ib} onClick={() => goTo(page + 1)}><ChevronRight /></button></div>}
      {pdf && <div className="h-1 bg-black/10"><div className="h-full bg-indigo-500" style={{ width: `${(page / pdf.numPages) * 100}%` }} /></div>}
      {msg && <div className="fixed bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white">{msg}</div>}
      {showNotes && <div className="fixed right-3 top-14 z-40 flex max-h-[min(75vh,calc(100dvh-4.5rem))] w-[min(92vw,24rem)] flex-col overflow-hidden rounded-2xl bg-white text-slate-800 shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3 font-semibold">Notes & highlights<button type="button" aria-label="Close notes and highlights" onClick={() => setShowNotes(false)} className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4" style={{ WebkitOverflowScrolling: 'touch' }}>
          <label className="mb-3 flex items-center gap-2 rounded-full bg-slate-50 px-3 py-2"><Search size={16} className="shrink-0 text-slate-400" /><input type="search" aria-label="Search notes and words" value={notesSearch} onChange={event => setNotesSearch(event.target.value)} placeholder="Search notes or words" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
          <div className="mb-3 flex flex-wrap gap-2">{NOTE_FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={notesFilter === id} onClick={() => setNotesFilter(id)} className={`rounded-full px-3 py-1.5 text-xs ${notesFilter === id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{label}</button>)}</div>
          {!annotations.length && <p className="text-sm text-slate-500">Select text, then save a note or highlight.</p>}
          {annotations.length > 0 && !filteredAnnotations.length && <p className="text-sm text-slate-500">No notes match this search or filter.</p>}
          {filteredAnnotations.map(a => <div key={a.id} className="mb-2 rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-400">{a.kind === 'auto-note' ? 'Word meaning' : a.kind === 'highlight' ? `${a.color} highlight` : 'Note'} · page {a.page}</div>
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1 break-words text-sm font-medium">{a.text}</div>
              {canSpeak() && <button type="button" aria-label={`Listen to ${a.text}`} title="Listen to note text" className="shrink-0 rounded-lg p-1 text-indigo-700 transition hover:bg-indigo-100 active:scale-95" onClick={() => speak(a.text)}><Volume2 size={17} /></button>}
            </div>
            {editingAnnotationId === a.id
              ? <div className="mt-2 space-y-2">
                {a.kind === 'auto-note'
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
                  : <textarea aria-label={`Edit note for ${a.text}`} value={editedAnnotationNote} onChange={event => setEditedAnnotationNote(event.target.value)} rows={3} className="w-full resize-y rounded-lg border border-slate-200 bg-white p-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />}
                <div className="flex gap-2">
                  <button type="button" className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white" onClick={() => void saveAnnotationNote(a)}><Check size={14} />Save</button>
                  <button type="button" className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600" onClick={() => { setEditingAnnotationId(null); setEditedAnnotationNote(''); setEditedWordDetails(null) }}><X size={14} />Cancel</button>
                </div>
              </div>
              : <>
                {a.note && <div className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{a.note}</div>}
                <div className="mt-1 flex gap-3">
                  <button type="button" className="text-xs text-indigo-700" onClick={() => {
                    setEditingAnnotationId(a.id)
                    if (a.kind === 'auto-note') {
                      setEditedWordDetails({
                        word: a.text || '', level: a.level || 'A1', ipa: a.ipa || '', partOfSpeech: a.partOfSpeech || '',
                        meaning: a.meaning || '', khmerTranslation: a.khmerTranslation || '', example: a.example || '',
                        synonyms: (Array.isArray(a.synonyms) ? a.synonyms : []).join(', '),
                        antonyms: (Array.isArray(a.antonyms) ? a.antonyms : []).join(', ')
                      })
                    } else {
                      setEditedAnnotationNote(a.note || '')
                    }
                  }}><Pencil size={13} className="mr-1 inline" />Edit {a.kind === 'auto-note' ? 'word details' : 'note'}</button>
                  <button type="button" className="text-xs text-red-600" onClick={() => deleteAnnotation(a)}><Trash2 size={13} className="mr-1 inline" />Delete</button>
                </div>
              </>}
          </div>)}
        </div>
      </div>}
      {sel && <TranslationPopup sel={sel} savedNote={savedNote} compact={!popupOpen} onExpand={() => setPopupOpen(true)} onInteract={() => { popupInteraction.current = Date.now() + 1200 }} onSave={saveWord} onQuote={saveQuote} onHighlight={(color, note) => saveAnnotation('highlight', note, color)} onNote={note => saveAnnotation('note', note)} onAutoNote={saveAutoNotes} onSaveWordNote={saveWordAutoNote} onSettings={onSettings} onClose={() => { selectionRef.current = null; setSel(null); setPopupOpen(false); getSelection()?.removeAllRanges() }} />}
    </div>
  )
}
