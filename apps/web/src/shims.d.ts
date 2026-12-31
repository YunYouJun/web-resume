import type * as m from 'monaco-editor'
import type { Environment } from 'monaco-editor/esm/vs/editor/editor.api'

declare module '*.yml' {
  const data: any
  export default data
}

declare module '*.vue' {
  const component: DefineComponent<object, object, any>
  export default component
}

// with unplugin-vue-markdown, markdowns can be treat as Vue components
declare module '*.md' {
  const component: ComponentOptions
  export default component
}

declare global {
  type YunLeFunHapticStyle = 'light' | 'medium' | 'heavy' | 'success'

  interface YunLeFunHostRect {
    x: number
    y: number
    width: number
    height: number
  }

  interface YunLeFunHostEnv {
    platform?: 'ios' | 'android'
    appId?: string
    displayMode?: 'immersive' | 'titlebar'
    trusted?: boolean
    capsuleVisible?: boolean
    titleBarVisible?: boolean
    safeAreaInsets?: {
      top: number
      bottom: number
      left: number
      right: number
    }
    capsuleRect?: YunLeFunHostRect
  }

  interface YunLeFunAppNavigationItem {
    id: string
    title: string
    icon: string
  }

  interface YunLeFunAppNavigationConfig {
    version: 1
    title: string
    appearance?: 'light' | 'dark'
    tabs: YunLeFunAppNavigationItem[]
    menu: YunLeFunAppNavigationItem[]
    selectedTab: string
  }

  interface YunLeFunHostBridge {
    version?: number
    inYunleApp?: boolean
    invoke?: (method: string, params?: Record<string, unknown>) => Promise<unknown>
    canIUse?: (method: string) => Promise<boolean>
    getEnv?: () => Promise<YunLeFunHostEnv>
    setAppNavigation?: (config: YunLeFunAppNavigationConfig | null) => Promise<boolean>
    hideCapsule?: () => Promise<void>
    showCapsule?: () => Promise<void>
    hideTitleBar?: () => Promise<void>
    showTitleBar?: () => Promise<void>
    closeBrowser?: () => Promise<void>
    haptic?: (style: YunLeFunHapticStyle) => Promise<void>
    setClipboard?: (text: string) => Promise<void>
  }

  interface Window {
    monaco: typeof m | undefined
    MonacoEnvironment: Environment
    ylf?: YunLeFunHostBridge
  }
}
