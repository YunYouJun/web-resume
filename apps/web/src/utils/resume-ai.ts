import type { ResumeFormat, ResumeInfo } from '~/types'
import type { ProjectSet } from '~/types/base'
import * as yaml from 'js-yaml'
import sanitizeHtml from 'sanitize-html'
import { readResumeDocument } from './resume-format'

export type AiPromptPreset = 'polish' | 'tailor' | 'translate' | 'from-text' | 'review' | 'fix-yaml'

export const REDACTED_EMAIL = 'redacted-1@example.invalid'
export const REDACTED_PHONE = '[PHONE_REDACTED_1]'
const LEGACY_REDACTED_EMAIL = 'redacted@example.invalid'
const LEGACY_REDACTED_EMAIL_TOKEN = '[EMAIL_REDACTED]'
const LEGACY_REDACTED_PHONE_TOKEN = '[PHONE_REDACTED]'

export interface ContactRedactionMap {
  emails: Record<string, string>
  phones: Record<string, string>
}

export interface ResumeHealthCheckItem {
  id: string
  status: 'pass' | 'warn' | 'tip'
  labelKey: string
  detailKey: string
  detailParams?: Record<string, string | number>
  suggestedPreset?: AiPromptPreset
}

export interface ResumeHealthReport {
  score: number
  charCount: number
  highlightCount: number
  quantifiedHighlightCount: number
  quantifiedRatio: number
  sectionCount: number
  pageEstimate: 'short' | 'one-page' | 'multi-page'
  checks: ResumeHealthCheckItem[]
}

export interface AiResumeDiffSummary {
  previousLines: number
  nextLines: number
  lineDelta: number
  addedSections: string[]
  removedSections: string[]
  currentSections: string[]
}

export type AiResumeImportResult
  = | {
    ok: true
    yamlText: string
    format: ResumeFormat
    renderResume: ResumeInfo
    diff: AiResumeDiffSummary
  }
  | {
    ok: false
    extractedText: string
    errors: string[]
  }

export interface BuildAiPromptOptions {
  preset: AiPromptPreset
  locale: string
  resumeText: string
  jobDescription?: string
  rawInput?: string
  targetLanguage?: 'en' | 'zh-CN'
  validationErrors?: string[]
  redactContacts?: boolean
}

export interface ResumeMarkdownOptions {
  redactContacts?: boolean
}

