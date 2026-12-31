'use strict'
// A Markdown citation may begin with a university's public /home/ URL.
// Only the leading URL path is remote. Check its contents for secrets as usual.
const secrets =
  /(?:\/private\/var\/folders\/|[A-Z]:\\Users\\[^\\]+\\|-----BEGIN (?:OPENSSH |RSA )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{36,}|sk-[A-Za-z0-9_-]{34,}|https:\/\/[a-z0-9]{20}\.supabase\.co)/i
const homePath = /\/(?:Users|home)\/[a-zA-Z0-9_.-]+\//gi
const citedOrigin = /\]\(https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}$/i
function containsPrivateData(label, text) {
  if (secrets.test(text)) return true
  for (const match of text.matchAll(homePath)) {
    if (
      !label.endsWith('.md') ||
      !citedOrigin.test(text.slice(Math.max(0, match.index - 270), match.index))
    )
      return true
  }
  return false
}
module.exports = { containsPrivateData }
