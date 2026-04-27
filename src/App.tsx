import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { CONSPIRACY_OPTIONS } from '~/conspiracyOptions'
import {
  clearGameState,
  loadGameState,
  saveGameState,
} from '~/gameStorage'
import {
  applyStoryPaletteDom,
  clearStoryPaletteDom,
  deriveStoryPalette,
  isStoryPalette,
  type StoryPalette,
} from '~/lib/storyPalette'

const CompleteStepLazy = lazy(() =>
  import('~/components/CompleteStep').then((m) => ({ default: m.CompleteStep })),
)

type Phase = 'start' | 'select' | 'keyword' | 'loading' | 'complete'
type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'ctg-theme'

const MIN_THEORIES = 3

function readInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark'
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* ignore */
  }
  return 'dark'
}

function randomSessionId(): string {
  const part = () =>
    Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, '0')
  return `${part()}-${part()}-${part()}`.toUpperCase()
}

function getInitialGame(): {
  phase: Phase
  selectedIds: string[]
  keyword: string
  narrative: string
  soundPrompt: string
} {
  const s = loadGameState()
  let phase: Phase = 'start'
  if (
    s.phase === 'select' ||
    s.phase === 'keyword' ||
    s.phase === 'loading' ||
    s.phase === 'complete'
  ) {
    phase = s.phase
  }
  if (phase === 'keyword' && s.selectedIds.length < MIN_THEORIES) {
    phase = 'select'
  }
  if (
    phase === 'loading' &&
    (s.selectedIds.length < MIN_THEORIES || !normalizeKeyword(s.keyword))
  ) {
    phase = 'select'
  }
  if (
    phase === 'complete' &&
    (s.selectedIds.length < MIN_THEORIES ||
      !s.keyword.trim() ||
      !s.narrative.trim() ||
      !s.soundPrompt.trim())
  ) {
    phase = 'select'
  }
  return {
    phase,
    selectedIds: s.selectedIds,
    keyword: s.keyword,
    narrative: s.narrative,
    soundPrompt: s.soundPrompt,
  }
}

function normalizeKeyword(input: string): string {
  const t = input.trim()
  if (!t) return ''
  return t.split(/\s+/)[0] ?? ''
}

