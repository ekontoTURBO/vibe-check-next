// Shows today's step in one row above the prompt. The row opens in place for the whole exchange,
// so the person's coding conversation is never touched.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Phase, Step, View } from '../types'
import { parseReply, request, rules, SCHEMA } from './coach'
import { addSaid, applyChange, openStep, sameStep } from './journey'
import type { Change, Said } from './journey'

const NOTES = '.vibe-check/journey.md'
const IGNORE = '.vibe-check/.gitignore'
const PROJECT_FILES = ['README.md', 'readme.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'pubspec.yaml', 'index.html']
const CHECK_EVERY = 4000
const MAX_ANSWER = 8000
const GIT_WARNING =
  'Your notes were not hidden from git until now. If you use git, run "git rm -r --cached .vibe-check" and commit. Older commits can still hold them.'

const view = atom({ plugin: 'vibe-check', key: 'view' } as const, { kind: 'loading' }, { shape: 'view-1' })
const phase = atom({ plugin: 'vibe-check', key: 'phase' } as const, { kind: 'idle' }, { shape: 'phase-1' })
const talk = atom({ plugin: 'vibe-check', key: 'talk' } as const, [], { shape: 'talk-1' })
const note = atom({ plugin: 'vibe-check', key: 'note' } as const, '', { shape: 'note-1' })
const isOpen = atom({ plugin: 'vibe-check', key: 'isOpen' } as const, false, { shape: 'open-1' })
const isHidden = atom({ plugin: 'vibe-check', key: 'isHidden' } as const, false, { shape: 'hidden-1' })

type Engine = EngineInterface

export const cut = (text: string, room: number) => (text.length <= room ? text : `${text.slice(0, Math.max(1, room - 1)).trimEnd()}…`)


// Set at every session start and reload, before anything is drawn.
let cwd = ''
let seen: number | undefined
let row = ''
// Claude can change folders during a session, so every path starts at the folder it was opened in.
const at = (file: string) => `${cwd}/${file}`
const readOr = async ($: Engine, file: string) => ((await $.fs.exists(at(file))) ? await $.fs.read(at(file)) : null)
const plain = (path: string) => path.replaceAll('\\', '/').toLowerCase()
const trustKey = () => `step:${cwd}`
const offKey = () => `off:${cwd}`

const trust = ($: Engine, step: Step | null) => $.store.set(trustKey(), JSON.stringify(step))

// The notes are the single source of truth: every terminal in this project reads the same file.
async function refresh($: Engine, isForced = false) {
  const hasNotes = await $.fs.exists(at(NOTES))
  const version = hasNotes ? (await $.fs.stat(at(NOTES))).mtimeMs : 0
  // Looked at again even when the notes did not change: a step waiting to be recognised, because the terminal that
  // wrote it may record that a moment later, and an empty folder, because an app may appear in it.
  if (!isForced && version === seen && !['unknown', 'off'].includes((await read($, view)).kind)) return
  seen = version
  let next: View
  if (hasNotes) {
    const step = openStep(await $.fs.read(at(NOTES)))
    const trusted = await $.store.get(trustKey())
    // Notes can arrive with a downloaded project, so nothing from notes that were not written here is shown or used as ours.
    if (step === null) next = trusted ? { kind: 'between' } : { kind: 'unknown', step }
    else next = { kind: trusted === JSON.stringify(step) ? 'step' : 'unknown', step }
  } else if (await $.store.get(offKey())) {
    next = { kind: 'off' }
  } else {
    const found = await Promise.all(PROJECT_FILES.map(file => $.fs.exists(at(file))))
    next = { kind: found.some(Boolean) ? 'new' : 'off' }
  }
  if (JSON.stringify(next) !== JSON.stringify(await read($, view))) await update($, note, () => '')
  await update($, view, () => next)
}

async function projectFacts($: Engine) {
  const parts: string[] = []
  for (const file of PROJECT_FILES) {
    // A file that cannot be read, or a huge one, must not stop the person from getting a step.
    const text = await $.fs.read(at(file), { length: 20_000 }).catch(() => '')
    if (text && !parts.some(part => part.includes(text.slice(0, 200)))) parts.push(`--- ${file}\n${text.slice(0, 5000)}`)
  }
  return parts.join('\n\n').slice(0, 12000)
}

async function hideFromGit($: Engine, hadNotes: boolean) {
  const current = await readOr($, IGNORE)
  if (current?.split(/\r?\n/).some(line => line.trim() === '*')) return ''
  await $.fs.write(at(IGNORE), current ? `${current.trimEnd()}\n*\n` : '*\n')
  return hadNotes ? GIT_WARNING : ''
}

/** What people said is kept at once, even when a question comes before the next step. */
async function saveSaid($: Engine, said: Said, today: string) {
  let warning = ''
  for (let attempt = 0; attempt < 3 && said.length > 0 && (await $.fs.exists(at(NOTES))); attempt += 1) {
    const { version } = await $.fs.stat(at(NOTES))
    const text = addSaid(await $.fs.read(at(NOTES)), said, today)
    warning ||= await hideFromGit($, true)
    if (version === undefined) await $.fs.write(at(NOTES), text)
    else if (!(await $.fs.write(at(NOTES), text, { ifVersion: version })).isSet) continue
    break
  }
  return warning
}

/** Writes only if nobody else changed the notes meanwhile. Answers false when another terminal got there first. */
async function save($: Engine, change: Change, started: Step | null, today: string) {
  let warning = ''
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const hasNotes = await $.fs.exists(at(NOTES))
    const version = hasNotes ? (await $.fs.stat(at(NOTES))).version : 0
    const current = hasNotes ? await $.fs.read(at(NOTES)) : null
    if (!sameStep(current === null ? null : openStep(current), started)) return { isSaved: false, warning }
    warning ||= await hideFromGit($, hasNotes)
    const text = applyChange(current, change, today)
    if (version === undefined) await $.fs.write(at(NOTES), text)
    else if (!(await $.fs.write(at(NOTES), text, { ifVersion: version })).isSet) continue
    // The notes are saved by now. If this fails, the row only asks whether the step is theirs.
    await trust($, openStep(text)).catch(() => undefined)
    return { isSaved: true, warning }
  }
  return { isSaved: false, warning }
}

