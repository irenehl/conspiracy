import { createFileRoute } from '@tanstack/react-router'
import { postElevenLabs } from '~/server/post-elevenlabs'

export const Route = createFileRoute('/api/elevenlabs')({
  server: {
    handlers: {
      POST: async ({ request }) => postElevenLabs(request),
    },
  },
})
