export type ConspiracyOption = {
  id: string
  title: string
  blurb: string
}

/** Fictional parody entries for gameplay only — not factual claims. */
export const CONSPIRACY_OPTIONS: ConspiracyOption[] = [
  {
    id: 'lunar-soundstage',
    title: 'The lunar soundstage',
    blurb: 'Footprints too crisp. Stars missing. One small hoax for man.',
  },
  {
    id: 'chem-contrails',
    title: 'Atmospheric amendment program',
    blurb: 'Commercial flights that leave grids. Skywriters with budgets.',
  },
  {
    id: 'deep-state-cafeteria',
    title: 'Deep state cafeteria',
    blurb: 'Every leak traces back to the same vending machine contract.',
  },
  {
    id: 'birds-arent',
    title: 'Avian firmware update',
    blurb: 'Feathers are mesh. Songbirds are charging on power lines.',
  },
  {
    id: 'time-cube-lite',
    title: 'Calendar drift correction',
    blurb: 'February gets shorter every century on purpose. You noticed.',
  },
  {
    id: 'hollow-hq',
    title: 'Hollow headquarters',
    blurb: 'Your favorite tech campus has sub-basements that don’t exist on maps.',
  },
]
