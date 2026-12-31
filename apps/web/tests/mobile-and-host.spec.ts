import { expect, test } from '@playwright/test'

test('integrates with YunLeFun iOS JSAPI v8 native navigation lifecycle', async ({ page }) => {
  await page.addInitScript(() => {
    const navCalls: unknown[] = []
    Object.defineProperty(window, '__navCalls', { value: navCalls })
    Object.defineProperty(window, 'ylf', {
      configurable: true,
      value: {
        canIUse: async (method: string) => ['setAppNavigation', 'haptic', 'setClipboard'].includes(method),
        getEnv: async () => ({
          capsuleRect: { height: 32, width: 44, x: 334, y: -38 },
          capsuleVisible: true,
          displayMode: 'titlebar',
          platform: 'ios',
          safeAreaInsets: { bottom: 34, left: 0, right: 0, top: 0 },
          titleBarVisible: true,
          trusted: true,
        }),
        haptic: async () => {},
        inYunleApp: true,
        setAppNavigation: async (config: unknown) => {
          navCalls.push(config)
          return true
        },
        setClipboard: async () => {},
        version: 8,
      },
    })
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?example=neutral')

  await expect(page.locator('html')).toHaveClass(/ylf-native-nav/)
  await expect(page.locator('.bottom-menu')).toHaveCount(0)
  await expect(page.locator('.app-toolbar')).toBeHidden()

  const firstConfig = await page.evaluate(() => (window as unknown as { __navCalls: Record<string, unknown>[] }).__navCalls[0])
  expect(firstConfig).toMatchObject({
    selectedTab: 'home',
    title: 'Web Resume',
    version: 1,
  })
  expect('appearance' in firstConfig).toBe(false)
  expect(Object.keys(firstConfig)).toHaveLength(5)

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ylf:navigation', { detail: { id: 'editor', kind: 'tab' } }))
  })
  await expect(page).toHaveURL(/\/editor/)
  await expect.poll(() => page.evaluate(() => {
    const calls = (window as unknown as { __navCalls: Array<{ selectedTab?: string } | null> }).__navCalls
    return calls.at(-1)?.selectedTab
  })).toBe('editor')

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ylf:navigation', { detail: { id: 'ai', kind: 'menu' } }))
  })
  const aiDialog = page.getByRole('dialog', { name: 'AI 简历助手' })
  await expect(aiDialog).toBeVisible()
  expect((await aiDialog.boundingBox())!.width).toBe(390)
  await page.keyboard.press('Escape')
  await expect(aiDialog).toBeHidden()

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ylf:navigation', { detail: { id: 'settings', kind: 'menu' } }))
  })
  await expect(page).toHaveURL('/settings')
  await page.getByRole('radio', { name: '深色', exact: true }).check()
  await expect.poll(() => page.evaluate(() => {
    const calls = (window as unknown as { __navCalls: Array<{ appearance?: string } | null> }).__navCalls
    return calls.at(-1)?.appearance
  })).toBe('dark')

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ylf:navigation', { detail: { id: 'editor', kind: 'tab' } }))
  })
  await expect(page).toHaveURL('/editor')
  await page.getByRole('button', { name: '全屏编辑' }).click()
  await expect.poll(() => page.evaluate(() => {
    const calls = (window as unknown as { __navCalls: unknown[] }).__navCalls
    return calls.at(-1)
  })).toBeNull()
  await page.getByRole('button', { name: '退出全屏' }).click()
  await expect.poll(() => page.evaluate(() => {
    const calls = (window as unknown as { __navCalls: Array<{ selectedTab?: string } | null> }).__navCalls
    return calls.at(-1)?.selectedTab
  })).toBe('editor')
})

test('clears immersive host capsule and copies self-contained export link and YAML inside YunLeFun app', async ({ page }) => {
  await page.addInitScript(() => {
    const copied: string[] = []
    Object.defineProperty(window, '__copied', { value: copied })
    Object.defineProperty(window, 'ylf', {
      configurable: true,
      value: {
        canIUse: async (method: string) => ['setClipboard', 'haptic'].includes(method),
        getEnv: async () => ({
          capsuleRect: { height: 32, width: 88, x: 290, y: 12 },
          capsuleVisible: true,
          displayMode: 'immersive',
          platform: 'ios',
          safeAreaInsets: { bottom: 34, left: 0, right: 0, top: 44 },
          titleBarVisible: false,
          trusted: true,
        }),
        haptic: async () => {},
        inYunleApp: true,
        setClipboard: async (text: string) => {
          copied.push(text)
        },
        version: 8,
      },
    })
    window.print = () => {
      throw new Error('window.print should not be called inside YunLeFun')
    }
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/editor')
  await expect(page.locator('.monaco-editor').first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--wr-host-capsule-right').trim())).toBe('108px')

  const toolbarPaddingRight = await page.locator('.app-toolbar').evaluate(el => Number.parseFloat(getComputedStyle(el).paddingRight))
  expect(toolbarPaddingRight).toBeGreaterThanOrEqual(108)

  await page.evaluate(() => {
    window.monaco!.editor.getEditors()[0]!.setValue('basics:\n  name: 宿主内编辑测试\n  label: 产品经理\n')
  })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('宿主内编辑测试')

  await page.getByRole('button', { name: '导出 PDF' }).click()
  await expect(page.getByText('请在系统浏览器中导出', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied[0] || '')).toContain('#resume=')

  await page.locator('.editor-bar').getByRole('button', { name: '导出 YAML 源文件' }).click()
  await expect(page.getByText('已复制 宿主内编辑测试.resume.yml 内容', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied[1] || '')).toContain('宿主内编辑测试')
})

test('adapts mobile layout, Monaco editor options, touch reorder controls, and fullscreen safe areas', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 })
  for (const route of ['/', '/explore', '/user', '/settings', '/about']) {
    await page.goto(route)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `overflow on ${route} at 320px`).toBeLessThanOrEqual(0)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?example=neutral')
  await page.getByRole('link', { name: '编辑器', exact: true }).click()
  await expect(page.locator('.monaco-editor').first()).toBeVisible()
  await page.addStyleTag({ content: ':root { --safe-area-inset-top: 59px; --safe-area-inset-bottom: 34px; }' })

  await expect(page.locator('.monaco-editor .minimap')).toBeHidden()
  await expect(page.locator('.resume-section__controls').first()).toHaveCSS('opacity', '0.92')
  await expect(page.locator('.resume-section__drag-handle').first()).toBeHidden()
  const moveDown = page.locator('.resume-section__controls').first().locator('button:not(.resume-section__drag-handle)').last()
  expect((await moveDown.boundingBox())!.height).toBeGreaterThanOrEqual(40)

  await page.getByRole('button', { name: '全屏编辑' }).click()
  const exitFullscreen = page.getByRole('button', { name: '退出全屏' })
  await expect(exitFullscreen).toBeVisible()
  expect((await exitFullscreen.boundingBox())!.y).toBeGreaterThanOrEqual(69)
  await exitFullscreen.click()

  await page.setViewportSize({ width: 844, height: 390 })
  for (const route of ['/', '/editor', '/explore', '/user', '/settings', '/about']) {
    await page.goto(route)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `overflow on ${route} at 844x390`).toBeLessThanOrEqual(0)
  }
})
