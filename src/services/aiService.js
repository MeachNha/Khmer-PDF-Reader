import { getSettings } from './translationService'

// Edit this prompt to change the teaching style or response structure.
export const EXPLAIN_PROMPT = `You are a friendly English teacher for a Khmer speaker. Explain the selected English in a short, beginner-friendly way. Use plain text and simple headings. Output in this order: Meaning in simple English (1-2 sentences); Meaning in natural Khmer (not word-for-word); Important words/idioms with Khmer meaning; Short grammar or tone note only if useful; One simple example sentence with Khmer translation. CRITICAL LANGUAGE RULE: Every Khmer translation and Khmer meaning must be written in Cambodian Khmer language using Khmer script (Unicode U+1780-U+17FF). Never use Thai language, Thai words, or Thai script (Unicode U+0E00-U+0E7F). Do not substitute Thai for Khmer. English explanations may remain in English; all requested translations must be Khmer only.`
const PARAGRAPH_PROMPT = `You are a friendly English teacher helping an elementary-level English learner who speaks Khmer. Explain the selected paragraph so the reader can understand its meaning, even if the original uses difficult vocabulary or sentence structures. Use very simple English and short sentences. Do not add information that is not in the paragraph. Use these headings:
Main idea: explain the paragraph's main point in one simple sentence.
Sentence by sentence: explain what each sentence means in simple English, in the original order.
Important words: briefly explain only the difficult or important words and expressions in simple English.
Use English only. Do not include translations or a Khmer summary.`
const AUTO_NOTE_PROMPT = `You help an English learner study a selected paragraph. Find up to 5 of the most important difficult single English words that appear exactly in the Selected text. Choose the words that most help the learner understand this paragraph, and list the most important first. Context is only for understanding meaning; never choose a word that appears only in Context. Return each word only once. For each word return a very short meaning in simple English, American English IPA, short part of speech, one short English example, up to 2 synonyms, up to 2 antonyms, one CEFR group, and a natural Khmer translation of the word. Write Khmer using Cambodian Khmer script only (Unicode U+1780-U+17FF); never use Thai script or transliteration. Keep the example in English only and do not translate it. Use only A1, B1, or C1: group A1/A2 words as A1, B1/B2 words as B1, and C1/C2 words as C1. Use empty arrays when there are no common synonyms or antonyms. Do not include easy words, phrases, paragraph translations, or extra commentary. Return valid JSON only, exactly in this format: {"words":[{"word":"exact word from text","level":"A1","ipa":"/.../","partOfSpeech":"noun","meaning":"short simple English meaning","khmerTranslation":"Cambodian Khmer word translation","example":"A short English example sentence.","synonyms":["..."],"antonyms":[]}]}.`
const WORD_PROMPT = `You are an English dictionary and a friendly English teacher for a Khmer speaker. Explain exactly one English word using valid JSON only with these fields: level (use only A1, B1, or C1; group A1/A2 as A1, B1/B2 as B1, and C1/C2 as C1), ipa (standard American English), partOfSpeech (short and appropriate to context), meaning (one simple English sentence), khmerTranslation (natural Cambodian Khmer), example (one short English sentence only; do not translate the example), synonyms (up to three), antonyms (up to three, or an empty array if there are no common antonyms). Format: {"level":"A1","ipa":"/.../","partOfSpeech":"noun","meaning":"...","khmerTranslation":"...","example":"...","synonyms":["..."],"antonyms":[]}. Write Khmer only in Cambodian Khmer script (Unicode U+1780-U+17FF). Never use Thai language or Thai script (Unicode U+0E00-U+0E7F).`
const GRAMMAR_PROMPT = `You are a friendly English grammar teacher for a Khmer speaker. Analyze only the selected English text; use nearby context only to clarify meaning. Be accurate and beginner-friendly. If the selection is a fragment, say so and analyze only what is present; never invent missing clauses or a tense. Use these short headings:
Sentence: say whether it is complete or a fragment.
Tense and verb: name the tense/aspect and verb phrase, then briefly explain why that form is used in this context. If tense cannot be determined, say why.
Sentence structure: classify it as simple, compound, complex, or compound-complex, and briefly explain why it fits. If it is a fragment, explain that instead.
Clauses: identify each independent clause and dependent/subordinate clause; label a dependent clause as noun, relative/adjective, or adverbial when possible, and explain its role. Do not force a clause type if none is present.
Punctuation: explain the role of each comma (,), semicolon (;), apostrophe ('), hyphen (-), or colon (:) that appears in the selected text. For commas, identify the actual use, such as separating list items, introductory material, clauses, or extra information; mention a comma splice if present. For semicolons, explain whether they connect closely related independent clauses or separate complex list items. For apostrophes, explain possession or contraction as applicable. For hyphens, explain the compound word or modifier they join. For colons, explain what list, explanation, or example they introduce. Only discuss marks that are present, and explain their specific role here rather than listing general rules.
Other useful grammar: mention only relevant features such as subject and predicate, voice, modal verbs, conjunctions, phrases, and word order.
Why the writer uses it: give a short plain-English explanation of the effect or purpose.
Khmer summary: briefly explain the key grammar point in natural Khmer.
Keep the whole answer concise. Write all Khmer using Cambodian Khmer script (Unicode U+1780-U+17FF). Never use Thai language or Thai script (Unicode U+0E00-U+0E7F).`

