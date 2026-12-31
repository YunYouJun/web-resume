import { readFileSync } from 'node:fs'
import * as yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import {
  analyzeResumeHealth,
  buildAiPrompt,
  buildAiPromptWithMap,
  extractResumeSourceFromAiReply,
  REDACTED_EMAIL,
  REDACTED_PHONE,
  redactFreeTextContacts,
  redactResumeContacts,
  redactResumeDocument,
  restoreRedactedContacts,
  resumeToMarkdown,
  validateAiResumeOutput,
} from './resume-ai'
import { readResumeDocument } from './resume-format'

const sampleV04 = `basics:
  name: 林知行
  label: 高级前端工程师
  email: lin@example.com
  phone: '138 0000 1234'
  url: https://example.com
  summary: 专注于<strong>前端架构</strong>与开发者体验。
education:
  - institution: 示例大学
    area: 计算机科学
    studyType: 本科
    startDate: 2018-09
    endDate: 2022-06
work:
  - name: 示例科技
    position: 前端工程师
    startDate: 2022-07
    highlights:
      - 主导构建链路升级，首屏加载时间降低 42%。
      - 参与组件库维护与代码审查流程。
skills:
  - name: 前端
    keywords:
      - TypeScript
      - Vue
  - name: Python
x-web-resume:
  version: 1
  sectionOrder:
    - work
    - education
    - skills
`

