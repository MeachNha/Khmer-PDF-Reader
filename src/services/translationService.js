// Swap providers by editing `providers`. Settings live in localStorage.
export const getSettings = () => ({ provider: 'mymemory', libreUrl: 'https://libretranslate.com', theme: 'cream', ...JSON.parse(localStorage.getItem('settings') || '{}') })
export const saveSettings = (s) => localStorage.setItem('settings', JSON.stringify(s))
const cacheGet = () => JSON.parse(localStorage.getItem('tcache') || '{}')
export const clearCache = () => localStorage.removeItem('tcache')
const MAX_TRANSLATION_CHARS = 10000
const MYMEMORY_CHUNK_SIZE = 450

function splitText(text, maxLength) {
  const chunks = []
  let remaining = text.trim()
  while (remaining.length > maxLength) {
    let boundary = remaining.lastIndexOf(' ', maxLength)
    const sentenceBoundary = Math.max(
      remaining.lastIndexOf('. ', maxLength),
      remaining.lastIndexOf('! ', maxLength),
      remaining.lastIndexOf('? ', maxLength),
      remaining.lastIndexOf('; ', maxLength)
    ) + 1
    if (sentenceBoundary >= maxLength * 0.6) boundary = sentenceBoundary
    if (boundary <= 0) boundary = maxLength
    chunks.push(remaining.slice(0, boundary).trim())
    remaining = remaining.slice(boundary).trim()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

const providers = {
  async mymemory(text) {
    const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|km`)
    if (r.status === 429) throw new Error('Rate limit reached. Try again later.')
    const j = await r.json()
    if (j.responseStatus === 429) throw new Error('Rate limit reached. Try again later.')
    if (j.responseStatus !== 200) throw new Error(j.responseDetails || 'Translation failed')
    return j.responseData.translatedText
  },
  async libre(text) {
    const r = await fetch(getSettings().libreUrl.replace(/\/$/, '') + '/translate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: text, source: 'en', target: 'km', format: 'text' }) })
    if (!r.ok) throw new Error('LibreTranslate error ' + r.status)
    return (await r.json()).translatedText
  }
}
export async function translate(text) {
  const input = text.trim()
  if (input.length > MAX_TRANSLATION_CHARS) throw new Error(`Please translate up to ${MAX_TRANSLATION_CHARS.toLocaleString()} characters at a time.`)
  const key = input.toLowerCase(), cache = cacheGet()
  if (cache[key]) return cache[key]
  if (!navigator.onLine) throw new Error('You are offline. Translation needs internet.')
  try {
    let out
    if (getSettings().provider === 'libre') {
      out = await providers.libre(input)
    } else {
      const chunks = splitText(input, MYMEMORY_CHUNK_SIZE)
      const translated = []
      for (const chunk of chunks) translated.push(await providers.mymemory(chunk))
      out = translated.join(' ')
    }
    cache[key] = out
    const keys = Object.keys(cache); if (keys.length > 2000) delete cache[keys[0]]
    localStorage.setItem('tcache', JSON.stringify(cache))
    return out
  } catch (e) {
    throw new Error(e instanceof TypeError ? 'Network problem. Check your connection.' : e.message)
  }
}
