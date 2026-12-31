'use strict'
// Anthropic Messages uses a top-level system prompt, x-api-key and
// independent typed content blocks. Never send OpenAI-only parameters.
const efforts = ['low', 'medium', 'high', 'xhigh', 'max']

function request({ instructions, history, text, image, effort }, maxTokens) {
  let content = text
  if (image) {
    const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(image)
    if (!prefix) throw Error('图像格式不支持 · Invalid image.')
    content = [
      {
        type: 'image',
        source: { type: 'base64', media_type: prefix[1], data: image.slice(prefix[0].length) },
      },
      { type: 'text', text },
    ]
  }
  if (effort && !efforts.includes(effort)) throw Error('推理选项已更新 · Select an available effort level.')
  return {
    system: instructions,
    messages: [...history, { role: 'user', content }],
    stream: true,
    max_tokens: maxTokens ? Math.min(maxTokens, 8192) : 4096,
    ...(effort && { output_config: { effort } }),
  }
}

function model(m) {
  const capabilities = m.capabilities
  const levels = capabilities?.effort
  const vision = capabilities?.image_input?.supported
  return {
    id: m.id,
    name:
      typeof m.display_name === 'string' && /^[^\x00-\x1f]{1,200}$/.test(m.display_name)
        ? m.display_name
        : m.id,
    effort:
      levels?.supported === false ? [] : efforts.filter((level) => levels?.[level]?.supported === true),
    vision: typeof vision === 'boolean' ? vision : null,
    ...(Number.isSafeInteger(m.max_tokens) && m.max_tokens > 0 && { maxTokens: m.max_tokens }),
  }
}
module.exports = { request, model }
