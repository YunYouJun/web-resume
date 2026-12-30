export const appearanceOptions = {
  palette: ['blue', 'forest', 'plum', 'slate'],
  font: ['sans', 'serif'],
  density: ['comfortable', 'dense'],
  photo: ['square', 'rounded', 'circle'],
} as const

export type ResumeAppearance = { [K in keyof typeof appearanceOptions]: typeof appearanceOptions[K][number] }
export const defaultResumeAppearance: ResumeAppearance = {
  palette: 'blue',
  font: 'sans',
  density: 'comfortable',
  photo: 'square',
}

export const resumePalettes = {
  blue: {
    heading: '#000000',
    accent: '#0969da',
    strong: '#1d1d1f',
    darkHeading: '#f3f4f6',
    darkAccent: '#60a5fa',
    darkStrong: '#242933',
  },
  forest: {
    heading: '#166448',
    accent: '#166448',
    strong: '#163b30',
    darkHeading: '#5fd4a6',
    darkAccent: '#5fd4a6',
    darkStrong: '#163b30',
  },
  plum: {
    heading: '#783c78',
    accent: '#783c78',
    strong: '#3e2540',
    darkHeading: '#d896df',
    darkAccent: '#d896df',
    darkStrong: '#3e2540',
  },
  slate: {
    heading: '#475569',
    accent: '#475569',
    strong: '#253044',
    darkHeading: '#cbd5e1',
    darkAccent: '#94a3b8',
    darkStrong: '#253044',
  },
}

export function resolveResumeAppearance(value: unknown): ResumeAppearance {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return Object.fromEntries(Object.entries(appearanceOptions).map(([key, options]) => [
    key,
    (options as readonly unknown[]).includes(source[key]) ? source[key] : defaultResumeAppearance[key as keyof ResumeAppearance],
  ])) as ResumeAppearance
}

export function applyResumeAppearanceToUrl(url: URL, appearance: ResumeAppearance) {
  for (const [key, value] of Object.entries(resolveResumeAppearance(appearance)))
    url.searchParams.set(key, value)
  return url
}

export function resumeAppearanceStyle(appearance: ResumeAppearance) {
  const resolved = resolveResumeAppearance(appearance)
  const palette = resumePalettes[resolved.palette]
  return {
    '--resume-theme-accent': palette.accent,
    '--resume-theme-heading': palette.heading,
    '--resume-theme-strong': palette.strong,
    '--resume-theme-accent-dark': palette.darkAccent,
    '--resume-theme-heading-dark': palette.darkHeading,
    '--resume-theme-strong-dark': palette.darkStrong,
  }
}
