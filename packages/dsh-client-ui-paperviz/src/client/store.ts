import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** Shell navigation only; Reader domain state stays in the Reader controller. */
export interface PaperVizShellState {
  open: boolean
  view: 'library' | 'reader'
  selectedPaperId: string | null
  /** Session-only window geometry; content domain state deliberately stays elsewhere. */
  panelSize: { width: number; height: number } | null
}

type PaperVizShellActions = {
  toggleOpen: (draft: PaperVizShellState) => void
  setOpen: (draft: PaperVizShellState, open: boolean) => void
  openPaper: (draft: PaperVizShellState, paperId: string) => void
  showLibrary: (draft: PaperVizShellState) => void
  setPanelSize: (draft: PaperVizShellState, size: { width: number; height: number }) => void
}

/** Create the one store shared by the sidebar action and shell overlay. */
export function createPaperVizShellStore(): EngineStoreHandle<PaperVizShellState, PaperVizShellActions> {
  return defineStore({
    init: (): PaperVizShellState => ({ open: false, view: 'library', selectedPaperId: null, panelSize: null }),
    actions: {
      toggleOpen: (draft) => { draft.open = !draft.open },
      setOpen: (draft, open) => { draft.open = open },
      openPaper: (draft, paperId) => { draft.open = true; draft.view = 'reader'; draft.selectedPaperId = paperId },
      showLibrary: (draft) => { draft.view = 'library'; draft.selectedPaperId = null },
      setPanelSize: (draft, panelSize) => { draft.panelSize = panelSize },
    },
  })
}
