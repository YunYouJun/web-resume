import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('imports a local YAML file, clears stale query params, rejects unrelated files, and exports YAML and Markdown', async ({ page }) => {
  await page.goto('/?example=neutral')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('林知行')

  const [badChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: '文件', exact: true }).click().then(() => page.getByRole('menuitem', { name: '导入本地文件' }).click()),
  ])
  await badChooser.setFiles({
    buffer: Buffer.from('{"unrelated": true}', 'utf8'),
    mimeType: 'application/json',
    name: 'config.json',
  })
  await expect(page.getByText('本地文件导入失败', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('林知行')

  const localYaml = `basics:
  name: 本地导入测试
  label: 全栈工程师
  email: local@example.com
  phone: '138 0000 9999'
skills:
  - name: 语言
    keywords:
      - TypeScript
  - name: Python
`

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: '文件', exact: true }).click().then(() => page.getByRole('menuitem', { name: '导入本地文件' }).click()),
  ])
  await chooser.setFiles({
    buffer: Buffer.from(localYaml, 'utf8'),
    mimeType: 'text/yaml',
    name: 'local-test.resume.yml',
  })

  await expect(page.getByRole('heading', { level: 1 })).toContainText('本地导入测试')
  await expect(page).not.toHaveURL(/example=neutral/)

  await page.getByRole('link', { name: '发现', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '选择预览数据' })).toContainText('当前简历')
  await expect(page.locator('.resume-preview .resume h1').first()).toContainText('本地导入测试')

  await page.getByRole('link', { name: '编辑器', exact: true }).click()
  await expect(page.locator('.monaco-editor').first()).toBeVisible()

  const [yamlDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.editor-bar').getByRole('button', { name: '导出 YAML 源文件' }).click(),
  ])
  expect(yamlDownload.suggestedFilename()).toBe('本地导入测试.resume.yml')
  expect(await readFile((await yamlDownload.path())!, 'utf8')).toContain('本地导入测试')

  await page.getByRole('menuitem', { name: '文件', exact: true }).click()
  const [mdDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: '导出 Markdown' }).click(),
  ])
  expect(mdDownload.suggestedFilename()).toBe('本地导入测试.md')
  const md = await readFile((await mdDownload.path())!, 'utf8')
  expect(md).toContain('# 本地导入测试')
  expect(md).toContain('- **Python**')
  expect(md).toContain('(tel:13800009999)')
})

test('switches editor views, tweaks appearance inline, and shows YAML error diagnostics', async ({ page }) => {
  await page.goto('/?example=neutral')
  await page.getByRole('link', { name: '编辑器', exact: true }).click()
  await expect(page.locator('.monaco-editor').first()).toBeVisible()

  await page.locator('.editor-bar').getByRole('button', { name: '预览', exact: true }).click()
  await expect(page.locator('.editor-container')).toBeHidden()
  await page.locator('.editor-bar').getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.locator('.resume-container')).toBeHidden()
  await expect(page.locator('.editor-container')).toBeVisible()
  await page.locator('.editor-bar').getByRole('button', { name: '分栏', exact: true }).click()

  await page.locator('.editor-bar').getByRole('button', { name: '外观', exact: true }).click()
  await page.locator('.editor-appearance-popover').getByRole('button', { name: '森林绿', exact: true }).click()
  await expect(page.locator('.editor-resume')).toHaveAttribute('data-theme', 'forest')
  await page.keyboard.press('Escape')

  await page.evaluate(() => {
    window.monaco!.editor.getEditors()[0]!.setValue('basics:\n  name: 42\n')
  })

  const errorCard = page.locator('.editor-error-card')
  await expect(errorCard).toBeVisible()
  await expect(errorCard).toContainText('YAML 暂时无法渲染')
  await errorCard.getByRole('button', { name: '交给 AI 修复' }).click()

  const dialog = page.getByRole('dialog', { name: 'AI 简历助手' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: '生成的提示词' })).toHaveValue(/修复|string/i)
})

