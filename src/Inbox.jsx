import React, { useEffect, useRef, useState } from 'react'
import { Mail, ArrowUpRight, Trash2 } from 'lucide-react'
import { Btn, Modal, useApp, call } from './ui'
import { needsAttention } from './sync-state'
import versionLabel from '../desktop/version-label.cjs'
import guides from '../desktop/whats-new.cjs'
import { localCopy, releaseCopy } from '../desktop/inbox-copy.cjs'
import './inbox.css'

function Highlights({ title, lines }) {
  return (
    <>
      <strong>{title}</strong>
      {lines && (
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </>
  )
}

export function useInbox(sync, toast) {
  const [info, show] = useState()
  useEffect(() => {
    let live = true
    const stop = window.pv.watch((event) => {
      if (event.type === 'inbox') show(event.value)
    })
    call('inbox', { action: 'status' })
      .then((value) => {
        if (live) show((prior) => prior || value)
      })
      .catch(toast)
    return () => {
      live = false
      stop()
    }
  }, [])
  const run = (action, data = {}) => call('inbox', { action, ...data }).catch(toast)
  useEffect(() => {
    for (const key of ['vault', 'zotero']) {
      if (sync[key] === 'synced') run('resolved', { id: key })
    }
  }, [sync.vault, sync.zotero])
  const local = ['vault', 'zotero']
    .filter((k) => needsAttention(sync[k]))
    .map((key) => ({
      key,
      code: sync[key],
      id: 'local:' + key + ':' + sync[key],
    }))
    .filter(({ id }) => !info?.removed.includes(id))
  const update = info?.update
  const unread = (id) => !!info && !info.read.includes(id)
  const intro = info && !info.removed.includes('intro:' + info.current) ? 'intro:' + info.current : null
  const count = info
    ? [
        ...(intro ? [intro] : []),
        ...info.items.map((i) => 'notice:' + i.id),
        ...(update && !update.ignored && !update.later ? [update.id] : []),
      ].filter(unread).length
    : 0
  const tasks = local.filter((i) => unread(i.id)).length
  return { info, run, local, unread, count, tasks, intro }
}

export function Envelope() {
  const { t, inbox, settings } = useApp()
  const total = inbox.tasks + inbox.count
  return (
    <Btn
      icon={Mail}
      className={'pv-mail' + (total ? ' unread' : '')}
      label={t('消息中心', 'Inbox') + (total ? t('，' + total + ' 条未读', ', ' + total + ' unread') : '')}
      onClick={() => settings('inbox')}
    />
  )
}

// Only mark entries that have actually scrolled into view.
function Entry({ id, children, remove }) {
  const {
    t,
    inbox: { unread, run },
  } = useApp()
  const ref = useRef()
  const fresh = unread(id)
  useEffect(() => {
    if (!fresh) return
    let timer,
      visible = false
    function track() {
      clearTimeout(timer)
      if (!visible || document.hidden) return
      timer = setTimeout(() => {
        observer.disconnect()
        document.removeEventListener('visibilitychange', track)
        run('read', { id })
      }, 650)
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.5
        track()
      },
      { threshold: 0.5 },
    )
    observer.observe(ref.current)
    document.addEventListener('visibilitychange', track)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('visibilitychange', track)
    }
  }, [id, fresh])
  return (
    <article ref={ref} className={fresh ? 'new' : ''}>
      {children}
      {!fresh && (
        <Btn
          icon={Trash2}
          className="pv-delete-notice"
          label={t('删除通知', 'Delete notification')}
          onClick={() => remove(id)}
        />
      )}
    </article>
  )
}

