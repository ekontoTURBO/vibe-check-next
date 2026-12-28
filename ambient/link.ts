// Shares the notes between this computer and the person's phone through a box on our server.
// The code they scan is the only key: the server sees an address it cannot connect to anyone, and text it cannot read.
import { mergeNotes } from './journey'
import { sha256, xchacha20poly1305 } from './vendor/locks.js'

export const SERVICE = 'https://vibe-check-api-257028007846.europe-west1.run.app'
/** Our server refuses more than this. */
export const MAX_SEALED = 64 * 1024

/** What the box holds, once it is opened. */
export type Shared = { name: string; notes: string; isPhoneHere: boolean }
/** What each side remembers: the notes both sides had last, and which version of the box that was. */
export type Link = { code: string; base: string; version: string; isPhoneHere: boolean }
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
    return { name: typeof value.name === 'string' ? value.name.slice(0, 80) : '', notes: value.notes, isPhoneHere: value.isPhoneHere === true }
  } catch {
    return null
  }
}

/** Something the person can read. */
export class LinkError extends Error {}

export type Result =
  /** The other side disconnected, or nobody used the box for a month. */
  | { kind: 'ended' }
  /** `notes` is what both sides should hold now. Remember `link` only after those notes are saved here. */
  | { kind: 'synced'; notes: string; name: string; link: Link }

/**
 * One round: get the box, join both sides, send what is new. Safe to repeat and to run twice at once,
 * because the server only accepts a save that names the version it replaces.
 */
export async function sync(input: {
  link: Link
  /** The notes here, or null on a phone that has just scanned the code. */
  mine: string | null
  name: string
  isPhone: boolean
  send: Send
  nonce(): Uint8Array
}): Promise<Result> {
  const { link, mine, isPhone, send } = input
  const { code } = link
  const headers = { 'x-box': boxOf(code) }
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const got = await send('GET', headers)
    if (got.status !== 200 && got.status !== 404) throw new LinkError('The connection between your phone and computer is busy. It tries again by itself.')
    const box = got.status === 200 ? (JSON.parse(got.text) as { version: string; sealed: string }) : null
    // Only a computer opens a new box. A box that was there and is gone was closed on purpose, so it is not filled again.
    if (!box && (link.version || isPhone)) return { kind: 'ended' }
    const theirs = box ? unseal(box.sealed, code) : null
    if (box && !theirs) throw new LinkError('What came from the other side could not be opened.')
    const notes = !theirs ? mine ?? '' : mine === null ? theirs.notes : mergeNotes(link.base, mine, theirs.notes)
    const isPhoneHere = isPhone || Boolean(theirs?.isPhoneHere)
    const name = isPhone ? theirs?.name ?? '' : input.name
    const done = (version: string): Result => ({ kind: 'synced', notes, name, link: { code, base: notes, version, isPhoneHere } })
    if (box && theirs && theirs.notes === notes && theirs.isPhoneHere === isPhoneHere) return done(box.version)
    const sealed = seal({ name, notes, isPhoneHere }, code, input.nonce())
    if (sealed.length > MAX_SEALED) throw new LinkError('Your notes are too long to share with your phone.')
    const put = await send('PUT', { ...headers, 'x-replaces': box?.version ?? '0' }, sealed)
    if (put.status === 200) return done((JSON.parse(put.text) as { version: string }).version)
    // Someone else saved in between: look again.
    if (put.status !== 409) throw new LinkError('The connection between your phone and computer is busy. It tries again by itself.')
  }
  throw new LinkError('The connection between your phone and computer is busy. It tries again by itself.')
}

export const disconnect = (code: string, send: Send) => send('DELETE', { 'x-box': boxOf(code) })
