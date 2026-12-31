import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildHostAppNavigationConfig,
  computeHostCapsuleInset,
  copyTextWithHostFallback,
  resolveHostTabId,
  sanitizeNavLabel,
  triggerHostHaptic,
} from './ylf-host'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ylf-host helpers', () => {
  it('sanitizes navigation labels to satisfy native CloudAppNavigation rules', () => {
    expect(sanitizeNavLabel('  Web/Resume: <v1>\n(test)  ', 32)).toBe('Web Resume v1 test')
    expect(sanitizeNavLabel('一二三四五六七八九十甲乙丙', 12)).toBe('一二三四五六七八九十甲乙')
    expect(sanitizeNavLabel('/:<>;=`', 12, 'Fallback')).toBe('Fallback')
  })

  it('builds strict v1 app navigation config with 5 keys for system and 6 keys for light/dark', () => {
    const labels = {
      menu: {
        ai: 'AI 简历助手',
        commands: '搜索命令',
        export: '导出 PDF',
        load: '加载简历',
        settings: '打开设置',
        share: '复制分享链接',
      },
      tabs: {
        editor: '编辑器',
        explore: '发现',
        home: '首页',
        user: '我的',
      },
    }

    const systemConfig = buildHostAppNavigationConfig({
      colorScheme: 'system',
      labels,
      path: '/editor',
    })
    expect(Object.keys(systemConfig)).toHaveLength(5)
    expect('appearance' in systemConfig).toBe(false)
    expect(systemConfig.selectedTab).toBe('editor')
    expect(systemConfig.tabs).toHaveLength(4)
    expect(systemConfig.menu).toHaveLength(6)
    const ids = [...systemConfig.tabs, ...systemConfig.menu].map(item => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const item of systemConfig.tabs) {
      expect(Object.keys(item).sort()).toEqual(['icon', 'id', 'title'])
      expect(item.title.length).toBeLessThanOrEqual(12)
    }

    const darkConfig = buildHostAppNavigationConfig({
      colorScheme: 'dark',
      labels,
      path: '/settings',
    })
    expect(Object.keys(darkConfig)).toHaveLength(6)
    expect(darkConfig.appearance).toBe('dark')
    expect(darkConfig.selectedTab).toBe('user')
  })

  it('maps routes to native tab IDs', () => {
    expect(resolveHostTabId('/')).toBe('home')
    expect(resolveHostTabId('/editor')).toBe('editor')
    expect(resolveHostTabId('/explore')).toBe('explore')
    expect(resolveHostTabId('/user')).toBe('user')
    expect(resolveHostTabId('/settings')).toBe('user')
    expect(resolveHostTabId('/privacy')).toBe('user')
    expect(resolveHostTabId('/support')).toBe('user')
    expect(resolveHostTabId('/about')).toBe('user')
  })

  it('computes capsule inset only for visible top capsules in immersive mode', () => {
    expect(computeHostCapsuleInset({
      capsuleRect: { height: 32, width: 88, x: 290, y: 12 },
      capsuleVisible: true,
      displayMode: 'immersive',
      titleBarVisible: false,
    }, 390)).toBe(108)

    expect(computeHostCapsuleInset({
      capsuleRect: { height: 32, width: 44, x: 334, y: -38 },
      capsuleVisible: true,
      displayMode: 'titlebar',
      titleBarVisible: true,
    }, 390)).toBe(0)

    expect(computeHostCapsuleInset({
      capsuleRect: { height: 32, width: 88, x: 290, y: 12 },
      capsuleVisible: false,
      displayMode: 'immersive',
    }, 390)).toBe(0)
  })

  it('prefers native host clipboard when available and falls back cleanly', async () => {
    const setClipboard = vi.fn(async () => {})
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('window', {
      ylf: {
        canIUse: vi.fn(async (method: string) => method === 'setClipboard'),
        inYunleApp: true,
        setClipboard,
      },
    })
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await expect(copyTextWithHostFallback('hello host')).resolves.toBe(true)
    expect(setClipboard).toHaveBeenCalledWith('hello host')
    expect(writeText).not.toHaveBeenCalled()

    vi.stubGlobal('window', { ylf: { inYunleApp: true } })
    await expect(copyTextWithHostFallback('hello web')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello web')
  })

  it('triggers haptic feedback only when capability is allowed and caches per host object', async () => {
    const canIUse = vi.fn(async (method: string) => method === 'haptic')
    const haptic = vi.fn(async () => {})
    vi.stubGlobal('window', { ylf: { canIUse, haptic, inYunleApp: true } })

    await triggerHostHaptic('light')
    await triggerHostHaptic('success')
    expect(canIUse).toHaveBeenCalledTimes(1)
    expect(haptic).toHaveBeenNthCalledWith(1, 'light')
    expect(haptic).toHaveBeenNthCalledWith(2, 'success')
  })
})
