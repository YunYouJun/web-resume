import type { ColorSchemePreference } from '~/composables/dark'

export type HostTabId = 'home' | 'editor' | 'explore' | 'user'
export type HostMenuActionId = 'load' | 'ai' | 'export' | 'share' | 'commands' | 'settings'

export const HOST_TAB_PATHS: Record<HostTabId, string> = {
  home: '/',
  editor: '/editor',
  explore: '/explore',
  user: '/user',
}

const BANNED_NAV_CHARS_RE = /[/\\:<>{}();=`]/g
const CONTROL_CHARS_RE = /\p{Cc}/gu
const capabilityCache = new WeakMap<object, Map<string, boolean>>()

export function isInYunLeFunApp(): boolean {
  return typeof window !== 'undefined' && window.ylf?.inYunleApp === true
}

export function sanitizeNavLabel(value: string, limit: number, fallback = ''): string {
  const cleaned = value
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(BANNED_NAV_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const sliced = Array.from(cleaned).slice(0, limit).join('').trim()
  return sliced || fallback
}

export function resolveHostTabId(path: string): HostTabId {
  if (path === '/editor')
    return 'editor'
  if (path === '/explore')
    return 'explore'
  if (['/user', '/settings', '/support', '/privacy', '/about'].includes(path))
    return 'user'
  return 'home'
}

export interface HostAppNavigationLabels {
  tabs: Record<HostTabId, string>
  menu: Record<HostMenuActionId, string>
}

export function buildHostAppNavigationConfig(options: {
  colorScheme: ColorSchemePreference
  labels: HostAppNavigationLabels
  path: string
  title?: string
}): YunLeFunAppNavigationConfig {
  const title = sanitizeNavLabel(options.title || 'Web Resume', 32, 'Web Resume')
  const appearance = options.colorScheme === 'light' || options.colorScheme === 'dark'
    ? options.colorScheme
    : undefined

  return {
    version: 1,
    title,
    ...(appearance ? { appearance } : {}),
    tabs: [
      { id: 'home', title: sanitizeNavLabel(options.labels.tabs.home, 12, 'Home'), icon: 'doc.text' },
      { id: 'editor', title: sanitizeNavLabel(options.labels.tabs.editor, 12, 'Editor'), icon: 'square.and.pencil' },
      { id: 'explore', title: sanitizeNavLabel(options.labels.tabs.explore, 12, 'Explore'), icon: 'safari' },
      { id: 'user', title: sanitizeNavLabel(options.labels.tabs.user, 12, 'Profile'), icon: 'person' },
    ],
    menu: [
      { id: 'load', title: sanitizeNavLabel(options.labels.menu.load, 32, 'Load'), icon: 'folder' },
      { id: 'ai', title: sanitizeNavLabel(options.labels.menu.ai, 32, 'AI'), icon: 'sparkles' },
      { id: 'export', title: sanitizeNavLabel(options.labels.menu.export, 32, 'Export'), icon: 'printer' },
      { id: 'share', title: sanitizeNavLabel(options.labels.menu.share, 32, 'Share'), icon: 'square.and.arrow.up' },
      { id: 'commands', title: sanitizeNavLabel(options.labels.menu.commands, 32, 'Commands'), icon: 'magnifyingglass' },
      { id: 'settings', title: sanitizeNavLabel(options.labels.menu.settings, 32, 'Settings'), icon: 'gearshape' },
    ],
    selectedTab: resolveHostTabId(options.path),
  }
}

export function computeHostCapsuleInset(env: YunLeFunHostEnv | undefined, viewportWidth: number): number {
  if (!env || viewportWidth <= 0)
    return 0
  const isImmersive = (env.displayMode ?? 'immersive') === 'immersive' || env.titleBarVisible === false
  if (!isImmersive || env.capsuleVisible === false)
    return 0
  const rect = env.capsuleRect
  if (!rect || rect.width <= 0 || rect.height <= 0 || rect.y < 0 || rect.y >= 64 || rect.x >= viewportWidth)
    return 0
  return Math.max(0, Math.ceil(viewportWidth - rect.x + 8))
}

async function canUseHostCapability(method: string): Promise<boolean> {
  if (!isInYunLeFunApp())
    return false
  const host = window.ylf
  if (!host || typeof host.canIUse !== 'function')
    return false
  let cache = capabilityCache.get(host)
  if (!cache) {
    cache = new Map()
    capabilityCache.set(host, cache)
  }
  const cached = cache.get(method)
  if (cached !== undefined)
    return cached
  try {
    const allowed = Boolean(await host.canIUse(method))
    cache.set(method, allowed)
    return allowed
  }
  catch {
    return false
  }
}

export async function copyTextWithHostFallback(text: string): Promise<boolean> {
  if (isInYunLeFunApp() && typeof window.ylf?.setClipboard === 'function') {
    try {
      if (await canUseHostCapability('setClipboard')) {
        await window.ylf.setClipboard(text)
        return true
      }
    }
    catch {
      // Fall through to standard Web Clipboard / legacy textarea fallback.
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    }
    catch {
      // Fall through to execCommand fallback for restricted WebViews.
    }
  }

  if (typeof document !== 'undefined' && document.body) {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    try {
      textarea.focus()
      textarea.select()
      textarea.setSelectionRange(0, text.length)
      return Boolean(document.execCommand?.('copy'))
    }
    catch {
      return false
    }
    finally {
      textarea.remove()
    }
  }

  return false
}

export async function triggerHostHaptic(style: YunLeFunHapticStyle): Promise<void> {
  if (!isInYunLeFunApp() || typeof window.ylf?.haptic !== 'function')
    return
  try {
    if (await canUseHostCapability('haptic'))
      await window.ylf.haptic(style)
  }
  catch {
    // Haptics are optional progressive enhancements.
  }
}
