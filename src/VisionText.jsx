import React, { useLayoutEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, CornerDownRight } from 'lucide-react'
import { useApp, Btn } from './ui'
import { useReading } from './reading-context'
import { scope } from './evidence'
import { mentionExcerpt } from './vision-index'

// Only offer an expander when the caption actually wraps past the line limit.
export function VisionCaption({ text }) {
  const { t } = useApp()
  const id = useId()
  const el = useRef()
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (open) return
    const caption = el.current
    const measure = () => setMore(caption.scrollHeight > caption.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(caption)
    return () => observer.disconnect()
  }, [open, text])
  return (
    <div className="v-caption-wrap">
      <div ref={el} className="v-caption" id={id} data-open={open}>
        {text}
      </div>
      {(open || more) && (
        <Btn aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('收起题注', 'Collapse caption') : t('完整题注', 'Read full caption')}
        </Btn>
      )}
    </div>
  )
}

export function VisionMentions({ item, active, labels, matches, step, stepTo, selectClip, other }) {
  const { t } = useApp()
  const { setHover } = useReading()
  const claim = useMemo(
    () => (active ? 'unknown' : scope(matches.map((b) => b.text).join(' '))),
    [matches, active],
  )
  const excerpts = useMemo(
    () => matches.map((b) => mentionExcerpt(b.text, item.tag, active?.text)),
    [item.tag, active, matches],
  )
  const words = useRef()
  if (other)
    return (
      <p className="v-tip">
        {t(
          '打开这篇论文后，可查看正文提及和引用原图。',
          'Open the original paper to see its mentions and quote the image.',
        )}
      </p>
    )
  if (!item.tag && !active && !labels.length) return null
  return (
    <section className="evidence">
      <div className="v-context">
        <h4>
          {active
            ? t('原文同词', 'Text matches') + ' · ' + active.text
            : t('正文提及', 'Mentions') + ' ' + matches.length}
        </h4>
        {matches.length > 0 && (
          <Btn
            className="v-walk"
            icon={CornerDownRight}
            label={t('逐条核对', 'Walk through')}
            onClick={() => stepTo(step + 1)}
          >
            {step < 0 ? (
              <span className="v-optional">{t('逐条核对', 'Walk through')}</span>
            ) : (
              <span aria-live="polite">
                {step + 1} / {matches.length}
              </span>
            )}
          </Btn>
        )}
        {labels.length > 0 && (
          <details ref={words} className="v-labels">
            <summary>
              {t('图中文字', 'Labels')} {labels.length}
              <ChevronDown size={13} />
            </summary>
            <div className="v-tags scroll">
              {labels.map((c, i) => (
                <Btn
                  key={i}
                  onClick={() => {
                    words.current.open = false
                    words.current.querySelector('summary').focus({ preventScroll: true })
                    selectClip(c)
                  }}
                  active={c.text === active?.text}
                >
                  {c.text}
                </Btn>
              ))}
            </div>
          </details>
        )}
      </div>
      {!matches.length && (
        <small>
          {active
            ? t('未在正文中找到相同文字。', 'No text matches found in this paper.')
            : t('未找到明确提及。可回原页核对。', 'No explicit mentions. Check the source page.')}
        </small>
      )}
      {matches.map((b, i) => {
        const { before, marked, after } = excerpts[i]
        return (
          <button
            className={'result v-ref' + (step === i ? ' reading' : '')}
            key={b.key}
            aria-current={step === i || undefined}
            onMouseEnter={() => setHover(b)}
            onMouseLeave={() => setHover()}
            onFocus={() => setHover(b)}
            onBlur={() => setHover()}
            onClick={() => stepTo(i)}
          >
            <b>p. {b.page}</b>
            <span>
              {before}
              {marked && <mark>{marked}</mark>}
              {after}
            </span>
          </button>
        )
      })}
      {matches.length > 0 && (active || claim !== 'unknown') && (
        <p className="v-tip">
          {active
            ? t('同词可能指不同对象，请核对上下文。', 'A text match may refer to a different object.')
            : claim === 'joint'
              ? t(
                  '文中提到多项同时变化。请核对实验组，整体差异不能直接归给单个部件。',
                  'Joint changes mentioned. Check the groups before assigning the full difference to one component.',
                )
              : t(
                  '找到单项变化的措辞。请核对其他条件是否固定。',
                  'A single change is mentioned. Check whether other conditions were fixed.',
                )}
        </p>
      )}
    </section>
  )
}
