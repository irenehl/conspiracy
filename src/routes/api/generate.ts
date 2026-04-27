import { createFileRoute } from '@tanstack/react-router'
import { postGenerate } from '~/server/post-generate'

export const Route = createFileRoute('/api/generate')({
  server: {
    handlers: {
      POST: async ({ request }) => postGenerate(request),
    },
  },
})
