<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { isClient, useStorage } from '@vueuse/core'
import { isDark, useYunLeFunHost } from '~/composables'
import { useCloudStore } from '~/stores/cloud'
import { namespace } from '~/utils'

type SupportedLocale = 'en' | 'zh-CN'

const { availableLocales, locale } = useI18n()
const app = useAppStore()
const cloud = useCloudStore()
const route = useRoute()
const router = useRouter()
const storedLocale = useStorage<SupportedLocale>(`${namespace}:locale`, 'zh-CN')

useYunLeFunHost()

onMounted(() => {
  void cloud.bootstrap()
})

watch(() => [cloud.activeBinding?.documentId, cloud.lastSavedAt] as const, ([documentId]) => {
  if (!documentId || !['/', '/editor'].includes(route.path))
    return
  if (route.query.example === undefined && route.query.url === undefined)
    return
  const nextQuery = { ...route.query }
  delete nextQuery.example
  delete nextQuery.url
  void router.replace({ query: nextQuery })
})

watch(storedLocale, (value) => {
  if (availableLocales.includes(value) && locale.value !== value)
    locale.value = value
}, { immediate: true })

watch(locale, (value) => {
  if (value === 'en' || value === 'zh-CN')
    storedLocale.value = value
}, { immediate: true })

if (isClient) {
  watchEffect(() => {
    document.documentElement.classList.toggle('dark', isDark.value)
    document.documentElement.classList.toggle('in-yunle-app', app.inYunleApp)
    document.documentElement.classList.toggle('ylf-native-nav', app.nativeNavigationActive)
    document.documentElement.style.setProperty('--wr-host-capsule-right', `${app.hostCapsuleRight}px`)
    const themeColor = document.querySelector('meta[name="theme-color"]')
    if (themeColor)
      themeColor.setAttribute('content', isDark.value ? '#111214' : '#f4f5ef')
  })
}

// https://unhead.unjs.io/
// you can use this to manipulate the document head in any components,
// they will be rendered correctly in the html results with vite-ssg
useHead(computed(() => ({
  title: 'Web Resume',
  htmlAttrs: { lang: locale.value },
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1.0, viewport-fit=cover' },
    { name: 'application-name', content: 'Web Resume' },
    { name: 'description', content: '从 YAML 生成、编辑并导出 PDF 简历。' },
    { property: 'og:title', content: 'Web Resume' },
    { property: 'og:description', content: '从 YAML 生成、编辑并导出 PDF 简历。' },
    { property: 'og:type', content: 'website' },
  ],
  script: [{
    // iconify icon cdn
    src: 'https://code.iconify.design/2/2.1.2/iconify.min.js',
    defer: true,
  }],
})))
</script>

<template>
  <router-view />
  <AppCommandPalette />
  <ResumeSourceDialog />
  <AiAssistantDialog />
  <CloudSaveDialog />
  <OnboardingDialog />
  <AppToasts />
</template>

<style lang="scss">
#app {
  font-family: Lato, "PingFang SC", "Microsoft YaHei", "Avenir", Helvetica,
    Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
</style>
