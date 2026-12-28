// Shows today's step in one row above the prompt. The row opens in place for the whole exchange,
// so the person's coding conversation is never touched.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mood, Phase, Phone, Pop, Step, View } from '../types'
import { parseReply, request, rules, SCHEMA, SCHEMA_WITH_SEARCH, searchIn } from './coach'
import { bigGlitch, drawPixels, smallGlitch } from './glitch'
import { addSaid, applyChange, hidesAll, isSent, openDate, openStep, rungOf, sameStep } from './journey'
import type { Change, Said } from './journey'
import { asCode, disconnect, LinkError, newLink, NOT_DELETED, SERVICE, showCode, sync, toCode } from './link'
import type { Link, Send } from './link'
import { asNudged, BUSY_FOR, nudge, SHOW_FOR } from './nudge'
import type { Moment } from './nudge'
import { lookUp, report, SCOUT } from './scout'
import { encode } from './vendor/qr.js'

const NOTES = '.vibe-check/journey.md'
const IGNORE = '.vibe-check/.gitignore'
const PROJECT_FILES = ['README.md', 'readme.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'pubspec.yaml', 'index.html']
/** Where people write down how it is going. Only these names, and only in the main folder and docs/. */
const STATUS_FILE = /^(status|metrics|progress|goals?|roadmap|todo|notes|changelog)\b[^/]*\.(md|txt)$/i
const MAX_STATUS_FILES = 6
const CHECK_EVERY = 4000
/** How often all terminals of one project together look for news from the phone. */
const SHARE_EVERY = 20_000
const PHONE = 'vibe-check-phone'
const MAX_ANSWER = 8000
const GIT_WARNING =
  'Your notes were not hidden from git until now. If you use git, run "git rm -r --cached .vibe-check" and commit. Older commits can still hold them.'

const view = atom({ plugin: 'vibe-check', key: 'view' } as const, { kind: 'loading' }, { shape: 'view-3' })
const phase = atom({ plugin: 'vibe-check', key: 'phase' } as const, { kind: 'idle' }, { shape: 'phase-1' })
const talk = atom({ plugin: 'vibe-check', key: 'talk' } as const, [], { shape: 'talk-1' })
const note = atom({ plugin: 'vibe-check', key: 'note' } as const, '', { shape: 'note-1' })
const mood = atom({ plugin: 'vibe-check', key: 'mood' } as const, 'idle', { shape: 'mood-1' })
const pop = atom({ plugin: 'vibe-check', key: 'pop' } as const, null, { shape: 'pop-1' })
const isMuted = atom({ plugin: 'vibe-check', key: 'isMuted' } as const, false, { shape: 'muted-1' })
const isOpen = atom({ plugin: 'vibe-check', key: 'isOpen' } as const, false, { shape: 'open-1' })
const phone = atom({ plugin: 'vibe-check', key: 'phone' } as const, { kind: 'off', trouble: '' }, { shape: 'phone-1' })
const isHidden = atom({ plugin: 'vibe-check', key: 'isHidden' } as const, false, { shape: 'hidden-1' })

type Engine = EngineInterface

/** Width of small Glitch, in columns. */
const SMALL = 9
/** Glitch and his bubble cover part of the chat for a moment, so they need a big window. Claude Code lends them 8 rows and 40 columns. */
const hasBubble = (window?: { columns: number; rows: number; isFullscreen?: boolean }) =>
  Boolean(window?.isFullscreen && window.columns >= 100 && window.rows >= 36)

export const cut = (text: string, room: number) => (text.length <= room ? text : `${text.slice(0, Math.max(1, room - 1)).trimEnd()}…`)


// Set at every session start and reload, before anything is drawn.
let cwd = ''
let seen: number | undefined
let row = ''
let busySince = 0
let mapsKey = ''
// Claude can change folders during a session, so every path starts at the folder it was opened in.
const at = (file: string) => `${cwd}/${file}`
const readOr = async ($: Engine, file: string) => ((await $.fs.exists(at(file))) ? await $.fs.read(at(file)) : null)
const plain = (path: string) => path.replaceAll('\\', '/').toLowerCase()
const trustKey = () => `step:${cwd}`
const offKey = () => `off:${cwd}`
const nudgeKey = () => `nudge:${cwd}`
const linkKey = () => `link:${cwd}`
const turnKey = () => `link-turn:${cwd}`
/** Codes whose box still has to be deleted. */
const goneKey = () => `link-gone:${cwd}`
const MUTE = 'isMuted'
const MET = 'hasMetGlitch'

const dayOf = (time: number) => {
  const now = new Date(time)
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const trust = ($: Engine, step: Step | null) => $.store.set(trustKey(), JSON.stringify(step))
/** Notes can arrive with a downloaded project, so nothing from notes that were not written here is shown, sent or shared as ours. */
const isOurs = async ($: Engine, notes: string) => (await $.store.get(trustKey())) === JSON.stringify(openStep(notes))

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
    const text = await $.fs.read(at(NOTES))
    const step = openStep(text)
    if (!(await isOurs($, text))) next = { kind: 'unknown', step }
    else next = step ? { kind: 'step', step, date: openDate(text), savedAt: version, isSent: isSent(text) } : { kind: 'between' }
  } else if (await $.store.get(offKey())) {
    next = { kind: 'off' }
  } else {
    const found = await Promise.all(PROJECT_FILES.map(file => $.fs.exists(at(file))))
    next = { kind: found.some(Boolean) ? 'new' : 'off' }
  }
  const shown = await read($, view)
  const stepOf = (one: View) => ('step' in one ? one.step : null)
  if (next.kind !== shown.kind || !sameStep(stepOf(next), stepOf(shown))) await update($, note, () => '')
  await update($, view, () => next)
}

