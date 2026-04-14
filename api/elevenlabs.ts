import { z } from 'zod'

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

export async function POST(req: Request): Promise<Response> {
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
        `${ELEVEN_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            ...headers,
            Accept: 'audio/mpeg',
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

    const [narrationBuf, ambientBuf] = await Promise.all([
      ttsRes.arrayBuffer(),
      sfxRes.arrayBuffer(),
    ])

    return Response.json({
      narrationAudio: toBase64(narrationBuf),
      ambientAudio: toBase64(ambientBuf),
      mimeType: 'audio/mpeg',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio generation failed.'
    console.error('[api/elevenlabs]', err)
    return Response.json({ error: message }, { status: 500 })
  }
}
