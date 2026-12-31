import React, { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Check, Copy, FileSearch } from 'lucide-react'
import { Btn, useApp } from './ui'
import { markdownCitation } from './zotero-citation'

const names = (t) => ({
  title: t('题名', 'Title'),
  author: t('作者', 'Author'),
  date: t('出版日期', 'Date'),
  publicationTitle: t('刊物或出处', 'Publication'),
  volume: t('卷', 'Volume'),
  issue: t('期', 'Issue'),
  pages: t('页码或编号', 'Pages or article no.'),
  doi: 'DOI',
  citationKey: t('引用键', 'Citation key'),
  filename: t('附件', 'Attachment'),
})
function Citation({ value }) {
  const { t } = useApp()
  const citation = markdownCitation(value)
  const [message, report] = useState('')
  if (!citation) return <>{value}</>
  async function copy() {
    try {
      await navigator.clipboard.writeText(citation)
      report('copied')
    } catch {
      report('manual')
    }
  }
  return (
    <span className="zr-citation">
      <span>{message === 'manual' ? citation : '@' + value}</span>
      <Btn
        icon={message === 'copied' ? Check : Copy}
        label={t('复制 Markdown 引用 ', 'Copy Markdown citation ') + citation}
        onClick={copy}
      />
      <small role="status">
        {message === 'copied'
          ? t('已复制', 'Copied')
          : message === 'manual'
            ? t('请选择并手动复制。', 'Select and copy manually.')
            : ''}
      </small>
    </span>
  )
}
function Saved({ row }) {
  const { t } = useApp()
  const ref = row.saved
  return (
    <dl className="zr-saved">
      {Object.entries(names(t)).map(([key, label]) =>
        ref[key] ? (
          <React.Fragment key={key}>
            <dt>{label}</dt>
            <dd>{key === 'citationKey' ? <Citation key={ref[key]} value={ref[key]} /> : ref[key]}</dd>
          </React.Fragment>
        ) : null,
      )}
      <dt>{t('条目', 'Item')}</dt>
      <dd>{[ref.parent, ref.key].filter(Boolean).join(' / ')}</dd>
      <dt>SHA-256</dt>
      <dd className="zr-hash">{row.id}</dd>
    </dl>
  )
}
function Delta({ row }) {
  const { t } = useApp()
  if (!row.changes?.length) return null
  return (
    <table className="zr-compare">
      <thead>
        <tr>
          <th>{t('字段', 'Field')}</th>
          <th>{t('已保存', 'Saved')}</th>
          <th>Zotero</th>
        </tr>
      </thead>
      <tbody>
        {row.changes.map((key) => (
          <tr key={key}>
            <th scope="row">{names(t)[key]}</th>
            <td>{row.saved[key] || '—'}</td>
            <td>{row.current[key] || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function Choice({ children, checked, onChange, disabled }) {
  return (
    <label className="zr-check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  )
}
function Adoption({ row, run, busy }) {
  const { t, config } = useApp()
  const [desk, change] = useState(false)
  const also = row.eligible.map((key) => names(t)[key]).join(t('、', ' and '))
  return (
    <div className="zr-action">
      {also ? (
        <Choice checked={desk} onChange={change} disabled={busy}>
          {t('同时更新和旧题录一致的书桌字段 · ', 'Also update matching desk fields · ') + also}
        </Choice>
      ) : (
        <small>{t('书桌上的题名和作者保持原样。', 'Your desk title and author stay as written.')}</small>
      )}
      <div className="row wrap">
        <Btn className="primary" disabled={busy} onClick={() => run('zoteroApply', { desk })}>
          {row.changes.length
            ? t('更新已存题录', 'Update saved reference')
            : t('保存核对信息', 'Save verified details')}
        </Btn>
        {config.mirror && row.changes.some((k) => k === 'title' || k === 'author') && (
          <small>
            {t(
              '已同步的笔记保留手写标题，另列与书桌不同的新题名或作者。',
              'Synced notes keep your own heading and list corrected source titles or authors separately when they differ.',
            )}
          </small>
        )}
      </div>
    </div>
  )
}
function Comparison({ file, run, busy, visit, other }) {
  const { t } = useApp()
  const [add, change] = useState(false)
  if (file?.same)
    return (
      <p role="status">
        {t('与当前 PDF 内容相同，保留原关联。', 'Same PDF. Your existing link was kept.')}
      </p>
    )
  return (
    <>
      {file && (
        <>
          <p role="status">
            {t(
              '内容不同，旧版的笔记和进度保持原样。',
              'The PDF differs. Notes and progress stay with the earlier copy.',
            )}
          </p>
          <p className="zr-hash">SHA-256 · {file.id}</p>
          {file.trashed ? (
            <p>{t('这个版本在回收站中，未自动恢复。', 'This version remains in Trash.')}</p>
          ) : (
            (file.added || file.existing) && (
              <Btn disabled={busy} icon={ArrowUpRight} onClick={() => visit(file.id)}>
                {file.added
                  ? other
                    ? t('打开独立论文', 'Open separate paper')
                    : t('打开新版本', 'Open new version')
                  : t('打开已有版本', 'Open existing copy')}
              </Btn>
            )
          )}
        </>
      )}
      {!(file?.added || file?.existing) && (
        <>
          <p>
            {t(
              '请在系统窗口确认 Zotero 的附件。将用完整文件指纹比对，保留当前 PDF。',
              'Choose the attachment Zotero suggests. PaperViz compares its full hash and keeps your current PDF.',
            )}
          </p>
          <Choice checked={add} onChange={change} disabled={busy}>
            {t('若文件不同，另存一篇独立论文', 'If different, add a separate paper')}
          </Choice>
          <Btn
            className="secondary"
            icon={FileSearch}
            disabled={busy}
            onClick={() => run('zoteroVerify', { add, other })}
          >
            {t('选择附件并比对…', 'Choose PDF and compare…')}
          </Btn>
        </>
      )}
    </>
  )
}
function OtherFiles({ row, busy, visit, run }) {
  const { t } = useApp()
  const files = row.alternatives
  const [key, pick] = useState(row.alternative?.key || files?.[0]?.key)
  const select = useRef()
  const selected = files?.find((item) => item.key === key)
  useLayoutEffect(() => {
    if (files?.length) select.current?.focus()
  }, [])
  return (
    <details className="zr-option zr-other" open={!!files}>
      <summary>{t('同一条目的其他 PDF', 'Other PDFs on this item')}</summary>
      {!files ? (
        <>
          <p>
            {t(
              '修订稿或补充材料可能保存在另一个附件中。只查这个条目的 PDF 清单。',
              'A revision or supplement may be attached separately. List PDF attachments for this item only.',
            )}
          </p>
          <Btn className="secondary" disabled={busy} onClick={() => run('zoteroAlternatives')}>
            {t('列出其他附件', 'List other attachments')}
          </Btn>
        </>
      ) : !selected ? (
        <p role="status">{t('没有其他 PDF 附件。', 'No other PDF attachments.')}</p>
      ) : (
        <>
          <select
            ref={select}
            disabled={busy}
            aria-label={t('其他 PDF 附件', 'Other PDF attachments')}
            title={selected.filename || selected.key}
            value={key}
            onChange={(event) => pick(event.target.value)}
          >
            {files.map((file) => (
              <option key={file.key} value={file.key}>
                {[file.filename, file.key].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
          {selected.fileModified && (
            <small>
              {t('修改日期', 'Modified')} · {selected.fileModified.slice(0, 10)}
            </small>
          )}
          <Comparison
            key={key}
            file={row.alternative?.key === key ? row.alternative : null}
            run={run}
            busy={busy}
            visit={visit}
            other={key}
          />
        </>
      )}
    </details>
  )
}
function Watch({ mode, run, busy }) {
  const { t } = useApp()
  if (mode === 'manual') return null
  if (mode === 'other')
    return (
      <small>
        {t(
          '自动核对只对已授权的另一份 Zotero 资料库生效。',
          'Automatic checks currently apply to another Zotero library.',
        )}
      </small>
    )
  return (
    <details className="zr-option">
      <summary>
        {t('打开论文时核对题录', 'Check references on open')} ·{' '}
        {mode === 'on' ? t('开', 'On') : t('关', 'Off')}
      </summary>
      <p>
        {t(
          '只检查当前书库中、关联到这一 Zotero 资料库的论文。打开时读取条目和附件信息，变更留在这里待确认。停用后保留已保存的题录。',
          'For linked papers in this library and the same Zotero database, check item and attachment metadata when opened. Review any changes here. Stopping checks keeps your saved references.',
        )}
      </p>
      <Btn
        className="secondary"
        disabled={busy}
        onClick={() =>
          mode === 'on' ? run('disconnect', { provider: 'zotero' }) : run('zoteroWatch', { allow: true })
        }
      >
        {mode === 'on'
          ? t('停用自动核对', 'Stop automatic checks')
          : t('允许打开时核对', 'Allow checks on open')}
      </Btn>
    </details>
  )
}
export default function Detail({ label, row, run, leave, busy, visit }) {
  const { t, lang } = useApp()
  const { status, block, saved } = row
  const waiting = busy || status === 'checking'
  const checkedAt = row.at
    ? new Date(row.at).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : ''
  const reasons = {
    comparison: t('同次文件比对', 'From this comparison'),
    parent: t('同一 Zotero 条目', 'Same Zotero item'),
    attachment: t('同一附件键', 'Same attachment key'),
    doi: t('相同 DOI', 'Same DOI'),
  }
  return (
    <>
      <div className="row wrap">
        <Btn icon={ArrowLeft} onClick={leave}>
          {t('已关联论文', 'Linked papers')}
        </Btn>
        <span className="grow" />
        <small role="status">
          {label} {checkedAt}
        </small>
      </div>
      <h4>
        <span>{row.title}</span>
        <Btn
          icon={BookOpen}
          label={t('打开本地 PDF', 'Open local PDF')}
          disabled={busy}
          onClick={() => visit(row.id)}
        />
      </h4>
      {row.author && <small>{row.author}</small>}
      <div className="row wrap">
        <Btn
          className={['new', 'error'].includes(status) ? 'primary' : 'secondary'}
          disabled={waiting}
          onClick={() => run('zoteroCheck')}
        >
          {t('核对题录', 'Check reference')}
        </Btn>
        <Btn
          icon={ArrowUpRight}
          disabled={waiting || !!block}
          onClick={() => run('backlink', { key: saved.parent || saved.key, server: saved.server })}
        >
          {t('在 Zotero 打开', 'Open in Zotero')}
        </Btn>
      </div>
      {row.legacy && (
        <small>
          {t(
            '关联记录没有资料库标识。仅手动核对，请确认当前打开的 Zotero 资料库。',
            'No database ID was saved. Check manually and confirm which Zotero library is open.',
          )}
        </small>
      )}
      {row.error && (
        <p className="zr-alert" role="alert">
          {row.error}
        </p>
      )}
      {!row.current && row.mismatch && (
        <p className="zr-alert">
          {t(
            '上次比对的附件与本地 PDF 不同。可继续阅读本地文件，连接 Zotero 后再核对来源。',
            'The last attachment differed from this PDF. Keep reading your local copy and check the source when Zotero is available.',
          )}
        </p>
      )}
      {block && (
        <p className="zr-alert">
          {block === 'doi'
            ? t(
                'DOI 已更换或移除。已保留原题录，请核对来源。',
                'The DOI changed or disappeared. Check the source. The saved reference was kept.',
              )
            : t(
                'Zotero 返回了更早的版本。请检查当前资料库。',
                'Zotero returned an older version. Check the active library.',
              )}
        </p>
      )}
      {status === 'verify' && (
        <p className="zr-alert">
          {row.mismatch
            ? t(
                '上次比对的 PDF 内容不同。更新前请再次核对文件。',
                'The last comparison found a different PDF. Verify the file again before updating.',
              )
            : row.fileChanged
              ? t(
                  '附件信息已变化，更新前请核对 PDF。',
                  'Attachment details changed. Verify the PDF before updating.',
                )
              : t(
                  '仅凭现有记录无法核对来源，请确认原附件。',
                  'The saved details cannot identify this source on their own. Verify the attachment.',
                )}
          {saved.server && Number.isSafeInteger(saved.version) && row.current.version > saved.version && (
            <small className="zr-version">
              {t('附件版本', 'Attachment version')} · {saved.version} → {row.current.version}
            </small>
          )}
        </p>
      )}
      {row.current && !block && status !== 'different' && (
        <small>
          {row.proof
            ? t('PDF 文件指纹相同。', 'The PDF hashes match.')
            : t(
                '已核对条目信息，尚未比较文件内容。',
                'Metadata checked. PDF contents have not been compared.',
              )}
        </small>
      )}
      <Delta row={row} />
      {status === 'ready' && <Adoption key={'apply-' + row.ticket} row={row} run={run} busy={waiting} />}
      {row.current ? (
        <details className="zr-option">
          <summary>{t('已存题录和文件指纹', 'Saved reference and file hash')}</summary>
          <Saved row={row} />
        </details>
      ) : (
        <Saved row={row} />
      )}
      {row.current && !block && (
        <details
          className="zr-option"
          key={'verify-' + row.ticket}
          open={status === 'verify' || status === 'different'}
        >
          <summary>{t('核对 PDF 版本', 'Compare PDF versions')}</summary>
          <Comparison file={row.file} run={run} busy={waiting} visit={visit} />
        </details>
      )}
      {row.hasParent && (
        <OtherFiles key={'other-' + row.ticket} row={row} run={run} busy={waiting} visit={visit} />
      )}
      {!!row.siblings.count && (
        <details className="zr-option">
          <summary>
            {t('相关 PDF', 'Related PDFs')} · {row.siblings.count}
          </summary>
          {row.siblings.items.map((item) => (
            <button key={item.id} disabled={waiting} className="result" onClick={() => visit(item.id)}>
              {item.title}
              <small>
                {[reasons[item.reason], item.filename, item.id.slice(0, 12)].filter(Boolean).join(' · ')}
              </small>
            </button>
          ))}
          {row.siblings.count > row.siblings.items.length && (
            <small>
              {t(
                '列出最相关的 12 篇，优先显示已比对的版本。',
                'Showing 12 related PDFs, with compared versions first.',
              )}
            </small>
          )}
        </details>
      )}
      <Watch mode={row.watch} busy={waiting} run={run} />
    </>
  )
}
