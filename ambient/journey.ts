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
  /** Where things stand, one fact each, or [] when nothing new is known. */
  status: string[]
  /** How many use it and how many pay, or -1 when nobody knows. */
  users: number
  paying: number
  step: Step
}

const OPEN = 'Open step'
const SAID = 'What people said'
const PAST = 'Past steps'
const STATUS = 'Status'
const EMPTY = `# First user journey\n\n- Built: \n- For: \n- Rung: \n\n## ${OPEN}\n\n## ${SAID}\n\n## ${PAST}\n`
const FENCE = /^```[^\n]*\n([\s\S]*?)\n```\s*$/m

const unix = (text: string) => text.replace(/\r\n?/g, '\n')
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Last line of defence for what is written about people. Steps and messages keep public addresses and links. */
export const withoutContacts = (text: string) =>
  text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[contact removed]')
    .replace(/(?<![\w-])\+?\d(?:[\s().-]?\d){8,14}(?![\w-])/g, '[contact removed]')

const clean = (text: string) => oneLine(withoutContacts(text))

/** True when git ignores the whole folder. A later line such as "!journey.md" would bring a file back, so only the last rule counts. */
export const hidesAll = (ignore: string | null) =>
  (ignore ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')).at(-1) === '*'

/** Where the text under a heading starts and ends. A "## " line inside a closed code block is not a heading. */
function section(notes: string, name: string) {
  const found: { name: string; start: number; from: number }[] = []
  const lines = notes.split('\n')
  let offset = 0
  let isCode = false
  lines.forEach((line, index) => {
    if (line.startsWith('```')) isCode = !isCode && lines.slice(index + 1).some(later => /^```\s*$/.test(later))
    else if (!isCode && line.startsWith('## ')) {
      found.push({ name: line.slice(3).trim().toLowerCase(), start: offset, from: Math.min(offset + line.length + 1, notes.length) })
    }
    offset += line.length + 1
  })
  const index = found.findIndex(one => one.name === name.toLowerCase())
  const here = found[index]
  return here ? { from: here.from, to: found[index + 1]?.start ?? notes.length } : null
}

const body = (notes: string, heading: string) => {
  const at = section(notes, heading)
  return at ? notes.slice(at.from, at.to).trim() : ''
}

function replaceBody(notes: string, heading: string, text: string) {
  const at = section(notes, heading)
  if (!at) return `${notes.trimEnd()}\n\n## ${heading}\n\n${text}\n`
  const after = notes.slice(at.to)
  return `${notes.slice(0, at.from).trimEnd()}\n\n${text}\n${after ? `\n${after}` : ''}`
}

const addLines = (notes: string, heading: string, lines: string[]) =>
  lines.length === 0
    ? notes
    : replaceBody(notes, heading, [body(notes, heading), ...lines].filter(Boolean).join('\n'))

function setField(notes: string, name: string, value: string) {
  if (!value) return notes
  const line = new RegExp(`^- ${name}:.*$`, 'm')
  const text = `- ${name}: ${value}`
  if (line.test(notes)) return notes.replace(line, () => text)
  // A new field goes below the ones at the top, or under the title when there are none.
  const top = /^## /m.exec(notes)?.index ?? notes.length
  const last = [...notes.slice(0, top).matchAll(/^- [A-Z][a-z]+:.*$/gm)].at(-1)
  const at = last ? last.index + last[0].length : 0
  return last ? `${notes.slice(0, at)}\n${text}${notes.slice(at)}` : notes.replace(/^# .*$/m, title => `${title}\n\n${text}`)
}

export function openStep(notes: string): Step | null {
  const raw = body(unix(notes), OPEN)
  if (!raw || /^\(?(none|nothing|-)\b[^\n]*\)?$/i.test(raw)) return null
  const message = FENCE.exec(raw)?.[1]?.trim() ?? ''
  const text = oneLine(raw.replace(FENCE, '').replace(/^\s*-?\s*\d{4}-\d{2}-\d{2}:\s*/, ''))
  if (!text) return null
  const [, before, done] = /^(.*?)\s*Done when:?\s*(.*)$/i.exec(text) ?? [null, text, '']
  return { text: before || text, done: done ?? '', message }
}

/** Facts about where the project stands, and the day they were checked, or "". */
export function statusOf(notes: string): { checked: string; facts: string[] } {
  const text = body(unix(notes), STATUS)
  return { checked: /^Checked (\d{4}-\d{2}-\d{2})/m.exec(text)?.[1] ?? '', facts: [...text.matchAll(/^- (.+)$/gm)].map(([, fact]) => fact!.trim()) }
}

const numberIn = (notes: string, name: string) => {
  const found = new RegExp(`^- ${name}: *(\\d+)`, 'm').exec(unix(notes))?.[1]
  return found === undefined ? null : Number(found)
}

/** What really happened so far. Steps and people are counted in the notes, not estimated. */
export function progressOf(notes: string) {
  const lines = (name: string) => body(unix(notes), name).split('\n').filter(line => /^- \d{4}-\d{2}-\d{2}/.test(line))
  return {
    rung: rungOf(notes),
    done: lines(PAST).filter(line => /[\s:](not done|done|skipped|replaced by a newer step)[.,]/.exec(line)?.[1] === 'done').length,
    heard: lines(SAID).length,
    users: numberIn(notes, 'Users'),
    paying: numberIn(notes, 'Paying'),
  }
}

export const rungOf = (notes: string) => Number(/^- Rung: *(\d)/m.exec(unix(notes))?.[1] ?? 0)

/** Whether the person said they sent the open step, so every screen can ask what came back instead. */
export const isSent = (notes: string) => /^- Sent: *\d/m.test(unix(notes))

export const markSent = (current: string, sentOn: string | null) => {
  const notes = unix(current).replace(/^- Sent:.*\n/m, '')
  return sentOn ? setField(notes, 'Sent', sentOn) : notes
}

/** The day the open step was given, or "". */
export const openDate = (notes: string) => /\d{4}-\d{2}-\d{2}/.exec(body(unix(notes), OPEN))?.[0] ?? ''

export const sameStep = (a: Step | null, b: Step | null) => JSON.stringify(a) === JSON.stringify(b)

/** Adds what people said, leaving out entries the notes already hold for the same person. */
export function addSaid(current: string, said: Said, today: string) {
  const notes = unix(current)
  const known = new Set(body(notes, SAID).split('\n').map(line => line.replace(/^- \d{4}-\d{2}-\d{2}, /, '').trim()))
  const lines = said.map(({ who, what }) => `${clean(who)}: ${clean(what)}`).filter(line => !known.has(line))
  return addLines(notes, SAID, lines.map(line => `- ${today}, ${line}`))
}

/** The newest facts take the place of the old ones, above the open step where the person sees them. */
function setStatus(notes: string, facts: string[], today: string) {
  if (facts.length === 0) return notes
  const open = section(notes, OPEN)
  const ready = section(notes, STATUS) || !open ? notes : notes.slice(0, open.from).replace(/## [^\n]*\n$/, heading => `## ${STATUS}\n\n${heading}`) + notes.slice(open.from)
  return replaceBody(ready, STATUS, [`Checked ${today}.`, '', ...facts.map(fact => `- ${fact}`)].join('\n'))
}

/**
 * One version out of two that were changed apart. `base` is what both had before. The step in `theirs` wins when it is new,
 * and nothing people said and no past step is lost from either.
 */
export function mergeNotes(base: string, mine: string, theirs: string): string {
  const [old, here, there] = [unix(base), unix(mine), unix(theirs)]
  if (here === there || here === old) return there
  if (there === old) return here
  const isTheirs = !sameStep(openStep(there), openStep(old)) || sameStep(openStep(here), openStep(old))
  const [top, other] = isTheirs ? [there, here] : [here, there]
  return [SAID, PAST].reduce((notes, name) => {
    const known = new Set([...body(old, name).split('\n'), ...body(notes, name).split('\n')])
    return addLines(notes, name, body(other, name).split('\n').filter(line => line.trim() && !known.has(line)))
  }, top)
}

export function applyChange(current: string | null, change: Change, today: string): string {
  let notes = markSent(current ?? EMPTY, null)
  const before = openStep(notes)
  notes = setField(notes, 'Rung', change.rung ? `${change.rung}, ${clean(change.rungReason)}` : '')
  notes = setField(notes, 'For', clean(change.audience))
  notes = setField(notes, 'Built', clean(change.built))
  notes = setField(notes, 'Users', change.users >= 0 ? String(change.users) : '')
  notes = setField(notes, 'Paying', change.paying >= 0 ? String(change.paying) : '')
  notes = setStatus(notes, change.status.map(clean).filter(Boolean), today)
  notes = addSaid(notes, change.said, today)
  const { text, done, message } = change.step
  // An open step never vanishes without a trace, also when the answer was about another one.
  const isReplaced = change.outcome === 'none' && before?.text !== oneLine(text)
  if (before && (change.outcome !== 'none' || isReplaced)) {
    const outcome = isReplaced ? 'replaced by a newer step' : change.outcome
    notes = addLines(notes, PAST, [`- ${today}: ${before.text} ${outcome}. ${clean(change.outcomeNote)}`.trim()])
  }
  const fence = message ? `\n\n\`\`\`\n${unix(message).replace(/```/g, "'''").trim()}\n\`\`\`` : ''
  return replaceBody(notes, OPEN, `${today}: ${oneLine(text)}${done ? ` Done when: ${oneLine(done)}` : ''}${fence}`)
}