export function App() {
  const initial = useMemo(() => getInitialGame(), [])
  const [phase, setPhase] = useState<Phase>(initial.phase)
  const [selectedIds, setSelectedIds] = useState<string[]>(initial.selectedIds)
  const [keywordDraft, setKeywordDraft] = useState(initial.keyword)
  const [narrative, setNarrative] = useState(initial.narrative)
  const [soundPrompt, setSoundPrompt] = useState(initial.soundPrompt)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [theme, setTheme] = useState<Theme>(readInitialTheme)
  const [storyPalette, setStoryPalette] = useState<StoryPalette | null>(
    () => loadGameState().storyPalette,
  )
  const sessionId = useMemo(() => randomSessionId(), [])
  const keywordDraftRef = useRef(initial.keyword)
  const keywordPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )
  keywordDraftRef.current = keywordDraft

  const cancelKeywordPersistTimer = () => {
    if (keywordPersistTimerRef.current) {
      clearTimeout(keywordPersistTimerRef.current)
      keywordPersistTimerRef.current = null
    }
  }

  const persistKeywordDraftNow = () => {
    cancelKeywordPersistTimer()
    saveGameState({ keyword: keywordDraftRef.current, phase: 'keyword' })
  }

  useEffect(() => {
    return () => {
      if (keywordPersistTimerRef.current) {
        clearTimeout(keywordPersistTimerRef.current)
        keywordPersistTimerRef.current = null
        saveGameState({ keyword: keywordDraftRef.current, phase: 'keyword' })
      }
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.remove('theme-light', 'theme-dark')
    root.classList.add(theme === 'light' ? 'theme-light' : 'theme-dark')
    root.style.colorScheme = theme === 'light' ? 'light' : 'dark'
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      /* ignore */
    }
  }, [theme])

  const moodPalette = useMemo(() => {
    if (phase !== 'complete' || !narrative.trim()) return null
    if (storyPalette) return storyPalette
    return deriveStoryPalette(
      `${narrative}\n${normalizeKeyword(keywordDraft)}`,
    )
  }, [phase, narrative, storyPalette, keywordDraft])

  useLayoutEffect(() => {
    const root = document.documentElement
    if (phase === 'complete' && moodPalette) {
      applyStoryPaletteDom(root, moodPalette, theme)
      return () => {
        clearStoryPaletteDom(root)
      }
    }
    clearStoryPaletteDom(root)
    return undefined
  }, [phase, theme, moodPalette])

  useEffect(() => {
    if (phase !== 'loading') return

    const kw = normalizeKeyword(keywordDraft)
    const theories = CONSPIRACY_OPTIONS.filter((o) => selectedIds.includes(o.id))
    if (theories.length < MIN_THEORIES || !kw) {
      setPhase('select')
      return
    }

    const ac = new AbortController()
    let cancelled = false

    const run = async () => {
      setGenerationError(null)
      try {
        const res = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ theories, keyword: kw }),
          signal: ac.signal,
        })
        const data: {
          narrative?: string
          soundPrompt?: string
          palette?: unknown
          error?: string
        } = await res.json()
        if (!res.ok) {
          throw new Error(data.error ?? `Request failed (${res.status})`)
        }
        if (
          typeof data.narrative !== 'string' ||
          typeof data.soundPrompt !== 'string'
        ) {
          throw new Error('Invalid response from server.')
        }
        if (cancelled) return
        const palette = isStoryPalette(data.palette) ? data.palette : null
        setNarrative(data.narrative)
        setSoundPrompt(data.soundPrompt)
        setStoryPalette(palette)
        saveGameState({
          phase: 'complete',
          narrative: data.narrative,
          soundPrompt: data.soundPrompt,
          storyPalette: palette,
        })
        setPhase('complete')
      } catch (e) {
        if (cancelled || (e instanceof DOMException && e.name === 'AbortError')) {
          return
        }
        setGenerationError(
          e instanceof Error ? e.message : 'Generation failed.',
        )
      }
    }

    void run()
    return () => {
      cancelled = true
      ac.abort()
    }
  }, [phase, selectedIds, keywordDraft, retryCount])

  const beginTransmission = () => {
    setSelectedIds([])
    setKeywordDraft('')
    setNarrative('')
    setSoundPrompt('')
    setStoryPalette(null)
    setGenerationError(null)
    saveGameState({
      phase: 'select',
      selectedIds: [],
      keyword: '',
      narrative: '',
      soundPrompt: '',
      storyPalette: null,
    })
    setPhase('select')
  }

  const backToMenuFromSelect = () => {
    saveGameState({
      phase: null,
      selectedIds: [],
      keyword: '',
      narrative: '',
      soundPrompt: '',
      storyPalette: null,
    })
    setSelectedIds([])
    setKeywordDraft('')
    setNarrative('')
    setSoundPrompt('')
    setStoryPalette(null)
    setGenerationError(null)
    setPhase('start')
  }

  const toggleTheory = (id: string) => {
    setSelectedIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id]
      saveGameState({ selectedIds: next, phase: 'select' })
      return next
    })
  }

  const continueToKeyword = () => {
    if (selectedIds.length < MIN_THEORIES) return
    saveGameState({ phase: 'keyword' })
    setPhase('keyword')
  }

  const backToSelect = () => {
    persistKeywordDraftNow()
    saveGameState({ phase: 'select' })
    setPhase('select')
  }

  const submitKeyword = () => {
    cancelKeywordPersistTimer()
    const kw = normalizeKeyword(keywordDraft)
    if (!kw) return
    setKeywordDraft(kw)
    setNarrative('')
    setSoundPrompt('')
    setStoryPalette(null)
    setGenerationError(null)
    saveGameState({
      keyword: kw,
      phase: 'loading',
      narrative: '',
      soundPrompt: '',
      storyPalette: null,
    })
    setPhase('loading')
  }

  const finishToMenu = () => {
    clearGameState()
    setSelectedIds([])
    setKeywordDraft('')
    setNarrative('')
    setSoundPrompt('')
    setStoryPalette(null)
    setGenerationError(null)
    setPhase('start')
  }

  const retryGeneration = () => {
    setGenerationError(null)
    setRetryCount((c) => c + 1)
  }

  const backToKeywordFromLoading = () => {
    saveGameState({ phase: 'keyword' })
    setGenerationError(null)
    setPhase('keyword')
  }

  const selectedTheories = useMemo(
    () =>
      CONSPIRACY_OPTIONS.filter((o) => selectedIds.includes(o.id)),
    [selectedIds],
  )

  return (
    <div
      className="bg-vignette relative isolate min-h-svh overflow-hidden"
      role="application"
      aria-label="Conspiracy Theory Generator"
    >
      <div className="grain-overlay" aria-hidden />
      <div className="scanlines-overlay" aria-hidden />

      <button
        type="button"
        className="fixed bottom-5 right-5 z-[60] border border-stroke bg-charcoal-deep/90 px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-parchment/90 shadow-sm backdrop-blur-sm transition-colors hover:border-amber/55 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber sm:bottom-6 sm:right-6 sm:px-3.5 sm:text-[11px]"
        onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        aria-label={
          theme === 'dark'
            ? 'Switch to light theme'
            : 'Switch to dark theme'
        }
        aria-pressed={theme === 'light'}
      >
        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
      </button>

      <div className="pointer-events-none absolute left-4 top-4 z-20 max-w-[min(100%-2rem,14rem)] text-left text-[10px] font-mono uppercase tracking-[0.2em] text-sick/90 sm:left-6 sm:top-6 sm:text-[11px]">
        <p className="text-blood">Unauthorized access prohibited</p>
        <p className="mt-1 text-parchment/70">Clearance · L-3 / provisional</p>
      </div>

      <div className="pointer-events-none absolute right-4 top-4 z-20 text-right text-[10px] font-mono uppercase tracking-[0.18em] text-parchment/55 sm:right-6 sm:top-6 sm:text-[11px]">
        <p>Session</p>
        <p className="mt-1 text-amber/90">{sessionId}</p>
        <p className="mt-2 text-parchment/45">Build 0001</p>
      </div>

      <div className="relative z-10 flex min-h-svh flex-col px-5 pb-10 pt-20 sm:px-8 sm:pb-12 sm:pt-24">
        {phase === 'start' && (
          <StartScreen onBegin={beginTransmission} />
        )}

        {phase === 'select' && (
          <TheoryPickerStep
            selectedIds={selectedIds}
            onToggle={toggleTheory}
            onContinue={continueToKeyword}
            onBack={backToMenuFromSelect}
          />
        )}

        {phase === 'keyword' && (
          <KeywordStep
            value={keywordDraft}
            onChange={(v) => {
              setKeywordDraft(v)
              cancelKeywordPersistTimer()
              keywordPersistTimerRef.current = setTimeout(() => {
                keywordPersistTimerRef.current = null
                saveGameState({ keyword: v, phase: 'keyword' })
              }, 300)
            }}
            onSubmit={submitKeyword}
            onBack={backToSelect}
          />
        )}

        {phase === 'loading' && (
          <LoadingStep
            errorMessage={generationError}
            onRetry={retryGeneration}
            onBackToKeyword={backToKeywordFromLoading}
          />
        )}

        {phase === 'complete' && (
          <Suspense fallback={<CompleteStepSuspenseFallback />}>
            <CompleteStepLazy
              theories={selectedTheories}
              keyword={normalizeKeyword(keywordDraft)}
              narrative={narrative}
              soundPrompt={soundPrompt}
              onReturn={finishToMenu}
            />
          </Suspense>
        )}

        <footer className="relative z-10 mt-auto text-center font-mono text-[10px] uppercase tracking-[0.2em] text-parchment/35">
          Fiction & entertainment only — do not confuse with reality
        </footer>
      </div>
    </div>
  )
}