const fail = ($: Engine, reason: string) => update($, phase, (): Phase => ({ kind: 'failed', reason }))

async function ask($: Engine) {
  if ((await read($, phase)).kind === 'thinking') return
  await update($, phase, (): Phase => ({ kind: 'thinking' }))
  try {
    const now = new Date(await $.clock.now())
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const system = rules(await $.fs.read(`${$.plugin.root}/skills/next/SKILL.md`))
    const project = await projectFacts($)
    // When another terminal saved first, the same answer is worked out again on top of the newer notes, so neither is lost.
    let warning = ''
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const notes = await readOr($, NOTES)
      const result = await $.model.complete({
        model: 'sonnet',
        system,
        prompt: request({ today, project, notes, talk: await read($, talk) }),
        schema: SCHEMA,
        maxTokens: 3000,
        timeoutMs: 90_000,
      })
      const reply = result.isAnswered ? parseReply(result.text) : null
      if (!reply) return await fail($, 'No answer this time. Your notes are unchanged.')
      if ('question' in reply) {
        warning ||= await saveSaid($, reply.said, today)
        await update($, note, () => [reply.say, warning].filter(Boolean).join('\n\n'))
        await update($, phase, (): Phase => ({ kind: 'asking', question: reply.question }))
        return
      }
      const saved = await save($, reply.change, notes === null ? null : openStep(notes), today)
      warning ||= saved.warning
      if (!saved.isSaved) continue
      await update($, talk, () => [])
      await refresh($, true)
      await update($, note, () => [reply.say, warning].filter(Boolean).join('\n\n'))
      await update($, phase, (): Phase => ({ kind: 'idle' }))
      return
    }
    await fail($, ['Another terminal is changing your notes. Your answer is kept here.', warning].filter(Boolean).join('\n\n'))
  } catch {
    await fail($, 'Something went wrong. Your answer is kept here.')
  }
}

/** Runs on its own: a button press has ten seconds to finish, and an answer can take longer. */
function think($: Engine) {
  void ask($).then(() => focusReply($)).catch(() => undefined)
}

