import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { WordTiming } from '~/lib/wordTimingsFromAlignment'

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  )
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function activeWordIndex(wordTimings: WordTiming[], elapsed: number): number {
  if (wordTimings.length === 0) return -1
  const t = Math.max(0, elapsed)
  for (let i = 0; i < wordTimings.length; i++) {
    const w = wordTimings[i]
    if (t >= w.start && t < w.end) return i
  }
  const last = wordTimings[wordTimings.length - 1]
  if (t >= last.end) return wordTimings.length - 1
  return -1
}

const AMBIENT_GAIN = 0.22

const TransmissionHeader = memo(function TransmissionHeader({
  keyword,
}: {
  keyword: string
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stroke pb-4">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-sick">
          Transmission log
        </p>
        <p className="mt-1 font-mono text-sm font-medium text-amber">
          Sealed — recreational payload
        </p>
      </div>
      <div className="text-right">
        <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-sick">
          Anchor
        </p>
        <p className="mt-1 font-mono text-sm text-mist">{keyword}</p>
      </div>
    </div>
  )
})

const SelectedTheoriesPanel = memo(function SelectedTheoriesPanel({
  theories,
}: {
  theories: { id: string; title: string; blurb: string }[]
}) {
  return (
    <div className="mt-6 min-h-[8rem] rounded-sm border border-well-edge bg-charcoal-deep/70 p-4 font-mono text-sm text-parchment/80 shadow-inner sm:p-5">
      <p className="text-[10px] uppercase tracking-[0.2em] text-sick">
        Selected threads
      </p>
      <ul className="mt-3 list-inside list-disc space-y-2 text-parchment/75">
        {theories.map((t) => (
          <li key={t.id}>{t.title}</li>
        ))}
      </ul>
    </div>
  )
})

const SoundPromptPanel = memo(function SoundPromptPanel({
  soundPrompt,
  onCopy,
}: {
  soundPrompt: string
  onCopy: () => void
}) {
  return (
    <div className="mt-6 rounded-sm border border-well-edge bg-charcoal-deep/70 p-4 shadow-inner sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-sick">
          ElevenLabs ambient prompt
        </p>
        <button
          type="button"
          className="border border-stroke bg-charcoal-deep px-3 py-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-parchment/75 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
          onClick={onCopy}
        >
          Copy
        </button>
      </div>
      <p className="mt-3 font-mono text-sm leading-relaxed text-parchment/80">
        {soundPrompt}
      </p>
    </div>
  )
})

const ReturnToMenuButton = memo(function ReturnToMenuButton({
  onReturn,
}: {
  onReturn: () => void
}) {
  return (
    <div className="mt-6">
      <button
        type="button"
        className="border border-stroke bg-charcoal-deep px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.2em] text-parchment/80 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
        onClick={onReturn}
      >
        Return to menu
      </button>
    </div>
  )
})

type AudioBuffers = { narr: AudioBuffer; amb: AudioBuffer }

type AudioStatus = 'loading' | 'ready' | 'error'

