// Swap providers by editing `providers`. Settings live in localStorage.
export const getSettings = () => ({ provider: 'mymemory', libreUrl: 'https://libretranslate.com', theme: 'cream', ...JSON.parse(localStorage.getItem('settings') || '{}') })
export const saveSettings = (s) => localStorage.setItem('settings', JSON.stringify(s))
const cacheGet = () => JSON.parse(localStorage.getItem('tcache') || '{}')
export const clearCache = () => localStorage.removeItem('tcache')
const MAX_TRANSLATION_CHARS = 10000
const MYMEMORY_CHUNK_SIZE = 450
const GEMINI_TRANSLATION_MODEL = 'gemini-3.5-flash-lite'
export const DEFAULT_OPENROUTER_TRANSLATION_MODEL = 'google/gemma-4-31b-it:free'
const GEMINI_TRANSLATION_PROMPT = `Act as a professional translator. Translate the selected English text into natural, clear Cambodian Khmer while preserving its full meaning and intent. Translate meaning by sentence, not word by word. Understand and correctly render phrasal verbs, tense and aspect, prepositional phrases, idioms, everyday expressions, contractions, and slang in their context. Preserve negation, relationships between ideas, tone, and implied meaning; do not omit or invent information. Keep the tone formal and respectful, but express informal or slang phrases by their intended meaning rather than a literal translation. Write the entire answer in Cambodian Khmer using Khmer script only. Translate proper names into Khmer script. Do not include Thai, English words, Latin letters, romanized names in parentheses, or any other language. Return only the Khmer translation, without explanations or notes.`

function isKhmerOnlyTranslation(text) {
  const letters = [...text].filter(character => /[\p{L}\p{M}]/u.test(character))
  return /[\u1780-\u17FF]/u.test(text) &&
    letters.every(character => /\p{Script=Khmer}/u.test(character))
}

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
  async gemini(text) {
    const settings = getSettings()
    if (!settings.geminiTranslateKey?.trim()) {
      throw new Error('Add a Gemini translation API key in Settings to use Gemini translation.')
    }
    const requestTranslation = async prompt => {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_TRANSLATION_MODEL)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.geminiTranslateKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${prompt}\n\nText to translate:\n${text}` }] }]
        })
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const detail = data.error?.message
        if (response.status === 401 || response.status === 403) throw new Error(`Gemini access denied (${response.status}). Check the Gemini API key in Settings. ${detail || ''}`.trim())
        if (response.status === 429) throw new Error(`Gemini rate limit reached. ${detail || 'Wait a little and try again.'}`)
        throw new Error(`Gemini translation failed (${response.status}). ${detail || ''}`.trim())
      }
      const translatedText = data.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('\n').trim()
      if (!translatedText) throw new Error('Gemini returned an empty translation. Try again.')
      return translatedText
    }

    let translatedText = await requestTranslation(GEMINI_TRANSLATION_PROMPT)
    if (!isKhmerOnlyTranslation(translatedText)) {
      translatedText = await requestTranslation(`${GEMINI_TRANSLATION_PROMPT}\n\nCorrection: The previous answer included non-Khmer text. Rewrite the complete translation using Cambodian Khmer script only. Do not include Thai, English, Latin letters, or any other script.`)
    }
    if (!isKhmerOnlyTranslation(translatedText)) {
      throw new Error('Gemini did not return Khmer-only text after correction. Try again with a shorter selection.')
    }
    return translatedText
  },
  async openrouter(text) {
    const settings = getSettings()
    if (!settings.openrouterTranslateKey?.trim()) {
      throw new Error('Add an OpenRouter translation API key in Settings to use OpenRouter translation.')
    }
    const model = settings.openrouterTranslateModel || DEFAULT_OPENROUTER_TRANSLATION_MODEL
    const request = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.openrouterTranslateKey}`,
        'HTTP-Referer': window.location.origin,
        'X-Title': 'Khmer Reader'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: GEMINI_TRANSLATION_PROMPT },
          { role: 'user', content: text }
        ],
        temperature: 0.2
      })
    }
    let response
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await fetch('https://openrouter.ai/api/v1/chat/completions', request)
      if (response.status !== 429 || attempt === 2) break
      const retryAfter = response.headers.get('Retry-After')
      const seconds = Number(retryAfter)
      const retryDate = retryAfter && !Number.isFinite(seconds) ? Date.parse(retryAfter) : NaN
      const delay = Number.isFinite(seconds) && seconds > 0
        ? seconds * 1000
        : Number.isFinite(retryDate)
          ? retryDate - Date.now()
          : 1000 * (attempt + 1)
      if (delay > 5000) break
      await new Promise(resolve => setTimeout(resolve, Math.max(delay, 250)))
    }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const detail = data.error?.message
      if (response.status === 401 || response.status === 403) throw new Error(`OpenRouter access denied (${response.status}). Check the translation API key in Settings. ${detail || ''}`.trim())
      if (response.status === 429) throw new Error(`OpenRouter rate limit reached. Free-model limits can be shared; wait before retrying or choose another free model in Settings. ${detail || ''}`.trim())
      throw new Error(`OpenRouter translation failed (${response.status}). ${detail || ''}`.trim())
    }
    const content = data.choices?.[0]?.message?.content
    const translatedText = (typeof content === 'string' ? content : Array.isArray(content) ? content.map(part => part.text || '').join('\n') : '').trim()
    if (!translatedText) throw new Error('OpenRouter returned an empty translation. Try again.')
    return translatedText
  },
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
  const settings = getSettings()
  const provider = settings.provider || 'mymemory'
  if (!['mymemory', 'libre', 'gemini', 'openrouter'].includes(provider)) throw new Error('Select a supported translation provider in Settings.')
  const model = provider === 'gemini' ? GEMINI_TRANSLATION_MODEL : provider === 'openrouter' ? settings.openrouterTranslateModel || DEFAULT_OPENROUTER_TRANSLATION_MODEL : ''

  const key = `translation:v2:${provider}:${model}:${input.toLowerCase()}`, cache = cacheGet()
  if (cache[key]) return cache[key]
  if (!navigator.onLine) throw new Error('You are offline. Translation needs internet.')
  try {
    let out
    if (provider === 'gemini') {
      out = await providers.gemini(input)
    } else if (provider === 'openrouter') {
      out = await providers.openrouter(input)
    } else if (provider === 'libre') {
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

export async function testGeminiTranslationConnection() {
  if (!navigator.onLine) throw new Error('You are offline. Gemini key testing needs internet.')
  try {
    const sample = await providers.gemini('Good morning.')
    return `Connection successful. Sample translation: ${sample}`
  } catch (e) {
    if (e instanceof TypeError) throw new Error('Network problem. Check your connection and try again.')
    throw e
  }
}

export async function testOpenRouterTranslationConnection() {
  if (!navigator.onLine) throw new Error('You are offline. OpenRouter key testing needs internet.')
  try {
    const sample = await providers.openrouter('Good morning.')
    return `Connection successful. Sample translation: ${sample}`
  } catch (e) {
    if (e instanceof TypeError) throw new Error('Network problem. Check your connection and try again.')
    throw e
  }
}
