export function formatWordNote(word) {
  const ipa = (word.ipa || '').replace(/^\/|\/$/g, '')
  const synonyms = (word.synonyms || []).join(', ')
  const antonyms = (word.antonyms || []).join(', ')
  return [
    [word.level, ipa, word.partOfSpeech].filter(Boolean).join(' · '),
    word.meaning && `Meaning: ${word.meaning}`,
    word.khmerTranslation && `Khmer: ${word.khmerTranslation}`,
    word.example && `Ex: ${word.example}`,
    `Synonyms: ${synonyms || 'None'}`,
    `Antonyms: ${antonyms || 'None'}`
  ].filter(Boolean).join('\n')
}
