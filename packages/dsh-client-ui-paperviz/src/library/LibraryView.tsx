import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LibraryLoadState, LibraryPaper, LibraryProject } from './domain.ts'
import css from './LibraryView.module.css'

export interface PaperVizLibraryViewProps {
  state: LibraryLoadState
  onRefresh: () => void
  onOpenPaper: (paperId: string) => void
  onUpload?: () => void
}

function PaperCard({ paper, onOpen }: { paper: LibraryPaper; onOpen: () => void }) {
  return <button type="button" className={css.paperCard} onClick={onOpen} aria-label={`打开论文：${paper.title}`}>
    <span className={css.paperTexture} aria-hidden="true" />
    <span className={css.paperTitle}>{paper.title}</span>
    {paper.authors && <span className={css.paperAuthors}>{paper.authors}</span>}
    <span className={css.paperMeta}><span>{paper.type}</span><span>{paper.year}</span></span>
  </button>
}

function ProjectCard({ project, count, onSelect }: { project: LibraryProject; count: number; onSelect: () => void }) {
  return <button type="button" className={css.projectCard} style={{ '--pv-project-color': project.color } as CSSProperties} onClick={onSelect}>
    <span className={css.folderIcon} aria-hidden="true">⌂</span>
    <span className={css.projectTitle}>{project.title}</span>
    <span className={css.projectMeta}>{project.subtitle || '研究项目'} · {count} 篇文献</span>
  </button>
}

export function PaperVizLibraryView({ state, onRefresh, onOpenPaper, onUpload }: PaperVizLibraryViewProps) {
  const [query, setQuery] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const snapshot = state.kind === 'ready' ? state.snapshot : null
  const papers = useMemo(() => {
    if (!snapshot) return []
    const normalized = query.trim().toLocaleLowerCase()
    return snapshot.papers.filter(paper =>
      (!selectedProjectId || paper.projectId === selectedProjectId) &&
      (!normalized || `${paper.title} ${paper.authors}`.toLocaleLowerCase().includes(normalized)),
    )
  }, [query, selectedProjectId, snapshot])

  if (state.kind === 'loading') return <section className={css.state} aria-live="polite"><span className={css.loadingSeal} aria-hidden="true" /><h2>正在整理您的书架</h2><p>PaperViz 正在读取本机论文与项目。</p></section>
  if (state.kind === 'error') return <section className={css.state} role="alert"><span className={css.stateIcon} aria-hidden="true">!</span><h2>论文库暂时无法打开</h2><p>{state.message}</p><button type="button" className={css.primaryButton} onClick={onRefresh}>重试</button></section>
  if (!snapshot) return null

  return <section className={css.library} aria-label="PaperViz Library">
    <div className={css.libraryToolbar}>
      <div><p className={css.eyebrow}>PaperViz Library</p><h2>我的书架</h2></div>
      <div className={css.toolbarActions}>
        <label className={css.searchLabel}><span className={css.srOnly}>搜索论文</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索您的论文" /></label>
        {onUpload && <button type="button" className={css.primaryButton} onClick={onUpload}>上传论文</button>}
        <button type="button" className={css.iconButton} aria-label="刷新论文库" title="刷新论文库" onClick={onRefresh}>↻</button>
      </div>
    </div>
    {snapshot.projects.length > 0 && <section className={css.projects} aria-labelledby="projects-title"><div className={css.sectionHeading}><h3 id="projects-title">研究项目</h3>{selectedProjectId && <button type="button" className={css.textButton} onClick={() => setSelectedProjectId(null)}>查看全部</button>}</div><div className={css.projectGrid}>{snapshot.projects.map(project => <ProjectCard key={project.id} project={project} count={snapshot.papers.filter(paper => paper.projectId === project.id).length} onSelect={() => setSelectedProjectId(project.id)} />)}</div></section>}
    <section className={css.papers} aria-labelledby="papers-title"><div className={css.sectionHeading}><h3 id="papers-title">{selectedProjectId ? snapshot.projects.find(project => project.id === selectedProjectId)?.title || '项目论文' : '全部论文'}</h3><span>{papers.length} 篇</span></div>{papers.length ? <div className={css.paperGrid}>{papers.map(paper => <PaperCard key={paper.id} paper={paper} onOpen={() => onOpenPaper(paper.id)} />)}</div> : <div className={css.empty}><span aria-hidden="true">⌁</span><h4>{snapshot.papers.length ? '没有符合条件的论文' : '书架还没有论文'}</h4><p>{snapshot.papers.length ? '试试调整搜索词或项目筛选。' : '导入第一篇 PDF，PaperViz 会将它保存在此 DSH 环境。'}</p>{onUpload && !snapshot.papers.length && <button type="button" className={css.primaryButton} onClick={onUpload}>导入第一篇论文</button>}</div>}</section>
  </section>
}
