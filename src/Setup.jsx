import React, { useEffect, useState, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Sun,
  Moon,
  Monitor,
  FolderOpen,
  Check,
  BookOpen,
  FilePlus2,
  Globe2,
  HardDrive,
  ChevronRight,
  Feather,
} from 'lucide-react'
import { Btn, Picker, call, useApp } from './ui'
import { AgentStep, LibraryLinksStep } from './AgentSetup'
import './setup.css'

function StillLife() {
  const { t } = useApp()
  return (
    <div aria-hidden="true" className="still-life">
      <div className="wood-note">
        <div>p. 3</div>
        <span>⤷</span>
      </div>
      <div className="leaf-behind" />
      <div className="leaf-face">
        <small>PaperViz</small>
        <i />
        <div className="ink-title">{t('用户指南', 'User Guide')}</div>
        <div className="ink-abstract">
          {[94, 86, 96, 59].map((w, i) => (
            <b key={i} style={{ width: w + '%' }} />
          ))}
        </div>
        <div className="ink-columns">
          {[1, 2].map((n) => (
            <div key={n}>
              {[92, 98, 84, 97, 72, 96, 83, 94, 67].map((w, i) => (
                <b key={i} style={{ width: w + '%' }} />
              ))}
            </div>
          ))}
        </div>
        <div className="silk" />
      </div>
      <div className="annotated">
        <span>Fig. 1</span>
        <div>
          {[20, 32, 26, 49, 62, 72, 63, 88].map((h, i) => (
            <i key={i} style={{ height: h + '%' }} />
          ))}
        </div>
      </div>
    </div>
  )
}
export default function Setup({ finish, resume, readGuide }) {
  const {
    lib,
    t,
    lang,
    pref,
    set,
    choose,
    config,
    sync: { detected },
  } = useApp()
  const [step, S] = useState(0),
    [agent, Agent] = useState({}),
    [links, Links] = useState({}),
    [actions, Actions] = useState(null)
  const main = useRef(),
    heading = useRef()
  const titles = [
    t('欢迎使用 PaperViz', 'Welcome to PaperViz'),
    t('你的阅读空间', 'Your reading space'),
    t('选择研读助手', 'Choose a reading assistant'),
    t('笔记与文献', 'Notes and papers'),
    t('准备好读第一篇了', 'Ready to read'),
  ]
  const busy = (step === 2 && agent.busy) || (step === 3 && links.busy)
  useEffect(() => {
    main.current.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [step, lang])
  function back() {
    if (!busy) step ? S(step - 1) : finish()
  }
  const final = step === 4
  return (
    <section
      className={'pv-welcome' + (step === 0 ? ' intro' : '')}
      role="region"
      aria-label={t('设置助手', 'Setup assistant')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest('select,dialog')) {
          e.stopPropagation()
          back()
        }
      }}
    >
      <header>
        <div className="row">
          <img width="34" height="34" alt="" src="mark.svg" />
          <span>PaperViz</span>
        </div>
        <span className="grow" />
        <Btn icon={Globe2} onClick={() => set({ lang: lang === 'zh' ? 'en' : 'zh' })}>
          {t('English', '简体中文')}
        </Btn>
        {!final && (
          <Btn data-skip-setup disabled={!!busy} onClick={finish}>
            {resume ? t('返回论文', 'Return to paper') : t('跳过设置', 'Skip setup')}
          </Btn>
        )}
      </header>
      <main className="scroll" ref={main}>
        <div className={'setup-flow ' + (step === 0 || final ? 'landing' : '')} key={step}>
          {(step === 0 || final) && <StillLife />}
          <div className="setup-copy">
            <h1 ref={heading} tabIndex={-1}>
              {titles[step]}
            </h1>
            {step === 0 && (
              <>
                <p>
                  {t(
                    '读论文，摘图表，记下你的想法。',
                    'Read a paper, cite a figure and keep your notes together.',
                  )}
                </p>
                <div className="row wrap">
                  <Btn className="primary" onClick={() => S(1)}>
                    {t('开始设置', 'Get started')}
                    <ArrowRight size={17} />
                  </Btn>
                  {!resume && (
                    <Btn icon={BookOpen} onClick={readGuide}>
                      {t('打开用户指南', 'Open user guide')}
                    </Btn>
                  )}
                </div>
                <small>
                  <HardDrive size={15} />
                  {t('本地书库，离线可读。', 'A local library. Read offline.')}
                </small>
              </>
            )}
            {step === 1 && (
              <>
                <p>{t('导入时保留原件，书库保存副本。', 'Your library keeps a copy of each paper.')}</p>
                <div className="skin-choices">
                  {[
                    ['light', Sun, t('经典书房', 'Study')],
                    ['dark', Moon, t('数字暗房', 'Darkroom')],
                    ['system', Monitor, t('跟随系统', 'System')],
                  ].map(([theme, Icon, name]) => (
                    <Btn
                      key={theme}
                      className={'skin ' + theme}
                      active={(pref.theme || 'system') === theme}
                      onClick={() => set({ theme })}
                    >
                      <div aria-hidden="true" className="skin-sample">
                        <b>Aa</b>
                        <span />
                      </div>
                      <div className="row">
                        <Icon size={15} />
                        {name}
                        {(pref.theme || 'system') === theme && <Check size={16} />}
                      </div>
                    </Btn>
                  ))}
                </div>
                <div className="row wrap setup-type">
                  <span>{t('界面字号', 'Type size')}</span>
                  <Picker
                    label={t('界面字号', 'Type size')}
                    value={pref.size || 15}
                    options={{ 14: '14 px', 15: '15 px', 17: '17 px', 19: '19 px' }}
                    onChange={(size) => set({ size })}
                  />
                  <span className="grow" />
                  <Picker
                    label={t('语言', 'Language')}
                    value={lang}
                    options={{ zh: '简体中文', en: 'English' }}
                    onChange={(lang) => set({ lang })}
                  />
                </div>
                <div className="setup-home">
                  <div className="row">
                    <FolderOpen size={19} />
                    <b>{t('本地书库', 'Local library')}</b>
                    <span className="grow" />
                    <Btn onClick={() => call('reveal')}>{t('打开目录', 'Show files')}</Btn>
                  </div>
                  <details>
                    <summary>{t('查看或更改位置', 'View or change location')}</summary>
                    <code>{lib.root}</code>
                    <p>
                      {t(
                        '切换书库后应用会重启。新位置会获得副本，已有书库会直接打开，原目录保留。',
                        'Changing location restarts the app. New folders receive a copy. Existing libraries open in place. Your current folder is kept.',
                      )}
                    </p>
                    <Btn className="secondary" onClick={() => call('location')}>
                      {t('选择父目录并重启', 'Choose parent folder and restart')}
                    </Btn>
                  </details>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <p>
                  {t('需要问答或翻译时再连接也可以。', 'Connect now or later for chat and translation.')}
                </p>
                <AgentStep onChange={Agent} />
              </>
            )}
            {step === 3 && (
              <>
                {!config.collection && !config.mirror && (
                  <p>
                    {t('选择常用的工具，也可以稍后设置。', 'Choose your tools now or set them up later.')}
                  </p>
                )}
                <LibraryLinksStep onChange={Links} footer={actions} detected={detected} />
              </>
            )}
            {final && (
              <>
                <p>
                  {t(
                    '在指南第 5 页把图 1 引用到便笺，点页码回到原图。',
                    'Cite Figure 1 on page 5 of the guide. Follow the page link back.',
                  )}
                </p>
                <div className="setup-summary">
                  <span>
                    <Check size={16} />
                    {t('本地书库', 'Local library')}
                  </span>
                  <span>
                    <Feather size={16} />
                    {config.ready
                      ? config.providerLabel
                      : config.translationReady
                        ? t('翻译 · ', 'Translation · ') + config.translationLabel
                        : t('离线阅读', 'Offline reading')}
                  </span>
                  {links.label && (
                    <span>
                      <Check size={16} />
                      {links.label}
                    </span>
                  )}
                </div>
                <div className="row wrap">
                  <Btn className="primary" onClick={finish}>
                    {resume ? t('返回论文', 'Return to paper') : t('进入书桌', 'Open my desk')}
                    <ArrowRight size={16} />
                  </Btn>
                  {!resume && (
                    <>
                      <Btn icon={BookOpen} onClick={readGuide}>
                        {t('打开用户指南', 'Open user guide')}
                      </Btn>
                      <Btn
                        icon={FilePlus2}
                        onClick={async () => {
                          await finish('import')
                          choose()
                        }}
                      >
                        {t('导入论文', 'Import paper')}
                      </Btn>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </main>
      {step > 0 && (
        <footer>
          <Btn icon={ArrowLeft} disabled={!!busy} onClick={back}>
            {t('上一步', 'Back')}
          </Btn>
          <div
            className="step-count"
            role="progressbar"
            aria-label={t('设置进度', 'Setup progress')}
            aria-valuenow={step}
            aria-valuemin={1}
            aria-valuemax={4}
          >
            {[1, 2, 3, 4].map((n) => (
              <i key={n} className={n <= step ? 'done' : ''} />
            ))}
          </div>
          {step === 3 ? (
            <div className="ll-footer">
              <Btn
                disabled={!!busy}
                onClick={async () => {
                  if (links.review) await call('connect.zoteroSync', { action: 'discard' })
                  S(4)
                }}
              >
                {links.review
                  ? t('仅连接', 'Keep link only')
                  : links.ready
                    ? t('继续', 'Continue')
                    : t('暂时跳过', 'Skip for now')}
                <ChevronRight size={16} />
              </Btn>
              <div ref={Actions} />
            </div>
          ) : !final ? (
            <Btn className="primary" disabled={!!busy} onClick={() => S(step + 1)}>
              {step === 2 && !config.ready && !config.translationReady
                ? t('暂时跳过', 'Skip for now')
                : t('继续', 'Continue')}
              <ChevronRight size={16} />
            </Btn>
          ) : (
            <span />
          )}
        </footer>
      )}
    </section>
  )
}