function StartScreen({ onBegin }: { onBegin: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center text-center">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.35em] text-sick/80 sm:text-xs">
        Procedural narrative hazard
      </p>

      <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight text-mist sm:text-5xl md:text-6xl">
        <span className="block">Conspiracy Theory</span>
        <span className="mt-1 block text-amber sm:mt-2">Generator</span>
      </h1>

      <p className="mx-auto mt-6 max-w-md font-mono text-sm text-parchment/65">
        Recreational simulation. No claims of fact. Proceed as if watched.
      </p>

      <nav
        className="mt-14 flex w-full max-w-xs flex-col gap-1 sm:max-w-sm"
        aria-label="Main menu"
      >
        <button
          type="button"
          className="group border border-stroke bg-charcoal-deep/80 px-4 py-3.5 text-left font-mono text-sm font-medium uppercase tracking-[0.28em] text-mist shadow-[inset_0_0_0_1px_rgba(98,212,164,0.09)] transition-colors hover:border-amber/50 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
          onClick={onBegin}
        >
          <span className="text-blood transition-colors group-hover:text-blood/90">
            ▸
          </span>{' '}
          Begin transmission
        </button>

        <MenuGhost>Continue</MenuGhost>
        <MenuGhost>Archives</MenuGhost>
        <MenuGhost>Options</MenuGhost>
      </nav>

      <p className="mt-16 font-mono text-xs uppercase tracking-[0.4em] text-parchment/45 motion-safe:animate-pulse">
        Press to continue
        <span className="caret-blink ml-1 inline-block w-2 border-b border-amber">
          &nbsp;
        </span>
      </p>
    </main>
  )
}