async function popUp($: Engine, face: Mood, text: string) {
  if ((await read($, isOpen)) || (await read($, isHidden)) || (await $.store.get(MUTE))) return
  const until = (await $.clock.now()) + SHOW_FOR
  await update($, pop, (): Pop => ({ mood: face, text, until }))
}

/** One reminder at a time for the whole project: the terminal that records it first is the one that shows it. */
async function remind($: Engine, moment: Moment) {
  const now = await read($, view)
  // Once it is sent the phone asks what came back, and here the row says it.
  if (now.kind !== 'step' || now.isSent || (await read($, isOpen)) || (await read($, isHidden)) || (await $.store.get(MUTE))) return
  const time = await $.clock.now()
  const { value, version } = await $.store.get(nudgeKey(), { isVersioned: true })
  const due = nudge({
    now: time, today: dayOf(time), moment, step: now.step.text, date: now.date, savedAt: now.savedAt, last: asNudged(value),
  })
  if (due && (await $.store.set(nudgeKey(), due.next, { ifVersion: version })).isSet) await popUp($, 'idle', due.text)
}

/** Said once on each computer, the first time there is an app to help with. */
async function hello($: Engine) {
  if ((await read($, view)).kind !== 'new') return
  const { value, version } = await $.store.get(MET, { isVersioned: true })
  if (value || !(await $.store.set(MET, true, { ifVersion: version })).isSet) return
  await popUp($, 'happy', "Hi, I'm Glitch! Built something? I'll help you find your first user.")
}

async function tick($: Engine) {
  await refresh($)
  void share($).catch(() => undefined)
  const time = await $.clock.now()
  const shown = await read($, pop)
  if (shown && time >= shown.until) await update($, pop, () => null)
  if (busySince && time - busySince >= BUSY_FOR) await remind($, 'working')
}

async function projectFacts($: Engine) {
  const parts: string[] = []
  for (const file of PROJECT_FILES) {
    // A file that cannot be read, or a huge one, must not stop the person from getting a step.
    const text = await $.fs.read(at(file), { length: 20_000 }).catch(() => '')
    if (text && !parts.some(part => part.includes(text.slice(0, 200)))) parts.push(`--- ${file}\n${text.slice(0, 5000)}`)
  }
  const status = await statusFiles($)
  return [parts.join('\n\n').slice(0, 12000), ...status].filter(Boolean).join('\n\n')
}

