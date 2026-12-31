import React, { useEffect, useState } from 'react'
import { useApp } from './ui'
import { useReading } from './reading-context'
import { chatGreeting } from './chat-greeting'

// The open leaves echo the guide cover. The bookmark belongs to the current
// reading position, independently of a draft's source page.
function ReadingLeaf({ period, page }) {
  const [x, y] = {
    morning: [54, 32],
    noon: [83, 21],
    afternoon: [109, 26],
    evening: [119, 39],
    night: [96, 21],
  }[period]
  return (
    <svg className="reading-leaf" viewBox="0 0 168 100" fill="none" aria-hidden="true">
      {period === 'night' ? (
        <g className="leaf-sky">
          <path d="M99 9a13 13 0 1 0 9 20A14 14 0 0 1 99 9Z" />
          <path d="m67 19 1.3 4.5 4.2 1.2-4.2 1.2-1.3 4.5-1.3-4.5-4.2-1.2 4.2-1.2z" />
          <circle cx="117" cy="15" r="1.5" />
        </g>
      ) : (
        <circle className="leaf-sky" cx={x} cy={y} r="13" />
      )}
      <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
        <path
          d="M9 78Q38 65 79 83Q84 89 89 83Q127 69 159 78L150 46Q112 42 84 56Q48 42 18 47Z"
          fill="currentColor"
        />
        <path d="M12 74Q42 63 84 82Q116 67 156 74L146 40Q110 39 84 55Q46 37 22 43Z" fill="var(--paper)" />
        <path d="M14 70Q47 60 84 80Q117 63 154 70L143 38Q114 36 84 54Q47 33 24 40Z" fill="var(--paper)" />
        <path d="M17 66Q52 56 84 78Q116 56 151 66L140 34Q112 28 84 51Q56 28 28 34Z" fill="var(--paper)" />
        <path d="M84 51v27M39 44q17-1 34 9M37 50q14-2 29 6" opacity=".53" />
      </g>
      <path d="M54 64q5 1 10 3L55 96l-3.2-7-7.8 3z" fill="var(--red)" />
      <text x="117" y="56" textAnchor="middle" fill="currentColor" transform="rotate(-9 117 56)">
        p. {page}
      </text>
    </svg>
  )
}

export function ChatGreeting() {
  const { t } = useApp()
  const { page } = useReading()
  const [line, setLine] = useState(chatGreeting)
  useEffect(() => {
    let timer
    const refresh = () => {
      clearTimeout(timer)
      if (document.hidden) return
      const greeting = chatGreeting()
      setLine(greeting)
      timer = setTimeout(refresh, greeting.delay)
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const [hello, invitation] = t(line.zh, line.en)
  return (
    <div className="chat-greeting" aria-live="off">
      <ReadingLeaf period={line.period} page={page} />
      <h2>{hello}</h2>
      <p>{invitation}</p>
    </div>
  )
}