/** Owns narration display, Web Audio graph, and rAF-driven UI so the rest of the step stays static. */
function NarrativeAndAudioPanel({
  narrative,
  wordTimings,
  buffers,
  audioStatus,
  audioError,
  getAudioContext,
}: {
  narrative: string
  wordTimings: WordTiming[]
  buffers: AudioBuffers | null
  audioStatus: AudioStatus
  audioError: string | null
  getAudioContext: () => AudioContext
}) {
  const [playing, setPlaying] = useState(false)
  const [uiTime, setUiTime] = useState(0)
  const [activeWordIdx, setActiveWordIdx] = useState(-1)

  const buffersRef = useRef<AudioBuffers | null>(null)
  const narrSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const ambSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const playAnchorRef = useRef(0)
  const bufferStartOffsetRef = useRef(0)
  const pauseOffsetRef = useRef(0)
  const playingRef = useRef(false)
  const rafRef = useRef(0)
  const wordTimingsRef = useRef<WordTiming[]>([])

  useLayoutEffect(() => {
    wordTimingsRef.current = wordTimings
    buffersRef.current = buffers
  }, [wordTimings, buffers])

  const getElapsed = (): number => {
    const ctx = getAudioContext()
    if (!ctx || !playingRef.current) return pauseOffsetRef.current
    return (
      ctx.currentTime -
      playAnchorRef.current +
      bufferStartOffsetRef.current
    )
  }

  const stopGraphSources = () => {
    for (const ref of [narrSourceRef, ambSourceRef]) {
      const n = ref.current
      if (n) {
        try {
          n.stop()
        } catch {
          /* already stopped */
        }
        ref.current = null
      }
    }
  }

  const cancelRaf = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }

  const tickUi = () => {
    const elapsed = getElapsed()
    setUiTime(elapsed)
    setActiveWordIdx(activeWordIndex(wordTimingsRef.current, elapsed))
    if (playingRef.current) {
      rafRef.current = requestAnimationFrame(tickUi)
    }
  }

  const startPlaybackGraph = async (fromOffset: number) => {
    const ctx = getAudioContext()
    await ctx.resume()
    const b = buffersRef.current
    if (!b) return

    stopGraphSources()

    const narrSrc = ctx.createBufferSource()
    narrSrc.buffer = b.narr
    const ambSrc = ctx.createBufferSource()
    ambSrc.buffer = b.amb
    ambSrc.loop = true

    const gN = ctx.createGain()
    gN.gain.value = 1
    const gA = ctx.createGain()
    gA.gain.value = AMBIENT_GAIN

    narrSrc.connect(gN)
    ambSrc.connect(gA)
    gN.connect(ctx.destination)
    gA.connect(ctx.destination)

    const T0 = ctx.currentTime
    const narrDur = b.narr.duration
    const ambDur = b.amb.duration
    const offset = Math.min(Math.max(0, fromOffset), narrDur)
    const ambOffset = ambDur > 0 ? offset % ambDur : 0

    narrSrc.start(T0, offset)
    ambSrc.start(T0, ambOffset)

    narrSourceRef.current = narrSrc
    ambSourceRef.current = ambSrc
    playAnchorRef.current = T0
    bufferStartOffsetRef.current = offset

    narrSrc.onended = () => {
      if (!playingRef.current) return
      stopGraphSources()
      playingRef.current = false
      setPlaying(false)
      cancelRaf()
      const dur = b.narr.duration
      pauseOffsetRef.current = dur
      setUiTime(dur)
      setActiveWordIdx(activeWordIndex(wordTimingsRef.current, dur))
    }

    playingRef.current = true
    setPlaying(true)
    cancelRaf()
    rafRef.current = requestAnimationFrame(tickUi)
  }

  const pausePlayback = () => {
    if (!playingRef.current) return
    const ctx = getAudioContext()
    const b = buffersRef.current
    const dur = b?.narr.duration ?? 0
    const elapsed = Math.min(
      ctx.currentTime - playAnchorRef.current + bufferStartOffsetRef.current,
      dur,
    )
    pauseOffsetRef.current = elapsed
    stopGraphSources()
    playingRef.current = false
    setPlaying(false)
    cancelRaf()
    setUiTime(elapsed)
    setActiveWordIdx(activeWordIndex(wordTimingsRef.current, elapsed))
  }

  const togglePlay = async () => {
    if (!buffersRef.current) return
    const dur = buffersRef.current.narr.duration
    if (playingRef.current) {
      pausePlayback()
      return
    }
    let from = pauseOffsetRef.current
    if (from >= dur - 0.05) from = 0
    await startPlaybackGraph(from)
  }

  const onSeek = (value: number) => {
    const dur = buffersRef.current?.narr.duration ?? 0
    const t = Math.min(Math.max(0, value), dur)
    pauseOffsetRef.current = t
    setUiTime(t)
    setActiveWordIdx(activeWordIndex(wordTimingsRef.current, t))
    if (playingRef.current) {
      void startPlaybackGraph(t)
    }
  }

  useEffect(() => {
    return () => {
      stopGraphSources()
      playingRef.current = false
      cancelRaf()
    }
  }, [])

  const narrDuration = buffers?.narr.duration ?? 0

  return (
    <>
      <div className="mt-6 rounded-sm border border-well-edge bg-charcoal-deep/70 p-4 shadow-inner sm:p-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-sick">
          Generated narrative
        </p>
        <p className="mt-3 font-mono text-sm leading-relaxed">
          {wordTimings.length > 0 ? (
            <>
              {wordTimings.map((w, i) => (
                <span
                  key={`${i}-${w.text}`}
                  className={
                    i === activeWordIdx
                      ? 'rounded-sm bg-amber/20 text-amber'
                      : 'text-parchment/85'
                  }
                >
                  {w.text}
                  {i < wordTimings.length - 1 ? ' ' : ''}
                </span>
              ))}
            </>
          ) : (
            <span className="text-parchment/85">{narrative}</span>
          )}
        </p>
      </div>

      <div className="mt-6 rounded-sm border border-well-edge bg-charcoal-deep/70 p-4 shadow-inner sm:p-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-sick">
          Synthesized audio
        </p>
        <p className="mt-2 font-mono text-[10px] text-parchment/55">
          Narration and ambient are mixed; one play control starts both.
        </p>
        {audioStatus === 'loading' && (
          <p className="mt-3 font-mono text-sm text-parchment/65 motion-safe:animate-pulse">
            Synthesizing narration and ambience…
          </p>
        )}
        {audioStatus === 'error' && audioError ? (
          <p className="mt-3 font-mono text-sm text-blood/90">
            Audio unavailable — {audioError}
          </p>
        ) : null}
        {audioStatus === 'ready' && buffers ? (
          <div className="mt-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="border border-stroke bg-charcoal-deep px-4 py-2 font-mono text-xs font-medium uppercase tracking-[0.2em] text-parchment/80 transition-colors hover:border-amber/45 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
                onClick={() => void togglePlay()}
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <span className="font-mono text-[10px] text-parchment/55 tabular-nums">
                {formatAudioTime(uiTime)} / {formatAudioTime(narrDuration)}
              </span>
            </div>
            <input
              type="range"
              className="mt-1 h-2 w-full cursor-pointer accent-amber"
              min={0}
              max={narrDuration || 0}
              step={0.02}
              value={Math.min(uiTime, narrDuration)}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Playback position"
            />
          </div>
        ) : null}
      </div>
    </>
  )
}

