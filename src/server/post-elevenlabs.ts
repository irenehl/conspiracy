import { z } from 'zod'

import { wordTimingsFromAlignment } from '~/lib/wordTimingsFromAlignment'

const bodySchema = z.object({
  narrative: z.string().min(1),
  soundPrompt: z.string().min(1),
})

const ELEVEN_BASE = 'https://api.elevenlabs.io'

async function readElevenLabsError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { detail?: unknown }
    if (Array.isArray(j.detail)) {
      const first = j.detail[0] as { msg?: string } | undefined
      return first?.msg ?? res.statusText
    }
    if (typeof j.detail === 'string') return j.detail
  } catch {
    /* ignore */
  }
  return res.statusText || 'ElevenLabs request failed'
}

function toBase64(buf: ArrayBuffer): string {
  return Buffer.from(buf).toString('base64')
}

const alignmentSchema = z.object({
  characters: z.array(z.string()),
  character_start_times_seconds: z.array(z.number()),
  character_end_times_seconds: z.array(z.number()),
})

type TtsWithTimestamps = {
  audio_base64?: string
  alignment?: unknown
}

export async function postElevenLabs(req: Request): Promise<Response> {
  const apiKey = process.env.ELEVEN_LABS_API_KEY
  const voiceId = process.env.VOICE_ID

  if (!apiKey || !voiceId) {
    return Response.json(
      {
        error:
          'Server misconfiguration: ELEVEN_LABS_API_KEY and VOICE_ID must be set.',
      },
      { status: 503 },
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request.', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { narrative, soundPrompt } = parsed.data

  const headers = {
    'xi-api-key': apiKey,
    'Content-Type': 'application/json',
  } as const

  try {
    const [ttsRes, sfxRes] = await Promise.all([
      fetch(
        `${ELEVEN_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps`,
        {
          method: 'POST',
          headers: {
            ...headers,
            Accept: 'application/json',
          },
          body: JSON.stringify({
            text: narrative,
            model_id: 'eleven_turbo_v2_5',
          }),
        },
      ),
      fetch(`${ELEVEN_BASE}/v1/sound-generation`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: soundPrompt,
          loop: true,
          duration_seconds: 22,
        }),
      }),
    ])

    if (!ttsRes.ok) {
      const msg = await readElevenLabsError(ttsRes)
      console.error('[api/elevenlabs] TTS error', ttsRes.status, msg)
      return Response.json(
        { error: `Narration synthesis failed: ${msg}` },
        { status: 502 },
      )
    }

    if (!sfxRes.ok) {
      const msg = await readElevenLabsError(sfxRes)
      console.error('[api/elevenlabs] sound-generation error', sfxRes.status, msg)
      return Response.json(
        { error: `Ambient sound failed: ${msg}` },
        { status: 502 },
      )
    }

    let ttsJson: TtsWithTimestamps
    let ambientArrayBuffer: ArrayBuffer
    try {
      const [json, ambientBuf] = await Promise.all([
        ttsRes.json() as Promise<TtsWithTimestamps>,
        sfxRes.arrayBuffer(),
      ])
      ttsJson = json
      ambientArrayBuffer = ambientBuf
    } catch {
      return Response.json(
        { error: 'Invalid narration response from ElevenLabs.' },
        { status: 502 },
      )
    }

    const audioB64 = ttsJson.audio_base64
    if (typeof audioB64 !== 'string' || !audioB64.length) {
      return Response.json(
        { error: 'Narration response missing audio.' },
        { status: 502 },
      )
    }

    const rawAlignment = ttsJson.alignment
    const parsedAlignment =
      rawAlignment == null ? null : alignmentSchema.safeParse(rawAlignment)
    const alignment = parsedAlignment?.success ? parsedAlignment.data : null
    const wordTimings = wordTimingsFromAlignment(alignment ?? undefined)

    return Response.json({
      narrationAudio: audioB64,
      ambientAudio: toBase64(ambientArrayBuffer),
      wordTimings,
      mimeType: 'audio/mpeg',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio generation failed.'
    console.error('[api/elevenlabs]', err)
    return Response.json({ error: message }, { status: 500 })
  }
}
