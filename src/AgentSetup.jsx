import React, { useState, useRef, useEffect } from 'react'
import {
  Plus,
  X,
  Terminal,
  Orbit,
  Waves,
  SquareTerminal,
  Cpu,
  Plug,
  Check,
  KeyRound,
  ShieldCheck,
  RefreshCw,
  ArrowUpRight,
  Brain,
  Eye,
  CircleAlert,
  Gauge,
  ChevronsUpDown,
  LoaderCircle,
} from 'lucide-react'
import { call, useApp, Picker, Field, Btn, Modal } from './ui'
import { routeFor } from './entries'
export { LibraryLinks as LibraryLinksStep } from './LibraryLinks'
import {
  modelDraft,
  changeConnection,
  changedConnection,
  endpointFields,
  modelPurpose,
  modelUpdate,
  nextPreset,
  sameChoice,
  chatShortcuts,
} from './model-preferences'
import './agents.css'
const native = ['codex', 'claude', 'dsh', 'opencode']
const icons = {
  codex: Orbit,
  claude: Terminal,
  dsh: Waves,
  opencode: SquareTerminal,
  local: Cpu,
  api: Plug,
}
const acp = ['dsh', 'opencode']
export function providerName(name, t) {
  return (
    {
      codex: 'Codex',
      claude: 'Claude Code',
      dsh: 'DSH',
      opencode: 'OpenCode',
      local: t('本机模型', 'Local model'),
      api: t('自备 API', 'API key'),
    }[name] || name
  )
}
export function reason(error, t) {
  const message = String(error?.message || error).replace(/^.*Error: /, '')
  const parts = message.split(' · ')
  if (parts.length >= 2 && /[\u4e00-\u9fff]/.test(parts.at(-2)))
    return [...parts.slice(0, -2), t(parts.at(-2), parts.at(-1))].join(' · ')
  return message
}
function options(t, levels) {
  const localized = {
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '很高',
    max: '最大',
    ultra: '极高',
    minimal: '最少',
    off: '关闭',
    none: '无',
    persistent: '持续',
  }
  return Object.fromEntries([
    ['', t('服务默认', 'Provider default')],
    ...levels.map((v) => [v, t(localized[v] || v, v)]),
  ])
}
function modelOptions(items) {
  return Object.fromEntries(items.map((v) => [v.id, v.name || v.id]))
}
function selectedId(info, requested) {
  return (
    info?.items?.find((m) => m.id === requested)?.id ||
    info?.items?.find((m) => m.default)?.id ||
    info?.items?.[0]?.id ||
    ''
  )
}
function allowed(c, kind) {
  if (kind === 'codex') return !!c?.linked
  if (native.includes(kind)) return !!c?.choices?.[kind]?.enabled
  return !!(c?.[kind]?.model || c?.translationChoices?.[kind]?.model)
}
function Capability({ model, info }) {
  const { t } = useApp()
  if (!model && !info) return null
  const vision = model?.vision ?? info?.vision
  return (
    <div className="pa-facts">
      {typeof vision === 'boolean' && (
        <span>
          <Eye size={14} />
          {vision ? t('图文提问', 'Text & images') : t('仅文字', 'Text only')}
        </span>
      )}
      {info?.acceptsImages && vision == null && (
        <span>
          <Eye size={14} />
          {t('代理可接收图片，模型能力未知', 'Agent accepts images. Model support unknown.')}
        </span>
      )}
      {!!model?.effort?.length && (
        <span>
          <Brain size={14} />
          {model.effort.length} {t('档推理', 'levels')}
        </span>
      )}
      {info?.limits?.map((r, i) => (
        <span key={i} title={r.reset ? new Date(r.reset * 1000).toLocaleString() : undefined}>
          <Gauge size={14} />
          {r.minutes ? (r.minutes >= 60 ? r.minutes / 60 + 'h' : r.minutes + 'm') + ' · ' : ''}
          {r.usedPercent}% {t('已用', 'used')}
        </span>
      ))}
    </div>
  )
}
function PickModel({
  info,
  model,
  effort,
  choose,
  adjust,
  title,
  reasonTitle,
  manual,
  follow,
  compact,
  disabled,
}) {
  const { t } = useApp()
  const active = info?.items?.find((v) => v.id === model)
  const name = title || (manual ? t('模型名称', 'Model ID') : t('模型', 'Model'))
  const reasoning = reasonTitle || t('推理强度', 'Reasoning')
  const same = t('与问答相同', 'Same as chat')
  const choices = modelOptions(info?.items || [])
  if (model && !active) choices[model] = model
  if (!model || follow) choices[''] = follow ? same : t('请选择模型', 'Choose a model')
  const levels = active?.effort || []
  return (
    <>
      <div className="pa-selectors">
        {manual ? (
          <Field
            title={name}
            value={model}
            onChange={choose}
            placeholder={follow ? same : ''}
            autoComplete="off"
            disabled={disabled}
            spellCheck={false}
            maxLength={200}
          />
        ) : (
          <label>
            {name}
            <Picker label={name} value={model} options={choices} onChange={choose} disabled={disabled} />
          </label>
        )}
        {(levels.length > 0 || effort) && (
          <label>
            {reasoning}
            <Picker
              label={reasoning}
              disabled={disabled}
              value={effort || ''}
              options={options(t, effort && !levels.includes(effort) ? [...levels, effort] : levels)}
              onChange={adjust}
            />
          </label>
        )}
      </div>
      {!compact && <Capability model={active} info={info} />}
    </>
  )
}

