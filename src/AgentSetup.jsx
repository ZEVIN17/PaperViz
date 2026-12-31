import React, { useState, useRef, useEffect } from 'react'
import {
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
export { LibraryLinks as LibraryLinksStep } from './LibraryLinks'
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
function preference(c, kind) {
  const pref = c?.choices?.[kind]
  if (!native.includes(kind)) return c?.[kind]?.model || ''
  return pref?.model || ''
}
function allowed(c, kind) {
  if (kind === 'codex') return !!c?.linked
  if (native.includes(kind)) return !!c?.choices?.[kind]?.enabled
  return !!c?.[kind]?.model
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
function PickModel({ info, model, effort, choose, adjust }) {
  const { t } = useApp()
  const active = info?.items?.find((v) => v.id === model)
  return (
    <>
      {info?.items?.length > 0 && (
        <div className="pa-selectors">
          <label>
            {t('模型', 'Model')}
            <Picker
              label={t('模型', 'Model')}
              value={model}
              options={modelOptions(info.items)}
              onChange={choose}
            />
          </label>
          {active?.effort?.length > 0 && (
            <label>
              {t('推理强度', 'Reasoning')}
              <Picker
                label={t('推理强度', 'Reasoning')}
                value={effort || ''}
                options={options(t, active.effort)}
                onChange={adjust}
              />
            </label>
          )}
        </div>
      )}
      <Capability model={active} info={info} />
    </>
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
      : native.find((v) => c.installed?.[v]) || (c.installed?.ollama ? 'local' : c.provider || 'local'),
  )
  const [busy, B] = useState(false),
    [status, M] = useState(''),
    [error, E] = useState(''),
    [cache, setCache] = useState({ [c.provider]: c.catalog }),
    [manual, setManual] = useState(false)
  const [forms, F] = useState({ api: c.api, local: c.local })
  useEffect(() => {
    if (c.api && c.local) F((prev) => ({ api: prev.api || c.api, local: prev.local || c.local }))
  }, [c.api, c.local])
  const feedback = useRef()
  useEffect(() => {
    if (!busy && (error || status))
      feedback.current?.scrollIntoView({
        block: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }, [busy, error, status])
  const [model, V] = useState(c.model || ''),
    [effort, R] = useState(c.effort || '')
  const [apply, A] = useState(c.ready && c.provider !== c.translation ? 'ask' : 'both')
  const isNative = native.includes(kind),
    active = allowed(c, kind),
    found = !isNative || !!c.installed?.[kind]
  const name = providerName(kind, t),
    info = cache[kind]
  const form = forms[kind] || {}
  const task = useRef(0)
  useChange(onChange, !!c.ready, busy, c.provider, c.ready ? providerName(c.provider, t) : '')
  function chooseKind(k) {
    if (busy) return
    setKind(k)
    A(
      c.translation === k && c.provider !== k
        ? 'translate'
        : c.provider === k && c.translation !== k
          ? 'ask'
          : 'both',
    )
    V(forms[k]?.model ?? (preference(c, k) || selectedId(cache[k])))
    R(c.choices?.[k]?.effort || '')
    setManual(false)
    E('')
    M('')
  }
  function changeField(key, value) {
    F((prev) => ({
      ...prev,
      [kind]: { ...prev[kind], ...(key === 'base' ? { key: undefined } : {}), [key]: value },
    }))
    if (key === 'model') {
      V(value)
      R('')
    }
    if (key === 'base' || key === 'key') {
      E('')
      setCache((prev) => ({ ...prev, [kind]: null }))
      R('')
      M('')
    }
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
  const save = async (id = model, level = effort) => {
    const data = { choices: { [kind]: { model: id, effort: level, enabled: true } } }
    if (apply !== 'translate') data.provider = kind
    if (apply !== 'ask') data.translation = kind
    if (kind === 'codex') data.linked = true
    if (!isNative) data[kind] = { ...form, model: id }
    const result = await call('connect.save', data)
    C(result)
    if (!isNative) F((prev) => ({ ...prev, [kind]: result[kind] }))
    M(t('设置已保存', 'Preferences saved'))
  }
  async function probe(k = kind, id = model, commit = false) {
    const result = await call('connect.models', {
      provider: k,
      model: id,
      ...(!isNative ? { [k]: { ...form, model: id } } : {}),
    })
    setCache((prev) => ({ ...prev, [k]: result }))
    if (result.items.length) setManual(false)
    if (kind === 'claude' && !result.verified)
      throw Error(
        t(
          '请在终端运行 claude auth login 登录后再连接。',
          'Run claude auth login in Terminal, then connect again.',
        ),
      )
    const value = selectedId(result, id)
    const row = result.items.find((m) => m.id === value)
    const level = row?.effort?.includes(effort) ? effort : ''
    V(value)
    R(level)
    if (!isNative) F((prev) => ({ ...prev, [k]: { ...prev[k], model: value } }))
    if (commit && (value || acp.includes(k))) await save(value, level)
    M(
      acp.includes(k)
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
      if (!isNative) F((prev) => ({ ...prev, [kind]: conf[kind] }))
      setCache((prev) => ({ ...prev, [kind]: null }))
      V('')
      R('')
      M(t('已断开，本机工具的登录状态不变。', 'Disconnected. Your local sign-in is unchanged.'))
    })
  function chooseModel(id) {
    V(id)
    R('')
    if (!isNative) F((prev) => ({ ...prev, [kind]: { ...prev[kind], model: id } }))
    if (acp.includes(kind) || kind === 'local') withTask(() => probe(kind, id))
  }
  const install = () => withTask(() => call('connect.install', { provider: kind }))
  const Icon = icons[kind]
  return (
    <section className="pa-stage" aria-label={t('连接研读助手', 'Connect a reading assistant')}>
      <div className="pa-grid" role="group" aria-label={t('可选服务', 'Available providers')}>
        {Object.keys(icons).map((k) => {
          const Symbol = icons[k]
          const detected = k === 'api' ? null : k === 'local' ? c.installed?.ollama : c.installed?.[k]
          const hint = allowed(c, k)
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
      <section className="pa-card" key={kind} aria-label={name}>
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
                    onClick={() => withTask(() => probe(kind, preference(c, kind), !active))}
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
                    '使用兼容 OpenAI 的接口。密钥由系统加密，换地址后需重新填写。',
                    'OpenAI-compatible endpoint. The system protects your key. Re-enter it after changing the URL.',
                  )
                : t(
                    '请先启动 Ollama 或其他兼容服务。仅连接本机端口。',
                    'Start Ollama or a compatible service. Only loopback addresses are accepted.',
                  )}
            </div>
            <Field
              title={t('地址', 'Base URL')}
              value={form.base}
              onChange={(v) => changeField('base', v)}
            />
            {kind === 'api' && (
              <Field
                title="API key"
                type="password"
                autoComplete="off"
                value={form.key}
                placeholder={c.api?.hasKey && c.api?.base === form.base ? '••••••••' : ''}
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
            {(manual || !info?.items?.length) && (
              <Field
                title={t('模型名称', 'Model ID')}
                value={form.model}
                onChange={(v) => changeField('model', v)}
              />
            )}
          </>
        )}
        {(!manual || isNative) && (
          <PickModel info={info} model={model} effort={effort} choose={chooseModel} adjust={R} />
        )}
        <div className="pa-end">
          <Picker
            label={t('用途', 'Use for')}
            options={{
              both: t('问答和翻译', 'Ask & translate'),
              ask: t('仅问答', 'Ask only'),
              translate: t('仅翻译', 'Translate only'),
            }}
            value={apply}
            onChange={A}
          />
          <span className="grow" />
          {(isNative ? active : !!model.trim()) && (
            <Btn className="primary" disabled={busy} onClick={() => withTask(() => save())}>
              {t('应用选择', 'Apply')}
            </Btn>
          )}
        </div>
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
      </section>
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
  const [provider,setProvider]=useState('')
  const [open,O]=useState(false)
  const c=open ? config.routes?.[provider]||config : route||config
  const choices=Object.values(config.routes||{}).filter(r=>r.ready)

  const [model, V] = useState(''),
    [effort, R] = useState(''),
    [busy, B] = useState(false),
    [error, E] = useState(''),
    [info, I] = useState()
  const [quotaStatus, Quota] = useState('')
  async function quota() {
    B(true)
    Quota(t('正在读取额度…', 'Checking usage…'))
    try {
      const limits = await call('connect.usage')
      I((prev) => ({ ...prev, limits }))
      Quota(
        limits.length
          ? t('用量已更新', 'Usage updated')
          : t('未提供额度信息', 'No usage information available'),
      )
      C(await call('connect.status'))
    } catch {
      Quota(t('暂时无法读取用量，可以稍后重试', 'Usage is unavailable. Try again later.'))
    } finally {
      B(false)
    }
  }
  const kind = c.provider || 'codex'
  const label = providerName(kind, t)
  const Icon = icons[kind] || Plug
  async function refresh(id,kind=c.provider,prior=c.effort) {
    B(true)
    E('')
    try {
      const result = await call('connect.models', {
        provider: kind,
        model: id,
        ...(kind === 'local' ? { local: { model: id } } : {}),
      })
      I(result)
      if (kind === 'claude' && !result.verified)
        throw Error(t('请先登录 Claude Code。', 'Sign in to Claude Code first.'))
      const value = selectedId(result, id)
      V(value)
      const row = result.items.find((x) => x.id === value)
      R(row?.effort?.includes(prior) ? prior : '')
      C(await call('connect.status'))
    } catch (e) {
      E(reason(e, t))
    } finally {
      B(false)
    }
  }
  function pick(r){
    setProvider(r.provider)
    E('');Quota('')
    I(r.catalog)
    V(r.model||'')
    R(r.effort||'')
    if(!r.catalog||Date.now()-r.catalog.checkedAt>300000)refresh(r.model,r.provider,r.effort)
  }
  function show(){
    const target=route?.ready?route:config.routes?.[route?.provider]?.ready?config.routes[route.provider]:config.ready?config:choices[0]
    if(!target)return settings('ai')
    O(true)
    pick(target)
  }
  function apply(){
    if(!c.ready || !c.binding)return
    select({provider:kind,model,effort,binding:c.binding})
    O(false)
    toast(t('仅用于此会话 · ','This chat only · ')+(row?.name||model||label))
  }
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
        <Modal title={t('研读模型', 'Reading model')} close={() => O(false)}>
          <section className="pa-model-pop">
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
                  refresh(model)
                }}
              >
                {t('更新列表', 'Refresh')}
              </Btn>
            </div>
            {choices.length>1&&<Picker label={t('本会话服务','Provider for this chat')}
              disabled={busy} options={Object.fromEntries(choices.map(r=>[r.provider,providerName(r.provider,t)]))}
              value={kind} onChange={v=>pick(config.routes[v])}/>}
            <PickModel
              info={info}
              model={model}
              effort={effort}
              choose={(value) => {
                V(value)
                R('')
                if (acp.includes(kind) || kind === 'local') refresh(value)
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
                  O(false)
                  settings('ai')
                }}
              >
                {t('更换服务', 'Switch provider')}
              </Btn>
              <span className="grow" />
              <Btn disabled={busy || !c.ready || (!row && (model!==c.model||effort!==c.effort))} className="primary" onClick={apply}>
                {t('应用', 'Apply')}
              </Btn>
            </div>
          </section>
        </Modal>
      )}
    </>
  )
}
