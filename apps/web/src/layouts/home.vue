<script lang="ts" setup>
const app = useAppStore()
</script>

<template>
  <ToolBar v-if="!app.isFullscreen" />

  <main class="app-shell-content home-layout-main" px="4" flex="~ col" justify="center" items="center" pb="$bottom-menu-height">
    <router-view />
    <BaseFooter />
  </main>

  <BottomMenu v-if="!app.isFullscreen && !app.nativeNavigationActive" />
</template>

<style lang="scss" scoped>
.home-layout-main {
  min-height: 100dvh;
  overflow-x: clip;
  padding-top: var(--top-nav-height);
  padding-right: max(1rem, var(--wr-safe-area-right));
  padding-left: calc(var(--side-nav-width) + 1rem);
}

:global(html.ylf-native-nav .home-layout-main) {
  padding-left: max(1rem, var(--wr-safe-area-left));
}

@media (max-width: 767px) {
  .home-layout-main {
    padding-left: max(1rem, var(--wr-safe-area-left));
  }
}

@media print {
  .home-layout-main {
    padding-top: 0;
    padding-left: 1rem;
  }
}
</style>
