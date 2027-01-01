import React, { memo, useEffect, useState } from 'react'
import { BookOpen, Pause, Play, RotateCw, X } from 'lucide-react'
import { Btn, Modal, useApp } from './ui'
import { useReading } from './reading-context'

// The original BilingualPanel's TRANSLATION_QUOTES, in reading order.
const quotes = [
  [
    '你走过的每一页论文，都在悄悄构建你的学术脉络。',
    'Every paper you read adds a thread to your research.',
  ],
  ['别急，你正在一点点靠近你想要的答案。', 'Take your time. You’re getting closer to an answer.'],
  ['每一个读懂的术语，都是你学术成长的刻度。', 'Every term you learn marks a little progress.'],
  ['先完成再完美，读懂一页，就胜过焦虑一页。', 'One page understood is worth more than a perfect plan.'],
  ['暂时的困惑，是触达新知前的必经微光。', 'A little puzzlement can be the start of a discovery.'],
  ['翻译在赶路，你只需安心等待。', 'Your translation is on its way. Take a breath.'],
  [
    '你不是孤军奋战，所有科研人都曾与这些文字较劲。',
    'Every researcher has wrestled with a sentence like this.',
  ],
  ['你和论文的相遇，需要一点时间。', 'Getting to know a paper takes a little time.'],
  ['读不懂也别着急，未知本就需要一点时间被看见。', 'It’s fine to linger on a difficult idea.'],
  ['此刻的等待，是为了下一秒更精准的理解。', 'A moment’s pause can bring a thought into focus.'],
  ['不必追赶别人的节奏，你的进度，就是最好的节奏。', 'No need to catch up. Read at your own pace.'],
  ['翻译加载中，思绪也可以放个假。', 'Let your thoughts wander while the words arrive.'],
  ['等风来，也等翻译，更等自己再进一步！', 'A little breeze, a few more words, another step forward.'],
]

// First sentence instantly readable. Keep the original sequence, with a
// shorter cadence for faster translations. The job never waits on this clock.
const typing = 1500,
  reading = 2500,
  fade = 300
function quoteFrame(time, lang) {
  const duration = typing + reading + fade
  const cycle = Math.floor((time + typing) / duration)
  const elapsed = (time + typing) % duration
  const line = quotes[cycle % quotes.length][lang === 'zh' ? 0 : 1]
  const step = typing / (line.length - 1)
  const shown = elapsed < typing ? 1 + Math.floor(elapsed / step) : line.length
  const fading = elapsed >= typing + reading
  const next = shown < line.length ? shown * step : fading ? duration : typing + reading
  return { cycle, line, shown, fading, delay: Math.max(1, Math.ceil(next - elapsed)) }
}

const Quote = memo(function Quote({ started, lang }) {
  const [frame, show] = useState(() => quoteFrame(0, lang))
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let timer
    function update() {
      clearTimeout(timer)
      if (media.matches || document.hidden || started == null) {
        show(quoteFrame(0, lang))
        return
      }
      // Only this small child rerenders. Slow frames, panel switches and
      // bursts of saved passages do not change the time origin.
      const next = quoteFrame(performance.now() - started, lang)
      show(next)
      timer = setTimeout(update, next.delay)
    }
    update()
    media.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      media.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [started, lang])
  const { cycle, line, shown, fading } = frame
  return (
    <p
      key={cycle}
      className="pv-wait-text"
      aria-hidden="true"
      data-fade={fading}
      style={{ '--fade': fade + 'ms' }}
    >
      <span data-rest={line.slice(shown)}>{line.slice(0, shown)}</span>
    </p>
  )
})

/*! Material Symbols Outlined · g_translate. Copyright 2025 Google LLC.
 * Apache-2.0. Converted from the site's 400-weight, 24 opsz glyph to SVG. */