const providers = {
  async gemini({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify({ contents: [{ parts: [{ text: `${prompt}\n\nSelected text: ${text}${context ? `\nContext: ${context}` : ''}` }] }] }) })
    return readResponse(r, j => j.candidates?.[0]?.content?.parts?.map(p => p.text).join('\n'))
  },
  async groq({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    return openAI('https://api.groq.com/openai/v1/chat/completions', { text, context, apiKey, model, prompt })
  },
  async openrouter({ text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
    return openAI('https://openrouter.ai/api/v1/chat/completions', { text, context, apiKey, model, prompt })
  }
}
async function openAI(url, { text, context, apiKey, model, prompt = EXPLAIN_PROMPT }) {
  const r = await fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, messages: [{ role: 'system', content: prompt }, { role: 'user', content: `Selected text: ${text}${context ? `\nContext: ${context}` : ''}` }], temperature: 0.4 }) })
  return readResponse(r, j => j.choices?.[0]?.message?.content)
}
async function fetchWithTimeout(url, options) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try { return await fetch(url, { ...options, signal: controller.signal }) }
  catch (e) { if (e.name === 'AbortError') throw new Error('The AI provider took too long to respond. Check the provider/model and try again.'); throw e }
  finally { clearTimeout(timer) }
}
async function readResponse(r, extract) {
  const data = await r.json().catch(() => ({}))
  if (!r.ok) { const detail = data.error?.message; if (r.status === 401 || r.status === 403) throw new Error(`Invalid API key or access denied (401/403). ${detail || 'Check your provider settings.'}`); if (r.status === 429) throw new Error(`Rate limit reached. ${detail || 'Wait a little and try again.'}`); throw new Error(`AI request failed (${r.status}). ${detail || ''}`.trim()) }
  const value = extract(data)
  if (!value) throw new Error('The AI returned an empty explanation. Try again.')
  return value.trim()
}
const defaults = { gemini: 'gemini-3.8-flash', groq: 'openai/gpt-oss-120b', openrouter: 'meta-llama/llama-3.3-70b-instruct:free' }
export const defaultModel = provider => defaults[provider] || defaults.gemini
export const explanationCacheKey = (provider, model, text) => `explain:${provider}:${model}:${text.trim().toLowerCase()}`
function parseJsonObject(result, errorMessage) {
  try {
    const json = result.match(/\{[\s\S]*\}/)?.[0] || result
    const parsed = JSON.parse(json)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch {}
  throw new Error(errorMessage)
}
function wordFields(item, { withKhmer = false } = {}) {
  const levels = ['A1', 'B1', 'C1']
  if (!item || typeof item !== 'object' || !levels.includes(item.level) ||
      !['ipa', 'partOfSpeech', 'meaning', 'example'].every(key => typeof item[key] === 'string' && item[key].trim()) ||
      !Array.isArray(item.synonyms) || !Array.isArray(item.antonyms) ||
      ![...item.synonyms, ...item.antonyms].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('The AI returned incomplete word details. Regenerate or try another model.')
  }
  if (withKhmer && (typeof item.khmerTranslation !== 'string' || !item.khmerTranslation.trim())) {
    throw new Error('The AI returned incomplete Khmer word details. Regenerate or try another model.')
  }
  return {
    level: item.level, ipa: item.ipa.trim(), partOfSpeech: item.partOfSpeech.trim(),
    meaning: item.meaning.trim(), example: item.example.trim(),
    synonyms: item.synonyms.slice(0, 3).map(value => value.trim()),
    antonyms: item.antonyms.slice(0, 3).map(value => value.trim()),
    ...(withKhmer ? { khmerTranslation: item.khmerTranslation.trim() } : {})
  }
}
async function generateExplanation({ text, context = '', regenerate = false, prompt = EXPLAIN_PROMPT, cachePrefix = 'explain', transform = value => value }) {
  const s = getSettings(), provider = s.aiProvider || 'gemini', model = s.aiModel || defaultModel(provider), apiKey = s.aiKey || ''
  if (!apiKey.trim()) throw new Error('Add an API key in Settings to use Explain.')
  if (!navigator.onLine) throw new Error('You are offline. AI explanations need internet.')
  const key = cachePrefix === 'explain'
    ? explanationCacheKey(provider, model, text)
    : `${cachePrefix}:${provider}:${model}:${text.trim().toLowerCase()}:${context.trim().toLowerCase()}`
  if (!regenerate) {
    const cached = localStorage.getItem(key)
    if (cached && !/[\u0E00-\u0E7F]/.test(cached)) return transform(cached)
    if (cached) localStorage.removeItem(key)
  }
  try {
    let result = await providers[provider]({ text, context, apiKey, model, prompt })
    if (/[\u0E00-\u0E7F]/.test(result)) {
      result = await providers[provider]({ text, context, apiKey, model, prompt: `${prompt}\n\nYour previous answer used Thai. Rewrite the whole answer now. Remove all Thai words and Thai script. Every translation must be in Khmer language and Khmer script only.` })
      if (/[\u0E00-\u0E7F]/.test(result)) throw new Error('The AI kept returning Thai text. Please regenerate or try another model; no Thai response was saved.')
    }
    const value = transform(result)
    localStorage.setItem(key, result)
    return value
  } catch (e) { if (e instanceof TypeError) throw new Error('Network failure. Check your connection and try again.'); throw e }
}
export function explain({ text, context = '', regenerate = false }) {
  return generateExplanation({ text, context, regenerate })
}
export function explainParagraph({ text, context = '', regenerate = false }) {
  return generateExplanation({ text, context, regenerate, prompt: PARAGRAPH_PROMPT, cachePrefix: 'paragraph:v2' })
}
function parseImportantWords(result, text) {
  const parsed = parseJsonObject(result, 'The AI returned an invalid word-note list. Try again.')
  if (!Array.isArray(parsed.words)) throw new Error('The AI returned an invalid word-note list. Try again.')
  const words = [], unmatched = [], seen = new Set()
  for (const item of parsed.words.slice(0, 5)) {
    if (!item || typeof item.word !== 'string') throw new Error('The AI returned an invalid word-note list. Try again.')
    const word = item.word.trim()
    if (!/^[A-Za-z]+(?:[-'][A-Za-z]+)*$/.test(word) ||
        !new RegExp(`(^|[^A-Za-z0-9_])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9_])`, 'i').test(text)) {
      unmatched.push(word)
      continue
    }
    if (seen.has(word.toLowerCase())) continue
    seen.add(word.toLowerCase())
    words.push({ word, ...wordFields(item, { withKhmer: true }) })
  }
  return { words, unmatched }
}
export function explainImportantWords({ text, context = '', regenerate = false }) {
  return generateExplanation({
    text, context, regenerate, prompt: AUTO_NOTE_PROMPT, cachePrefix: 'auto-note:v7',
    transform: result => {
      const parsed = parseImportantWords(result, text)
      if (!parsed.words.length) throw new Error('The AI did not find any important words. Try again.')
      return parsed
    }
  })
}
export function explainWord({ word, context = '', regenerate = false }) {
  return generateExplanation({
    text: word, context, regenerate, prompt: WORD_PROMPT, cachePrefix: 'word:v4',
    transform: result => wordFields(parseJsonObject(result, 'The AI returned invalid word details. Regenerate or try another model.'), { withKhmer: true })
  })
}
export function explainGrammar({ text, context = '', regenerate = false }) {
  return generateExplanation({ text, context, regenerate, prompt: GRAMMAR_PROMPT, cachePrefix: 'grammar:v2' })
}
export async function testAIConnection() {
  const s = getSettings(), provider = s.aiProvider || 'gemini', model = s.aiModel || defaultModel(provider), apiKey = s.aiKey || ''
  if (!apiKey.trim()) throw new Error('Add an API key in Settings to use Explain.')
  if (!navigator.onLine) throw new Error('You are offline. AI explanations need internet.')
  return providers[provider]({ text: 'Reply with OK only.', apiKey, model, prompt: 'Reply with OK only.' })
}
export function clearExplanationCache() { Object.keys(localStorage).filter(k => k.startsWith('explain:') || k.startsWith('paragraph:') || k.startsWith('word:') || k.startsWith('grammar:') || k.startsWith('auto-note:') || k.startsWith('formal-translation:')).forEach(k => localStorage.removeItem(k)) }
