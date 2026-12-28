// Glitch, the Vibe Check robot, drawn with half blocks: one character shows two pixels, one above the other.
import type { Elements } from 'claude-code'

import type { Mood } from '../types'

const PALETTE: Record<string, string> = {
  '0': '#1a1a1a', '1': '#ff77b8', '2': '#c84d8e', '3': '#ffffff', '4': '#1a1a1a', '5': '#ffd23f', '6': '#4ec9ff',
  '7': '#0a0a0a', '8': '#6fdc7a', '9': '#ff5a6a', a: '#ffb3d4', c: '#7a2851',
}

// Without the shadow under his feet: this way he is 8 rows tall, which is all the room there is above the prompt.
const BODY = [
  '.......55.......', '.......55.......', '.......00.......', '......0550......', '.000000000000...', '.0aaaaaaaaaa0c..',
  '.0066666666600c.', '.0066666666600c7', '.0066666666600c.', '.0066666666600c7', '.0066666666600c.', '.0066666666600c7',
  '.0a1111111112c7.', '.0111111111112c.', '.0c1111111111c7.', '.0cccccccccccc7.',
]

type Face = { light: string; eye: string[]; mouth: string[]; small: string }

const FACES: Record<Mood, Face> = {
  idle: { light: '5', eye: ['...00...', '..0440..', '.044440.', '.043440.', '..0440..', '...00...'], mouth: ['........', '..0000..'], small: '6006' },
  happy: { light: '8', eye: ['........', '........', '.0....0.', '00....00', '.000000.', '........'], mouth: ['.000000.', '.088880.'], small: '0660' },
  sad: { light: '2', eye: ['.000000.', '0......0', '...00...', '..0440..', '...00...', '........'], mouth: ['..0000..', '.0....0.'], small: '6006' },
  win: { light: '5', eye: ['...55...', '..5555..', '.555555.', '.555555.', '..5555..', '...55...'], mouth: ['.000000.', '.000000.'], small: '6556' },
  load: { light: '6', eye: ['........', '00000000', '........', '00000000', '........', '00000000'], mouth: ['........', '..0000..'], small: '0000' },
}

const put = (row: string, at: number, pixels: string) =>
  [...row].map((pixel, x) => { const over = pixels[x - at]; return over && over !== '.' ? over : pixel }).join('')

export function bigGlitch(mood: Mood) {
  const { light, eye, mouth } = FACES[mood]
  return BODY.map((row, y) => {
    if (y === 3) return put(row, 7, light + light)
    if (y >= 6 && y < 12) return put(row, 4, eye[y - 6] ?? '')
    if (y === 13 || y === 14) return put(row, 4, mouth[y - 13] ?? '')
    return row
  })
}

export function smallGlitch(mood: Mood) {
  const { light, small } = FACES[mood]
  return [`...${light}${light}...`, '.111111.', '.166661.', `.1${small}1.`, '.166661.', '.2....2.']
}

type Run = { text: string; color?: string; backgroundColor?: string }

/** One line of characters for every two lines of pixels, neighbours of the same colour joined. */
export function toRuns(pixels: string[]) {
  const lines: Run[][] = []
  for (let y = 0; y < pixels.length; y += 2) {
    const line: Run[] = []
    for (const [x, pixel] of [...(pixels[y] ?? '')].entries()) {
      const top = PALETTE[pixel]
      const bottom = PALETTE[pixels[y + 1]?.[x] ?? '.']
      const run: Run = top
        ? { text: '▀', color: top, ...(bottom && { backgroundColor: bottom }) }
        : bottom ? { text: '▄', color: bottom } : { text: ' ' }
      const last = line.at(-1)
      if (last && last.text[0] === run.text && last.color === run.color && last.backgroundColor === run.backgroundColor) last.text += run.text
      else line.push(run)
    }
    lines.push(line)
  }
  return lines
}

export function drawPixels({ Box, Text }: Pick<Elements['terminal'], 'Box' | 'Text'>, pixels: string[]) {
  return (
    <Box flexDirection="column" flexShrink={0} width={pixels[0]?.length ?? 0} mono>
      {toRuns(pixels).map(line => (
        <Text>{line.map(({ text, color, backgroundColor }) => <Text color={color} backgroundColor={backgroundColor}>{text}</Text>)}</Text>
      ))}
    </Box>
  )
}
