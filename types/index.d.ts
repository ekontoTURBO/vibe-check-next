export type Step = { text: string; done: string; message: string }

/** What the notes file holds now, as far as drawing needs it. */
export type View =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'new' }
  | { kind: 'unknown'; step: Step | null }
  | { kind: 'step'; step: Step }
  | { kind: 'between' }

export type Phase =
  | { kind: 'idle' }
  | { kind: 'thinking' }
  | { kind: 'asking'; question: string }
  | { kind: 'failed'; reason: string }

export type Exchange = { question: string; answer: string }

declare module 'claude-code' {
  interface PluginState {
    'vibe-check': {
      view: Shaped<View>
      phase: Shaped<Phase>
      talk: Shaped<Exchange[]>
      note: Shaped<string>
      isOpen: Shaped<boolean>
      isHidden: Shaped<boolean>
    }
  }
}
