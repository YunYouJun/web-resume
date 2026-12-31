export function isApplePlatform(platform?: string, userAgent?: string): boolean {
  if (platform === undefined && userAgent === undefined) {
    if (typeof navigator === 'undefined')
      return false
    platform = navigator.platform || ''
    userAgent = navigator.userAgent || ''
  }

  return /Mac|iPhone|iPad|iPod/i.test(`${platform || ''} ${userAgent || ''}`)
}

const APPLE_TOKEN_MAP: Record<string, string> = {
  Mod: '⌘',
  Shift: '⇧',
  Alt: '⌥',
}

const DEFAULT_TOKEN_MAP: Record<string, string> = {
  Mod: 'Ctrl',
}

export function formatShortcut(shortcut: string, apple = isApplePlatform()): string {
  const tokens = shortcut
    .split('+')
    .map(token => token.trim())
    .filter(Boolean)

  if (apple)
    return tokens.map(token => APPLE_TOKEN_MAP[token] || token).join('')

  return tokens.map(token => DEFAULT_TOKEN_MAP[token] || token).join('+')
}