describe('resume-ai', () => {
  it('converts a parsed resume to clean Markdown respecting section order, optional keywords, encoded hrefs, and URL redaction', () => {
    const doc = readResumeDocument(yaml.load(sampleV04))
    expect(doc.renderResume).toBeDefined()
    const md = resumeToMarkdown(doc.renderResume!)
    expect(md).toContain('# 林知行')
    expect(md).toContain('> 高级前端工程师')
    expect(md).toContain('专注于前端架构与开发者体验。')
    expect(md).not.toContain('<strong>')
    expect(md).toContain('TypeScript, Vue')
    expect(md).toContain('- **Python**')
    expect(md).toContain('(tel:13800001234)')
    expect(md.indexOf('## Work')).toBeLessThan(md.indexOf('## Education'))

    const withLeakyUrls = {
      ...doc.renderResume!,
      contact: {
        ...doc.renderResume!.contact,
        blog: {
          href: 'https://example.org/?email=alice@example.org',
          icon: 'ri:earth-line',
          label: 'Blog',
        },
      },
      footer: { link: 'https://example.org/me?phone=13800009999' },
    }
    const redactedMd = resumeToMarkdown(withLeakyUrls, { redactContacts: true })
    expect(redactedMd).not.toContain('lin@example.com')
    expect(redactedMd).not.toContain('138 0000 1234')
    expect(redactedMd).not.toContain('alice@example.org')
    expect(redactedMd).not.toContain('13800009999')
    expect(redactedMd).toContain(REDACTED_EMAIL)
    expect(redactedMd).toContain(REDACTED_PHONE)
  })

  it('redacts phone and email fields across block YAML, multiline scalars, comments, legacy YAML, JSON, and flow YAML without touching extensions', () => {
    const redacted = redactResumeContacts(sampleV04)
    expect(redacted).not.toContain('lin@example.com')
    expect(redacted).not.toContain('138 0000 1234')
    expect(redacted).toContain(REDACTED_EMAIL)
    expect(redacted).toContain(REDACTED_PHONE)
    expect(redacted).toContain('name: 林知行')
    expect(redacted).toContain('startDate: 2018-09')
    expect(redacted).toContain('endDate: 2022-06')

    const multilineAndExt = `basics:
  name: Max
  email: a@example.com # work
  phone: |
    +49 30 1234567
x-web-resume:
  contacts: { email: { icon: ri:mail-line } }
`
    const redactedMulti = redactResumeDocument(multilineAndExt)
    expect(redactedMulti.text).not.toContain('+49 30 1234567')
    expect(redactedMulti.text).not.toContain('a@example.com')
    const reparsed = yaml.load(redactedMulti.text) as Record<string, any>
    expect(reparsed['x-web-resume'].contacts.email).toEqual({ icon: 'ri:mail-line' })
    expect(reparsed.basics.phone).toBe(REDACTED_PHONE)

    const malformedWithComment = 'basics:\n  email: secret@example.com # work\n  bad: [unterminated\n'
    const redactedMalformed = redactResumeContacts(malformedWithComment)
    expect(redactedMalformed).not.toContain('secret@example.com')
    expect(redactedMalformed).toContain(' # work')

    const jsonText = '{"basics":{"name":"Alex","email":"a@example.com","phone":"13800001234"}}'
    const redactedJson = redactResumeContacts(jsonText)
    expect(redactedJson).not.toContain('a@example.com')
    expect(redactedJson).not.toContain('13800001234')
    expect(JSON.parse(redactedJson).basics.email).toBe(REDACTED_EMAIL)
    expect(JSON.parse(redactedJson).basics.phone).toBe(REDACTED_PHONE)

    const flowYaml = 'basics: {name: Alex, email: a@example.com, phone: 13800001234}'
    const redactedFlow = redactResumeContacts(flowYaml)
    expect(redactedFlow).not.toContain('a@example.com')
    expect(redactedFlow).not.toContain('13800001234')
    expect(redactedFlow).toContain(REDACTED_EMAIL)
    expect(redactedFlow).toContain(REDACTED_PHONE)

    const legacy = readFileSync(new URL('./fixtures/legacy.resume.yml', import.meta.url), 'utf8')
    const legacyRedacted = redactResumeContacts(legacy)
    expect(legacyRedacted).toContain(REDACTED_EMAIL)
    expect(legacyRedacted).toContain(REDACTED_PHONE)
  })

  it('redacts ordinary free-text phone formats including trailing periods and international numbers', () => {
    const text = 'Call me at 415-555-0123. Phone: 13800001234. Paris: +33 6 12 34 56 78. Graduated 2021-09-01 (2017-2021), v1.2.3.'
    const redacted = redactFreeTextContacts(text)
    expect(redacted).not.toContain('415-555-0123')
    expect(redacted).not.toContain('13800001234')
    expect(redacted).not.toContain('+33 6 12 34 56 78')
    expect(redacted).toContain('2021-09-01')
    expect(redacted).toContain('2017-2021')
    expect(redacted).toContain('v1.2.3')
  })

  it('preserves distinct contacts during round-trip redaction and restoration', () => {
    const withReference = `basics:
  name: Alice
  email: a@example.org
  phone: '138 0000 1111'
references:
  - name: Bob
    reference: Reach me at b@example.org or +1 415 555 0199.
`
    const { text: redacted, map } = redactResumeDocument(withReference)
    expect(redacted).toContain('redacted-1@example.invalid')
    expect(redacted).toContain('redacted-2@example.invalid')
    expect(redacted).toContain('[PHONE_REDACTED_1]')
    expect(redacted).toContain('[PHONE_REDACTED_2]')

    const restored = restoreRedactedContacts(redacted, map)
    expect(restored).toContain('a@example.org')
    expect(restored).toContain('b@example.org')
    expect(restored).toContain('138 0000 1111')
    expect(restored).toContain('+1 415 555 0199')
    expect(restored.indexOf('a@example.org')).toBeLessThan(restored.indexOf('b@example.org'))
  })

  it('builds localized prompts, redacts tailor JD, fix-yaml errors, and raw input with scoped restoration map', () => {
    const { prompt: tailorPrompt } = buildAiPromptWithMap({
      jobDescription: '需要熟悉 Vue 3，联系 hr@company.com / 415-555-0123.',
      locale: 'zh-CN',
      preset: 'tailor',
      resumeText: sampleV04,
    })
    expect(tailorPrompt).toContain('需要熟悉 Vue 3')
    expect(tailorPrompt).not.toContain('lin@example.com')
    expect(tailorPrompt).not.toContain('hr@company.com')
    expect(tailorPrompt).not.toContain('415-555-0123')

    const plainPrompt = buildAiPrompt({
      locale: 'en',
      preset: 'polish',
      redactContacts: false,
      resumeText: sampleV04,
    })
    expect(plainPrompt).toContain('lin@example.com')
    expect(plainPrompt).toContain('Polish the wording')

    const fixPrompt = buildAiPrompt({
      locale: 'zh-CN',
      preset: 'fix-yaml',
      resumeText: 'basics:\n  email: secret@example.com\n  phone: 13800005678\n',
      validationErrors: ['bad indentation near email: secret@example.com phone: 13800005678'],
    })
    expect(fixPrompt).not.toContain('secret@example.com')
    expect(fixPrompt).not.toContain('13800005678')
    expect(fixPrompt).toContain(REDACTED_EMAIL)
    expect(fixPrompt).toContain(REDACTED_PHONE)

    const { prompt: fromTextPrompt, redactionMap } = buildAiPromptWithMap({
      locale: 'zh-CN',
      preset: 'from-text',
      rawInput: '联系我：alice@example.com，电话 139 1234 5678，2021-09 入学',
      resumeText: sampleV04,
    })
    expect(fromTextPrompt).not.toContain('alice@example.com')
    expect(fromTextPrompt).not.toContain('139 1234 5678')
    expect(fromTextPrompt).toContain('2021-09')

    const replyFromRaw = `\`\`\`yaml\nbasics:\n  name: Alice\n  email: ${REDACTED_EMAIL}\n  phone: '${REDACTED_PHONE}'\n\`\`\``
    const applied = validateAiResumeOutput(replyFromRaw, sampleV04, redactionMap)
    expect(applied.ok).toBe(true)
    if (applied.ok) {
      expect(applied.yamlText).toContain('alice@example.com')
      expect(applied.yamlText).toContain('139 1234 5678')
      expect(applied.yamlText).not.toContain('lin@example.com')
    }
  })

  it('extracts and validates YAML from fenced LLM output with surrounding prose', () => {
    const reply = `Here is your polished resume:\n\n\`\`\`yaml\n${sampleV04}\`\`\`\n\nLet me know if you want changes!`
    expect(extractResumeSourceFromAiReply(reply)).toContain('name: 林知行')

    const result = validateAiResumeOutput(reply, 'basics:\n  name: Old\n')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.format).toBe('json-resume')
      expect(result.renderResume.basics.name).toBe('林知行')
      expect(result.diff.addedSections).toContain('work')
      expect(result.diff.lineDelta).toBeGreaterThan(0)
    }
  })

  it('converts fenced JSON Resume output to valid YAML', () => {
    const reply = '```json\n{"basics":{"name":"Alex","label":"Engineer"},"skills":[{"name":"Core","keywords":["TS"]}]}\n```'
    const result = validateAiResumeOutput(reply, '')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.yamlText).toContain('name: Alex')
      expect(result.format).toBe('json-resume')
    }
  })

  it('returns clear errors for invalid AI replies and malformed nested x-web-resume extensions', () => {
    const result = validateAiResumeOutput('```yaml\nbasics:\n  name: 42\n```')
    expect(result.ok).toBe(false)
    if (!result.ok)
      expect(result.errors.join(' ')).toMatch(/string/i)

    const badExt = validateAiResumeOutput('```yaml\nbasics:\n  name: Test\nx-web-resume:\n  sectionOrder: "work, projects"\n```')
    expect(badExt.ok).toBe(false)
    if (!badExt.ok)
      expect(badExt.errors.join(' ')).toMatch(/sectionOrder/i)

    const badLogo = validateAiResumeOutput('```yaml\nbasics:\n  name: Test\nprojects:\n  - name: P\nx-web-resume:\n  sections:\n    projects:\n      items:\n        - logo: { icon: gear }\n```')
    expect(badLogo.ok).toBe(false)
    if (!badLogo.ok)
      expect(badLogo.errors.join(' ')).toMatch(/logo/i)

    const badKeywords = validateAiResumeOutput('```yaml\nbasics:\n  name: Test\nskills:\n  - name: S\nx-web-resume:\n  sections:\n    skills:\n      items:\n        - keywordDetails: [null]\n```')
    expect(badKeywords.ok).toBe(false)
    if (!badKeywords.ok)
      expect(badKeywords.errors.join(' ')).toMatch(/keywordDetails/i)
  })

  it('analyzes resume health deterministically', () => {
    const report = analyzeResumeHealth(sampleV04)
    expect(report.score).toBeGreaterThanOrEqual(80)
    expect(report.highlightCount).toBe(2)
    expect(report.quantifiedHighlightCount).toBe(1)
    expect(report.quantifiedRatio).toBe(50)
    expect(report.checks.find(item => item.id === 'schema')?.status).toBe('pass')
    expect(report.checks.find(item => item.id === 'metrics')?.status).toBe('pass')
    expect(report.checks.find(item => item.id === 'dates')?.status).toBe('pass')

    const broken = analyzeResumeHealth('basics:\n  name: 42\n')
    expect(broken.score).toBe(0)
    expect(broken.checks[0].suggestedPreset).toBe('fix-yaml')
  })
})