test('runs the local-first AI workflow: redacted round-trip, restore contacts, undo from home, and health check', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __copiedPrompt?: string }).__copiedPrompt = text
        },
      },
    })
  })

  await page.goto('/?example=neutral')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('林知行')

  await page.getByRole('menuitem', { name: '视图', exact: true }).click()
  await page.getByRole('menuitem', { name: 'AI 简历助手' }).click()
  const dialog = page.getByRole('dialog', { name: 'AI 简历助手' })
  await expect(dialog).toBeVisible()

  const promptBox = dialog.getByRole('textbox', { name: '生成的提示词' })
  await expect(promptBox).toHaveValue(/redacted-1@example\.invalid/)
  await expect(promptBox).toHaveValue(/\[PHONE_REDACTED_1\]/)
  await dialog.getByRole('button', { name: '复制提示词' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copiedPrompt?: string }).__copiedPrompt || '')).toContain('redacted-1@example.invalid')

  await dialog.getByRole('tab', { name: '应用输出' }).click()
  const aiReply = [
    '已经帮你优化好了：',
    '```yaml',
    'basics:',
    '  name: AI 润色测试',
    '  label: 资深前端工程师',
    '  email: redacted-1@example.invalid',
    '  phone: \'[PHONE_REDACTED_1]\'',
    'work:',
    '  - name: 云端科技',
    '    position: 前端负责人',
    '    startDate: 2023-01',
    '    highlights:',
    '      - 构建性能提升 48%，发布耗时缩短至 3 分钟。',
    '```',
  ].join('\n')
  await dialog.getByRole('textbox', { name: '粘贴 AI 返回的内容' }).fill(aiReply)
  await expect(dialog.getByText('校验通过，可安全应用')).toBeVisible()
  await dialog.getByRole('button', { name: '应用到编辑器（可撤销）' }).click()

  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/editor/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('AI 润色测试')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('web-resume-text') || '')).toContain('hello@example.com')

  await page.evaluate(() => window.monaco!.editor.getEditors()[0]!.trigger('test', 'undo', null))
  await expect(page.getByRole('heading', { level: 1 })).toContainText('林知行')

  await page.locator('.editor-bar').getByRole('button', { name: 'AI 助手', exact: true }).click()
  await dialog.getByRole('tab', { name: '本地体检' }).click()
  await expect(dialog.getByText('简历健康分')).toBeVisible()
  await expect(dialog.getByText('量化成果占比')).toBeVisible()
})

test('applies AI output from empty home screen without initial example overwriting it', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: '三步开始制作简历' })).toBeVisible()
  await page.getByRole('button', { name: 'AI 简历助手' }).click()

  const dialog = page.getByRole('dialog', { name: 'AI 简历助手' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: '应用输出' }).click()
  await dialog.getByRole('textbox', { name: '粘贴 AI 返回的内容' }).fill('```yaml\nbasics:\n  name: 空首页导入\n  label: 产品经理\n```')
  await expect(dialog.getByText('校验通过，可安全应用')).toBeVisible()
  await dialog.getByRole('button', { name: '应用到编辑器（可撤销）' }).click()

  await expect(page).toHaveURL(/\/editor/)
  await expect(page.locator('.monaco-editor').first()).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('空首页导入')
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('空首页导入')
})

test('scopes dark mode preview styles and AppSelect highlight states cleanly', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('radio', { name: '深色', exact: true }).check()
  await expect(page.locator('html')).toHaveClass(/dark/)

  await page.getByRole('combobox', { name: /默认模板/ }).click()
  const options = page.locator('.app-select__item')
  const firstFontWeight = await options.nth(0).evaluate(el => getComputedStyle(el).fontWeight)
  const secondFontWeight = await options.nth(1).evaluate(el => getComputedStyle(el).fontWeight)
  expect(Number(firstFontWeight)).toBeGreaterThan(Number(secondFontWeight))
  await page.keyboard.press('Escape')

  await page.goto('/explore')
  const htmlBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundImage)
  expect(htmlBg).toBe('none')
  await expect(page.locator('.resume-preview').first()).toHaveCSS('background-color', 'rgb(35, 39, 48)')
})

test('exposes dark mode toggle and AI assistant in mobile More menu without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?example=neutral')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await page.getByRole('button', { name: '更多' }).click()
  await page.getByRole('menuitem', { name: '切换深色模式' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  await page.getByRole('button', { name: '更多' }).click()
  await page.getByRole('menuitem', { name: 'AI 简历助手' }).click()
  const dialog = page.getByRole('dialog', { name: 'AI 简历助手' })
  await expect(dialog).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})