/** What the project itself says about how it is going, newest file first, so a step does not start from what is long known. */
async function statusFiles($: Engine) {
  const found = await Promise.all(['', 'docs/'].map(async folder => {
    const entries = await $.fs.list(at(folder)).catch(() => [])
    return entries.filter(({ kind, isLink, name }) => kind === 'file' && !isLink && STATUS_FILE.test(name)).map(({ name, mtimeMs }) => ({ file: folder + name, mtimeMs }))
  }))
  const newest = found.flat().sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_STATUS_FILES)
  return Promise.all(newest.map(async ({ file, mtimeMs }) => {
    const text = await $.fs.read(at(file), { length: 40_000 }).catch(() => '')
    return text && `--- ${file} (last changed ${dayOf(mtimeMs)})\n${text.slice(0, 8000)}`
  }))
}

const send = ($: Engine): Send => async (method, headers, body) => {
  const { status, text } = await $.http.fetch(`${SERVICE}/box`, { method, headers: { ...headers, 'content-type': 'text/plain' }, body, timeoutMs: 15_000, redirect: 'manual' })
  return { status, text }
}
const nonce = () => crypto.getRandomValues(new Uint8Array(24))
const tell = ($: Engine, kind: Phone['kind'], trouble = '') => update($, phone, (): Phone => ({ kind, trouble }))

/** One round with the phone. Only notes that were written here are shared, and what comes back is joined, never pasted over. */
async function share($: Engine, isForced = false) {
  const { value, version: first } = await $.store.get(linkKey(), { isVersioned: true })
  const link = value as Link | undefined
  const isGone = Boolean(await $.store.get(goneKey()))
  if (!link && !isGone) {
    if (!['off', 'ended'].includes((await read($, phone)).kind)) await tell($, 'off')
    return
  }
  if (!isGone && !['step', 'between'].includes((await read($, view)).kind)) return
  const turn = await $.store.get(turnKey(), { isVersioned: true })
  const time = await $.clock.now()
  if (!isForced && time - Number(turn.value ?? 0) < SHARE_EVERY) return
  if (!(await $.store.set(turnKey(), time, { ifVersion: turn.version })).isSet && !isForced) return
  if (isGone) await sweep($)
  if (!link || !['step', 'between'].includes((await read($, view)).kind)) return
  let version = first
  const keep = async (next: Link) => {
    const kept = await $.store.set(linkKey(), next, { ifVersion: version })
    version = kept.version
    return kept.isSet
  }
  try {
    const { version: file } = await $.fs.stat(at(NOTES))
    const mine = await $.fs.read(at(NOTES))
    if (!(await isOurs($, mine))) return await refresh($, true)
    const result = await sync({ link, mine, name: cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? '', isPhone: false, send: send($), nonce, keep })
    if (result.kind === 'stopped') return
    if (result.kind === 'ended') {
      await $.store.delete(linkKey(), { ifVersion: version })
      return await tell($, 'ended')
    }
    if (result.notes !== mine) {
      const warning = await hideFromGit($, true)
      if (file === undefined) await $.fs.write(at(NOTES), result.notes)
      else if (!(await $.fs.write(at(NOTES), result.notes, { ifVersion: file })).isSet) {
        await keep({ ...result.link, base: mine })
        return
      }
      await trust($, openStep(result.notes))
      await refresh($, true)
      if (warning) await update($, note, () => warning)
    }
    if (!(await keep(result.link)) && !(await $.store.get(linkKey()))) {
      // Disconnected while this was on its way: what was just sent must not stay there.
      await toDelete($, link.code)
      return await sweep($)
    }
    await tell($, result.link.isPhoneHere ? 'on' : 'waiting')
  } catch (error) {
    await tell($, link.isPhoneHere ? 'on' : 'waiting', error instanceof LinkError ? error.message : 'Our server cannot be reached right now. It tries again by itself.')
  }
}

const toDelete = async ($: Engine, code: string) => $.store.set(goneKey(), [...new Set([...(((await $.store.get(goneKey())) as string[] | undefined) ?? []), code])])

/** Deletes the boxes the person disconnected from, and tries again later when our server cannot be reached. */
async function sweep($: Engine) {
  const codes = ((await $.store.get(goneKey())) as string[] | undefined) ?? []
  const done: string[] = []
  for (const code of codes) if (await disconnect(code, send($))) done.push(code)
  // Another terminal may have added one meanwhile.
  const left = (((await $.store.get(goneKey())) as string[] | undefined) ?? []).filter(code => !done.includes(code))
  await (left.length ? $.store.set(goneKey(), left) : $.store.delete(goneKey()))
  if (!(await $.store.get(linkKey()))) await tell($, 'off', left.length ? NOT_DELETED : '')
}

