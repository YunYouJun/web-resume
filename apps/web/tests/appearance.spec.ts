import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

// Keep the PWA from bypassing the network fixtures in this appearance test.
test.use({ serviceWorkers: 'block' })

async function chooseOption(page: Page, comboboxName: string | RegExp, optionName: string) {
  await page.getByRole('combobox', { name: comboboxName }).click()
  await page.getByRole('option', { name: optionName, exact: true }).click()
}

const customized = { palette: 'forest', font: 'serif', density: 'dense', photo: 'circle' }

test('customizes appearance, persists it, shares it and exports the same styles', async ({ page, context, browser, browserName }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { (window as any).__copiedLink = text },
    } })
  })
  await context.route(/^https:\/\/api\.(iconify\.design|simplesvg\.com|unisvg\.com)\//, (route) => {
    const url = new URL(route.request().url())
    const icons = Object.fromEntries((url.searchParams.get('icons')?.split(',') || []).map(name => [name, { body: '<path d="M2 2h12v12H2z"/>' }]))
    return route.fulfill({ json: { prefix: url.pathname.slice(1).replace('.json', ''), icons, width: 16, height: 16 }, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.goto('/?example=neutral')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('林知行')
  await expect(page.locator('.resume .resume__content h2').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  const yamlBefore = await page.evaluate(() => localStorage.getItem('web-resume-text'))
  await page.goto('/settings')
  await expect(page).toHaveTitle(/设置|Settings/)
  await chooseOption(page, /默认模板/, '专业侧栏')
  await page.getByRole('radio', { name: '森林绿', exact: true }).check()
  await chooseOption(page, '简历字体', '典雅衬线')
  await chooseOption(page, '内容间距', '紧凑')
  await chooseOption(page, '照片形状', '圆形')
  const preview = page.getByRole('region', { name: '简历外观预览' }).locator('.resume')
  await expect(preview).toHaveAttribute('data-theme', 'forest')
  await expect(preview).toHaveAttribute('data-font', 'serif')
  await expect(preview).toHaveAttribute('data-density', 'dense')
  await expect(preview).toHaveCSS('--resume-theme-accent', '#166448')
  await page.reload()
  await expect(page.getByRole('radio', { name: '森林绿', exact: true })).toBeChecked()
  await expect(page.getByRole('combobox', { name: '照片形状', exact: true })).toContainText('圆形')
  expect(await page.evaluate(() => localStorage.getItem('web-resume-text'))).toBe(yamlBefore)
  await page.goto('/')
  await expect(page.locator('.resume')).toHaveAttribute('data-theme', 'forest')

  const popupPromise = context.waitForEvent('page')
  await page.getByRole('button', { name: '打开纯净预览', exact: true }).click()
  const popup = await popupPromise
  await expect(popup.locator('.resume')).toHaveAttribute('data-theme', 'forest')
  await expect(popup).toHaveURL(/palette=forest/)
  await popup.close()

  await page.getByRole('menuitem', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: '复制当前内容链接', exact: true }).click()
  const link = await page.evaluate(() => (window as any).__copiedLink as string)
  expect(link).toContain('photo=circle')
  const recipient = await browser.newContext()
  try {
    await recipient.addInitScript(() => localStorage.setItem('web-resume:resume-appearance', JSON.stringify({ palette: 'plum', font: 'sans', density: 'comfortable', photo: 'rounded' })))
    const shared = await recipient.newPage()
    await shared.goto(link)
    for (const [key, value] of Object.entries(customized))
      await expect(shared.locator('.resume')).toHaveAttribute(`data-${key === 'palette' ? 'theme' : key}`, value)
    expect(await shared.evaluate(() => JSON.parse(localStorage.getItem('web-resume:resume-appearance')!).palette)).toBe('plum')
    await shared.goto(`${new URL(link).origin}/?mode=preview&example=neutral&palette=invalid&font=invalid&photo=invalid`)
    await expect(shared.locator('.resume')).toHaveAttribute('data-theme', 'blue')
    await expect(shared.locator('.resume')).toHaveAttribute('data-photo', 'square')
  }
  finally {
    await recipient.close()
  }

  await page.getByRole('menuitem', { name: '文件', exact: true }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出独立 HTML', exact: true }).click()
  const download = await downloadPromise
  const html = await readFile((await download.path())!, 'utf8')
  const exportContext = await browser.newContext({ serviceWorkers: 'block' })
  try {
    const exported = await exportContext.newPage()
    await exported.route('https://appearance.example/index.html', route => route.fulfill({ body: html, contentType: 'text/html' }))
    await exported.goto('https://appearance.example/index.html')
    await expect(exported.locator('.resume')).toHaveCSS('--resume-theme-accent', '#166448')
    await expect(exported.locator('.resume')).toHaveAttribute('data-font', 'serif')
    await exported.emulateMedia({ media: 'print' })
    await expect(exported.locator('.resume')).toHaveCSS('print-color-adjust', 'exact')
    if (browserName === 'chromium') {
      const pdf = await exported.pdf({ format: 'A4', printBackground: true })
      expect(pdf.byteLength).toBeGreaterThan(10_000)
    }
  }
  finally {
    await exportContext.close()
  }
  expect(errors).toEqual([])
})

test('previews photo shapes and resets styles with accessible mobile controls', async ({ page, browserName }) => {
  await page.goto('/settings')
  const section = page.getByRole('region', { name: '简历默认值' })
  const preview = page.getByRole('region', { name: '简历外观预览' })
  const photo = preview.locator('.resume-photo')
  await expect(photo).toBeVisible()
  for (const [label, radius] of [['方角', '0px'], ['圆角', '14px'], ['圆形', '50%']]) {
    await chooseOption(page, '照片形状', label)
    await expect(photo).toHaveCSS('border-radius', radius)
  }
  await page.getByRole('radio', { name: '梅子紫', exact: true }).check()
  await preview.screenshot({ path: `/tmp/resume-appearance-${browserName}-desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('radio', { name: '深色', exact: true }).check()
  await expect(page.locator('html')).toHaveClass(/dark/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  for (const control of await section.locator('.settings-field [role="combobox"], .settings-field button, .settings-palettes .settings-segment__option').all())
    expect((await control.boundingBox())!.height, await control.evaluate(el => el.outerHTML)).toBeGreaterThanOrEqual(44)
  await preview.screenshot({ path: `/tmp/resume-appearance-${browserName}-mobile.png` })
  await page.getByRole('button', { name: '重置配色与样式', exact: true }).click()
  await expect(page.getByRole('radio', { name: '经典黑白', exact: true })).toBeChecked()
  await expect(photo).toHaveCSS('border-radius', '0px')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
})

test('renders readable headings, chips, print output and HTML export in dark mode', async ({ page, browser }) => {
  const fixture = `basics:
  name: 云游君
  bio: All at sea.
contact:
  email:
    href: mailto:me@yunyoujun.cn
    icon: ri:mail-line
    label: me@yunyoujun.cn
  phone:
    href: tel:16600000000
    icon: ri:smartphone-line
    label: '16600000000'
  blog:
    href: https://www.yunyoujun.cn
    icon: ri:earth-line
    label: https://yunyoujun.cn
work:
  icon: ri:profile-line
  title: 工作经历
  sets:
    - name: 示例团队
      logo: ri:code-line
      type: 前端工程师
      start: 2024 年 5 月
      end: 至今
      keywords:
        - name: TypeScript
          icon: simple-icons:typescript
      highlights:
        - 负责核心前端开发与工具链建设。
project:
  icon: ri:folders-line
  title: 项目经历
  sets:
    - name: 支付宝 蚂蚁庄园
      logo: ri:alipay-line
      type: 互动项目，前端开发
      start: 2022 年 7 月
      end: 至今
      url: https://sponsors.yunyoujun.cn/projects
      keywords:
        - name: Tiny.js/Pixi.js
          icon: i-ri:paint-brush-line
        - name: RPC
          icon: 🐜
      highlights:
        - <b>业务支撑：</b>负责活动上线与架构升级。
`
  await page.route('https://resume.example/2026.yml', route => route.fulfill({
    body: fixture,
    contentType: 'text/yaml; charset=utf-8',
    headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.route('https://api.github.com/**', route => route.fulfill({ json: { stargazers_count: 10 } }))
  await page.goto('/?url=https://resume.example/2026.yml')
  await expect(page.locator('.resume .resume__content h2').first()).toHaveCSS('color', 'rgb(0, 0, 0)')

  await page.getByRole('button', { name: '切换深色模式', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('.resume .resume__content h2').first()).toHaveCSS('color', 'rgb(243, 244, 246)')
  await expect(page.locator('.resume-chip').first()).not.toHaveCSS('border-top-color', 'rgb(0, 0, 0)')
  await expect(page.locator('[data-icon="ri:paint-brush-line"]')).toHaveCount(1)
  await expect(page.locator('.resume-chip', { hasText: 'RPC' })).toContainText('🐜')
  await expect(page.getByRole('link', { name: 'https://sponsors.yunyoujun.cn/projects' })).toBeVisible()
  await page.screenshot({ path: '/tmp/resume-dark-mode-2026.png', fullPage: true })

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.resume')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.locator('.resume .resume__content h2').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  await page.emulateMedia({ media: 'screen' })

  await page.getByRole('menuitem', { name: '文件', exact: true }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出独立 HTML', exact: true }).click()
  const html = await readFile((await (await downloadPromise).path())!, 'utf8')
  const exportContext = await browser.newContext({ serviceWorkers: 'block' })
  try {
    const exported = await exportContext.newPage()
    await exported.route('https://dark-export.example/index.html', route => route.fulfill({ body: html, contentType: 'text/html' }))
    await exported.goto('https://dark-export.example/index.html')
    await expect(exported.locator('.resume')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(exported.locator('.resume .resume__content h2').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  }
  finally {
    await exportContext.close()
  }
})
