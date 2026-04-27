export type WordTiming = {
  text: string
  start: number
  end: number
}

/** ElevenLabs `alignment` / `normalized_alignment` shape (snake_case JSON). */
export type CharacterAlignment = {
  characters: string[]
  character_start_times_seconds: number[]
  character_end_times_seconds: number[]
}

/**
 * Groups per-character alignment into word spans (runs of non-whitespace).
 * Times are seconds from the start of the narration audio.
 */
export function wordTimingsFromAlignment(
  alignment: CharacterAlignment | null | undefined,
): WordTiming[] {
  if (!alignment?.characters?.length) return []

  const chars = alignment.characters
  const starts = alignment.character_start_times_seconds
  const ends = alignment.character_end_times_seconds

  if (starts.length !== chars.length || ends.length !== chars.length) return []

  const words: WordTiming[] = []
  let i = 0

  while (i < chars.length) {
    while (i < chars.length && /\s/.test(chars[i])) i++
    if (i >= chars.length) break

    const wordStart = i
    while (i < chars.length && !/\s/.test(chars[i])) i++

    const text = chars.slice(wordStart, i).join('')
    if (!text) continue

    words.push({
      text,
      start: starts[wordStart],
      end: ends[i - 1],
    })
  }

  return words
}
