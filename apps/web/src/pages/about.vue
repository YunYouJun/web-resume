<script lang="ts" setup>
import pkg from '~/../package.json'

const { t } = useI18n()

useHead(computed(() => ({
  title: `${t('page_title.about')} · Web Resume`,
})))
</script>

<template>
  <section class="about-hero">
    <div class="about-hero__badge">
      <img src="/img/icons/web-resume-mark.svg" alt="">
      <span>v{{ pkg.version }}</span>
    </div>
    <HelloResume msg="Web Resume" />
    <div class="about-hero__actions">
      <RouterLink to="/editor" class="command-button command-button--primary about-hero__cta">
        <span i-ri-side-bar-line aria-hidden="true" />
        <span>{{ t('command.open_editor') }}</span>
      </RouterLink>
      <RouterLink to="/explore" class="command-button command-button--quiet about-hero__cta">
        <span i-ri-compass-line aria-hidden="true" />
        <span>{{ t('onboarding.quick_explore') }}</span>
      </RouterLink>
      <a
        class="command-button command-button--quiet about-hero__cta"
        :href="pkg.repository.url"
        target="_blank"
        rel="noopener"
      >
        <span i-ri-github-line aria-hidden="true" />
        <span>GitHub</span>
      </a>
    </div>
  </section>
</template>

<route lang="yaml">
meta:
  layout: home
</route>

<style lang="scss" scoped>
.about-hero {
  display: flex;
  max-width: 680px;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  padding: 24px 16px;
}

.about-hero__badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 999px;
  padding: 6px 14px;
  color: var(--wr-c-text-muted);
  background: var(--wr-c-bg);
  font-size: 13px;
  font-weight: 650;

  img {
    width: 22px;
    height: 22px;
  }
}

:global(html.dark .about-hero__badge img) {
  filter: invert(1);
}

.about-hero__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.about-hero__cta {
  min-height: 44px;
  padding: 0 18px;
  font-size: 14px;
  font-weight: 650;
}
</style>