async function answer($: Engine, question: string, text: string) {
  if (!text.trim() || (await read($, phase)).kind === 'thinking') return
  if (text.trim().length > MAX_ANSWER) $.ui.toast('That was long, so only the first part was used.')
  await update($, talk, list => [...(list ?? []), { question, answer: text.trim().slice(0, MAX_ANSWER) }].slice(-6))
  think($)
}

/** Puts the cursor in the answer field, but only if the person is already using the row, never while they type code. */
const focusReply = ($: Engine) => $.ui.focus({ requestId: row, key: 'reply' })

async function open($: Engine) {
  await update($, isOpen, () => true)
  await focusReply($)
}

async function close($: Engine) {
  await update($, isOpen, () => false)
  await update($, note, () => '')
}

async function start($: Engine) {
  await update($, isOpen, () => true)
  think($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    cwd = e.cwd
    if (e.isInteractive) {
      await $.command.register({ name: 'step', description: "Show today's step to your first user" })
      // A reload in the middle of a request must not leave the row waiting forever.
      await update($, phase, (now): Phase => (now.kind === 'thinking' ? { kind: 'idle' } : now))
      await refresh($, true)
      $.clock.every(CHECK_EVERY, () => refresh($))
    }
    return next(e)
  })

  on('command.run', { command: 'step' }, async $ => {
    await refresh($, true)
    await update($, isHidden, () => false)
    await update($, isOpen, () => true)
    return { text: 'Your step is open above the prompt.' }
  })

  // The /next skill writes the notes from the chat; a step this session wrote itself is trusted.
  on('tool.call', async ($, e, next) => {
    if (e.tool !== 'Write' && e.tool !== 'Edit') return next(e)
    const path = plain(String(e.file_path))
    if (path !== NOTES && path !== plain(at(NOTES))) return next(e)
    const before = await readOr($, NOTES)
    const result = await next(e)
    const after = await readOr($, NOTES)
    // Only a step that this very change wrote is ours: editing another line does not vouch for the step beside it.
    const isWritten = !result.deny && !result.isError && after !== null
    if (isWritten && (before === null || !sameStep(openStep(before), openStep(after)))) await trust($, openStep(after))
    await refresh($, true)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, view)
    const state = await read($, phase)
    const said = await read($, note)
    const hidden = await read($, isHidden)
    const opened = await read($, isOpen)
    if (e.props.hasSurvey || hidden || now.kind === 'loading' || (now.kind === 'off' && !opened)) return next(e)

    row = e.requestId
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const isTerminal = e.surface === 'terminal'
    const width = Math.min(e.props.bodyColumns, 90)
    const keys = isTerminal && e.props.isFocused === false ? 'ctrl+x tab' : ''

    if (!opened) {
      const line = (label: string, text: string, button: string, press: () => Promise<unknown>) => {
        const hint = e.props.bodyColumns >= 90 ? keys : ''
        const room = e.props.bodyColumns - label.length - button.length - hint.length - 16
        return (
          <Box gap="sm">
            <Text color="claude" bold>{label}</Text>
            <Text dimColor={!e.props.isWorking}>{cut(text, Math.max(12, room))}</Text>
            <Button key="open" label={button} onPress={press} />
            <Button key="hide" label="Hide" dimColor plain onPress={async () => {
              await update($, isHidden, () => true)
              $.ui.toast('Hidden here. Type /step to bring it back.')
            }} />
            {hint && <Text dimColor>{hint}</Text>}
          </Box>
        )
      }
      if (state.kind === 'thinking') return line('Vibe Check', 'finding your next step…', 'Open', () => open($))
      if (state.kind === 'asking') return line('Vibe Check', state.question, 'Answer', () => open($))
      if (now.kind === 'step') return line(e.props.isWorking ? 'While Claude works' : 'Today', now.step.text, 'Open', () => open($))
      if (now.kind === 'unknown') return line('Vibe Check', 'found saved notes in this project', 'Look', () => open($))
      if (now.kind === 'between') return line('Vibe Check', 'ready for your next step?', 'Yes', () => start($))
      return line('Vibe Check', 'built something? get your first user', 'Start', () => start($))
    }

    const shut = <Button key="close" label="Close" onPress={() => close($)} />
    const intro = said ? <Text>{said}</Text> : null
    const hint = keys ? <Text dimColor>{`${keys} to use this`}</Text> : null

    if (state.kind === 'thinking') {
      return <Box width={width} gap="sm"><Text color="claude" bold>Vibe Check</Text><Text dimColor>finding your next step… you can keep coding</Text>{shut}</Box>
    }
    // Shown above the current step, which stays usable without a connection.
    const trouble = state.kind === 'failed' ? (
      <Box gap="sm"><Text color="warning">{state.reason}</Text><Button key="retry" label="Try again" onPress={() => think($)} /></Box>
    ) : null
    if (state.kind === 'asking') {
      return (
        <Box flexDirection="column" width={width}>
          {intro}
          <Text color="claude" bold>{state.question}</Text>
          <Input key="reply" autoFocus placeholder="Type your answer, then Enter" submitLabel="send" onSubmit={text => answer($, state.question, text)} />
          <Box gap="sm">{shut}{hint}</Box>
        </Box>
      )
    }
    if (now.kind === 'unknown') {
      return (
        <Box flexDirection="column" width={width}>
          <Text>These notes were not written here, or were changed since. All of them: .vibe-check/journey.md</Text>
          {now.step && <Text dimColor>{`Step: ${now.step.text}`}</Text>}
          {now.step?.message && <Text dimColor>{`Message: ${now.step.message}`}</Text>}
          {now.step?.done && <Text dimColor>{`Done when: ${now.step.done}`}</Text>}
          <Text>Are they yours? If you do not recognise them, do not follow them.</Text>
          <Box gap="sm">
            <Button key="ignore" label="No, ignore it" variant="primary" onPress={async () => { await update($, isHidden, () => true); await close($) }} />
            <Button key="mine" label="Yes, they're mine" onPress={async () => { await trust($, now.step); await refresh($, true); await focusReply($) }} />
            {hint}
          </Box>
        </Box>
      )
    }
    if (now.kind !== 'step') {
      return (
        <Box flexDirection="column" width={width}>
          {trouble}
          <Text>You built something. Get the one next thing to do to get your first user.</Text>
          <Text dimColor>Claude reads your README, package file and index.html. Notes stay in .vibe-check/ and git is told to ignore them.</Text>
          <Box gap="sm">
            <Button key="start" label="Start" variant="primary" onPress={() => think($)} />
            <Button key="off" label="Not for this project" onPress={async () => { await $.store.set(offKey(), 'yes'); await close($); await refresh($, true) }} />
            {shut}
            {hint}
          </Box>
        </Box>
      )
    }

    const { step } = now
    const asked = `Last time: ${step.text} What happened?`
    const isRoomy = !isTerminal || e.props.maxRows >= 14
    return (
      <Box flexDirection="column" width={width}>
        {trouble}
        {intro}
        <Text><Text color="claude" bold>{'Today  '}</Text>{step.text}</Text>
        {step.message && (
          <Box borderStyle={isRoomy ? 'round' : undefined} borderDimColor paddingX={1}><Text>{step.message}</Text></Box>
        )}
        <Box gap="sm">
          {step.message && (
            <Button key="copy" label="Copy message" variant="primary" onPress={async press => {
              const { isCopied } = await $.ui.copy({ text: step.message, surface: press.surface })
              $.ui.toast(isCopied ? 'Copied. Now send it.' : 'Could not copy. Select the text instead.')
            }} />
          )}
          {step.done && <Text dimColor>{`Done when: ${step.done}`}</Text>}
        </Box>
        <Input key="reply" autoFocus placeholder="How did it go? They said…" submitLabel="send" onSubmit={text => answer($, asked, text)} />
        <Box gap="sm" flexWrap="wrap">
          <Button key="sent" label="Sent, no reply yet" onPress={() => answer($, asked, 'I sent it, no answer yet.')} />
          <Button key="not-done" label="Didn't do it" onPress={() => answer($, asked, "I didn't do it.")} />
          <Button key="other" label="Different step" onPress={() => answer($, asked, 'I want to skip this one. Give me a different step.')} />
          {shut}
          {hint}
        </Box>
      </Box>
    )
  })
}