function ModelPlan({ draft, info, manual, apply, update, inspect }) {
  const { t } = useApp()
  const { presets, translation } = draft
  const translate = translation || (apply === 'translate' ? draft : { model: '', effort: '' })
  function fields(choice, change) {
    return {
      info,
      manual,
      model: choice.model,
      effort: choice.effort,
      choose: (model) => {
        change({ model, effort: '' })
        if (!manual && model) inspect(model)
      },
      adjust: (effort) => change({ model: choice.model, effort }),
    }
  }
  const next = manual ? { model: '', effort: '' } : nextPreset(info?.items, [draft, ...presets])
  function add() {
    update({ presets: [...presets, next] })
    if (next.model) inspect(next.model)
  }
  return (
    <div className="pa-plan">
      {apply !== 'translate' && (
        <>
          <PickModel {...fields(draft, update)} />
          {presets.map((item, i) => (
            <div className="pa-extra" key={i}>
              <PickModel
                {...fields(item, (value) =>
                  update({ presets: presets.map((p, j) => (i === j ? value : p)) }),
                )}
                title={t('常用问答模型 ', 'Chat shortcut ') + (i + 1)}
                reasonTitle={t('常用推理强度 ', 'Shortcut reasoning ') + (i + 1)}
                compact
              />
              <Btn
                icon={X}
                label={t('移除常用模型 ', 'Remove shortcut ') + (i + 1)}
                onClick={() => update({ presets: presets.filter((_, j) => i !== j) })}
              />
            </div>
          ))}
          {next && presets.length < 64 && (
            <Btn
              className="pa-add-model"
              icon={Plus}
              onClick={add}
              disabled={presets.some((p) => !p.model.trim())}
            >
              {t('添加常用问答模型', 'Add chat shortcut')}
            </Btn>
          )}
        </>
      )}
      {apply !== 'ask' && (
        <PickModel
          {...fields(translate, (value) =>
            update({ translation: value.model || apply === 'translate' ? value : null }),
          )}
          title={t('翻译模型', 'Translation model')}
          reasonTitle={t('翻译推理强度', 'Translation reasoning')}
          follow={apply === 'both'}
          compact
        />
      )}
    </div>
  )
}
function useChange(onChange, ready, busy, provider, label) {
  const current = useRef()
  current.current = onChange
  useEffect(() => {
    current.current?.({ ready, busy, provider, label })
  }, [ready, busy, provider, label])
}
export function AgentStep({ onChange }) {
  const { t, config: c, C } = useApp()
  const [kind, setKind] = useState(() =>
    c.ready
      ? c.provider
      : c.translationReady
        ? c.translation
        : native.find((v) => c.installed?.[v]) || (c.installed?.ollama ? 'local' : c.provider || 'local'),
  )
  const [busy, B] = useState(false),
    [status, M] = useState(''),
    [error, E] = useState(''),
    [cache, setCache] = useState({}),
    [manual, setManual] = useState(false),
    [drafts, setDrafts] = useState({})
  const draft = drafts[kind] || modelDraft(c, kind)
  const { model, effort, translation, presets } = draft
  const feedback = useRef()
  useEffect(() => {
    if (!busy && (error || status))
      feedback.current?.scrollIntoView({
        block: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }, [busy, error, status])
  const [apply, A] = useState(() => modelPurpose(c, kind))
  const isNative = native.includes(kind),
    active = allowed(c, kind),
    found = !isNative || !!c.installed?.[kind]
  const name = providerName(kind, t),
    info = Object.hasOwn(cache, kind) ? cache[kind] : c.routes?.[kind]?.catalog
  const typed = !isNative && (manual || !info?.items?.length)
  const showPlan =
    !isNative || !!info?.items?.length || (active && !!(model || translation || presets.length))
  const duplicate =
    apply !== 'translate' &&
    presets.some((item, i) => [draft, ...presets.slice(0, i)].some((p) => sameChoice(p, item) && !!p.model))
  const missing = apply !== 'translate' && presets.some((item) => !item.model.trim())
  const selected = apply === 'translate' ? (translation?.model ?? model) : model
  const task = useRef(0)
  useEffect(
    () => () => {
      task.current++
    },
    [],
  )
  const configured = c.ready || c.translationReady
  const provider = c.ready ? c.provider : c.translation
  useChange(onChange, !!configured, busy, provider, configured ? providerName(provider, t) : '')
  function chooseKind(k) {
    if (busy || k === kind) return
    setKind(k)
    A(modelPurpose(c, k))
    setManual(false)
    E('')
    M('')
  }
  function update(patch) {
    setDrafts((prev) => ({ ...prev, [kind]: { ...draft, ...patch } }))
    E('')
    M('')
  }
  function changeField(key, value) {
    update(changeConnection(draft, key, value))
    setCache((prev) => ({ ...prev, [kind]: null }))
  }
  async function withTask(action) {
    const id = ++task.current
    E('')
    M('')
    B(true)
    try {
      await action()
    } catch (e) {
      if (id === task.current) E(reason(e, t))
    } finally {
      if (id === task.current) B(false)
    }
  }
  async function save(value = draft) {
    const result = await call('connect.save', modelUpdate(c, kind, apply, value))
    C(result)
    setDrafts((prev) => ({ ...prev, [kind]: modelDraft(result, kind) }))
    M(t('设置已保存', 'Preferences saved'))
  }
  async function probe(id = selected, commit = false, inspectOnly = false) {
    const turn = task.current
    const result = await call('connect.models', {
      provider: kind,
      model: id,
      ...(!isNative ? { [kind]: { ...endpointFields(draft), model: id } } : {}),
    })
    if (task.current !== turn) return
    if (kind === 'claude' && !result.verified)
      throw Error(
        t(
          '请在终端运行 claude auth login 登录后再连接。',
          'Run claude auth login in Terminal, then connect again.',
        ),
      )
    setCache((prev) => ({ ...prev, [kind]: result }))
    if (inspectOnly) return
    if (result.items.length) setManual(false)
    const value = selectedId(result, id)
    const row = result.items.find((m) => m.id === value)
    const prior = apply === 'translate' ? (translation?.effort ?? effort) : effort
    const choice = { model: value, effort: row?.effort?.includes(prior) ? prior : '' }
    const patch = apply === 'translate' ? { translation: value ? choice : null } : choice
    if (value) update(patch)
    if (commit && (value || acp.includes(kind))) await save({ ...draft, ...patch })
    M(
      acp.includes(kind)
        ? t(
            '已建立本机连接。实际问答仍需服务商授权。',
            'Local connection established. Provider access is required to answer.',
          )
        : result.items.length
          ? t('已读取模型列表', 'Model list received')
          : t('未返回模型，请检查服务。', 'No models returned. Check the service.'),
    )
  }
  const disconnect = () =>
    withTask(async () => {
      const conf = await call('connect.disconnect', { provider: kind })
      C(conf)
      setDrafts((prev) => ({ ...prev, [kind]: modelDraft(conf, kind) }))
      setCache((prev) => ({ ...prev, [kind]: null }))
      M(t('已断开，本机工具的登录状态不变。', 'Disconnected. Your local sign-in is unchanged.'))
    })
  function inspect(id) {
    if (acp.includes(kind) || (kind === 'local' && draft.protocol !== 'anthropic'))
      withTask(() => probe(id, false, true))
  }
  const install = () => withTask(() => call('connect.install', { provider: kind }))
  const Icon = icons[kind]
  return (
    <section className="pa-stage" aria-label={t('连接研读助手', 'Connect a reading assistant')}>
      <div className="pa-grid" role="group" aria-label={t('可选服务', 'Available providers')}>
        {Object.keys(icons).map((k) => {
          const Symbol = icons[k]
          const detected = k === 'api' ? null : k === 'local' ? c.installed?.ollama : c.installed?.[k]
          const chat = c.ready && c.provider === k
          const translate = c.translationReady && c.translation === k
          const hint =
            chat && translate
              ? t('问答和翻译', 'Chat & translation')
              : chat
                ? t('问答', 'Chat')
                : translate
                  ? t('翻译', 'Translation')
                  : allowed(c, k)
                    ? t('已配置', 'Configured')
                    : detected
                      ? t('已检测', 'Detected')
                      : native.includes(k)
                        ? t('安装指引', 'Install guide')
                        : k === 'api'
                          ? 'HTTPS'
                          : 'localhost'
          return (
            <Btn
              key={k}
              className="pa-provider"
              active={kind === k}
              disabled={busy}
              label={providerName(k, t)}
              onClick={() => chooseKind(k)}
            >
              <Symbol size={20} strokeWidth={1.65} />
              <span>
                {providerName(k, t)}
                <small>{hint}</small>
              </span>
            </Btn>
          )
        })}
      </div>
      <fieldset className="pa-card" key={kind} aria-label={name} disabled={busy}>
        <div className="pa-row">
          <Icon size={19} />
          <strong>
            {kind === 'dsh' ? 'DeepSeek Harness' : name}
            {active ? ' · ' + (isNative ? t('已授权', 'Allowed') : t('已配置', 'Configured')) : ''}
          </strong>
          <span className="grow" />
          {active && (
            <Btn disabled={busy} onClick={disconnect}>
              {t('断开', 'Disconnect')}
            </Btn>
          )}
        </div>
        {isNative ? (
          <>
            <div className="pa-caption">
              {!found
                ? t(
                    '未找到命令行程序。安装后重新检测，仍可离线阅读。',
                    'No command-line tool detected. Install and check again, or keep reading offline.',
                  )
                : acp.includes(kind)
                  ? t(
                      '通过 ACP 新建独立会话。应用拒绝工具授权请求，但该代理可能自行执行已许可的操作并保留记录。仅连接可信配置。',
                      'ACP creates a fresh session. PaperViz refuses tool requests. Your agent may still run pre-authorized actions or retain transcripts. Connect only trusted profiles.',
                    )
                  : t(
                      '使用本机工具的登录状态。只读研读，不开放命令或文件操作。',
                      'Uses your local sign-in. Reading sessions do not grant command or file access.',
                    )}
            </div>
            <div className="pa-row">
              {!found ? (
                <>
                  <Btn className="secondary" icon={ArrowUpRight} onClick={install}>
                    {t('查看安装指南', 'Installation guide')}
                  </Btn>
                  <Btn
                    icon={RefreshCw}
                    onClick={() => withTask(async () => C(await call('connect.status')))}
                  >
                    {t('重新检测', 'Check again')}
                  </Btn>
                </>
              ) : (
                <>
                  <Btn
                    className={active ? 'secondary' : 'primary'}
                    disabled={busy}
                    onClick={() => withTask(() => probe(selected, !active))}
                  >
                    {active ? t('同步模型', 'Refresh models') : t('允许本机直连', 'Allow connection')}
                  </Btn>
                  {kind === 'codex' && (
                    <Btn
                      icon={KeyRound}
                      disabled={busy}
                      onClick={() =>
                        withTask(async () => {
                          const r = await call('connect.login')
                          M(
                            r.pending
                              ? t(
                                  '在浏览器中完成登录，再连接。',
                                  'Finish sign-in in your browser, then connect.',
                                )
                              : t('已登录，可连接。', 'Signed in. Ready to connect.'),
                          )
                        })
                      }
                    >
                      {t('登录', 'Sign in')}
                    </Btn>
                  )}
                  {kind !== 'codex' && (
                    <Btn icon={ArrowUpRight} disabled={busy} onClick={install}>
                      {t('官方说明', 'Official guide')}
                    </Btn>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="pa-caption">
              {kind === 'api'
                ? t(
                    '填写 HTTPS 基础地址，密钥由系统加密。更换地址或协议后请重新填写密钥。',
                    'Use an HTTPS base URL. The system protects your key. Re-enter it after changing the URL or protocol.',
                  )
                : t(
                    '请先启动本机服务。仅连接本机端口。',
                    'Start your local server first. Only loopback addresses are accepted.',
                  )}
            </div>
            <div className="pa-selectors pa-endpoint">
              <label>
                {t('接口格式', 'Protocol')}
                <Picker
                  label={t('接口格式', 'Protocol')}
                  value={draft.protocol || 'openai'}
                  options={{ openai: 'OpenAI Chat Completions', anthropic: 'Anthropic Messages' }}
                  onChange={(v) => changeField('protocol', v)}
                />
              </label>
              <Field
                title={t('地址', 'Base URL')}
                placeholder={
                  kind === 'local'
                    ? 'http://127.0.0.1:11434/v1'
                    : draft.protocol === 'anthropic'
                      ? 'https://api.anthropic.com/v1'
                      : 'https://api.openai.com/v1'
                }
                value={draft.base}
                onChange={(v) => changeField('base', v)}
              />
            </div>
            {kind === 'api' && (
              <Field
                title="API key"
                type="password"
                autoComplete="off"
                value={draft.key}
                placeholder={draft.hasKey ? '••••••••' : ''}
                onChange={(v) => changeField('key', v)}
              />
            )}
            <div className="pa-row">
              <Btn
                className="secondary"
                icon={RefreshCw}
                disabled={busy}
                onClick={() => withTask(() => probe())}
              >
                {t('读取模型列表', 'Find models')}
              </Btn>
              <Btn active={manual} onClick={() => setManual(!manual)}>
                {t('手动输入', 'Enter manually')}
              </Btn>
              {kind === 'local' && !c.installed?.ollama && (
                <Btn icon={ArrowUpRight} onClick={install}>
                  Ollama
                </Btn>
              )}
            </div>
          </>
        )}
        <div className="pa-use">
          <label>
            {t('用途', 'Use for')}
            <Picker
              label={t('用途', 'Use for')}
              options={{
                both: t('问答和翻译', 'Ask & translate'),
                ask: t('仅问答', 'Ask only'),
                translate: t('仅翻译', 'Translate only'),
              }}
              value={apply}
              onChange={(v) => {
                A(v)
                M('')
                E('')
              }}
            />
          </label>
        </div>
        {showPlan && (
          <ModelPlan
            draft={draft}
            info={info}
            manual={typed}
            apply={apply}
            update={update}
            inspect={inspect}
          />
        )}
        {duplicate && (
          <div className="pa-result pa-warning" role="alert">
            {t(
              '常用模型已重复。请选择其他模型或推理强度。',
              'This shortcut is already listed. Choose another model or reasoning level.',
            )}
          </div>
        )}
        {changedConnection(c, kind, draft) && active && (
          <div className="pa-caption">
            {apply === 'ask' && c.translation === kind && c.translationReady
              ? t(
                  '更换连接后，翻译将暂停。要一起启用，请选择「问答和翻译」。',
                  'Changing this connection pauses translation. Select Ask & translate to enable both.',
                )
              : apply === 'translate' && c.routes?.[kind]?.ready
                ? t(
                    '更换连接后，此服务的问答将暂停。要一起启用，请选择「问答和翻译」。',
                    'Changing this connection pauses chat on this provider. Select Ask & translate to enable both.',
                  )
                : t(
                    '更换连接后，旧会话需重新选择模型。',
                    'After changing the connection, choose a model again in earlier chats.',
                  )}
          </div>
        )}
        {(isNative ? active : !!selected.trim()) && (
          <div className="pa-end">
            {apply !== 'translate' && presets.length > 0 && (
              <small>{t('可在研读助手中直接切换', 'Switch directly in the reading assistant')}</small>
            )}
            <span className="grow" />
            <Btn
              className="primary"
              disabled={busy || duplicate || missing}
              onClick={() => withTask(() => save())}
            >
              {t('应用选择', 'Apply')}
            </Btn>
          </div>
        )}
        {(busy || status || error) && (
          <div
            ref={feedback}
            className={'pa-result' + (error ? ' pa-warning' : '')}
            role={error ? 'alert' : 'status'}
          >
            {busy ? (
              <LoaderCircle className="pa-spin" size={15} />
            ) : error ? (
              <CircleAlert size={15} />
            ) : (
              <Check size={15} />
            )}
            {busy ? t('正在连接…', 'Connecting…') : error || status}
          </div>
        )}
      </fieldset>
      <div className="pa-disclosure">
        <ShieldCheck size={15} />
        <span>
          {t(
            '授权会读取登录与模型信息。仅在提问或翻译时发送所选材料，远端服务可能计费。',
            'Connecting reads sign-in status and model information. Only asking or translating sends selected material. Remote providers may charge.',
          )}
        </span>
      </div>
    </section>
  )
}
export function ModelButton({ disabled, route, select }) {
  const { config, C, t, settings, toast } = useApp()
  const [provider, setProvider] = useState('')
  const [open, O] = useState(false)
  const c = open ? config.routes?.[provider] || config : route || config
  const choices = Object.values(config.routes || {}).filter((r) => r.ready)
  const shortcuts = open ? chatShortcuts(config.routes) : []
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  function close() {
    request.current++
    O(false)
    B(false)
  }

  const [model, V] = useState(''),
    [effort, R] = useState(''),
    [busy, B] = useState(false),
    [error, E] = useState(''),
    [info, I] = useState()
  const [quotaStatus, Quota] = useState('')
  async function quota() {
    const turn = ++request.current
    B(true)
    Quota(t('正在读取额度…', 'Checking usage…'))
    try {
      const limits = await call('connect.usage')
      if (turn !== request.current) return
      I((prev) => ({ ...prev, limits }))
      Quota(
        limits.length
          ? t('用量已更新', 'Usage updated')
          : t('未提供额度信息', 'No usage information available'),
      )
      const status = await call('connect.status')
      if (turn === request.current) C(status)
    } catch {
      if (turn === request.current)
        Quota(t('暂时无法读取用量，可以稍后重试', 'Usage is unavailable. Try again later.'))
    } finally {
      if (turn === request.current) B(false)
    }
  }
  const kind = c.provider || 'codex'
  const label = providerName(kind, t)
  const Icon = icons[kind] || Plug
  async function refresh(id, kind = c.provider, prior = c.effort) {
    const turn = ++request.current
    B(true)
    E('')
    try {
      const result = await call('connect.models', {
        provider: kind,
        model: id,
        ...(kind === 'local' ? { local: { model: id } } : {}),
      })
      if (turn !== request.current) return
      I(result)
      if (kind === 'claude' && !result.verified)
        throw Error(t('请先登录 Claude Code。', 'Sign in to Claude Code first.'))
      const value = selectedId(result, id)
      V(value)
      const row = result.items.find((x) => x.id === value)
      R(row?.effort?.includes(prior) ? prior : '')
      const status = await call('connect.status')
      if (turn === request.current) C(status)
    } catch (e) {
      if (turn === request.current) E(reason(e, t))
    } finally {
      if (turn === request.current) B(false)
    }
  }
  function pick(r) {
    setProvider(r.provider)
    E('')
    Quota('')
    I(r.catalog)
    V(r.model || '')
    R(r.effort || '')
    if (!r.presets?.length && (!r.catalog || Date.now() - r.catalog.checkedAt > 300000))
      refresh(r.model, r.provider, r.effort)
  }
  function show() {
    const target = route?.ready
      ? route
      : config.routes?.[route?.provider]?.ready
        ? config.routes[route.provider]
        : config.ready
          ? config
          : choices[0]
    if (!target) return settings('ai')
    O(true)
    pick(target)
  }
  function apply({ provider, model, effort, binding }) {
    const pref = { provider, model, effort, binding }
    const target = routeFor(config, pref)
    if (disabled || !target.ready || !binding) return
    select(pref)
    close()
    toast(t('仅用于此会话 · ', 'This chat only · ') + (target.modelLabel || providerName(provider, t)))
  }
  const selected = { provider: kind, model, effort, binding: c.binding }
  const row = info?.items?.find((m) => m.id === model)
  return (
    <>
      <Btn
        className="pa-model-button"
        label={t('选择模型', 'Choose model')}
        onClick={show}
        disabled={disabled}
        aria-expanded={open}
      >
        <Icon size={16} />
        <span className="pa-label">{c.ready ? c.modelLabel || label : t('连接助手', 'Connect agent')}</span>
        {c.ready && c.effort && <small>{options(t, [c.effort])[c.effort]}</small>}
        <ChevronsUpDown size={13} />
      </Btn>
      {open && (
        <Modal title={t('研读模型', 'Reading model')} close={close}>
          <section className="pa-model-pop">
            {shortcuts.length > 1 && (
              <div className="pa-shortcuts" role="group" aria-label={t('常用问答模型', 'Chat shortcuts')}>
                <div className="pa-caption">{t('切换本次会话的模型', 'Switch model for this chat')}</div>
                <div className="scroll">
                  {shortcuts.map((item) => {
                    const current =
                      route?.ready && item.provider === route.provider && sameChoice(route, item)
                    const { available } = item
                    return (
                      <Btn
                        className="pa-shortcut"
                        key={JSON.stringify([item.provider, item.model, item.effort])}
                        active={!!current}
                        disabled={disabled || !available}
                        onClick={() => apply(item)}
                      >
                        <span>{item.label}</span>
                        <small>
                          {providerName(item.provider, t)}
                          {item.effort && ' · ' + options(t, [item.effort])[item.effort]}
                          {!available && t(' · 请刷新', ' · Refresh')}
                        </small>
                        {current && <Check size={15} />}
                      </Btn>
                    )
                  })}
                </div>
              </div>
            )}
            <div className="pa-row">
              <strong>
                <Icon size={18} />
                {label}
              </strong>
              {kind === 'codex' && info?.identity === 'chatgpt' && (
                <Btn icon={Gauge} disabled={busy} onClick={quota}>
                  {t('查看用量', 'Usage')}
                </Btn>
              )}
              <Btn
                icon={RefreshCw}
                disabled={busy}
                onClick={() => {
                  Quota('')
                  refresh(model, kind, effort)
                }}
              >
                {t('更新列表', 'Refresh')}
              </Btn>
            </div>
            {choices.length > 1 && (
              <Picker
                label={t('本会话服务', 'Provider for this chat')}
                disabled={busy}
                options={Object.fromEntries(choices.map((r) => [r.provider, providerName(r.provider, t)]))}
                value={kind}
                onChange={(v) => pick(config.routes[v])}
              />
            )}
            <PickModel
              disabled={busy}
              info={info}
              model={model}
              effort={effort}
              choose={(value) => {
                V(value)
                R('')
                if (acp.includes(kind) || (kind === 'local' && c.protocol !== 'anthropic'))
                  refresh(value, kind, '')
              }}
              adjust={R}
            />
            {row?.defaultEffort && !effort && (
              <div className="pa-caption">
                {t('默认推理强度', 'Default reasoning')} ·{' '}
                {options(t, [row.defaultEffort])[row.defaultEffort]}
              </div>
            )}
            <div role="status" className="pa-caption">
              {busy
                ? quotaStatus || t('正在读取模型…', 'Checking available models…')
                : error ||
                  quotaStatus ||
                  t(
                    '仅更改此会话。切换模型后，先前的问答不会自动发送给新模型。',
                    'Only this chat will change. Earlier messages won’t be sent to a different model.',
                  )}
            </div>
            <div className="pa-end">
              <Btn
                onClick={() => {
                  close()
                  settings('ai')
                }}
              >
                {t('更换服务', 'Switch provider')}
              </Btn>
              <span className="grow" />
              <Btn
                disabled={busy || disabled || !routeFor(config, selected).ready}
                className="primary"
                onClick={() => apply(selected)}
              >
                {t('应用', 'Apply')}
              </Btn>
            </div>
          </section>
        </Modal>
      )}
    </>
  )
}