export function CompleteStep({
  theories,
  keyword,
  narrative,
  soundPrompt,
  onReturn,
}: {
  theories: { id: string; title: string; blurb: string }[]
  keyword: string
  narrative: string
  soundPrompt: string
  onReturn: () => void
}) {
  const [audioPanelEpoch, setAudioPanelEpoch] = useState(0)
  const [audioStatus, setAudioStatus] = useState<AudioStatus>('loading')
  const [audioError, setAudioError] = useState<string | null>(null)
  const [buffers, setBuffers] = useState<AudioBuffers | null>(null)
  const [wordTimings, setWordTimings] = useState<WordTiming[]>([])

  const audioCtxRef = useRef<AudioContext | null>(null)

  const getAudioContext = (): AudioContext => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext()
    }
    return audioCtxRef.current
  }

  const copySoundPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(soundPrompt)
    } catch {
      /* ignore */
    }
  }, [soundPrompt])

  useEffect(() => {
    setBuffers(null)
    setWordTimings([])
    setAudioPanelEpoch((n) => n + 1)

    let cancelled = false
    const ac = new AbortController()

    const run = async () => {
      setAudioStatus('loading')
      setAudioError(null)
      try {
        const res = await fetch('/api/elevenlabs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ narrative, soundPrompt }),
          signal: ac.signal,
        })
        const data: {
          narrationAudio?: string
          ambientAudio?: string
          mimeType?: string
          wordTimings?: WordTiming[]
          error?: string
        } = await res.json()
        if (!res.ok) {
          throw new Error(data.error ?? `Request failed (${res.status})`)
        }
        if (
          typeof data.narrationAudio !== 'string' ||
          typeof data.ambientAudio !== 'string'
        ) {
          throw new Error('Invalid audio response from server.')
        }
        const narrAb = base64ToArrayBuffer(data.narrationAudio)
        const ambAb = base64ToArrayBuffer(data.ambientAudio)
        const ctx = getAudioContext()
        const [narrBuf, ambBuf] = await Promise.all([
          ctx.decodeAudioData(narrAb.slice(0)),
          ctx.decodeAudioData(ambAb.slice(0)),
        ])
        const timings = Array.isArray(data.wordTimings) ? data.wordTimings : []
        if (cancelled) return
        setBuffers({ narr: narrBuf, amb: ambBuf })
        setWordTimings(timings)
        setAudioStatus('ready')
      } catch (e) {
        if (cancelled || (e instanceof DOMException && e.name === 'AbortError')) {
          return
        }
        setAudioStatus('error')
        setAudioError(
          e instanceof Error ? e.message : 'Audio synthesis failed.',
        )
      }
    }

    void run()

    return () => {
      cancelled = true
      ac.abort()
    }
  }, [narrative, soundPrompt])

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-6 sm:py-8">
      <div className="dossier-panel border border-stroke bg-well/90 p-6 sm:p-8">
        <TransmissionHeader keyword={keyword} />
        <NarrativeAndAudioPanel
          key={audioPanelEpoch}
          narrative={narrative}
          wordTimings={wordTimings}
          buffers={buffers}
          audioStatus={audioStatus}
          audioError={audioError}
          getAudioContext={getAudioContext}
        />
        <SelectedTheoriesPanel theories={theories} />
        <SoundPromptPanel soundPrompt={soundPrompt} onCopy={copySoundPrompt} />
        <ReturnToMenuButton onReturn={onReturn} />
      </div>
    </main>
  )
}