function TheoryPickerStep({
  selectedIds,
  onToggle,
  onContinue,
  onBack,
}: {
  selectedIds: string[]
  onToggle: (id: string) => void
  onContinue: () => void
  onBack: () => void
}) {
  const count = selectedIds.length
  const canContinue = count >= MIN_THEORIES

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-6 sm:py-8">
      <div className="dossier-panel border border-stroke bg-well/90 p-6 sm:p-8">
        <div className="border-b border-stroke pb-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-sick">
            Thread selection
          </p>
          <h2 className="mt-2 font-display text-2xl font-semibold text-mist sm:text-3xl">
            Mark at least three vectors
          </h2>
          <p
            className="mt-2 font-mono text-sm text-parchment/65"
            aria-live="polite"
            aria-atomic="true"
          >
            Selected {count} of {CONSPIRACY_OPTIONS.length} (minimum{' '}
            {MIN_THEORIES})
          </p>
        </div>

        <ul className="mt-6 flex flex-col gap-3" role="list">
          {CONSPIRACY_OPTIONS.map((opt) => {
            const pressed = selectedIds.includes(opt.id)
            return (
              <li key={opt.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={pressed}
                  onClick={() => onToggle(opt.id)}
                  className={`dossier-panel w-full border px-4 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber ${
                    pressed
                      ? 'border-amber/55 bg-charcoal-deep/60'
                      : 'border-stroke bg-charcoal-deep/30 hover:border-stroke hover:bg-charcoal-deep/45'
                  }`}
                >
                  <span className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-amber">
                    {pressed ? '[*] ' : '[ ] '}
                    {opt.title}
                  </span>
                  <p className="mt-1 font-mono text-sm text-parchment/75">
                    {opt.blurb}
                  </p>
                </button>
              </li>
            )
          })}
        </ul>

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!canContinue}
            className="border border-stroke bg-charcoal-deep px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.2em] text-parchment/80 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:cursor-not-allowed disabled:opacity-40"
            onClick={onContinue}
          >
            Continue
          </button>
          <button
            type="button"
            className="border border-transparent px-4 py-2.5 font-mono text-xs uppercase tracking-[0.18em] text-parchment/55 underline-offset-4 transition-colors hover:text-mist hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
            onClick={onBack}
          >
            Back
          </button>
        </div>
      </div>
    </main>
  )
}

