import type { PaperVizToggleProps } from './slots.ts'
import css from './PaperVizToggle.module.css'

/** Sidebar footer action that owns the PaperViz shell's open/close transition. */
export function PaperVizToggle({ wide, useStore, actions }: PaperVizToggleProps) {
  const open = useStore(state => state.open)
  const label = 'PaperViz'
  return (
    <button
      type="button"
      className={css.toggle}
      aria-pressed={open}
      aria-label={label}
      title={label}
      onClick={() => { actions.toggleOpen() }}
    >
      <span aria-hidden="true" className={css.mark}>P</span>
      {wide ? <span>{label}</span> : null}
    </button>
  )
}
