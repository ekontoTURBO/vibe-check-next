// Reads and edits .vibe-check/journey.md as plain text. No model output is written as is:
// each change is one line added to, or replaced in, the person's own file.
import type { Step } from '../types'

export type Said = { who: string; what: string }[]

export type Change = {
  built: string
  audience: string
  rung: number
  rungReason: string
  outcome: 'done' | 'not done' | 'skipped' | 'none'
  outcomeNote: string
  said: Said
  step: Step
}

const OPEN = '## Open step'
const SAID = '## What people said'
const PAST = '## Past steps'
const EMPTY = `# First user journey\n\n- Built: \n- For: \n- Rung: \n\n${OPEN}\n\n${SAID}\n\n${PAST}\n`
const FENCE = /^```[^\n]*\n([\s\S]*?)\n```\s*$/m

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Last line of defence: contact details never reach the notes, whatever the model returns. */
export const withoutContacts = (text: string) =>
  text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[contact removed]')
    .replace(/(?<![\w-])\+?\d(?:[\s().-]?\d){8,14}(?![\w-])/g, '[contact removed]')

const clean = (text: string) => oneLine(withoutContacts(text))

function section(notes: string, heading: string) {
  const start = notes.indexOf(`${heading}\n`)
  if (start < 0) return null
  const from = start + heading.length + 1
  const next = notes.slice(from).search(/^## /m)
  return { from, to: next < 0 ? notes.length : from + next }
}

const body = (notes: string, heading: string) => {
  const at = section(notes, heading)
  return at ? notes.slice(at.from, at.to).trim() : ''
}

function replaceBody(notes: string, heading: string, text: string) {
  const at = section(notes, heading)
  if (!at) return `${notes.trimEnd()}\n\n${heading}\n\n${text}\n`
  const after = notes.slice(at.to)
  return `${notes.slice(0, at.from)}\n${text}\n${after ? `\n${after}` : ''}`
}

const addLines = (notes: string, heading: string, lines: string[]) =>
  lines.length === 0
    ? notes
    : replaceBody(notes, heading, [body(notes, heading), ...lines].filter(Boolean).join('\n'))

function setField(notes: string, name: string, value: string) {
  if (!value) return notes
  const line = new RegExp(`^- ${name}:.*$`, 'm')
  const text = `- ${name}: ${value}`
  return line.test(notes) ? notes.replace(line, () => text) : notes.replace(/^# .*$/m, title => `${title}\n\n${text}`)
}

export function openStep(notes: string): Step | null {
  const raw = body(notes.replace(/\r\n/g, '\n'), OPEN)
  if (!raw || /^\(?(none|nothing|-)\b[^\n]*\)?$/i.test(raw)) return null
  const message = FENCE.exec(raw)?.[1]?.trim() ?? ''
  const text = oneLine(raw.replace(FENCE, '').replace(/^\s*-?\s*\d{4}-\d{2}-\d{2}:\s*/, ''))
  if (!text) return null
  const [, before, done] = /^(.*?)\s*Done when:?\s*(.*)$/i.exec(text) ?? [null, text, '']
  return { text: before || text, done: done ?? '', message }
}

export const sameStep = (a: Step | null, b: Step | null) => JSON.stringify(a) === JSON.stringify(b)

/** Adds what people said, leaving out what the notes already hold. */
export const addSaid = (notes: string, said: Said, today: string) =>
  addLines(
    notes,
    SAID,
    said
      .map(({ who, what }) => ({ who: clean(who), what: clean(what) }))
      .filter(({ what }) => !notes.includes(what))
      .map(({ who, what }) => `- ${today}, ${who}: ${what}`),
  )

export function applyChange(current: string | null, change: Change, today: string): string {
  let notes = (current ?? EMPTY).replace(/\r\n/g, '\n')
  const before = openStep(notes)
  notes = setField(notes, 'Rung', change.rung ? `${change.rung}, ${clean(change.rungReason)}` : '')
  notes = setField(notes, 'For', clean(change.audience))
  notes = setField(notes, 'Built', clean(change.built))
  notes = addSaid(notes, change.said, today)
  if (before && change.outcome !== 'none') {
    notes = addLines(notes, PAST, [`- ${today}: ${before.text} ${change.outcome}. ${clean(change.outcomeNote)}`.trim()])
  }
  const { text, done, message } = change.step
  const fence = message ? `\n\n\`\`\`\n${withoutContacts(message).replace(/```/g, "'''").trim()}\n\`\`\`` : ''
  return replaceBody(notes, OPEN, `${today}: ${clean(text)}${done ? ` Done when: ${clean(done)}` : ''}${fence}`)
}