const ISO_DATE_RE = /^[12]\d{3}(?:[./-](?:0[1-9]|1[0-2])(?:[./-](?:0[1-9]|[12]\d|3[01]))?)?$/
const YEAR_RANGE_RE = /^[12]\d{3}[ .-][12]\d{3}$/
const DOTTED_VERSION_RE = /^\d{1,3}(?:\.\d{1,3}){2,3}$/
const ONGOING_DATE_RE = /^(?:present|current|now|至今)$/i
const METRIC_RE = /\d/
const EMAIL_RE = /[\w.%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const PHONE_RE = /(?<![\w.-])(?:\+\d{1,3}[ .-])?(?:\(\d{1,4}\)[ .-]?)?\d{1,4}(?:[ .-]\d{1,8}){1,5}(?![\w-])|(?<![\w.-])(?:\+\d{1,3}[ .-]?)?\d{10,15}(?![\w-])/g
const MAILTO_RE = /mailto:([^\s'"`,}\])?&#]+)/gi
const TEL_RE = /tel:([^\s'"`,}\])?&#]+)/gi
const PLACEHOLDER_EMAIL_RE = /^redacted(?:-\d+)?@example\.invalid$/i
const PLACEHOLDER_PHONE_RE = /^\[PHONE_REDACTED(?:_\d+)?\]$/i
const INLINE_CONTACT_RE = /((?:^|[{,\s])["']?(email|phone)["']?\s*:\s*)(?:"([^"]*)"|'([^']*)'|([^\s"',}\]#][^\r\n,}\]#]*))/gi
const IGNORED_SECTION_KEYS = new Set(['$schema', 'basics', 'contact', 'meta', 'x-web-resume', 'footer', 'name'])
const RENDERABLE_SECTION_KEYS = new Set<string>([
  'education',
  'work',
  'project',
  'volunteer',
  'publications',
  'skill',
  'certificate',
  'languages',
  'interests',
  'references',
  'other',
])

function stripHtml(value: string | undefined): string {
  if (!value)
    return ''
  return sanitizeHtml(value, {
    allowedAttributes: {},
    allowedTags: [],
  }).replace(/\s+/g, ' ').trim()
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isRedactedPlaceholder(value: string | undefined): boolean {
  if (!value)
    return true
  const trimmed = value.trim()
  return PLACEHOLDER_EMAIL_RE.test(trimmed)
    || trimmed.toLowerCase() === LEGACY_REDACTED_EMAIL_TOKEN.toLowerCase()
    || PLACEHOLDER_PHONE_RE.test(trimmed)
    || trimmed.toLowerCase() === LEGACY_REDACTED_PHONE_TOKEN.toLowerCase()
}

function isPhoneCandidate(raw: string): boolean {
  const trimmed = raw.trim()
  if (ISO_DATE_RE.test(trimmed) || YEAR_RANGE_RE.test(trimmed) || DOTTED_VERSION_RE.test(trimmed))
    return false
  const digitCount = trimmed.replace(/\D/g, '').length
  return digitCount >= 7 && digitCount <= 15
}

export function hasRedactionEntries(map: ContactRedactionMap | null | undefined): boolean {
  if (!map)
    return false
  return Object.keys(map.emails).length > 0 || Object.keys(map.phones).length > 0
}

function createRedactionTracker() {
  const map: ContactRedactionMap = { emails: {}, phones: {} }
  const emailToPlaceholder = new Map<string, string>()
  const phoneToPlaceholder = new Map<string, string>()
  let emailIndex = 0
  let phoneIndex = 0

  function redactEmail(raw: string): string {
    const trimmed = raw.trim()
    if (!trimmed || isRedactedPlaceholder(trimmed))
      return trimmed
    const key = trimmed.toLowerCase()
    const existing = emailToPlaceholder.get(key)
    if (existing)
      return existing
    emailIndex += 1
    const placeholder = `redacted-${emailIndex}@example.invalid`
    emailToPlaceholder.set(key, placeholder)
    map.emails[placeholder] = trimmed
    return placeholder
  }

  function redactPhone(raw: string): string {
    const trimmed = raw.trim()
    if (!trimmed || isRedactedPlaceholder(trimmed))
      return trimmed
    const key = trimmed.replace(/\s+/g, ' ')
    const existing = phoneToPlaceholder.get(key)
    if (existing)
      return existing
    phoneIndex += 1
    const placeholder = `[PHONE_REDACTED_${phoneIndex}]`
    phoneToPlaceholder.set(key, placeholder)
    map.phones[placeholder] = trimmed
    return placeholder
  }

  function redactFreeText(text: string): string {
    return text
      .replace(MAILTO_RE, (_full, value: string) => `mailto:${redactEmail(value)}`)
      .replace(TEL_RE, (_full, value: string) => `tel:${redactPhone(value)}`)
      .replace(EMAIL_RE, match => isRedactedPlaceholder(match) ? match : redactEmail(match))
      .replace(PHONE_RE, match => isPhoneCandidate(match) ? redactPhone(match) : match)
  }

  return {
    map,
    redactEmail,
    redactFreeText,
    redactPhone,
  }
}

function redactStructuredValue(
  value: unknown,
  path: string[],
  tracker: ReturnType<typeof createRedactionTracker>,
): unknown {
  if (typeof value === 'string') {
    const isBasicsEmail = path.length === 2 && path[0] === 'basics' && path[1] === 'email'
    const isLegacyEmailLabel = path.length === 3 && path[0] === 'contact' && path[1] === 'email' && path[2] === 'label'
    const isLegacyEmailHref = path.length === 3 && path[0] === 'contact' && path[1] === 'email' && path[2] === 'href'
    if (isBasicsEmail || isLegacyEmailLabel)
      return tracker.redactEmail(value)
    if (isLegacyEmailHref)
      return /^mailto:/i.test(value.trim()) ? `mailto:${tracker.redactEmail(value.trim().slice(7))}` : tracker.redactEmail(value)

    const isBasicsPhone = path.length === 2 && path[0] === 'basics' && path[1] === 'phone'
    const isLegacyPhoneLabel = path.length === 3 && path[0] === 'contact' && path[1] === 'phone' && path[2] === 'label'
    const isLegacyPhoneHref = path.length === 3 && path[0] === 'contact' && path[1] === 'phone' && path[2] === 'href'
    if (isBasicsPhone || isLegacyPhoneLabel)
      return tracker.redactPhone(value)
    if (isLegacyPhoneHref)
      return /^tel:/i.test(value.trim()) ? `tel:${tracker.redactPhone(value.trim().slice(4))}` : tracker.redactPhone(value)

    return tracker.redactFreeText(value)
  }

  if (typeof value === 'number') {
    const isBasicsPhone = path.length === 2 && path[0] === 'basics' && path[1] === 'phone'
    const isLegacyPhoneLabel = path.length === 3 && path[0] === 'contact' && path[1] === 'phone' && path[2] === 'label'
    if (isBasicsPhone || isLegacyPhoneLabel)
      return tracker.redactPhone(String(value))
    return value
  }

  if (Array.isArray(value))
    return value.map((item, idx) => redactStructuredValue(item, [...path, String(idx)], tracker))

  if (isPlainObject(value)) {
    const next: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value))
      next[key] = redactStructuredValue(entry, [...path, key], tracker)
    return next
  }

  return value
}

function redactMalformedText(sourceText: string, tracker: ReturnType<typeof createRedactionTracker>): string {
  const lines = sourceText.split('\n')
  let inPhoneBlock = false
  let phoneBlockIndent = -1
  let inEmailBlock = false
  let emailBlockIndent = -1
  let inScalarBlock: 'email' | 'phone' | null = null
  let scalarBlockIndent = -1

  return lines.map((line) => {
    const indent = line.match(/^\s*/)?.[0].length ?? 0
    const trimmed = line.trim()

    if (trimmed && !trimmed.startsWith('#')) {
      if (inScalarBlock && indent <= scalarBlockIndent) {
        inScalarBlock = null
        scalarBlockIndent = -1
      }
      if (inPhoneBlock && indent <= phoneBlockIndent) {
        inPhoneBlock = false
        phoneBlockIndent = -1
      }
      if (inEmailBlock && indent <= emailBlockIndent) {
        inEmailBlock = false
        emailBlockIndent = -1
      }
    }

    if (inScalarBlock) {
      if (!trimmed)
        return line
      const leading = line.slice(0, indent)
      return `${leading}${inScalarBlock === 'phone' ? tracker.redactPhone(trimmed) : tracker.redactEmail(trimmed)}`
    }

    if (/^["']?phone["']?:\s*$/.test(trimmed)) {
      inPhoneBlock = true
      phoneBlockIndent = indent
      return line
    }
    if (/^["']?email["']?:\s*$/.test(trimmed)) {
      inEmailBlock = true
      emailBlockIndent = indent
      return line
    }
    if (/^["']?phone["']?:\s*[|>][-+]?(?:\s+#.*)?$/.test(trimmed)) {
      inScalarBlock = 'phone'
      scalarBlockIndent = indent
      return line
    }
    if (/^["']?email["']?:\s*[|>][-+]?(?:\s+#.*)?$/.test(trimmed)) {
      inScalarBlock = 'email'
      scalarBlockIndent = indent
      return line
    }

    const hashIndex = line.search(/\s+#/)
    const content = hashIndex >= 0 ? line.slice(0, hashIndex) : line
    const comment = hashIndex >= 0 ? line.slice(hashIndex) : ''

    let next = content
    if (inPhoneBlock && /^["']?label["']?:\s*\S/.test(trimmed)) {
      next = next.replace(/(["']?label["']?:\s*)(?:"([^"]*)"|'([^']*)'|([^\s"',}\]]+))/, (_full, prefix: string, dbl?: string, sgl?: string, bare?: string) => {
        const raw = dbl ?? sgl ?? bare ?? ''
        return `${prefix}'${tracker.redactPhone(raw)}'`
      })
    }
    else if (inEmailBlock && /^["']?label["']?:\s*\S/.test(trimmed)) {
      next = next.replace(/(["']?label["']?:\s*)(?:"([^"]*)"|'([^']*)'|([^\s"',}\]]+))/, (_full, prefix: string, dbl?: string, sgl?: string, bare?: string) => {
        const raw = dbl ?? sgl ?? bare ?? ''
        return `${prefix}'${tracker.redactEmail(raw)}'`
      })
    }
    else {
      next = next.replace(INLINE_CONTACT_RE, (full, prefix: string, field: string, dbl?: string, sgl?: string, bare?: string) => {
        const raw = dbl ?? sgl ?? bare ?? ''
        if (/^[|>][-+]?$/.test(raw.trim()))
          return full
        const replacement = field.toLowerCase() === 'email' ? tracker.redactEmail(raw) : tracker.redactPhone(raw)
        if (dbl !== undefined)
          return `${prefix}"${replacement}"`
        if (sgl !== undefined || bare !== undefined)
          return `${prefix}'${replacement}'`
        return full
      })
    }

    return `${tracker.redactFreeText(next)}${comment ? tracker.redactFreeText(comment) : ''}`
  }).join('\n')
}

function redactResumeWithTracker(sourceText: string, tracker: ReturnType<typeof createRedactionTracker>): string {
  try {
    const parsed = yaml.load(sourceText)
    if (isPlainObject(parsed)) {
      const redacted = redactStructuredValue(parsed, [], tracker)
      if (sourceText.trimStart().startsWith('{'))
        return JSON.stringify(redacted)
      return yaml.dump(redacted, { lineWidth: 120, noRefs: true })
    }
  }
  catch {
    // Fall back to safe line-based redaction for malformed YAML.
  }
  return redactMalformedText(sourceText, tracker)
}

export function redactResumeDocument(sourceText: string): { text: string, map: ContactRedactionMap } {
  const tracker = createRedactionTracker()
  const text = redactResumeWithTracker(sourceText, tracker)
  return { map: tracker.map, text }
}

export function redactFreeTextContacts(text: string): string {
  return createRedactionTracker().redactFreeText(text)
}

export function redactResumeContacts(sourceText: string): string {
  return redactResumeDocument(sourceText).text
}

function formatMarkdownHref(href: string): string {
  const trimmed = href.trim()
  if (/^tel:/i.test(trimmed))
    return `tel:${trimmed.slice(4).replace(/\s+/g, '')}`
  return trimmed
    .replace(/\s+/g, '%20')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
}

function maybeRedactText(text: string, redact: boolean, tracker: ReturnType<typeof createRedactionTracker>): string {
  return redact ? tracker.redactFreeText(text) : text
}

function formatExperienceSet(set: ProjectSet, redact: boolean, tracker: ReturnType<typeof createRedactionTracker>): string[] {
  const lines: string[] = []
  const headingParts = [set.name, set.type].filter(Boolean).join(' · ')
  const dateRange = [set.start, set.end].filter(Boolean).join(' ~ ')
  lines.push(`### ${maybeRedactText(headingParts, redact, tracker)}${dateRange ? ` (${dateRange})` : ''}`)
  if (set.url)
    lines.push(`- ${maybeRedactText(set.url, redact, tracker)}`)
  if (set.keywords?.length) {
    const names = set.keywords
      .map(keyword => typeof keyword === 'string' ? keyword : (keyword && typeof keyword === 'object' ? keyword.name || '' : ''))
      .filter(Boolean)
    if (names.length)
      lines.push(`- Keywords: ${names.join(', ')}`)
  }
  const summary = stripHtml(set.summary)
  if (summary)
    lines.push('', maybeRedactText(summary, redact, tracker))
  if (set.highlights?.length) {
    lines.push('')
    for (const highlight of set.highlights) {
      const cleaned = stripHtml(highlight)
      if (cleaned)
        lines.push(`- ${maybeRedactText(cleaned, redact, tracker)}`)
    }
  }
  return lines
}

export function resumeToMarkdown(resume: ResumeInfo, options: ResumeMarkdownOptions = {}): string {
  const redact = Boolean(options.redactContacts)
  const tracker = createRedactionTracker()
  const lines: string[] = []
  const name = resume.name || resume.basics?.name || 'Resume'
  lines.push(`# ${name}`)

  if (resume.basics?.label)
    lines.push(`> ${maybeRedactText(resume.basics.label, redact, tracker)}`)

  const metaParts = [
    resume.basics?.age ? String(resume.basics.age) : '',
    resume.basics?.sex || '',
    resume.basics?.birth || '',
    resume.basics?.location || '',
  ].filter(Boolean)
  if (metaParts.length)
    lines.push('', maybeRedactText(metaParts.join(' · '), redact, tracker))

  if (resume.contact) {
    const contacts = Object.entries(resume.contact)
      .filter(([, item]) => item && item.label)
      .map(([key, item]) => {
        const lowerKey = key.toLowerCase()
        const isEmail = lowerKey === 'email' || /^mailto:/i.test(item.href || '')
        const isPhone = lowerKey === 'phone' || /^tel:/i.test(item.href || '')
        if (redact && isEmail) {
          const placeholder = tracker.redactEmail(item.label)
          return `[${placeholder}](mailto:${placeholder})`
        }
        if (redact && isPhone)
          return tracker.redactPhone(item.label)
        const label = maybeRedactText(item.label, redact, tracker)
        const href = item.href ? maybeRedactText(item.href, redact, tracker) : ''
        return href ? `[${label}](${formatMarkdownHref(href)})` : label
      })
    if (contacts.length)
      lines.push('', contacts.join(' | '))
  }

  const bio = stripHtml(resume.basics?.bio)
  if (bio)
    lines.push('', maybeRedactText(bio, redact, tracker))

  // Follow the key order emitted by renderJsonResume() (which applies x-web-resume.sectionOrder).
  const sectionKeys = Object.keys(resume).filter(key => RENDERABLE_SECTION_KEYS.has(key)) as Array<keyof ResumeInfo>

  for (const key of sectionKeys) {
    const section = resume[key]
    if (!section || !isPlainObject(section))
      continue

    if (key === 'education' && resume.education?.histories?.length) {
      lines.push('', `## ${resume.education.title || 'Education'}`)
      for (const edu of resume.education.histories) {
        const range = [edu.start, edu.end].filter(Boolean).join(' ~ ')
        const details = [edu.studyType, edu.area, edu.grade].filter(Boolean).join(' · ')
        const header = [edu.school, edu.city].filter(Boolean).join(' · ')
        lines.push(`- **${header}**${range ? ` (${range})` : ''}${details ? ` — ${maybeRedactText(details, redact, tracker)}` : ''}`)
      }
      continue
    }

    if ((key === 'work' || key === 'project' || key === 'volunteer' || key === 'publications') && 'sets' in section && Array.isArray(section.sets) && section.sets.length) {
      lines.push('', `## ${String(section.title || key)}`)
      for (const set of section.sets)
        lines.push('', ...formatExperienceSet(set, redact, tracker))
      continue
    }

    if (key === 'skill' && resume.skill?.sets?.length) {
      lines.push('', `## ${resume.skill.title || 'Skills'}`)
      for (const set of resume.skill.sets) {
        const names = (set.keywords || [])
          .map(keyword => keyword && typeof keyword === 'object' ? keyword.name || '' : (typeof keyword === 'string' ? keyword : ''))
          .filter(Boolean)
        if (set.title && names.length)
          lines.push(`- **${set.title}**: ${names.join(', ')}`)
        else if (set.title)
          lines.push(`- **${set.title}**`)
        else if (names.length)
          lines.push(`- ${names.join(', ')}`)
      }
      continue
    }

    if (key === 'certificate' && resume.certificate?.histories?.length) {
      lines.push('', `## ${resume.certificate.title || 'Awards'}`)
      for (const item of resume.certificate.histories) {
        const parts = [item.name, item.place].filter(Boolean).join(' · ')
        lines.push(`- **${parts}**${item.time ? ` (${item.time})` : ''}`)
      }
      continue
    }

    if ((key === 'languages' || key === 'interests' || key === 'references' || key === 'other') && 'info' in section && Array.isArray(section.info) && section.info.length) {
      lines.push('', `## ${String(section.title || key)}`)
      for (const entry of section.info) {
        const cleaned = stripHtml(String(entry))
        if (cleaned)
          lines.push(`- ${maybeRedactText(cleaned, redact, tracker)}`)
      }
    }
  }

  if (resume.footer?.link)
    lines.push('', '---', maybeRedactText(resume.footer.link, redact, tracker))

  return `${lines.join('\n').trim()}\n`
}

export function restoreRedactedContacts(aiText: string, sourceOrMap: string | ContactRedactionMap): string {
  const map = typeof sourceOrMap === 'string'
    ? redactResumeDocument(sourceOrMap).map
    : sourceOrMap

  let next = aiText
  const emailEntries = Object.entries(map.emails).sort(([a], [b]) => b.length - a.length)
  for (const [placeholder, original] of emailEntries) {
    next = next
      .replaceAll(`mailto:${placeholder}`, `mailto:${original}`)
      .replaceAll(placeholder, original)
  }
  const firstEmail = map.emails[REDACTED_EMAIL] || emailEntries[0]?.[1]
  if (firstEmail) {
    next = next
      .replaceAll(`mailto:${LEGACY_REDACTED_EMAIL}`, `mailto:${firstEmail}`)
      .replaceAll(`mailto:${LEGACY_REDACTED_EMAIL_TOKEN}`, `mailto:${firstEmail}`)
      .replaceAll(LEGACY_REDACTED_EMAIL, firstEmail)
      .replaceAll(LEGACY_REDACTED_EMAIL_TOKEN, firstEmail)
  }

  const phoneEntries = Object.entries(map.phones).sort(([a], [b]) => b.length - a.length)
  for (const [placeholder, original] of phoneEntries) {
    const escapedSingle = original.replace(/'/g, '\'\'')
    const escapedDouble = JSON.stringify(original).slice(1, -1)
    next = next
      .replaceAll(`tel:${placeholder}`, `tel:${original.replace(/\s+/g, '')}`)
      .replaceAll(`"${placeholder}"`, `"${escapedDouble}"`)
      .replaceAll(`'${placeholder}'`, `'${escapedSingle}'`)
      .replaceAll(placeholder, original)
  }
  const firstPhone = map.phones[REDACTED_PHONE] || phoneEntries[0]?.[1]
  if (firstPhone) {
    const escapedSingle = firstPhone.replace(/'/g, '\'\'')
    const escapedDouble = JSON.stringify(firstPhone).slice(1, -1)
    next = next
      .replaceAll(`tel:${LEGACY_REDACTED_PHONE_TOKEN}`, `tel:${firstPhone.replace(/\s+/g, '')}`)
      .replaceAll(`"${LEGACY_REDACTED_PHONE_TOKEN}"`, `"${escapedDouble}"`)
      .replaceAll(`'${LEGACY_REDACTED_PHONE_TOKEN}'`, `'${escapedSingle}'`)
      .replaceAll(LEGACY_REDACTED_PHONE_TOKEN, firstPhone)
  }

  return next
}

export function buildAiPromptWithMap(options: BuildAiPromptOptions): { prompt: string, redactionMap: ContactRedactionMap } {
  const isZh = options.locale.startsWith('zh')
  const shouldRedact = options.redactContacts !== false
  const tracker = createRedactionTracker()
  const targetLangLabel = options.targetLanguage === 'en'
    ? (isZh ? '英文（English）' : 'English')
    : (isZh ? '简体中文' : 'Simplified Chinese')

  const schemaRules = isZh
    ? [
        '输出格式要求（Web Resume v0.4 / JSON Resume 兼容 YAML）：',
        '- 仅在一个 ` ```yaml ` 代码块中输出完整、可直接导入的 YAML。',
        '- 使用 ISO-8601 部分日期（`YYYY`、`YYYY-MM` 或 `YYYY-MM-DD`）；进行中的经历省略 `endDate`，不要写“至今”。',
        '- 保留原有 `x-web-resume` 扩展（板块顺序、标题、图标、Logo），不要随意删除。',
        `- 保留脱敏占位符（如 \`${REDACTED_EMAIL}\`、\`${REDACTED_PHONE}\`）原样且不要合并不同编号，切勿编造真实邮箱或电话。`,
        '- `basics.location` 为对象（`city` / `region` / `countryCode`），`keywords` 为字符串数组。',
        '- 严禁编造经历、数据或联系方式；缺少信息请保留占位符（如 `[待补充]`）或保持原样。',
      ].join('\n')
    : [
        'Output format rules (Web Resume v0.4 / JSON Resume compatible YAML):',
        '- Return the complete, importable YAML inside a single ` ```yaml ` code block.',
        '- Use ISO-8601 partial dates (`YYYY`, `YYYY-MM`, or `YYYY-MM-DD`); omit `endDate` for ongoing items.',
        '- Preserve existing `x-web-resume` metadata (sectionOrder, titles, icons, logos).',
        `- Keep indexed redacted placeholders (e.g. \`${REDACTED_EMAIL}\`, \`${REDACTED_PHONE}\`) distinct and unchanged; never invent emails or phone numbers.`,
        '- Keep `basics.location` as an object (`city` / `region` / `countryCode`) and `keywords` as string arrays.',
        '- Do not fabricate facts, metrics, or contact details; use `[TBD]` for missing items.',
      ].join('\n')

  if (options.preset === 'from-text') {
    const trimmedRaw = (options.rawInput || '').trim()
    const raw = trimmedRaw
      ? (shouldRedact ? tracker.redactFreeText(trimmedRaw) : trimmedRaw)
      : (isZh ? '[在此粘贴你的自由文本履历、旧简历内容或经历要点]' : '[Paste your raw bio, notes, or old resume text here]')
    const prompt = isZh
      ? [
          '请将下面的原始履历文本整理并转换为符合 Web Resume v0.4（JSON Resume）规范的 YAML 文档。',
          '',
          schemaRules,
          '',
          '原始文本：',
          raw,
        ].join('\n')
      : [
          'Convert the raw background notes below into a clean Web Resume v0.4 (JSON Resume) YAML document.',
          '',
          schemaRules,
          '',
          'Raw text:',
          raw,
        ].join('\n')
    return { prompt, redactionMap: tracker.map }
  }

  const sourceYaml = shouldRedact ? redactResumeWithTracker(options.resumeText, tracker) : options.resumeText

  if (options.preset === 'review') {
    const prompt = isZh
      ? [
          '你是一位资深技术招聘经理与简历顾问。请审阅以下 Web Resume YAML，并给出具体、可执行的改进清单：',
          '1. 总体印象与核心亮点',
          '2. 量化成果与表达力度（指出缺乏动词或数据的条目，并给出改写示例）',
          '3. 结构、长度与 ATS 关键词建议',
          '4. 存在的格式或日期规范问题（对照 JSON Resume v0.4）',
          '不要编造经历；本轮只需给出审查意见和示例改写。',
          '',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
      : [
          'You are a senior hiring manager and resume advisor. Review the following Web Resume YAML and provide an actionable checklist:',
          '1. Overall impression and core strengths',
          '2. Impact and quantification (call out weak bullets and propose stronger rewrites)',
          '3. Structure, length, and ATS keyword suggestions',
          '4. Formatting or JSON Resume v0.4 date issues',
          'Do not fabricate facts. Provide feedback and sample rewrites only.',
          '',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
    return { prompt, redactionMap: tracker.map }
  }

  if (options.preset === 'tailor') {
    const trimmedJd = (options.jobDescription || '').trim()
    const jd = trimmedJd
      ? (shouldRedact ? tracker.redactFreeText(trimmedJd) : trimmedJd)
      : (isZh ? '[在此粘贴目标岗位 JD]' : '[Paste target job description here]')
    const prompt = isZh
      ? [
          '请根据以下目标岗位描述（JD），针对性地优化我的简历内容：',
          '- 突出与岗位要求最匹配的经历、项目和技能关键词（仅基于已有事实重排与润色，严禁虚构技能或成果）。',
          '- 适度精简无关细节，保持简洁、适合一页 A4 排版。',
          '',
          schemaRules,
          '',
          '目标岗位 JD：',
          jd,
          '',
          '当前简历 YAML：',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
      : [
          'Tailor my resume below for the target job description (JD):',
          '- Emphasize the most relevant experience, projects, and skill keywords using only facts already present (never fabricate skills or metrics).',
          '- Tighten less relevant details so the resume stays concise and A4-friendly.',
          '',
          schemaRules,
          '',
          'Target JD:',
          jd,
          '',
          'Current resume YAML:',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
    return { prompt, redactionMap: tracker.map }
  }

  if (options.preset === 'translate') {
    const prompt = isZh
      ? [
          `请将以下简历 YAML 专业地翻译为${targetLangLabel}：`,
          '- 保持 YAML 键名、URL、图标名、`x-web-resume.sectionOrder` 和日期格式完全不变。',
          '- 表达自然、符合目标语言的招聘语境；保留专有名词与技术栈名称。',
          '',
          schemaRules,
          '',
          '当前简历 YAML：',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
      : [
          `Translate the resume YAML below into natural, recruiter-ready ${targetLangLabel}:`,
          '- Keep YAML keys, URLs, icon names, `x-web-resume.sectionOrder`, and date formats unchanged.',
          '- Preserve proper nouns and technology names.',
          '',
          schemaRules,
          '',
          'Current resume YAML:',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
    return { prompt, redactionMap: tracker.map }
  }

  if (options.preset === 'fix-yaml') {
    const errorsText = options.validationErrors?.length
      ? options.validationErrors
          .map(error => `- ${shouldRedact ? redactMalformedText(error, tracker) : error}`)
          .join('\n')
      : (isZh ? '- （未检测到具体报错，请检查语法缩进与 JSON Resume schema 约束）' : '- (No specific error recorded; check indentation and JSON Resume schema)')
    const prompt = isZh
      ? [
          '以下 Web Resume YAML 存在语法或结构校验错误，请在不改动个人经历事实的前提下修复它：',
          '',
          '检测到的错误：',
          errorsText,
          '',
          schemaRules,
          '',
          '待修复 YAML：',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
      : [
          'The Web Resume YAML below has syntax or schema validation errors. Fix them without altering factual experience details:',
          '',
          'Detected errors:',
          errorsText,
          '',
          schemaRules,
          '',
          'Broken YAML:',
          '```yaml',
          sourceYaml.trim(),
          '```',
        ].join('\n')
    return { prompt, redactionMap: tracker.map }
  }

  const prompt = isZh
    ? [
        '请润色以下 Web Resume YAML 的表述：',
        '- 使用更有力量的动词和“行动 + 结果”结构（如已有量化指标请保留并突出；没有数据的地方用 `[待补充]` 提示，不要编造）。',
        '- 去除口语化与冗余措辞，提升可读性与专业度，保持一页 A4 简洁节奏。',
        '',
        schemaRules,
        '',
        '当前简历 YAML：',
        '```yaml',
        sourceYaml.trim(),
        '```',
      ].join('\n')
    : [
        'Polish the wording of the following Web Resume YAML:',
        '- Use stronger action verbs and an action-plus-outcome structure (highlight existing metrics; mark missing numbers with `[TBD]` instead of inventing them).',
        '- Cut filler and improve clarity for concise A4 readability.',
        '',
        schemaRules,
        '',
        'Current resume YAML:',
        '```yaml',
        sourceYaml.trim(),
        '```',
      ].join('\n')
  return { prompt, redactionMap: tracker.map }
}

export function buildAiPrompt(options: BuildAiPromptOptions): string {
  return buildAiPromptWithMap(options).prompt
}

export function extractResumeSourceFromAiReply(rawReply: string): string {
  const input = rawReply.trim()
  if (!input)
    return ''

  const fenceRe = /```([\w-]*)\r?\n([\s\S]*?)```/g
  const blocks: Array<{ lang: string, body: string }> = []
  let match = fenceRe.exec(input)
  while (match !== null) {
    blocks.push({
      body: match[2].trim(),
      lang: (match[1] || '').toLowerCase(),
    })
    match = fenceRe.exec(input)
  }

  if (!blocks.length)
    return input

  for (const block of blocks) {
    if (!block.body)
      continue
    try {
      const parsed = yaml.load(block.body)
      const doc = readResumeDocument(parsed)
      if (doc.valid && doc.renderResume)
        return block.body
    }
    catch {
      // Try next code fence.
    }
  }

  const preferred = blocks
    .filter(block => ['yaml', 'yml', 'json'].includes(block.lang))
    .sort((a, b) => b.body.length - a.body.length)
  if (preferred.length)
    return preferred[0].body

  return blocks.sort((a, b) => b.body.length - a.body.length)[0].body
}

function listTopLevelSections(sourceText: string): string[] {
  try {
    const parsed = yaml.load(sourceText)
    if (!isPlainObject(parsed))
      return []
    return Object.keys(parsed).filter(key => !IGNORED_SECTION_KEYS.has(key))
  }
  catch {
    return []
  }
}

export function validateAiResumeOutput(
  rawReply: string,
  currentResumeText = '',
  redactionMap?: ContactRedactionMap,
): AiResumeImportResult {
  const rawExtracted = extractResumeSourceFromAiReply(rawReply)
  if (!rawExtracted) {
    return {
      errors: ['No YAML or JSON content found.'],
      extractedText: '',
      ok: false,
    }
  }

  const extractedText = redactionMap !== undefined
    ? restoreRedactedContacts(rawExtracted, redactionMap)
    : (currentResumeText ? restoreRedactedContacts(rawExtracted, currentResumeText) : rawExtracted)

  let parsed: unknown
  try {
    parsed = yaml.load(extractedText)
  }
  catch (error) {
    return {
      errors: [error instanceof Error ? error.message : String(error)],
      extractedText,
      ok: false,
    }
  }

  let result: ReturnType<typeof readResumeDocument>
  try {
    result = readResumeDocument(parsed)
  }
  catch (error) {
    return {
      errors: [error instanceof Error ? error.message : String(error)],
      extractedText,
      ok: false,
    }
  }

  if (!result.valid || !result.renderResume) {
    return {
      errors: result.errors.length ? result.errors : ['Document does not match a supported resume format.'],
      extractedText,
      ok: false,
    }
  }

  const isRawJson = extractedText.trimStart().startsWith('{')
  const yamlText = isRawJson
    ? `# JSON Resume compatible document\n${yaml.dump(parsed, { lineWidth: 120, noRefs: true })}`
    : `${extractedText}\n`

  const previousLines = currentResumeText ? currentResumeText.replace(/\r?\n$/, '').split(/\r?\n/).length : 0
  const nextLines = yamlText.replace(/\r?\n$/, '').split(/\r?\n/).length
  const previousSections = listTopLevelSections(currentResumeText)
  const currentSections = listTopLevelSections(yamlText)

  return {
    diff: {
      addedSections: currentSections.filter(key => !previousSections.includes(key)),
      currentSections,
      lineDelta: nextLines - previousLines,
      nextLines,
      previousLines,
      removedSections: previousSections.filter(key => !currentSections.includes(key)),
    },
    format: result.format,
    ok: true,
    renderResume: result.renderResume,
    yamlText,
  }
}

function isStandardOrOngoingDate(value: unknown): boolean {
  if (value === undefined || value === null || value === '')
    return true
  const text = String(value).trim()
  return ISO_DATE_RE.test(text) || ONGOING_DATE_RE.test(text)
}

function countNonIsoDates(resume: ResumeInfo): number {
  let invalid = 0
  for (const edu of resume.education?.histories || []) {
    if (!isStandardOrOngoingDate(edu.start))
      invalid++
    if (!isStandardOrOngoingDate(edu.end))
      invalid++
  }
  for (const section of [resume.work, resume.project, resume.volunteer, resume.publications]) {
    for (const set of section?.sets || []) {
      if (!isStandardOrOngoingDate(set.start))
        invalid++
      if (!isStandardOrOngoingDate(set.end))
        invalid++
    }
  }
  for (const cert of resume.certificate?.histories || []) {
    if (!isStandardOrOngoingDate(cert.time))
      invalid++
  }
  return invalid
}

export function analyzeResumeHealth(
  resumeText: string,
  currentResult?: { format: ResumeFormat, renderResume?: ResumeInfo, errors: string[] },
): ResumeHealthReport {
  let format: ResumeFormat = currentResult?.format || 'unknown'
  let renderResume = currentResult?.renderResume
  let errors = currentResult?.errors || []

  if (!currentResult) {
    try {
      const parsed = yaml.load(resumeText)
      const doc = readResumeDocument(parsed)
      format = doc.format
      renderResume = doc.renderResume
      errors = doc.errors
    }
    catch (error) {
      format = 'unknown'
      errors = [error instanceof Error ? error.message : String(error)]
    }
  }

  const checks: ResumeHealthCheckItem[] = []
  let score = 0

  if (!resumeText.trim() || !renderResume || errors.length) {
    checks.push({
      detailKey: 'ai.health.checks.schema_error',
      detailParams: { message: errors[0] || 'Invalid YAML' },
      id: 'schema',
      labelKey: 'ai.health.checks.schema_label',
      suggestedPreset: 'fix-yaml',
      status: 'warn',
    })
    return {
      charCount: 0,
      checks,
      highlightCount: 0,
      pageEstimate: 'short',
      quantifiedHighlightCount: 0,
      quantifiedRatio: 0,
      score: 0,
      sectionCount: 0,
    }
  }

  // 1. Format & schema check (25 pts)
  if (format === 'json-resume') {
    score += 25
    checks.push({
      detailKey: 'ai.health.checks.schema_v04',
      id: 'schema',
      labelKey: 'ai.health.checks.schema_label',
      status: 'pass',
    })
  }
  else {
    score += 15
    checks.push({
      detailKey: 'ai.health.checks.schema_legacy',
      id: 'schema',
      labelKey: 'ai.health.checks.schema_label',
      suggestedPreset: 'polish',
      status: 'tip',
    })
  }

  // 2. Basics & contact completeness (15 pts)
  const hasName = Boolean(renderResume.name || renderResume.basics?.name)
  const hasLabel = Boolean(renderResume.basics?.label)
  const contactKeys = Object.keys(renderResume.contact || {})
  const hasEmail = Boolean(renderResume.contact?.email?.label)
  const hasPhone = Boolean(renderResume.contact?.phone?.label)
  const missingBasics: string[] = []
  if (!hasName)
    missingBasics.push('name')
  if (!hasLabel)
    missingBasics.push('label')
  if (!hasEmail)
    missingBasics.push('email')
  if (!hasPhone)
    missingBasics.push('phone')

  if (missingBasics.length === 0) {
    score += 15
    checks.push({
      detailKey: 'ai.health.checks.basics_pass',
      id: 'basics',
      labelKey: 'ai.health.checks.basics_label',
      status: 'pass',
    })
  }
  else {
    score += Math.max(0, 15 - missingBasics.length * 4)
    checks.push({
      detailKey: 'ai.health.checks.basics_warn',
      detailParams: { count: contactKeys.length, fields: missingBasics.join(', ') },
      id: 'basics',
      labelKey: 'ai.health.checks.basics_label',
      status: 'warn',
    })
  }

  // 3. Core sections coverage (20 pts)
  const sectionKeys = Object.keys(renderResume).filter(key => RENDERABLE_SECTION_KEYS.has(key))
  const sectionCount = sectionKeys.length
  const hasEducation = Boolean(renderResume.education?.histories?.length)
  const hasExperience = Boolean(renderResume.work?.sets?.length || renderResume.project?.sets?.length)
  const hasSkill = Boolean(renderResume.skill?.sets?.length)
  const coreCount = [hasEducation, hasExperience, hasSkill].filter(Boolean).length

  if (coreCount === 3) {
    score += 20
    checks.push({
      detailKey: 'ai.health.checks.sections_pass',
      detailParams: { count: sectionCount },
      id: 'sections',
      labelKey: 'ai.health.checks.sections_label',
      status: 'pass',
    })
  }
  else {
    score += coreCount * 6
    checks.push({
      detailKey: 'ai.health.checks.sections_tip',
      detailParams: { count: sectionCount },
      id: 'sections',
      labelKey: 'ai.health.checks.sections_label',
      suggestedPreset: 'from-text',
      status: 'tip',
    })
  }

  // 4. Quantified highlights ratio (20 pts)
  const highlights: string[] = []
  for (const section of [renderResume.work, renderResume.project, renderResume.volunteer, renderResume.publications]) {
    for (const set of section?.sets || []) {
      for (const highlight of set.highlights || []) {
        const cleaned = stripHtml(highlight)
        if (cleaned)
          highlights.push(cleaned)
      }
    }
  }
  const highlightCount = highlights.length
  const quantifiedHighlightCount = highlights.filter(item => METRIC_RE.test(item)).length
  const quantifiedRatio = highlightCount > 0 ? Math.round((quantifiedHighlightCount / highlightCount) * 100) : 0

  if (highlightCount > 0 && quantifiedRatio >= 40) {
    score += 20
    checks.push({
      detailKey: 'ai.health.checks.metrics_pass',
      detailParams: { count: quantifiedHighlightCount, ratio: quantifiedRatio, total: highlightCount },
      id: 'metrics',
      labelKey: 'ai.health.checks.metrics_label',
      status: 'pass',
    })
  }
  else if (highlightCount === 0) {
    checks.push({
      detailKey: 'ai.health.checks.metrics_empty',
      id: 'metrics',
      labelKey: 'ai.health.checks.metrics_label',
      suggestedPreset: 'polish',
      status: 'tip',
    })
  }
  else {
    score += Math.round((quantifiedRatio / 40) * 16)
    checks.push({
      detailKey: 'ai.health.checks.metrics_warn',
      detailParams: { count: quantifiedHighlightCount, ratio: quantifiedRatio, total: highlightCount },
      id: 'metrics',
      labelKey: 'ai.health.checks.metrics_label',
      suggestedPreset: 'polish',
      status: 'warn',
    })
  }

  // 5. Date format consistency (10 pts)
  const nonIsoDates = countNonIsoDates(renderResume)
  if (nonIsoDates === 0) {
    score += 10
    checks.push({
      detailKey: 'ai.health.checks.dates_pass',
      id: 'dates',
      labelKey: 'ai.health.checks.dates_label',
      status: 'pass',
    })
  }
  else {
    score += 4
    checks.push({
      detailKey: 'ai.health.checks.dates_warn',
      detailParams: { count: nonIsoDates },
      id: 'dates',
      labelKey: 'ai.health.checks.dates_label',
      suggestedPreset: 'review',
      status: 'warn',
    })
  }

  // 6. Content length & page estimate (10 pts)
  const markdownText = resumeToMarkdown(renderResume)
  const charCount = markdownText.replace(/\s+/g, '').length
  const pageEstimate: ResumeHealthReport['pageEstimate'] = charCount < 220
    ? 'short'
    : charCount <= 1600
      ? 'one-page'
      : 'multi-page'

  if (pageEstimate === 'one-page') {
    score += 10
    checks.push({
      detailKey: 'ai.health.checks.length_pass',
      detailParams: { chars: charCount },
      id: 'length',
      labelKey: 'ai.health.checks.length_label',
      status: 'pass',
    })
  }
  else if (pageEstimate === 'short') {
    score += 5
    checks.push({
      detailKey: 'ai.health.checks.length_short',
      detailParams: { chars: charCount },
      id: 'length',
      labelKey: 'ai.health.checks.length_label',
      suggestedPreset: 'from-text',
      status: 'tip',
    })
  }
  else {
    score += 7
    checks.push({
      detailKey: 'ai.health.checks.length_long',
      detailParams: { chars: charCount },
      id: 'length',
      labelKey: 'ai.health.checks.length_label',
      suggestedPreset: 'tailor',
      status: 'tip',
    })
  }

  return {
    charCount,
    checks,
    highlightCount,
    pageEstimate,
    quantifiedHighlightCount,
    quantifiedRatio,
    score: Math.min(100, Math.max(0, score)),
    sectionCount,
  }
}