function LocalEntry({ task, remove }) {
  const { t, lang, settings, sync, config } = useApp()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { title, body, action, resume } = localCopy(task.key, task.code, lang, {
    web: !config.collection?.server,
    error: sync.zoteroError,
  })
  async function handle() {
    if (!resume || failed) return settings(task.key)
    setBusy(true)
    try {
      // Only a local, paused connection can reuse its existing grant here.
      await call('connect.zoteroSync', { action: 'resume', localOnly: true })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Entry id={task.id} remove={remove}>
      <small>{t('本机事项', 'On this device')}</small>
      <strong>{title}</strong>
      <p>{failed ? t('请在设置中检查连接。', 'Check the connection in Settings.') : body}</p>
      <Btn disabled={busy} onClick={handle}>
        {failed ? t('查看设置', 'Review settings') : action}
      </Btn>
    </Entry>
  )
}

export function FirstWelcome({ close }) {
  const { t, set, openGuide, inbox, toast } = useApp()
  useEffect(() => {
    set({ welcomePending: undefined }).catch(toast)
  }, [])
  return (
    <Modal title={t('欢迎使用 PaperViz！', 'Welcome to PaperViz!')} close={close}>
      <div className="pv-inbox pv-first-letter">
        <p>
          {t(
            '现在就可以导入论文，体验双语阅读、图表引用、文献问答和跨篇便笺。书桌上的《用户指南》可以帮助您快速上手。',
            'Import a paper to read in two languages, cite figures, ask questions and take notes across papers. The User Guide on your desk will help you get started.',
          )}
        </p>
        <p>
          {t(
            '后续更新与使用技巧，欢迎关注书桌右上角的消息中心。',
            'Open the envelope at the top right of your desk for updates and tips.',
          )}
        </p>
        <p>
          {t(
            '开发不易，如果 PaperViz 对您有所帮助，欢迎为我们点个 ',
            'If PaperViz helps you, please give us a ',
          )}
          <button
            className="pv-star"
            type="button"
            onClick={() => inbox.run('project')}
            aria-label={t('在 GitHub 打开 PaperViz 项目', 'Open PaperViz on GitHub')}
          >
            Star 🌟
          </button>
          {t('，我们会继续努力，持续更新！', ' on GitHub. We’ll keep improving it!')}
        </p>
        <p>{t('祝您阅读愉快，科研有成！', 'Happy reading and good luck with your research!')}</p>
        <div className="row wrap">
          <Btn data-initial-focus onClick={close}>
            {t('开始阅读', 'Start reading')}
          </Btn>
          <Btn
            onClick={() => {
              close()
              openGuide().catch(toast)
            }}
          >
            {t('打开用户指南', 'Open user guide')}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

export function Inbox({ close, startup }) {
  const {
    inbox: { info, run, local, intro },
    t,
    lang,
    settings,
    openGuide,
  } = useApp()
  const [manual, checked] = useState(false)
  const [deleted, markDeleted] = useState('')
  const undo = useRef()
  async function remove(id) {
    if ((await run('delete', { id }))?.removed.includes(id)) {
      markDeleted(id)
      requestAnimationFrame(() => undo.current?.focus({ preventScroll: true }))
    }
  }
  const ready = !!info
  useEffect(() => {
    // Presentation and read receipts are separate. Closing quickly leaves
    // unseen entries unread without reopening this window on every launch.
    if (ready && startup) run('presented', { ids: startup })
  }, [ready, startup])
  if (!info) return null
  const tasks = local.map((task) => <LocalEntry key={task.id} task={task} remove={remove} />)
  const rank = (item) => Number(!startup.includes('notice:' + item.id))
  const notices = startup ? [...info.items].sort((a, b) => rank(a) - rank(b)) : info.items
  const u = info.update
  const update = u && releaseCopy('update', u.version, u.highlights, lang)
  const welcome = releaseCopy('intro', info.current, guides[info.current]?.intro, lang)
  const visit = {
    guide: [t('打开指南', 'Open guide'), openGuide],
    help: [t('帮助与反馈', 'Help & feedback'), () => settings('help')],
    connections: [t('连接设置', 'Connections'), () => settings('vault')],
  }
  const hint = info.checking
    ? t('检查中…', 'Checking…')
    : info.error || info.stale
      ? t('检查失败，请重试', 'Check failed. Retry')
      : manual && !u
        ? info.hasUpdate
          ? t('检查完成', 'Check complete')
          : t('已是最新版本', 'Up to date')
        : t('检查更新', 'Check for updates')
  const lead = !startup || startup.includes(u?.id)
  const release =
    u &&
    (u.ignored || u.later ? (
      <div className="row wrap">
        <small>
          {versionLabel(u.version)} · {u.ignored ? t('已忽略', 'Ignored') : t('明天提醒', 'Snoozed')}
        </small>
        <Btn onClick={() => run('restore', { version: u.version })}>{t('恢复提醒', 'Restore alerts')}</Btn>
      </div>
    ) : (
      <Entry id={u.id} key={u.id} remove={remove}>
        <Highlights {...update} />
        <div className="row wrap">
          <Btn icon={ArrowUpRight} onClick={() => run('open', { version: u.version })}>
            {update.action}
          </Btn>
          <Btn onClick={() => run('later', { version: u.version })}>{update.later}</Btn>
        </div>
        <details>
          <summary>{t('更多选项', 'More options')}</summary>
          <Btn onClick={() => run('ignore', { version: u.version })}>{t('忽略此版', 'Ignore version')}</Btn>
          <p>{t('校验安装包', 'Verify installers')} · SHA-256</p>
          {u.downloads.map((d) => (
            <p key={d.name}>
              {d.name}
              <br />
              <code>{d.hash}</code>
            </p>
          ))}
        </details>
      </Entry>
    ))
  return (
    <Modal title={t('消息中心', 'Inbox')} close={close}>
      <div className="pv-inbox">
        {!startup && tasks}
        {lead && release}
        {notices.map((item) => {
          const id = 'notice:' + item.id,
            link = visit[item.action]
          return (
            <Entry key={id} id={id} remove={remove}>
              <small>
                {item.kind === 'tip' ? t('使用技巧', 'Tip') : t('公告', 'News')} · {item.from.slice(0, 10)}
              </small>
              <strong>{t(item.zh.title, item.en.title)}</strong>
              <p>{t(item.zh.body, item.en.body)}</p>
              {link && <Btn onClick={link[1]}>{link[0]}</Btn>}
            </Entry>
          )
        })}
        {!lead && release}
        {startup && tasks}
        {intro && (
          <Entry id={intro} remove={remove}>
            <Highlights {...welcome} />
            <Btn onClick={openGuide}>{welcome.action}</Btn>
          </Entry>
        )}
        {!u && !intro && !tasks.length && !notices.length && (
          <p className="pv-empty" role="status">
            {t('暂无消息', 'No messages')}
          </p>
        )}
        <footer className="row wrap">
          {deleted && info.removed.includes(deleted) && (
            <button ref={undo} onClick={() => run('undoDelete', { id: deleted })}>
              {t('撤销删除', 'Undo delete')}
            </button>
          )}
          <Btn onClick={() => run('history')}>{t('历史更新', 'Release history')}</Btn>
          <span className="grow" />
          <Btn
            aria-live="polite"
            disabled={info.checking}
            onClick={() => {
              checked(true)
              run('check')
            }}
          >
            {hint}
          </Btn>
        </footer>
      </div>
    </Modal>
  )
}