function KeywordStep({
  value,
  onChange,
  onSubmit,
  onBack,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  onBack: () => void
}) {
  const word = normalizeKeyword(value)
  const canSubmit = word.length > 0

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center py-6 sm:py-8">
      <div className="dossier-panel border border-stroke bg-well/90 p-6 sm:p-8">
        <div className="border-b border-stroke pb-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-sick">
            Lexical anchor
          </p>
          <h2 className="mt-2 font-display text-2xl font-semibold text-mist sm:text-3xl">
            One word
          </h2>
          <p id="keyword-hint" className="mt-2 font-mono text-sm text-parchment/65">
            A single token will be used (spaces take the first word only).
          </p>
        </div>

        <div className="mt-8">
          <label
            htmlFor="keyword-input"
            className="font-mono text-[10px] uppercase tracking-[0.2em] text-sick"
          >
            Anchor word
          </label>
          <input
            id="keyword-input"
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSubmit()
            }}
            autoComplete="off"
            aria-describedby="keyword-hint"
            className="mt-2 w-full border border-stroke bg-charcoal-deep/70 px-4 py-3 font-mono text-base text-mist placeholder:text-parchment/35 focus:border-amber/50 focus:outline-none focus:ring-1 focus:ring-amber/40"
            placeholder="e.g. midnight"
          />
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!canSubmit}
            className="border border-stroke bg-charcoal-deep px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.2em] text-parchment/80 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:cursor-not-allowed disabled:opacity-40"
            onClick={onSubmit}
          >
            Transmit
          </button>
          <button
            type="button"
            className="border border-transparent px-4 py-2.5 font-mono text-xs uppercase tracking-[0.18em] text-parchment/55 underline-offset-4 transition-colors hover:text-mist hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
            onClick={onBack}
          >
            Back
          </button>
        </div>
      </div>
    </main>
  )
}

function LoadingStep({
  errorMessage,
  onRetry,
  onBackToKeyword,
}: {
  errorMessage: string | null
  onRetry: () => void
  onBackToKeyword: () => void
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-2 py-12">
      <div className="dossier-panel max-w-md border border-stroke bg-well/90 p-10 text-center">
        <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-sick">
          Synchronization
        </p>
        <h2 className="mt-4 font-display text-2xl font-semibold text-mist">
          {errorMessage ? 'Transmission fault' : 'Correlating narrative threads'}
        </h2>
        {errorMessage ? (
          <p className="mt-4 font-mono text-sm text-blood/90">{errorMessage}</p>
        ) : (
          <p className="mt-4 font-mono text-sm text-parchment/65 motion-safe:animate-pulse">
            Do not look away from the indicator.
          </p>
        )}
        {errorMessage ? (
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              className="border border-stroke bg-charcoal-deep px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.2em] text-parchment/80 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
              onClick={onRetry}
            >
              Retry
            </button>
            <button
              type="button"
              className="border border-transparent px-4 py-2.5 font-mono text-xs uppercase tracking-[0.18em] text-parchment/55 underline-offset-4 transition-colors hover:text-mist hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
              onClick={onBackToKeyword}
            >
              Back to keyword
            </button>
          </div>
        ) : (
          <div
            className="loading-track mt-8 h-1 w-full overflow-hidden rounded-full bg-charcoal-deep"
            role="progressbar"
            aria-valuetext="Loading"
          >
            <div className="loading-bar-inner h-full w-2/5 rounded-full bg-amber/70 motion-safe:opacity-90" />
          </div>
        )}
      </div>
    </main>
  )
}

function CompleteStepSuspenseFallback() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-6 sm:py-8">
      <div className="dossier-panel border border-stroke bg-well/90 p-6 sm:p-8">
        <p className="font-mono text-sm text-parchment/65 motion-safe:animate-pulse">
          Loading transmission…
        </p>
      </div>
    </main>
  )
}

function MenuGhost({ children }: { children: string }) {
  return (
    <span
      className="cursor-not-allowed border border-transparent px-4 py-3 text-left font-mono text-sm uppercase tracking-[0.28em] text-parchment/35"
      aria-disabled="true"
    >
      {children}
    </span>
  )
}

