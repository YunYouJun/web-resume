import { describe, expect, it } from 'vitest'
import { formatShortcut, isApplePlatform } from './shortcuts'

describe('shortcuts', () => {
  it('detects Apple platforms safely', () => {
    expect(isApplePlatform('MacIntel', '')).toBe(true)
    expect(isApplePlatform('', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe(true)
    expect(isApplePlatform('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false)
    expect(isApplePlatform('', '')).toBe(false)
  })

  it('formats shortcuts for Apple platforms', () => {
    expect(formatShortcut('Mod+Shift+P', true)).toBe('⌘⇧P')
    expect(formatShortcut('Mod+,', true)).toBe('⌘,')
    expect(formatShortcut('Mod+P', true)).toBe('⌘P')
    expect(formatShortcut('Mod+Alt+K', true)).toBe('⌘⌥K')
    expect(formatShortcut('F1', true)).toBe('F1')
  })

  it('formats shortcuts for non-Apple platforms', () => {
    expect(formatShortcut('Mod+Shift+P', false)).toBe('Ctrl+Shift+P')
    expect(formatShortcut('Mod+,', false)).toBe('Ctrl+,')
    expect(formatShortcut('Mod+P', false)).toBe('Ctrl+P')
    expect(formatShortcut('Mod+Alt+K', false)).toBe('Ctrl+Alt+K')
    expect(formatShortcut('F1', false)).toBe('F1')
  })
})
