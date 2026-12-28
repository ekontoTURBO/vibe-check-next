// Shares the notes between this computer and the person's phone through a box on our server.
// The code they scan is the only key: the server sees an address it cannot connect to anyone, and text it cannot read.
import { mergeNotes } from './journey'
import { sha256, xchacha20poly1305 } from './vendor/locks.js'

export const SERVICE = 'https://api.vibecheck.cognitra.pl'
/** Our server refuses more than this. */
export const MAX_SEALED = 64 * 1024

/** What the box holds, once it is opened. */
export type Shared = { name: string; notes: string; isPhoneHere: boolean; count: number }
/**
 * What each side remembers: the notes both sides had last, and which version of the box that was.
 * `count` goes up with every save, so an old box that is put back is noticed. `pending` is a save whose answer has not come yet:
 * what was sent, and the notes here at that moment.
 */
export type Link = { code: string; base: string; version: string; isPhoneHere: boolean; count: number; pending?: { sent: string; mine: string } }
export const newLink = (code: string): Link => ({ code, base: '', version: '', isPhoneHere: false, count: 0 })
export type Answer = { status: number; text: string }
/** One request to our server. The box goes in a header, because addresses end up in logs. */
export type Send = (method: 'GET' | 'PUT' | 'DELETE', headers: Record<string, string>, body?: string) => Promise<Answer>

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const MARK = 'VC1:'
const NONCE = 24
const utf8 = new TextEncoder()

/** 20 random bytes as a code to scan or type. */
export function toCode(random: Uint8Array): string {
  if (random.length !== 20) throw new Error('A code needs 20 random bytes.')
  let bits = ''
  for (const byte of random) bits += byte.toString(2).padStart(8, '0')
  return MARK + bits.replace(/.{5}/g, five => LETTERS[parseInt(five, 2)]!)
}

/** The code in what was scanned or typed, or null. Spaces, line breaks and small letters are fine. */
export function asCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '')
  const letters = code.startsWith(MARK) ? code.slice(MARK.length) : code
  return /^[A-Z2-7]{32}$/.test(letters) ? MARK + letters : null
}

/** Groups of four, for reading aloud and typing. */
export const showCode = (code: string) => code.slice(MARK.length).replace(/.{4}(?=.)/g, '$& ')

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
/** Two values that say nothing about each other, so knowing the box does not help to open it. */
const derive = (code: string, use: string) => sha256(utf8.encode(`vibe-check ${use} ${code}`))
export const boxOf = (code: string) => hex(derive(code, 'box'))

function toText(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}
const toBytes = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0))

export function seal(shared: Shared, code: string, nonce: Uint8Array): string {
  const locked = xchacha20poly1305(derive(code, 'key'), nonce, utf8.encode(boxOf(code))).encrypt(utf8.encode(JSON.stringify(shared)))
  const all = new Uint8Array(nonce.length + locked.length)
  all.set(nonce)
  all.set(locked, nonce.length)
  return toText(all)
}

/** Null when it was not locked with this code, or was changed on the way. */
export function unseal(sealed: string, code: string): Shared | null {
  try {
    const all = toBytes(sealed)
    const open = xchacha20poly1305(derive(code, 'key'), all.subarray(0, NONCE), utf8.encode(boxOf(code))).decrypt(all.subarray(NONCE))
    const value = JSON.parse(new TextDecoder().decode(open)) as Partial<Shared> | null
    if (typeof value?.notes !== 'string') return null
    return { name: typeof value.name === 'string' ? value.name.slice(0, 80) : '', notes: value.notes, isPhoneHere: value.isPhoneHere === true, count: Number.isSafeInteger(value.count) ? value.count! : 0 }
  } catch {
    return null
  }
}

/** Something the person can read. */
export class LinkError extends Error {}

export type Result =
  /** The other side disconnected, or nobody used the box for a month. */
  | { kind: 'ended' }
  /** The person disconnected here meanwhile, or another terminal took over. Nothing was sent. */
  | { kind: 'stopped' }
  /**
   * `notes` is what both sides should hold now. Remember `link` once those notes are saved here. If they changed here meanwhile,
   * remember it with the notes this round started from as its `base`, and the next round joins the rest.
   */
  | { kind: 'synced'; notes: string; name: string; link: Link }

const BUSY = 'The connection between your phone and computer is not working right now. It tries again by itself.'

/**
 * One round: get the box, join both sides, send what is new. Safe to repeat and to run twice at once,
 * because the server only accepts a save that names the version it replaces.
 */
export async function sync(input: {
  link: Link
  /** The notes here, or null on a phone that has just scanned the code. Then nothing is sent yet. */
  mine: string | null
  name: string
  isPhone: boolean
  send: Send
  nonce(): Uint8Array
  /** Remembers the link before something is sent, so a lost answer does no harm. False when the link is no longer there. */
  keep(link: Link): Promise<boolean>
}): Promise<Result> {
  const { link, mine, isPhone, send } = input
  const { code } = link
  const headers = { 'x-box': boxOf(code) }
  let { pending } = link
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const got = await send('GET', headers)
    // Only 410 says the box is gone. Any other trouble passes.
    if (got.status !== 200 && got.status !== 410) throw new LinkError(BUSY)
    const box = got.status === 200 ? (JSON.parse(got.text) as { version: string; sealed: string }) : null
    // Only a computer opens a new box. A box that was there and is gone was closed on purpose, so it is not filled again.
    if (!box && (link.version || isPhone)) return { kind: 'ended' }
    const theirs = box ? unseal(box.sealed, code) : null
    if (box && !theirs) throw new LinkError('What came from the other side could not be opened. Disconnect and connect again.')
    if (theirs && theirs.count < link.count) throw new LinkError('An older copy of your notes came back, so nothing was changed. Disconnect and connect again.')
    // Our own last save, whose answer got lost, is not news from the other side.
    const base = theirs && pending && theirs.notes === pending.sent ? pending.mine : link.base
    const notes = !theirs ? mine ?? '' : mine === null ? theirs.notes : mergeNotes(base, mine, theirs.notes)
    const isPhoneHere = (isPhone && mine !== null) || Boolean(theirs?.isPhoneHere)
    const name = isPhone ? theirs?.name ?? '' : input.name
    const done = (version: string, count: number): Result => ({ kind: 'synced', notes, name, link: { code, base: notes, version, isPhoneHere, count } })
    if (box && theirs && (mine === null || (theirs.notes === notes && theirs.isPhoneHere === isPhoneHere))) return done(box.version, theirs.count)
    const count = Math.max(theirs?.count ?? 0, link.count) + 1
    const sealed = seal({ name, notes, isPhoneHere, count }, code, input.nonce())
    if (sealed.length > MAX_SEALED) throw new LinkError('Your notes are too long to share between your phone and computer.')
    pending = { sent: notes, mine: mine ?? '' }
    if (!(await input.keep({ ...link, pending }))) return { kind: 'stopped' }
    const put = await send('PUT', { ...headers, 'x-replaces': box?.version ?? '0' }, sealed)
    if (put.status === 200) return done((JSON.parse(put.text) as { version: string }).version, count)
    // Someone else saved in between: look again.
    if (put.status !== 409) throw new LinkError(BUSY)
  }
  throw new LinkError(BUSY)
}

/** Deletes the box, which tells the other side. False when that did not work and has to be tried again. */
export const disconnect = (code: string, send: Send) =>
  send('DELETE', { 'x-box': boxOf(code) }).then(({ status }) => status === 200, () => false)
export const NOT_DELETED = 'Disconnected. The locked copy on our server is deleted as soon as it can be reached.'
