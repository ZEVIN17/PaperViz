import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { PaperVizPanel } from './PaperVizPanel.tsx'
import { PaperVizToggle } from './PaperVizToggle.tsx'
import { createPaperVizShellStore } from './store.ts'
import { configureAssistantRuntime } from './assistantRuntime.ts'
import { configureTranslationRuntime } from './translationRuntime.ts'

export type { PaperVizPanelProps, PaperVizShellStore, PaperVizToggleProps } from './slots.ts'
export type { PaperVizShellState } from './store.ts'
export { createPaperVizShellStore } from './store.ts'

/** This client needs only the DSH slot registry; no Remote or host service is used. */
export const inject = ['slots', 'sessions']

/** Register the shared-state sidebar action and native shell overlay. */
export function apply(ctx: ClientContext): void {
  configureAssistantRuntime(ctx.sessions)
  configureTranslationRuntime(ctx.sessions)
  const shell = createPaperVizShellStore()

  // Registrations are context-owned. `slots.inject` delays each registration
  // until its host-declared seat is ready and disposes it with this client ctx.
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'paperviz',
    order: 20,
    store: shell,
  }, PaperVizToggle))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'paperviz',
    order: 20,
    store: shell,
  }, PaperVizPanel))
}
