import type { ComputedRef } from 'vue'
import type { ResumeCommand, ResumeCommandId } from './types'
import type { ResumeItem } from '~/types'

import * as yaml from 'js-yaml'
import { isDark, toggleDark } from '~/composables'
import { resumeTemplates } from '~/data/resume-catalog'
import { useCloudStore } from '~/stores/cloud'
import { resumeExamples } from '~/utils'
import { resumeToMarkdown } from '~/utils/resume-ai'
import { createPortableJsonResume } from '~/utils/resume-format'
import { createResumeContentLink } from '~/utils/resume-share'
import pkg from '../../package.json'

export * from './types'

export interface ResumeCommands {
  commands: ComputedRef<ResumeCommand[]>
  execute: (id: ResumeCommandId) => Promise<boolean>
  find: (id: ResumeCommandId) => ResumeCommand | undefined
}

export function useResumeCommands(): ResumeCommands {
  const app = useAppStore()
  const cloud = useCloudStore()
  const editor = useEditorStore()
  const user = useUserStore()
  const router = useRouter()
  const route = useRoute()
  const { availableLocales, locale, t } = useI18n()

  function openExternal(url: string) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function isYunLeFunAppBrowser() {
    return window.ylf?.inYunleApp === true
  }

  async function exportResume() {
    if (isYunLeFunAppBrowser()) {
      let copied = false
      try {
        await navigator.clipboard.writeText(window.location.href)
        copied = true
      }
      catch {
        // Clipboard access may be unavailable in older host versions. The
        // native title-bar menu still provides the system-browser action.
      }

      app.showToast({
        description: t(copied
          ? 'toast.in_app_print_copied_description'
          : 'toast.in_app_print_description'),
        title: t('toast.in_app_print_title'),
      })
      return
    }

    if (!app.hasSeenPrintGuide) {
      app.hasSeenPrintGuide = true
      app.showToast({
        description: t('toast.print_guide_description'),
        title: t('toast.print_guide_title'),
      })
      window.setTimeout(() => window.print(), 650)
    }
    else {
      window.print()
    }
  }

  function downloadTextFile(filename: string, content: string, type: string) {
    const blob = new Blob([content], { type })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.download = filename
    link.href = href
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 0)
  }

  function safeResumeBaseName() {
    return editor.resumeJson?.basics.name?.trim().replace(/[^\p{L}\p{N}]+/gu, '-') || 'resume'
  }

  function exportPortableResume() {
    const resumeDocument = createPortableJsonResume(yaml.load(editor.resumeText))
    const name = resumeDocument.basics?.name?.trim().replace(/[^\p{L}\p{N}]+/gu, '-') || 'resume'
    downloadTextFile(`${name}.resume.json`, `${JSON.stringify(resumeDocument, null, 2)}\n`, 'application/json')
    app.showToast({ title: t('toast.portable_exported') })
  }

  function exportYamlResume() {
    if (!editor.resumeText)
      return
    downloadTextFile(`${safeResumeBaseName()}.resume.yml`, editor.resumeText, 'application/yaml;charset=utf-8')
    app.showToast({ title: t('toast.yaml_exported') })
  }

  function exportMarkdownResume() {
    if (!editor.resumeJson)
      return
    downloadTextFile(`${safeResumeBaseName()}.md`, resumeToMarkdown(editor.resumeJson), 'text/markdown;charset=utf-8')
    app.showToast({ title: t('toast.markdown_exported') })
  }

  function triggerLocalFileImport() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.yml,.yaml,.json,text/yaml,application/x-yaml,application/json'
    input.style.display = 'none'
    document.body.appendChild(input)
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      input.remove()
      if (!file)
        return
      const ok = await editor.importLocalFile(file)
      if (ok) {
        app.resumeSourceOpen = false
        if (route.query.example !== undefined || route.query.url !== undefined) {
          const nextQuery = { ...route.query }
          delete nextQuery.example
          delete nextQuery.url
          await router.replace({ query: nextQuery })
        }
        app.showToast({
          ...(app.restoreSnapshot
            ? {
                actionCommandId: 'resume.undo-restore',
                actionLabel: t('command.undo'),
              }
            : {}),
          title: t('toast.file_imported', { name: file.name }),
        })
      }
      else {
        app.showToast({
          description: editor.lastImportError,
          title: t('toast.file_import_failed'),
        })
      }
    }, { once: true })
    input.addEventListener('cancel', () => input.remove(), { once: true })
    input.click()
  }

  async function exportHtmlResume() {
    const resume = document.querySelector<HTMLElement>('main .resume')
    if (!resume)
      return
    const { createResumeHtml } = await import('~/utils/resume-html')
    const name = editor.resumeJson?.basics.name || 'resume'
    const href = URL.createObjectURL(new Blob([createResumeHtml(resume, name)], { type: 'text/html;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = href
    link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.html`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 0)
  }

  function toggleLocale() {
    const locales = availableLocales
    locale.value = locales[(locales.indexOf(locale.value) + 1) % locales.length]
  }

  async function loadResume(resume: ResumeItem) {
    const loaded = await editor.goToResume(resume)
    if (loaded) {
      app.resumeSourceOpen = false
      await router.push('/')
    }
  }

  const commands = computed<ResumeCommand[]>(() => {
    const fixedCommands: ResumeCommand[] = [
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-search-line',
        id: 'app.commands',
        keywords: ['command', 'palette', 'search', '命令', '搜索'],
        label: t('command.open_commands'),
        palette: false,
        shortcut: 'Mod+Shift+P',
        run: () => {
          app.commandPaletteOpen = true
        },
      },
      {
        enabled: true,
        group: 'start',
        icon: 'i-ri-link',
        id: 'resume.load',
        keywords: ['url', 'yaml', 'open', '加载', '地址'],
        label: t('command.load_resume'),
        menu: 'file',
        run: () => {
          app.resumeSourceOpen = true
        },
      },
      {
        enabled: true,
        group: 'start',
        icon: 'i-ri-file-upload-line',
        id: 'resume.import-file',
        keywords: ['import', 'upload', 'local', 'file', 'yaml', 'json', '导入', '本地', '文件'],
        label: t('command.import_file'),
        menu: 'file',
        run: triggerLocalFileImport,
      },
      {
        enabled: Boolean(app.curResume.url),
        group: 'view',
        icon: 'i-ri-slideshow-4-line',
        id: 'resume.preview',
        keywords: ['preview', 'resume', '预览', '纯净'],
        label: t('command.preview_resume'),
        menu: 'view',
        run: () => openExternal(app.copiedResumeUrl),
      },
      {
        enabled: Boolean(editor.resumeJson),
        group: 'output',
        icon: 'i-ri-printer-line',
        id: 'resume.print',
        keywords: ['pdf', 'print', 'save', '打印', '导出'],
        label: t('command.export_pdf'),
        menu: 'file',
        shortcut: 'Mod+P',
        run: exportResume,
      },
      {
        enabled: Boolean(editor.resumeJson) && ['/', '/editor'].includes(route.path),
        group: 'output',
        icon: 'i-ri-html5-line',
        id: 'resume.export-html',
        keywords: ['html', 'github', 'pages', '导出', '网页'],
        label: t('command.export_html'),
        menu: 'file',
        run: exportHtmlResume,
      },
      {
        enabled: Boolean(editor.resumeJson) && editor.resumeValidationErrors.length === 0,
        group: 'output',
        icon: 'i-ri-link',
        id: 'resume.share-content',
        description: t('command.share_content_description'),
        keywords: ['share', 'link', '分享', '内容'],
        label: t('command.share_content'),
        menu: 'file',
        run: async () => {
          try {
            const link = createResumeContentLink(editor.resumeText, window.location.origin, app.resumeTemplateId, app.resumeAppearance)
            await navigator.clipboard.writeText(link)
            app.showToast({ title: t('toast.link_copied'), description: t('command.share_content_description') })
          }
          catch {
            app.showToast({ title: t('toast.content_share_failed') })
          }
        },
      },
      {
        description: editor.resumeFormat === 'legacy' ? t('command.convert_before_portable') : undefined,
        enabled: editor.resumeFormat === 'json-resume' && editor.resumeValidationErrors.length === 0,
        group: 'output',
        icon: 'i-ri-file-code-line',
        id: 'resume.export-portable',
        keywords: ['json', 'resume', 'portable', 'download', '标准', '导出'],
        label: t('command.export_portable'),
        menu: 'file',
        run: exportPortableResume,
      },
      {
        enabled: Boolean(editor.resumeText),
        group: 'output',
        icon: 'i-ri-file-download-line',
        id: 'resume.export-yaml',
        keywords: ['yaml', 'yml', 'download', 'save', 'source', '导出', '下载', '源文件'],
        label: t('command.export_yaml'),
        menu: 'file',
        run: exportYamlResume,
      },
      {
        enabled: Boolean(editor.resumeJson),
        group: 'output',
        icon: 'i-ri-markdown-line',
        id: 'resume.export-markdown',
        keywords: ['markdown', 'md', 'ai', 'llm', 'export', '导出'],
        label: t('command.export_markdown'),
        menu: 'file',
        run: exportMarkdownResume,
      },
      {
        enabled: Boolean(app.curResume.url),
        group: 'output',
        icon: 'i-ri-share-forward-line',
        id: 'resume.share',
        keywords: ['copy', 'share', 'link', '复制', '分享'],
        label: t('command.copy_share_link'),
        menu: 'file',
        run: async () => {
          await navigator.clipboard.writeText(app.copiedResumeUrl)
          app.showToast({ title: t('toast.link_copied') })
        },
      },
      {
        enabled: true,
        group: 'start',
        icon: 'i-ri-eraser-line',
        id: 'resume.restore-example',
        keywords: ['reset', 'restore', 'example', '恢复', '示例'],
        label: t('command.restore_example'),
        menu: 'file',
        run: async () => {
          const previousSnapshot = {
            baseline: editor.loadedResumeText,
            cloudBinding: cloud.getBindingSnapshot(),
            ownerCloudDocumentId: null,
            resume: { ...app.curResume },
            text: editor.resumeText,
          }
          if (await editor.reset()) {
            app.restoreSnapshot = previousSnapshot
            app.showToast({
              actionCommandId: 'resume.undo-restore',
              actionLabel: t('command.undo'),
              title: t('toast.example_restored'),
            })
          }
        },
      },
      {
        enabled: Boolean(app.restoreSnapshot),
        group: 'start',
        icon: 'i-ri-arrow-go-back-line',
        id: 'resume.undo-restore',
        keywords: ['undo', 'restore', '撤销'],
        label: t('command.undo_restore'),
        palette: Boolean(app.restoreSnapshot),
        run: () => {
          const snapshot = app.restoreSnapshot
          if (!snapshot)
            return
          const currentCloudId = cloud.activeBinding?.documentId ?? null
          if (snapshot.ownerCloudDocumentId !== undefined && currentCloudId !== snapshot.ownerCloudDocumentId) {
            app.restoreSnapshot = undefined
            return
          }
          editor.cancelPendingLoads()
          cloud.detachActiveDocument()
          app.curResume = { ...snapshot.resume }
          editor.setResumeText(snapshot.text)
          editor.setResumeBaseline(snapshot.baseline)
          editor.codeEditor?.setValue(snapshot.text)
          if (snapshot.cloudBinding)
            cloud.restoreBinding(snapshot.cloudBinding, snapshot.baseline)
          app.restoreSnapshot = undefined
          app.showToast({ title: t('toast.restore_undone') })
        },
      },
      {
        checked: user.settings.overrideInfo,
        enabled: true,
        group: 'view',
        icon: user.settings.overrideInfo ? 'i-ri-eye-line' : 'i-ri-eye-off-line',
        id: 'view.override-info',
        keywords: ['profile', 'personal', 'override', '个人资料', '覆盖'],
        label: t('command.override_info'),
        menu: 'view',
        run: () => {
          user.settings.overrideInfo = !user.settings.overrideInfo
        },
      },
      {
        checked: app.isFullscreen,
        description: route.path === '/editor' ? undefined : t('command.editor_only'),
        enabled: route.path === '/editor',
        group: 'view',
        icon: app.isFullscreen ? 'i-ri-fullscreen-exit-line' : 'i-ri-fullscreen-line',
        id: 'view.fullscreen',
        keywords: ['fullscreen', 'editor', '全屏', '编辑器'],
        label: t('command.fullscreen_editor'),
        menu: 'view',
        run: () => app.toggleFullscreen(),
      },
      {
        enabled: route.path !== '/editor',
        group: 'edit',
        icon: 'i-ri-side-bar-line',
        id: 'navigate.editor',
        keywords: ['editor', 'yaml', '编辑器'],
        label: t('command.open_editor'),
        run: async () => {
          await router.push('/editor')
        },
      },
      {
        enabled: true,
        group: 'settings',
        icon: 'i-ri-settings-3-line',
        id: 'navigate.settings',
        keywords: ['settings', 'preferences', 'appearance', '设置', '偏好', '外观'],
        label: t('command.open_settings'),
        menu: 'file',
        shortcut: 'Mod+,',
        run: async () => {
          await router.push('/settings')
        },
      },
      {
        enabled: true,
        group: 'edit',
        icon: 'i-ri-sparkling-2-line',
        id: 'ai.assistant',
        keywords: ['ai', 'llm', 'prompt', 'polish', 'translate', 'tailor', '润色', '提示词', '助手'],
        label: t('command.open_ai'),
        run: () => {
          app.openAiAssistant({ tab: 'prompt' })
        },
      },
      {
        enabled: Boolean(editor.resumeText),
        group: 'edit',
        icon: 'i-ri-heart-pulse-line',
        id: 'ai.health',
        keywords: ['ai', 'health', 'check', 'audit', 'score', '体检', '诊断', '评分'],
        label: t('command.ai_health'),
        run: () => {
          app.openAiAssistant({ tab: 'health' })
        },
      },
      {
        enabled: true,
        group: 'edit',
        icon: 'i-ri-magic-line',
        id: 'ai.apply',
        keywords: ['ai', 'paste', 'apply', 'import', '应用', '粘贴'],
        label: t('command.ai_apply'),
        run: () => {
          app.openAiAssistant({ tab: 'apply' })
        },
      },
      {
        enabled: true,
        group: 'settings',
        icon: isDark.value ? 'i-ri-sun-line' : 'i-ri-moon-line',
        id: 'view.toggle-dark',
        keywords: ['dark', 'light', 'theme', 'appearance', 'mode', '深色', '暗色', '浅色', '主题'],
        label: t('button.toggle_dark'),
        menu: 'view',
        run: () => {
          toggleDark()
        },
      },
      {
        description: route.path === '/editor' ? undefined : t('command.editor_only'),
        enabled: route.path === '/editor' && Boolean(editor.codeEditor),
        group: 'edit',
        icon: 'i-ri-code-s-slash-line',
        id: 'editor.format',
        keywords: ['format', 'yaml', '格式化'],
        label: t('command.format_yaml'),
        run: async () => {
          await editor.codeEditor?.getAction('editor.action.formatDocument')?.run()
        },
      },
      {
        description: route.path === '/editor' ? undefined : t('command.editor_only'),
        enabled: route.path === '/editor' && Boolean(editor.codeEditor),
        group: 'edit',
        icon: 'i-ri-terminal-box-line',
        id: 'editor.commands',
        keywords: ['monaco', 'editor', 'command', '编辑器命令'],
        label: t('command.open_editor_commands'),
        shortcut: 'F1',
        run: () => editor.codeEditor?.trigger('web-resume', 'editor.action.quickCommand', null),
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-question-line',
        id: 'help.onboarding',
        keywords: ['guide', 'help', 'start', '新手', '引导'],
        label: t('command.open_guide'),
        menu: 'help',
        run: () => {
          app.onboardingOpen = true
        },
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-book-2-line',
        id: 'help.docs',
        keywords: ['docs', 'documentation', '文档'],
        label: t('command.open_docs'),
        menu: 'help',
        run: () => openExternal(pkg.docs),
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-customer-service-2-line',
        id: 'help.support',
        keywords: ['support', 'help', 'issue', '反馈', '支持', '问题'],
        label: t('command.open_support'),
        menu: 'help',
        run: async () => {
          await router.push('/support')
        },
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-shield-check-line',
        id: 'help.privacy',
        keywords: ['privacy', 'data', 'policy', '隐私', '数据'],
        label: t('command.open_privacy'),
        menu: 'help',
        run: async () => {
          await router.push('/privacy')
        },
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-github-line',
        id: 'help.github',
        keywords: ['github', 'source', '源码'],
        label: 'GitHub',
        menu: 'help',
        run: () => openExternal(pkg.repository.url),
      },
      {
        enabled: true,
        group: 'help',
        icon: 'i-ri-translate',
        id: 'help.language',
        keywords: ['language', 'locale', '语言', '中文', 'english'],
        label: t('command.toggle_language'),
        menu: 'help',
        run: toggleLocale,
      },
    ]

    const exampleCommands: ResumeCommand[] = resumeExamples.map((resume, index) => ({
      enabled: app.curResume.url !== resume.url || !editor.resumeJson,
      group: 'start',
      icon: 'i-ri-file-user-line',
      id: `resume.example:${index}`,
      keywords: ['example', 'sample', '示例', resume.title || '', resume.url],
      label: resume.title || resume.url,
      menu: 'file',
      run: () => loadResume(resume),
      scope: 'resume',
    }))

    const templateCommands: ResumeCommand[] = resumeTemplates.map(template => ({
      checked: app.resumeTemplateId === template.id,
      enabled: true,
      group: 'view',
      icon: template.id === 'sidebar'
        ? 'i-ri-layout-left-2-line'
        : template.id === 'compact'
          ? 'i-ri-layout-row-line'
          : 'i-ri-layout-4-line',
      id: `resume.template:${template.id}`,
      keywords: ['template', 'layout', '模板', '版式', t(template.nameKey), ...template.tagKeys.map(t)],
      label: t('command.use_template_named', { name: t(template.nameKey) }),
      menu: 'view',
      run: async () => {
        app.resumeTemplateId = template.id
        if (route.path === '/') {
          await router.replace({
            query: {
              ...route.query,
              template: template.id,
            },
          })
        }
      },
      scope: 'template',
    }))

    const exampleUrls = new Set(resumeExamples.map(resume => resume.url))
    const recentResumeCommands: ResumeCommand[] = app.usedResumes
      .filter(resume => resume.url && !exampleUrls.has(resume.url))
      .slice(-5)
      .reverse()
      .map(resume => ({
        enabled: app.curResume.url !== resume.url,
        group: 'start',
        icon: 'i-ri-history-line',
        id: `resume.recent:${encodeURIComponent(resume.url)}`,
        keywords: ['recent', 'history', '最近', resume.title || '', resume.url],
        label: resume.title || resume.url,
        menu: 'file',
        run: () => loadResume(resume),
        scope: 'resume',
      }))

    const isSharedPreview = route.path === '/' && route.hash.startsWith('#resume=')
    const notifyCloudError = () => {
      if (cloud.errorMessage) {
        app.showToast({
          description: cloud.errorMessage,
          title: t('cloud.toast_action_failed'),
        })
      }
    }

    const cloudCommands: ResumeCommand[] = []
    if (cloud.config.loginEnabled) {
      cloudCommands.push({
        enabled: true,
        group: 'settings',
        icon: 'i-ri-user-3-line',
        id: 'cloud.account',
        keywords: ['cloud', 'account', 'profile', 'drive', '账号', '云端', '云盘'],
        label: t('command.cloud_account'),
        run: async () => {
          await router.push('/user')
        },
      })
      if (!cloud.isAuthenticated) {
        cloudCommands.push({
          enabled: cloud.status !== 'loading',
          group: 'settings',
          icon: 'i-ri-login-box-line',
          id: 'cloud.login',
          keywords: ['login', 'signin', 'account', 'yunlefun', '登录', '云乐坊'],
          label: t('cloud.login'),
          run: async () => {
            await cloud.login()
            if (cloud.status === 'error')
              notifyCloudError()
          },
        })
      }
      else {
        cloudCommands.push({
          enabled: true,
          group: 'settings',
          icon: 'i-ri-logout-box-r-line',
          id: 'cloud.logout',
          keywords: ['logout', 'signout', 'account', '退出', '登录'],
          label: t('cloud.logout'),
          run: async () => {
            await cloud.logout().catch(() => {
              notifyCloudError()
            })
          },
        })
      }
    }
    if (cloud.config.enabled) {
      cloudCommands.push(
        {
          enabled: !isSharedPreview && Boolean(editor.resumeText) && cloud.status !== 'saving',
          group: 'output',
          icon: 'i-ri-upload-cloud-2-line',
          id: 'cloud.save',
          keywords: ['cloud', 'save', 'sync', 'drive', '保存', '同步', '云盘'],
          label: t('command.cloud_save'),
          run: async () => {
            if (!cloud.isAuthenticated) {
              await cloud.login()
              if (cloud.status === 'error')
                notifyCloudError()
              return
            }
            if (cloud.activeBinding) {
              await cloud.saveCurrentResume().catch(() => {
                notifyCloudError()
              })
            }
            else {
              app.cloudSaveOpen = true
            }
          },
        },
        {
          enabled: !isSharedPreview && cloud.isAuthenticated && Boolean(editor.resumeText) && cloud.status !== 'saving',
          group: 'output',
          icon: 'i-ri-save-3-line',
          id: 'cloud.save-as',
          keywords: ['cloud', 'save', 'new', 'copy', '另存', '云盘'],
          label: t('command.cloud_save_as'),
          run: () => {
            app.cloudSaveOpen = true
          },
        },
        {
          enabled: cloud.isAuthenticated && Boolean(cloud.activeBinding),
          group: 'output',
          icon: 'i-ri-link-unlink-m',
          id: 'cloud.detach',
          keywords: ['cloud', 'detach', 'disconnect', 'unsync', '断开', '同步'],
          label: t('command.cloud_detach'),
          run: () => {
            cloud.detachActiveDocument()
            app.showToast({ title: t('cloud.toast_detached') })
          },
        },
      )
    }

    return [...fixedCommands, ...cloudCommands, ...templateCommands, ...recentResumeCommands, ...exampleCommands]
  })

  function find(id: ResumeCommandId) {
    return commands.value.find(command => command.id === id)
  }

  async function execute(id: ResumeCommandId) {
    const command = find(id)
    if (!command?.enabled)
      return false

    app.commandPaletteOpen = false
    await command.run()
    if (command.palette !== false)
      app.recordCommand(command.id)
    return true
  }

  return {
    commands,
    execute,
    find,
  }
}
