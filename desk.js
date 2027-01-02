'use strict'
;(() => {
  const root = document.documentElement
  const t = (zh, en) => (root.lang.startsWith('zh') ? zh : en)
  const select = (id) => document.getElementById(id)
  function installPrompt() {
    const install = select('copy-install')
    if (install) {
      const label = install.querySelector('span')
      const normal = label.textContent
      const fallback = select('install-command')
      let restore
      install.addEventListener('click', async () => {
        clearTimeout(restore)
        try {
          await navigator.clipboard.writeText(install.dataset.command)
          fallback.hidden = true
          label.textContent = t('已复制，发给 AI 即可', 'Copied. Send it to your AI.')
        } catch {
          fallback.value = install.dataset.command
          fallback.hidden = false
          fallback.focus()
          fallback.select()
          label.textContent = t('请复制安装指令', 'Copy the prompt below')
        }
        restore = setTimeout(() => {
          label.textContent = normal
        }, 3500)
      })
    }
  }
  const dark = window.matchMedia('(prefers-color-scheme: dark)')
  const query = new URLSearchParams(location.search)
  const local = location.protocol === 'file:'
  const themes = ['light', 'dark', 'system']
  let theme = query.get('theme')
  if (!themes.includes(theme)) {
    try {
      theme = localStorage.getItem('reader.theme')
    } catch {}
  }
  if (!themes.includes(theme)) theme = 'system'

  function applyTheme() {
    root.dataset.theme = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme
    const label = {
      system: t('跟随系统', 'System'),
      dark: t('数字暗房', 'Darkroom'),
      light: t('经典书房', 'Study'),
    }[theme]
    const button = select('theme')
    if (button) {
      button.title = t('切换主题 · ', 'Switch theme · ') + label
      button.setAttribute('aria-label', button.title)
    }
    document.querySelector('meta[name="theme-color"]').content =
      root.dataset.theme === 'dark' ? '#000000' : '#f5f0e6'
  }
  root.classList.add('interactive')
  applyTheme()
  dark.addEventListener('change', applyTheme)

  function smallDownload(link, bytes) {
    if (!local || !bytes) return
    link.download = link.getAttribute('href').split('/').pop()
    link.href = 'data:application/octet-stream;base64,' + bytes
  }

  function navigation() {
    applyTheme()
    for (const link of document.querySelectorAll('[data-file]')) smallDownload(link, link.dataset.file)
    if (local) {
      const pdf = select('guide-pdf')
      pdf.removeAttribute('download')
      pdf.textContent = t('打开使用手册 PDF', 'Open the PDF guide')
    }
    const menu = select('menu')
    const links = select('links')
    const compact = matchMedia('(max-width: 840px)')
    function show(visible) {
      menu.setAttribute('aria-expanded', String(visible))
      links.classList.toggle('shown', visible)
    }
    menu.onclick = () => {
      const visible = !links.classList.contains('shown')
      show(visible)
      if (visible) links.querySelector('a').focus()
    }
    links.onclick = () => show(false)
    const outside = (event) => {
      if (
        links.classList.contains('shown') &&
        !links.contains(event.target) &&
        !menu.contains(event.target)
      )
        show(false)
    }
    document.addEventListener('focusin', outside)
    document.addEventListener('pointerdown', outside)
    compact.addEventListener('change', () => show(false))
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && links.classList.contains('shown')) {
        show(false)
        menu.focus()
      }
    })
    select('theme').onclick = () => {
      const order = dark.matches ? ['system', 'light', 'dark'] : ['system', 'dark', 'light']
      theme = order[(order.indexOf(theme) + 1) % 3]
      try {
        localStorage.setItem('reader.theme', theme)
      } catch {}
      applyTheme()
    }
    // file: editions need not share localStorage. Only carry public page choices.
    for (const link of document.querySelectorAll('a[lang]')) {
      const page = link.getAttribute('href')
      link.addEventListener('click', () => {
        const params = new URLSearchParams()
        const tab = document.querySelector('[role=tab][aria-selected=true]')
        if (local) params.set('theme', theme)
        if (tab.id !== 'step-translate') params.set('step', tab.id.slice(5))
        const hash = ['#setup', '#guide', '#desk', '#help', '#download'].includes(location.hash)
          ? location.hash
          : ''
        link.setAttribute('href', page + (params.size ? '?' + params : '') + hash)
      })
    }
  }

  // Keep the timer and its progress bar on the same clock. Pausing an
  // offscreen tour cannot leave a queued slide change behind.
  function rotation(section) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const toggle = section.querySelector('.rotate')
    const picks = [...section.querySelectorAll('[data-pick]')]
    const frames = [...section.querySelectorAll('[data-frame]')]
    const viewer = select('viewer')
    const dwell = 3000
    let index = 0
    let auto = !reduce.matches
    let visible = false,
      hover = false,
      clock,
      touch
    function sync() {
      const label = auto ? t('暂停轮播', 'Pause slideshow') : t('播放轮播', 'Play slideshow')
      toggle.title = label
      toggle.setAttribute('aria-label', label)
      section.dataset.auto = String(auto)
      if (!auto) {
        clock?.cancel()
        clock = undefined
        return
      }
      const running = visible && !hover && !document.hidden && !viewer.open
      if (!running) {
        clock?.pause()
        return
      }
      if (!clock) {
        clock = picks[index]
          .querySelector('span')
          .animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
            duration: dwell,
            easing: 'linear',
            fill: 'both',
          })
        clock.onfinish = (event) => {
          if (event.target === clock) show((index + 1) % picks.length)
        }
      } else if (clock.playState !== 'running') clock.play()
    }
    function show(next, manual = false) {
      if (manual) auto = false
      clock?.cancel()
      clock = undefined
      index = next
      for (const item of frames) {
        const hide = Number(item.dataset.frame) !== index
        item.inert = hide
        item.setAttribute('aria-hidden', String(hide))
      }
      picks.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)))
      sync()
    }
    for (const [i, pick] of picks.entries()) {
      pick.onclick = () => show(i, true)
      pick.onkeydown = (event) => {
        const n = {
          ArrowLeft: (i + picks.length - 1) % picks.length,
          ArrowRight: (i + 1) % picks.length,
          Home: 0,
          End: picks.length - 1,
        }[event.key]
        if (!Number.isInteger(n)) return
        event.preventDefault()
        picks[n].focus({ preventScroll: true })
        show(n, true)
      }
    }
    // Pointer focus arrives before click. Preserve the action the reader
    // actually pressed even when focus itself suspends the tour.
    let pointerIntent
    toggle.onpointerdown = () => {
      pointerIntent = !auto
    }
    toggle.onpointercancel = () => {
      pointerIntent = undefined
    }
    toggle.onclick = (event) => {
      auto = event.detail && pointerIntent !== undefined ? pointerIntent : !auto
      pointerIntent = undefined
      hover = false
      sync()
    }
    section.addEventListener('focusin', () => {
      auto = false
      sync()
    })
    section.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') {
        hover = true
        sync()
      }
    })
    section.addEventListener('pointerleave', () => {
      hover = false
      sync()
    })
    const stage = section.querySelector('.scene')?.parentElement
    if (stage) {
      stage.addEventListener(
        'touchstart',
        (event) => {
          touch = event.touches.length === 1 ? event.touches[0] : null
        },
        { passive: true },
      )
      stage.addEventListener(
        'touchend',
        (event) => {
          if (!touch) return
          const dx = event.changedTouches[0].clientX - touch.clientX
          const dy = event.changedTouches[0].clientY - touch.clientY
          touch = null
          if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy))
            show((index + (dx < 0 ? 1 : -1) + picks.length) % picks.length, true)
        },
        { passive: true },
      )
      stage.addEventListener('touchcancel', () => {
        touch = null
      })
    }
    reduce.addEventListener('change', () => {
      if (reduce.matches) {
        auto = false
        sync()
      }
    })
    document.addEventListener('visibilitychange', sync)
    new MutationObserver(sync).observe(viewer, { attributes: true, attributeFilter: ['open'] })
    new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= 0.5
        sync()
      },
      { threshold: [0, 0.5] },
    ).observe(section)
    sync()
  }

  function guide() {
    const visual = document.querySelector('.guide-visual')
    const tabs = [...document.querySelectorAll('[role=tab]')]
    const panel = (tab) => select(tab.getAttribute('aria-controls'))
    function activate(tab) {
      for (const item of tabs) {
        item.tabIndex = item === tab ? 0 : -1
        item.setAttribute('aria-selected', String(item === tab))
        // Retain the tallest panel's dimensions so links below stay in place.
        panel(item).inert = item !== tab
        panel(item).setAttribute('aria-hidden', String(item !== tab))
      }
      const picture = panel(tab).querySelector('template').content
      const shot = picture.querySelector('[data-shot]')
      if (!shot) visual.replaceChildren()
      else if (shot.dataset.shot !== visual.firstElementChild?.dataset.shot)
        visual.replaceChildren(picture.cloneNode(true))
    }
    for (const [i, tab] of tabs.entries()) {
      tab.onclick = () => activate(tab)
      tab.onkeydown = (event) => {
        const index = {
          ArrowLeft: (i + tabs.length - 1) % tabs.length,
          ArrowRight: (i + 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        }[event.key]
        if (!Number.isInteger(index)) return
        event.preventDefault()
        activate(tabs[index])
        tabs[index].focus()
      }
    }
    activate(tabs.find((item) => item.id === 'step-' + query.get('step')) || tabs[0])
  }

  function viewer() {
    const dialog = select('viewer')
    if (!dialog.showModal) return
    const frame = dialog.querySelector('.frame')
    const zoom = select('zoom')
    const title = select('viewer-title')
    const close = dialog.querySelector('[autofocus]')
    let previous

    function clear() {
      frame.replaceChildren()
      zoom.setAttribute('aria-pressed', 'false')
      zoom.onclick = null
    }
    dialog.addEventListener('close', () => {
      if (dialog.open) return
      clear()
      root.classList.remove('viewing')
      // Native dialogs usually restore the trigger. A queued close event can
      // arrive after the reader has already moved to another control.
      if (previous?.isConnected && document.activeElement === document.body)
        previous.focus({ preventScroll: true })
    })
    dialog.onclick = (event) => {
      if (event.target === dialog) dialog.close()
    }
    function open(link, label, content) {
      clear()
      previous = link
      title.textContent = label
      frame.append(content)
      root.classList.add('viewing')
      dialog.showModal()
      close.focus({ preventScroll: true })
      frame.scrollTo(0, 0)
    }

    function picture(link) {
      const image = link.querySelector('img').cloneNode()
      image.loading = 'eager'
      const pane = document.createElement('div')
      pane.className = 'pan'
      pane.tabIndex = 0
      pane.setAttribute('role', 'region')
      pane.setAttribute(
        'aria-label',
        t('截图，放大后可用方向键平移', 'Screenshot. Use arrow keys to pan when enlarged.'),
      )
      pane.append(image)
      open(link, image.alt, pane)
      const toggle = (event) => {
        const rect = image.getBoundingClientRect()
        const pointer = event.target === image
        const x = pointer ? (event.clientX - rect.left) / rect.width : 0.5
        const y = pointer ? (event.clientY - rect.top) / rect.height : 0.5
        const big = image.classList.toggle('enlarge')
        zoom.setAttribute('aria-pressed', String(big))
        if (big) {
          pane.scrollLeft = x * image.width - pane.clientWidth / 2
          pane.scrollTop = y * image.height - pane.clientHeight / 2
          pane.focus({ preventScroll: true })
        } else {
          zoom.focus({ preventScroll: true })
        }
      }
      zoom.onclick = image.onclick = toggle
      pane.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          toggle(event)
        }
      }
    }

    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[data-shot]')
      if (
        !link ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      )
        return
      event.preventDefault()
      picture(link)
    })
  }

  document.addEventListener('DOMContentLoaded', () => {
    navigation()
    installPrompt()
    guide()
    viewer()
    document.querySelectorAll('[data-rotation]').forEach(rotation)
    root.classList.add('ready')
  })
})()
