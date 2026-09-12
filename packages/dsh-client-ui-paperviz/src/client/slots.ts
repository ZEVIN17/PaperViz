import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { createPaperVizShellStore } from './store.ts'

export type PaperVizShellStore = ReturnType<typeof createPaperVizShellStore>

export type PaperVizToggleProps = PropsRuntime<'sidebar.footer.action'> & PropsStore<PaperVizShellStore>
export type PaperVizPanelProps = PropsRuntime<'shell.overlay'> & PropsStore<PaperVizShellStore>