function TranslationIcon() {
  return (
    <svg aria-hidden="true" width="30" height="30" viewBox="0 0 960 960" fill="currentColor">
      <path
        transform="translate(0 960) scale(1 -1)"
        d="M480 80 440 200H160Q127 200 103.5 223.5Q80 247 80 280V800Q80 833 103.5 856.5Q127 880 160 880H400L435 760H800Q835 760 857.5 737.5Q880 715 880 680V160Q880 127 857.5 103.5Q835 80 800 80ZM286 376Q355 376 399.5 420.5Q444 465 444 536Q444 544 443.5 550.5Q443 557 441 564H283V502H372Q364 474 341.5 458.5Q319 443 287 443Q248 443 220 471Q192 499 192 540Q192 581 220 609Q248 637 287 637Q305 637 321 630.5Q337 624 350 611L399 658Q378 680 348.5 692Q319 704 286 704Q219 704 171.5 656.5Q124 609 124 540Q124 471 171.5 423.5Q219 376 286 376ZM554 356 576 377Q562 394 550.5 410Q539 426 528 444ZM604 407Q632 440 646.5 470Q661 500 666 517H507L519 475H559Q567 460 578 442.5Q589 425 604 407ZM520 120H800Q818 120 829 131.5Q840 143 840 160V680Q840 698 829 709Q818 720 800 720H447L494 558H573V600H614V558H760V517H709Q699 479 679 443Q659 407 632 376L741 269L712 240L604 348L568 311L600 200Z"
      />
    </svg>
  )
}

// A read-only view of acknowledged pairs. Pin the chosen page as earlier
// replies arrive. The original reader and the translation job keep their places.
export function TranslationPreview({ indexed, values, initial, close, complete }) {
  const { t } = useApp()
  const available = []
  for (const [page, rows] of values) {
    const blocks = indexed.get(page)
    if (rows.some((value, i) => value && value !== blocks[i].text)) available.push(page)
  }
  const [selected, select] = useState(() => (available.includes(initial) ? initial : available[0]))
  const page = available.includes(selected) ? selected : available[0]
  const rows = values.get(page)
  return (
    <Modal title={t('已保存的译文', 'Saved translations')} close={close}>
      <div className="pv-preview">
        <div>
          <select
            aria-label={t('译文页码', 'Translated page')}
            value={page}
            onChange={(e) => select(Number(e.target.value))}
          >
            {available.map((n) => (
              <option key={n} value={n}>
                {t('第 ' + n + ' 页', 'Page ' + n)}
              </option>
            ))}
          </select>
          <small role="status">
            {complete
              ? t('全文翻译完成', 'Translation complete')
              : t('仅显示已保存的段落', 'Only saved passages are shown')}
          </small>
        </div>
        <div
          className="scroll"
          key={page}
          tabIndex={0}
          role="region"
          aria-label={t('双语对照', 'Bilingual text')}
        >
          {indexed.get(page).map((block, i) =>
            rows[i] ? (
              <article key={block.key} data-key={block.key}>
                <small>{t('第 ' + (i + 1) + ' 段', 'Passage ' + (i + 1))}</small>
                <div className="source" dir="auto">
                  {block.text}
                </div>
                {rows[i] !== block.text && (
                  <div className="translated" dir="auto">
                    {rows[i]}
                  </div>
                )}
              </article>
            ) : null,
          )}
        </div>
      </div>
    </Modal>
  )
}

