export type Step = { text: string; done: string; message: string }

/** What the notes file holds now, as far as drawing needs it. */
export type View =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'new' }
  | { kind: 'unknown'; step: Step | null }
  | { kind: 'step'; step: Step; date: string; savedAt: number; isSent: boolean }
  | { kind: 'between' }

export type Phase =
  | { kind: 'idle' }
  | { kind: 'thinking' }
  | { kind: 'asking'; question: string }
  | { kind: 'failed'; reason: string }

export type Mood = 'idle' | 'happy' | 'sad' | 'win' | 'load'

/** Glitch standing up on his own, with something to say, until a moment in time. */
export type Pop = { mood: Mood; text: string; until: number }

/** Where the connection to the person's phone stands. */
export type Phone = { kind: 'off' | 'working' | 'waiting' | 'on' | 'ended'; trouble: string }

export type Exchange = { question: string; answer: string }

declare module 'claude-code' {
  interface PluginState {
    'vibe-check': {
      view: Shaped<View>
      phase: Shaped<Phase>
      talk: Shaped<Exchange[]>
      note: Shaped<string>
      mood: Shaped<Mood>
      pop: Shaped<Pop | null>
      isMuted: Shaped<boolean>
      isOpen: Shaped<boolean>
      isHidden: Shaped<boolean>
      phone: Shaped<Phone>
    }
  }
}
