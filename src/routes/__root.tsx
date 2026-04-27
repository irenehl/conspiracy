/// <reference types="vite/client" />
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { DefaultCatchBoundary } from '~/components/DefaultCatchBoundary'
import { NotFound } from '~/components/NotFound'
import appCss from '~/index.css?url'

const THEME_BOOT_SCRIPT = `;(function(){try{var t=localStorage.getItem('ctg-theme');var root=document.documentElement;root.classList.remove('theme-dark','theme-light');if(t==='light'){root.classList.add('theme-light');root.style.colorScheme='light'}else{root.classList.add('theme-dark');root.style.colorScheme='dark'}}catch(e){document.documentElement.classList.add('theme-dark');document.documentElement.style.colorScheme='dark'}})()`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1.0',
      },
      {
        name: 'description',
        content:
          'Conspiracy Theory Generator — a fictional procedural narrative hazard.',
      },
      { title: 'Conspiracy Theory Generator' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      {
        rel: 'preconnect',
        href: 'https://fonts.googleapis.com',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=IBM+Plex+Mono:ital,wght@0,400;0,500;0,600;1,400&display=swap',
      },
    ],
    scripts: [
      {
        type: 'text/javascript',
        dangerouslySetInnerHTML: { __html: THEME_BOOT_SCRIPT },
      },
    ],
  }),
  errorComponent: DefaultCatchBoundary,
  notFoundComponent: () => <NotFound />,
  shellComponent: RootDocument,
})

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className="theme-dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
