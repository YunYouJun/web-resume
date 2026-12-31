import type { HostTabId } from '~/utils/ylf-host'
import { useResumeCommands } from '~/commands'
import { colorScheme } from '~/composables/dark'
import { isClient } from '~/utils'
import {
  buildHostAppNavigationConfig,
  computeHostCapsuleInset,
  HOST_TAB_PATHS,
  isInYunLeFunApp,
  triggerHostHaptic,
} from '~/utils/ylf-host'

export function useYunLeFunHost() {
  const app = useAppStore()
  const route = useRoute()
  const router = useRouter()
  const { locale, t } = useI18n()
  const { execute } = useResumeCommands()

  let syncGeneration = 0
  let supportsNativeNav: boolean | null = null
  let hasInstalledNativeNav = false

  const isNativeNavEligible = computed(() => (
    app.inYunleApp
    && !app.isFullscreen
    && !app.isPrinting
    && route.path !== '/auth/callback'
    && route.query.mode !== 'preview'
    && !(route.path === '/' && route.hash.startsWith('#resume='))
  ))

  async function syncHostEnvironment() {
    if (!isClient || !app.inYunleApp) {
      app.hostCapsuleRight = 0
      return
    }
    try {
      const env = await window.ylf?.getEnv?.()
      app.hostCapsuleRight = computeHostCapsuleInset(env, window.innerWidth)
    }
    catch {
      app.hostCapsuleRight = 0
    }
  }

  async function syncNativeNavigation() {
    if (!isClient || !app.inYunleApp)
      return
    const host = window.ylf
    const gen = ++syncGeneration

    if (supportsNativeNav === null) {
      if (typeof host?.setAppNavigation !== 'function' || typeof host?.canIUse !== 'function') {
        supportsNativeNav = false
      }
      else {
        try {
          supportsNativeNav = Boolean(await host.canIUse('setAppNavigation'))
        }
        catch {
          supportsNativeNav = false
        }
      }
    }

    if (gen !== syncGeneration)
      return

    if (!supportsNativeNav || typeof host?.setAppNavigation !== 'function') {
      app.nativeNavigationActive = false
      return
    }

    if (!isNativeNavEligible.value) {
      if (hasInstalledNativeNav || app.nativeNavigationActive) {
        await host.setAppNavigation(null).catch(() => undefined)
        hasInstalledNativeNav = false
      }
      if (gen === syncGeneration)
        app.nativeNavigationActive = false
      return
    }

    const config = buildHostAppNavigationConfig({
      colorScheme: colorScheme.value,
      labels: {
        tabs: {
          home: t('button.home'),
          editor: t('button.editor'),
          explore: t('navigation.explore'),
          user: t('navigation.profile'),
        },
        menu: {
          load: t('command.load_resume'),
          ai: t('command.open_ai'),
          export: t('command.export_pdf'),
          share: t('command.share_content'),
          commands: t('command.open_commands'),
          settings: t('command.open_settings'),
        },
      },
      path: route.path,
      title: 'Web Resume',
    })

    const ok = await host.setAppNavigation(config).catch(() => false)
    if (gen === syncGeneration) {
      const enabled = ok === true
      hasInstalledNativeNav = enabled
      app.nativeNavigationActive = enabled
    }
  }

  function onHostNavigation(event: Event) {
    if (!app.nativeNavigationActive || !(event instanceof CustomEvent))
      return
    const detail = event.detail as { id?: unknown, kind?: unknown } | undefined
    if (!detail || typeof detail.id !== 'string')
      return

    if (detail.kind === 'tab' && detail.id in HOST_TAB_PATHS) {
      const tabId = detail.id as HostTabId
      void triggerHostHaptic('light')
      void router.push(HOST_TAB_PATHS[tabId])
      return
    }

    if (detail.kind === 'menu') {
      switch (detail.id) {
        case 'load':
          app.resumeSourceOpen = true
          break
        case 'ai':
          app.openAiAssistant({ tab: 'prompt' })
          break
        case 'export':
          void execute('resume.print')
          break
        case 'share':
          void execute('resume.share-content')
          break
        case 'commands':
          app.commandPaletteOpen = true
          break
        case 'settings':
          void router.push('/settings')
          break
      }
    }
  }

  function onViewportOrHistoryChange() {
    void syncHostEnvironment()
    void syncNativeNavigation()
  }

  onMounted(() => {
    app.inYunleApp = isInYunLeFunApp()
    if (!app.inYunleApp)
      return
    window.addEventListener('ylf:navigation', onHostNavigation)
    window.addEventListener('resize', onViewportOrHistoryChange)
    window.addEventListener('pageshow', onViewportOrHistoryChange)
    void syncHostEnvironment()
    void syncNativeNavigation()
  })

  watch(
    [() => route.fullPath, locale, colorScheme, () => app.isFullscreen, () => app.isPrinting],
    () => {
      if (app.inYunleApp)
        void syncNativeNavigation()
    },
  )

  onBeforeUnmount(() => {
    if (!isClient)
      return
    window.removeEventListener('ylf:navigation', onHostNavigation)
    window.removeEventListener('resize', onViewportOrHistoryChange)
    window.removeEventListener('pageshow', onViewportOrHistoryChange)
    if (app.nativeNavigationActive) {
      void window.ylf?.setAppNavigation?.(null).catch(() => undefined)
      app.nativeNavigationActive = false
    }
  })
}
