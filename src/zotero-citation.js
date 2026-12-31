// Copy the key the reader already accepted. Never synthesize a replacement
// from authors, titles, attachment ids, or a pending source correction.
export function markdownCitation(key) {
  if (typeof key !== 'string' || !key || key.length > 256 || !key.isWellFormed()) return ''
  if (/[\s\p{Cc}\p{Cf}{}\[\]<>\\`]/u.test(key)) return ''
  // Pandoc consumes only single internal punctuation without braces.
  const bare = /^[\p{L}\p{N}_]+(?:[:.#$%&+?~\/-][\p{L}\p{N}_]+)*$/u.test(key)
  return '[@' + (bare ? key : '{' + key + '}') + ']'
}
