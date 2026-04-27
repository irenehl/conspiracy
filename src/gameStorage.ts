import { isStoryPalette, type StoryPalette } from '~/lib/storyPalette'

export const GAME_STORAGE_KEY = 'ctg-game'

export const GAME_STORAGE_VERSION = 3 as const

/** Phases persisted or restored from storage (excludes `start`). */
export type PersistedGamePhase = 'select' | 'keyword' | 'loading' | 'complete'

export type GameSnapshot = {
  v: typeof GAME_STORAGE_VERSION
  selectedIds: string[]
  keyword: string
  phase: PersistedGamePhase | null
  updatedAt: string
  narrative: string
  soundPrompt: string
  /** Mood colors for the generated story; null for in-progress or legacy saves. */
  storyPalette: StoryPalette | null
}

const emptySnapshot = (): GameSnapshot => ({
  v: GAME_STORAGE_VERSION,
  selectedIds: [],
  keyword: '',
  phase: null,
  updatedAt: new Date(0).toISOString(),
  narrative: '',
  soundPrompt: '',
  storyPalette: null,
})

function normalizePhase(
  raw: PersistedGamePhase | null | undefined,
  selectedIds: string[],
  keyword: string,
  narrative: string,
  soundPrompt: string,
): PersistedGamePhase | null {
  if (raw === 'loading') {
    const kw = keyword.trim()
    if (kw && selectedIds.length >= 3) return 'loading'
    if (kw) return 'keyword'
    return selectedIds.length >= 3 ? 'keyword' : 'select'
  }
  if (raw === 'complete') {
    const kw = keyword.trim()
    if (
      kw &&
      selectedIds.length >= 3 &&
      narrative.trim() &&
      soundPrompt.trim()
    ) {
      return 'complete'
    }
    if (kw && selectedIds.length >= 3) return 'loading'
    if (kw) return 'keyword'
    return selectedIds.length >= 3 ? 'keyword' : 'select'
  }
  return raw ?? null
}

function migrateV1ToV2(o: Record<string, unknown>): GameSnapshot | null {
  if (!Array.isArray(o.selectedIds) || !o.selectedIds.every((x) => typeof x === 'string'))
    return null
  if (typeof o.keyword !== 'string') return null
  const phase = o.phase
  const validPhases: PersistedGamePhase[] = [
    'select',
    'keyword',
    'loading',
    'complete',
  ]
  const p =
    phase === null || phase === undefined
      ? null
      : validPhases.includes(phase as PersistedGamePhase)
        ? (phase as PersistedGamePhase)
        : null

  return {
    v: GAME_STORAGE_VERSION,
    selectedIds: [...o.selectedIds],
    keyword: o.keyword,
    phase: p,
    updatedAt:
      typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
    narrative: '',
    soundPrompt: '',
    storyPalette: null,
  }
}

function parseSnapshot(raw: unknown): GameSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (o.v === 1) {
    return migrateV1ToV2(o)
  }
  if (o.v !== 2 && o.v !== GAME_STORAGE_VERSION) return null
  if (!Array.isArray(o.selectedIds) || !o.selectedIds.every((x) => typeof x === 'string'))
    return null
  if (typeof o.keyword !== 'string') return null
  const phase = o.phase
  const validPhases: PersistedGamePhase[] = [
    'select',
    'keyword',
    'loading',
    'complete',
  ]
  const p =
    phase === null || phase === undefined
      ? null
      : validPhases.includes(phase as PersistedGamePhase)
        ? (phase as PersistedGamePhase)
        : null
  const narrative = typeof o.narrative === 'string' ? o.narrative : ''
  const soundPrompt = typeof o.soundPrompt === 'string' ? o.soundPrompt : ''
  const storyPalette =
    o.v === GAME_STORAGE_VERSION && isStoryPalette(o.storyPalette)
      ? o.storyPalette
      : null

  return {
    v: GAME_STORAGE_VERSION,
    selectedIds: [...o.selectedIds],
    keyword: o.keyword,
    phase: p,
    updatedAt:
      typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
    narrative,
    soundPrompt,
    storyPalette,
  }
}

export function loadGameState(): GameSnapshot {
  const parsed = readRaw()
  const phase = normalizePhase(
    parsed.phase,
    parsed.selectedIds,
    parsed.keyword,
    parsed.narrative,
    parsed.soundPrompt,
  )
  return { ...parsed, phase }
}

function readRaw(): GameSnapshot {
  try {
    const raw = localStorage.getItem(GAME_STORAGE_KEY)
    if (!raw) return emptySnapshot()
    const parsed = parseSnapshot(JSON.parse(raw) as unknown)
    return parsed ?? emptySnapshot()
  } catch {
    return emptySnapshot()
  }
}

export function saveGameState(
  partial: Partial<
    Pick<
      GameSnapshot,
      | 'selectedIds'
      | 'keyword'
      | 'phase'
      | 'narrative'
      | 'soundPrompt'
      | 'storyPalette'
    >
  >,
): GameSnapshot {
  const current = readRaw()
  const next: GameSnapshot = {
    v: GAME_STORAGE_VERSION,
    selectedIds: partial.selectedIds ?? current.selectedIds,
    keyword: partial.keyword ?? current.keyword,
    phase: partial.phase !== undefined ? partial.phase : current.phase,
    narrative: partial.narrative ?? current.narrative,
    soundPrompt: partial.soundPrompt ?? current.soundPrompt,
    storyPalette:
      partial.storyPalette !== undefined
        ? partial.storyPalette
        : current.storyPalette,
    updatedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* ignore quota / private mode */
  }
  return next
}

export function clearGameState(): void {
  try {
    localStorage.removeItem(GAME_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
