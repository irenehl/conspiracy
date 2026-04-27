import { openai } from '@ai-sdk/openai'
import { generateObject } from 'ai'
import { z } from 'zod'

const requestSchema = z.object({
  theories: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        blurb: z.string(),
      }),
    )
    .min(3),
  keyword: z.string().min(1),
})

const hex6 = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/)
  .describe('Six-digit hex color including #')

const outputSchema = z.object({
  narrative: z
    .string()
    .describe(
      'Exactly one paragraph of fictional parody conspiracy text. Fun, mysterious tone. Weave every provided thread title and blurb and the keyword together. No lists, headings, or line breaks inside the paragraph.',
    ),
  soundPrompt: z
    .string()
    .describe(
      'One to three short sentences: text-to-ambient prompt for ElevenLabs-style generation. Instrumental only, no vocals. Mood matches the narrative. Evocative textures (drones, pulses, space, static, etc.).',
    ),
  palette: z
    .object({
      accent: hex6.describe(
        'Primary UI accent: vivid highlight that fits the story mood; readable on near-black brown backgrounds.',
      ),
      danger: hex6.describe(
        'Alert / “classified” emphasis; distinct hue from accent.',
      ),
      muted: hex6.describe(
        'Desaturated secondary label color; visible on dark charcoal.',
      ),
    })
    .describe(
      'Three #RRGGBB colors matching this story’s atmosphere. Not pure #000000 or #ffffff.',
    ),
})

const SYSTEM = `You write short fictional parody content for a recreational "conspiracy theory generator" game.
Rules:
- This is clearly fiction and parody, not factual claims.
- The narrative must incorporate every conspiracy thread the user selected (titles and blurbs) plus their keyword in one cohesive, playful, mysterious paragraph.
- Do not use bullet points, numbered lists, or multiple paragraphs in the narrative field.
- The sound prompt is separate: only instrumental ambient mood, suitable for ElevenLabs or similar; never mention vocals or lyrics.
- The palette must be exactly three distinct #RRGGBB colors chosen to match the narrative mood; they tint the game UI during this transmission only.`

export async function postGenerate(req: Request): Promise<Response> {
  if (!process.env.OPENAI_API_KEY) {
    return Response.json(
      { error: 'Server misconfiguration: OPENAI_API_KEY is not set.' },
      { status: 503 },
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request.', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { theories, keyword } = parsed.data
  const userPayload = JSON.stringify(
    { theories, keyword },
    null,
    2,
  )

  try {
    const { object } = await generateObject({
      model: openai('gpt-4o-mini'),
      schema: outputSchema,
      system: SYSTEM,
      prompt: `Generate the narrative paragraph, the ambient sound prompt, and the UI palette for this player payload:\n${userPayload}`,
    })

    return Response.json({
      narrative: object.narrative,
      soundPrompt: object.soundPrompt,
      palette: object.palette,
    })
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Generation failed.'
    console.error('[api/generate]', err)
    return Response.json({ error: message }, { status: 500 })
  }
}