async function connect($: Engine) {
  await tell($, 'working')
  const code = toCode(crypto.getRandomValues(new Uint8Array(20)))
  // Another terminal may have made one already: then that is the code to show.
  const { value, version } = await $.store.get(linkKey(), { isVersioned: true })
  if (!value) await $.store.set(linkKey(), newLink(code), { ifVersion: version })
  await share($, true)
}

async function unlink($: Engine) {
  const link = (await $.store.get(linkKey())) as Link | undefined
  if (link) await toDelete($, link.code)
  await $.store.delete(linkKey())
  await sweep($)
}

const showPhone = ($: Engine) => $.ui.open({ id: PHONE, title: 'Your phone', rows: 26, focus: true, closeOnEscape: true })

async function hideFromGit($: Engine, hadNotes: boolean) {
  const current = await readOr($, IGNORE)
  if (hidesAll(current)) return ''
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

/** Another terminal saves the notes first and says a moment later that they are ours. */
async function isOursSoon($: Engine, notes: string) {
  await $.clock.sleep(1000)
  return isOurs($, notes)
}

async function ask($: Engine) {
  if ((await read($, phase)).kind === 'thinking') return
  await update($, phase, (): Phase => ({ kind: 'thinking' }))
  try {
    const today = dayOf(await $.clock.now())
    const skill = await $.fs.read(`${$.plugin.root}/skills/next/SKILL.md`)
    const project = await projectFacts($)
    // When another terminal saved first, the same answer is worked out again on top of the newer notes, so neither is lost.
    let warning = ''
    // Looked up once for each step at most. Undefined until then.
    let found: string | undefined
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const notes = await readOr($, NOTES)
      if (notes !== null && !(await isOurs($, notes)) && !(await isOursSoon($, notes))) {
        await refresh($, true)
        return await fail($, 'Your notes were changed outside Vibe Check. Your answer is kept here.')
      }
      const canSearch = found === undefined
      const result = await $.model.complete({
        model: 'sonnet',
        system: rules(skill, { canSearch: true }),
        prompt: request({ today, project, notes, talk: await read($, talk), found }),
        schema: canSearch ? SCHEMA_WITH_SEARCH : SCHEMA,
        maxTokens: 3000,
        timeoutMs: 90_000,
      })
      const search = canSearch && result.isAnswered ? searchIn(result.text) : null
      if (search) {
        await update($, phase, (): Phase => ({ kind: 'thinking', isLooking: true }))
        found = await lookUp($, search, mapsKey).catch(() => '')
        await update($, phase, (): Phase => ({ kind: 'thinking' }))
        attempt -= 1
        continue
      }
      const reply = result.isAnswered ? parseReply(result.text) : null
      if (!reply) return await fail($, 'No answer this time. Your notes are unchanged.')
      if ('question' in reply) {
        warning ||= await saveSaid($, reply.said, today)
        await update($, note, () => [reply.say, warning].filter(Boolean).join('\n\n'))
        await update($, phase, (): Phase => ({ kind: 'asking', question: reply.question }))
        await popUp($, 'idle', 'I have one question for you.')
        return
      }
      const saved = await save($, reply.change, notes === null ? null : openStep(notes), today)
      warning ||= saved.warning
      if (!saved.isSaved) continue
      await update($, talk, () => [])
      await refresh($, true)
      await update($, note, () => [reply.say, warning].filter(Boolean).join('\n\n'))
      await update($, phase, (): Phase => ({ kind: 'idle' }))
      void share($, true).catch(() => undefined)
      const isFirstUser = reply.change.rung >= 4 && notes !== null && rungOf(notes) < 4
      const face: Mood = isFirstUser ? 'win' : reply.change.outcome === 'done' ? 'happy' : 'idle'
      await update($, mood, () => face)
      await popUp($, face, isFirstUser ? 'You have a first user! Your next step is ready.' : 'Your next step is ready.')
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
  await update($, pop, () => null)
  await focusReply($)
}

async function close($: Engine) {
  await update($, isOpen, () => false)
  await update($, note, () => '')
  await update($, mood, () => 'idle')
}

async function start($: Engine) {
  await update($, isOpen, () => true)
  await update($, pop, () => null)
  think($)
}

/** A QR code in half blocks, so it is square: one character shows two dots, one above the other. */
function drawCode(code: string) {
  const { data } = encode(code, { ecc: 'L', border: 2 })
  const dot = (y: number, x: number) => Boolean(data[y]?.[x])
  return Array.from({ length: Math.ceil(data.length / 2) }, (_, row) =>
    data.map((_, x) => { const [up, down] = [dot(row * 2, x), dot(row * 2 + 1, x)]; return up && down ? '█' : up ? '▀' : down ? '▄' : ' ' }).join(''))
}

export const register: Register = (on, options) => {
  mapsKey = typeof options.googleMapsKey === 'string' ? options.googleMapsKey.trim() : ''

  // Our helper is not offered to Claude, and what it finds goes to the row, not into the conversation.
  on('agent.offer', { agent: SCOUT }, () => ({ isOffered: false }))
  on('agent.report', { subagentType: SCOUT }, (_, e) => {
    report(e.agentId, e.status, e.text)
    return { consumed: 'shown in the Vibe Check row' }
  })

  on('session.start', async ($, e, next) => {
    cwd = e.cwd
    if (e.isInteractive) {
      await $.command.register({ name: 'step', description: "Show today's step to your first user" })
      await $.command.register({ name: 'phone', description: 'Have your step on your phone too' })
      // A reload in the middle of a request must not leave the row waiting forever.
      await update($, phase, (now): Phase => (now.kind === 'thinking' ? { kind: 'idle' } : now))
      await refresh($, true)
      const muted = Boolean(await $.store.get(MUTE))
      await update($, isMuted, () => muted)
      $.clock.every(CHECK_EVERY, () => tick($))
      // Glitch is a nicety: if he trips, the step still has to show.
      await hello($).then(() => remind($, 'start')).catch(() => undefined)
    }
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    if (e.status !== 'busy') busySince = 0
    else if (!busySince) busySince = await $.clock.now()
    return next(e)
  })

  on('command.run', { command: 'step' }, async $ => {
    await refresh($, true)
    await update($, isHidden, () => false)
    await update($, isOpen, () => true)
    await update($, pop, () => null)
    return { text: 'Your step is open above the prompt.' }
  })

  on('command.run', { command: 'phone' }, async $ => {
    await refresh($, true)
    await showPhone($)
    return { text: 'The phone panel is open.' }
  })

  on('ui.render', { component: 'Pane', requestId: PHONE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const { kind, trouble } = await read($, phone)
    const now = await read($, view)
    const link = (await $.store.get(linkKey())) as Link | undefined
    const code = link && asCode(link.code)
    const problem = trouble ? <Text color="warning">{trouble}</Text> : null
    if (!code) {
      const canShare = now.kind === 'step' || now.kind === 'between'
      return (
        <Box flexDirection="column" gap="sm">
          {kind === 'ended' && <Text color="warning">Your phone disconnected, or this was not used for 30 days.</Text>}
          <Text bold>Have your step on your phone too</Text>
          <Text>Your notes are locked on this computer before they leave it. Only your phone can open them, not us.</Text>
          {problem}
          <Text dimColor>The locked copy is on our server and is deleted 30 days after the last change, or when you disconnect.</Text>
          {canShare
            ? <Box><Button key="code" label={kind === 'working' ? 'One moment…' : 'Show the code'} variant="primary" autoFocus onPress={() => connect($)} /></Box>
            : <Text>Get your first step here before you connect a phone.</Text>}
        </Box>
      )
    }
    const bye = <Button key="bye" label="Disconnect" dimColor onPress={() => unlink($)} />
    if (link.isPhoneHere) {
      return (
        <Box flexDirection="column" gap="sm">
          <Text bold>Your phone is connected</Text>
          <Text>Your step and your notes are the same on both. Answer wherever you like.</Text>
          {problem}
          <Box>{bye}</Box>
        </Box>
      )
    }
    return (
      <Box flexDirection="column" gap="sm">
        <Text>In the Vibe Check app on your phone, choose "Connect my computer" and scan this.</Text>
        <Box flexDirection="column" mono>
          {drawCode(code).map(line => <Text color="#000000" backgroundColor="#ffffff">{line}</Text>)}
        </Box>
        <Text dimColor>{`Or type: ${showCode(code)}`}</Text>
        <Text dimColor>Anyone who sees this code can read your notes, so do not share it.</Text>
        {problem}
        <Box>{bye}</Box>
      </Box>
    )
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

  // Glitch himself: small beside the prompt, and standing on it when he has something to say.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const now = await read($, view)
    const state = await read($, phase)
    const popped = await read($, pop)
    const isAway = now.kind === 'loading' || now.kind === 'off' || (await read($, isHidden)) || (await read($, isOpen))
    if (isAway || e.props.maxColumns < SMALL || (e.viewport?.columns ?? 0) < 80) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    if (!popped || !hasBubble(e.viewport) || e.props.floatRows < 8) return drawPixels({ Box, Text }, smallGlitch(state.kind === 'thinking' ? 'load' : 'idle'))
    return (
      <Box width={SMALL} height={4}>
        <Box position="absolute" anchor="above" right={0} alignItems="center">
          <Box borderStyle="round" borderColor="#ff77b8" paddingX={1} width={Math.min(34, e.props.floatColumns - 16)}><Text>{popped.text}</Text></Box>
          {drawPixels({ Box, Text }, bigGlitch(popped.mood))}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, view)
    const state = await read($, phase)
    const said = await read($, note)
    const hidden = await read($, isHidden)
    const opened = await read($, isOpen)
    const face = await read($, mood)
    const muted = await read($, isMuted)
    const linked = await read($, phone)
    const popped = await read($, pop)
    if (e.props.hasSurvey || hidden || now.kind === 'loading' || (now.kind === 'off' && !opened)) return next(e)

    row = e.requestId
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const isTerminal = e.surface === 'terminal'
    const hasGlitch = e.props.bodyColumns >= 96 && e.props.maxRows >= 12
    const width = Math.min(e.props.bodyColumns - (hasGlitch ? 18 : 0), 90)
    const keys = isTerminal && e.props.isFocused === false ? 'ctrl+x tab' : ''

    if (!opened) {
      // Where Glitch has no room for his speech bubble, the row says it for him.
      const spoken = popped && !hasBubble(e.viewport) ? popped.text : ''
      const line = (title: string, about: string, button: string, press: () => Promise<unknown>) => {
        const [label, text] = spoken ? ['Glitch', spoken] : [title, about]
        const hint = e.props.bodyColumns >= 90 ? keys : ''
        const room = e.props.bodyColumns - label.length - button.length - hint.length - 16
        return (
          <Box gap="sm">
            <Text color="claude" bold>{label}</Text>
            <Text dimColor={!e.props.isWorking}>{cut(text, Math.max(12, room))}</Text>
            <Button key="open" label={button} onPress={press} />
            <Button key="hide" label="Hide" dimColor plain onPress={async () => {
              await update($, isHidden, () => true)
              await update($, pop, () => null)
              $.ui.toast('Hidden here. Type /step to bring it back.')
            }} />
            {hint && <Text dimColor>{hint}</Text>}
          </Box>
        )
      }
      if (state.kind === 'thinking') return line('Vibe Check', state.isLooking ? 'looking for real people and places…' : 'finding your next step…', 'Open', () => open($))
      if (state.kind === 'asking') return line('Vibe Check', state.question, 'Answer', () => open($))
      if (now.kind === 'step' && now.isSent) return line('Done', `Any answer yet? ${now.step.text}`, 'Open', () => open($))
      if (now.kind === 'step') return line(e.props.isWorking ? 'While Claude works' : 'Today', now.step.text, 'Open', () => open($))
      if (now.kind === 'unknown') return line('Vibe Check', 'found saved notes in this project', 'Look', () => open($))
      if (now.kind === 'between') return line('Vibe Check', 'ready for your next step?', 'Yes', () => start($))
      return line('Vibe Check', 'built something? get your first user', 'Start', () => start($))
    }

    const frame = (look: Mood, content: ReturnType<typeof drawPixels>) => (hasGlitch ? <Box gap="sm">{drawPixels({ Box, Text }, bigGlitch(look))}{content}</Box> : content)
    const shut = <Button key="close" label="Close" onPress={() => close($)} />
    const intro = said ? <Text>{said}</Text> : null
    const hint = keys ? <Text dimColor>{`${keys} to use this`}</Text> : null

    if (state.kind === 'thinking') {
      return frame('load', <Box width={width} gap="sm"><Text color="claude" bold>Vibe Check</Text><Text dimColor>{state.isLooking ? 'looking on the web for real people and places… about a minute, you can keep coding' : 'finding your next step… you can keep coding'}</Text>{shut}</Box>)
    }
    // Shown above the current step, which stays usable without a connection.
    const trouble = state.kind === 'failed' ? (
      <Box gap="sm"><Text color="warning">{state.reason}</Text><Button key="retry" label="Try again" onPress={() => think($)} /></Box>
    ) : null
    if (state.kind === 'asking') {
      return frame('idle', (
        <Box flexDirection="column" width={width}>
          {intro}
          <Text color="claude" bold>{state.question}</Text>
          <Input key="reply" autoFocus placeholder="Type your answer, then Enter" submitLabel="send" onSubmit={text => answer($, state.question, text)} />
          <Box gap="sm">{shut}{hint}</Box>
        </Box>
      ))
    }
    if (now.kind === 'unknown') {
      return (
        <Box flexDirection="column" width={width}>
          <Text>These notes were not written here, or were changed since. All of them: .vibe-check/journey.md</Text>
          {now.step && <Text dimColor>{`Step: ${now.step.text}`}</Text>}
          {now.step?.about && <Text dimColor>{`About: ${now.step.about}`}</Text>}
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
      return frame(trouble ? 'sad' : 'happy', (
        <Box flexDirection="column" width={width}>
          {trouble}
          <Text>You built something. Get the one next thing to do to get your first user.</Text>
          <Text dimColor>Claude reads your README, package file, index.html and status files like TODO.md. Notes stay in .vibe-check/ and git is told to ignore them.</Text>
          <Box gap="sm">
            <Button key="start" label="Start" variant="primary" onPress={() => think($)} />
            <Button key="off" label="Not for this project" onPress={async () => { await $.store.set(offKey(), 'yes'); await close($); await refresh($, true) }} />
            {shut}
            {hint}
          </Box>
        </Box>
      ))
    }

    const { step } = now
    const asked = `Last time: ${step.text} What happened?`
    const isRoomy = !isTerminal || e.props.maxRows >= 14
    return frame(trouble ? 'sad' : face, (
      <Box flexDirection="column" width={width}>
        {trouble}
        {intro}
        <Text><Text color="claude" bold>{'Today  '}</Text>{step.text}</Text>
        {step.about && <Text dimColor>{step.about}</Text>}
        {step.message && (
          <Box borderStyle={isRoomy ? 'round' : undefined} borderDimColor paddingX={1}><Text>{step.message}</Text></Box>
        )}
        <Box gap="sm">
          {step.message && (
            <Button key="copy" label="Copy message" variant="primary" onPress={async press => {
              const { isCopied } = await $.ui.copy({ text: step.message, surface: press.surface })
              $.ui.toast(isCopied ? 'Copied.' : 'Could not copy. Select the text instead.')
            }} />
          )}
          {step.done && <Text dimColor>{`Done when: ${step.done}`}</Text>}
        </Box>
        <Input key="reply" autoFocus placeholder="How did it go? They said…" submitLabel="send" onSubmit={text => answer($, asked, text)} />
        <Box gap="sm" flexWrap="wrap">
          <Button key="sent" label="Did it, no answer yet" onPress={() => answer($, asked, 'I did it, no answer yet.')} />
          <Button key="not-done" label="Didn't do it" onPress={() => answer($, asked, "I didn't do it.")} />
          <Button key="other" label="Different step" onPress={() => answer($, asked, 'I want to skip this one. Give me a different step.')} />
          {shut}
          <Button key="phone" plain dimColor label={linked.kind !== 'on' ? 'Connect phone' : linked.trouble ? 'Phone: not in step' : 'Phone: connected'} onPress={() => showPhone($)} />
          <Button key="mute" plain dimColor label={muted ? 'Pop-ups: off' : 'Pop-ups: on'} onPress={async () => {
            await $.store.set(MUTE, !muted)
            await update($, isMuted, () => !muted)
          }} />
          {hint}
        </Box>
      </Box>
    ))
  })
}