export function TranslationWait({
  phase,
  overlapping,
  count,
  textProgress,
  total,
  indexed,
  pages,
  started,
  error,
  pause,
  cancel,
  resume,
  passages,
  preview,
  connected,
  destination,
  caution,
  children,
  scanPage,
}) {
  const { t, lang } = useApp()
  const { setPanel, go } = useReading()
  const scan = phase === 'scan'
  const stopped = scan || ['paused', 'cancelled', 'failed'].includes(phase)
  const known = indexed === pages && total > 0 && !scan && phase !== 'parsing' && phase !== 'preparing'
  const { kept, done, total: characters } = textProgress
  const percent = known ? Math.min(count === total && !scanPage ? 100 : 99, textProgress.percent) : null
  const heading = {
    preparing: t('正在准备', 'Preparing translation'),
    parsing: overlapping
      ? t('正在解析论文并翻译首批内容', 'Reading and translating…')
      : t('正在解析论文', 'Reading the paper'),
    translating: t('正在进行 AI 翻译...', 'Translating with AI…'),
    typesetting: t('正在恢复版面与生成译件', 'Laying out translated pages'),
    paused: t('翻译已暂停', 'Translation paused'),
    cancelled: t('翻译已取消', 'Translation cancelled'),
    failed: t('翻译未完成', 'Translation failed'),
    scan: t('还有页面需要识别', 'Some pages need OCR'),
  }[phase]
  const retained = kept ? t('原样保留 ' + kept + ' 段', kept + ' passages unchanged') : ''
  const fraction = done + ' / ' + characters
  const detail = scan
    ? t('已处理 ' + count + ' / ' + total + ' 段', count + ' / ' + total + ' passages processed')
    : !known
      ? t('已解析 ' + indexed + ' / ' + pages + ' 页', indexed + ' / ' + pages + ' pages parsed')
      : characters
        ? t('已译原文 ' + fraction + ' 字符', fraction + ' source characters translated')
        : retained
  const canPreview = preview && phase === 'translating' && count < total
  const keptDetail = known && characters > 0 ? retained : ''
  return (
    <section
      className="pv-translation-wait scroll"
      data-stopped={stopped}
      data-laying-out={phase === 'typesetting'}
    >
      <div
        className="pv-orbit"
        role="progressbar"
        aria-label={t('全文翻译', 'Paper translation')}
        aria-valuetext={known ? [percent + '%', detail, keptDetail].filter(Boolean).join(' · ') : detail}
        aria-valuenow={percent ?? undefined}
        data-saved={known ? count : undefined}
        data-passages={known ? total : undefined}
        aria-valuemin={0}
        aria-valuemax={known ? 100 : undefined}
      >
        {percent == null ? <TranslationIcon /> : <strong>{percent}%</strong>}
      </div>
      <h2 role="status">{heading}</h2>
      <small className="pv-progress-detail">
        {detail}
        <span>
          {keptDetail}
          {keptDetail && canPreview ? ' · ' : null}
          {canPreview && (
            <button className="pv-preview-link" aria-haspopup="dialog" onClick={preview}>
              {t('先读译文', 'Read saved text')}
            </button>
          )}
        </span>
      </small>
      {stopped ? (
        <div className="pv-wait-message">
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          {children}
          {scan ? (
            <p>
              {t(
                '请在「更多阅读工具」中识别缺少文字的页面。也可以导出标明未译页的版本。',
                'Use More reading tools to run OCR, or export a copy with untranslated pages flagged.',
              )}
            </p>
          ) : (
            <p>
              {t(
                '已保存的段落会保留，继续时只处理缺少的部分。',
                'Saved passages are safe. Only the gaps need translating.',
              )}
            </p>
          )}
        </div>
      ) : (
        <Quote key={started} started={started} lang={lang} />
      )}
      {phase !== 'typesetting' && (
        <div className="pv-wait-actions">
          {scan ? (
            <Btn
              className="primary"
              onClick={() => {
                go(scanPage, 0)
                setPanel('')
              }}
            >
              {t('前往第 ' + scanPage + ' 页', 'Go to page ' + scanPage)}
            </Btn>
          ) : stopped ? (
            <Btn className="primary" icon={phase === 'failed' ? RotateCw : Play} onClick={resume}>
              {!connected
                ? t('连接翻译服务', 'Connect a provider')
                : phase === 'failed'
                  ? t('重试翻译', 'Retry translation')
                  : count || (phase === 'paused' && !error)
                    ? t('继续翻译', 'Resume')
                    : t('全文翻译', 'Translate all')}
            </Btn>
          ) : (
            <Btn icon={Pause} onClick={pause}>
              {t('暂停翻译', 'Pause translation')}
            </Btn>
          )}
          {(!stopped || phase === 'paused') && (
            <Btn icon={X} onClick={cancel}>
              {t('取消翻译', 'Cancel translation')}
            </Btn>
          )}
        </div>
      )}
      {phase !== 'typesetting' && (
        <Btn className="pv-resume-source lens-link" icon={BookOpen} onClick={() => setPanel('')}>
          {t('继续读原文', 'Read original')}
        </Btn>
      )}
      {stopped ? (
        <>
          <Btn className="lens-link" onClick={passages}>
            {t('逐段对照', 'View passages')}
          </Btn>
          {connected && !scan && (
            <small className="pv-destination">
              {t('段落和术语将发到 ', 'Send passages and terms to ')}
              {destination} · {caution}
            </small>
          )}
        </>
      ) : (
        <small className="pv-wait-tip">
          {phase === 'typesetting'
            ? t('即将回到你正在读的地方。', 'Opening at your reading position.')
            : t(
                '换篇阅读或回到书桌，翻译也会继续。',
                'Translation continues on the desk or in another paper.',
              )}
        </small>
      )}
    </section>
  )
}
