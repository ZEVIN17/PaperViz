import css from './ReaderView.module.css'
import { AssistantPanel } from '../assistant/index.ts'
import type { PaperContext } from '../assistant/index.ts'
import { currentAssistantRuntime } from '../client/assistantRuntime.ts'
import { TranslationPanel } from '../translation/index.ts'
import { NotesPanel } from './NotesPanel.tsx'
import type { NoteQuote } from './NotesPanel.tsx'

export const readerFeatures = [
  ['translation', '全文翻译', 'translate'], ['notes', '灵感便笺', 'edit_note'], ['assistant', '研读助手', 'psychology'], ['visualization', '论文视界', 'visibility'],
] as const
export type ReaderFeature = (typeof readerFeatures)[number][0]

/** Layout boundary only: Phase 3 deliberately does not migrate feature implementations. */
export function FeaturePanelHost({ paperContext, active, quote, onQuoteConsumed }: { paperContext: PaperContext; active: ReaderFeature; quote: NoteQuote | null; onQuoteConsumed: () => void }) {
  const label = readerFeatures.find(([key]) => key === active)?.[1]
  const panel = active === 'assistant' ? <AssistantPanel context={paperContext} runtime={currentAssistantRuntime()} /> : active === 'translation' ? <TranslationPanel context={paperContext} /> : active === 'notes' ? <NotesPanel context={paperContext} quote={quote} onQuoteConsumed={onQuoteConsumed} /> : <div className={css.featurePanel}><p className={css.eyebrow}>Reader feature</p><h2>{label}</h2><p>此功能将在后续 PaperViz DSH 阶段接入。PDF 阅读器和阅读位置不会受影响。</p></div>
  return panel
}

/** The dock keeps the legacy reader's feature affordances visible without claiming implementation. */
export function FeatureDock({ active, onChange }: { active: ReaderFeature; onChange: (feature: ReaderFeature) => void }) {
  return <nav className={css.dockButtons} aria-label="Reader features">{readerFeatures.map(([key, name, icon]) => <button key={key} type="button" aria-label={name} title={name} aria-pressed={active === key} onClick={() => onChange(key)}><MaterialSymbol name={icon} filled={active === key} /></button>)}</nav>
}

/** Inline, bundled Material-style paths avoid a host/CDN font dependency. */
function MaterialSymbol({ name, filled }: { name: string; filled: boolean }) {
  const paths: Record<string, string> = {
    translate: 'M12 3 2 7l10 4 8-3.2V17h2V7L12 3Zm-6 9v5l6 3 6-3v-5l-6 2.4L6 12Zm7.9.4 2.7-1.1L19 13v4l-5.1-2v-2.6ZM3 14.1 8.3 20H3v-5.9Z',
    edit_note: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.42l-2.33-2.33a1 1 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.83-1.83ZM10 20h10v2H10z',
    psychology: 'M12 2a5 5 0 0 0-5 5v1.1A4.5 4.5 0 0 0 4 12.35V14a4 4 0 0 0 4 4h1v2h6v-2h1a4 4 0 0 0 4-4v-1.65A4.5 4.5 0 0 0 17 8.1V7a5 5 0 0 0-5-5Zm-2 5h2v2h-2V7Zm4 0h2v2h-2V7Zm-4 5h4v2h-4v-2Zm2 6a2 2 0 0 1-2-2h4a2 2 0 0 1-2 2Z',
    visibility: 'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5Zm0 12.5A5 5 0 1 1 12 7a5 5 0 0 1 0 10Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  }
  return <svg className={css.dockIcon} viewBox="0 0 24 24" aria-hidden="true" data-filled={filled || undefined}><path d={paths[name]} /></svg>
}
