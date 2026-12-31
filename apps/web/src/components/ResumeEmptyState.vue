<script lang="ts" setup>
import { useResumeCommands } from '~/commands'

const app = useAppStore()
const { execute } = useResumeCommands()
const { t } = useI18n()
</script>

<template>
  <section class="resume-empty-state" aria-labelledby="resume-empty-title">
    <span class="resume-empty-state__mark" aria-hidden="true">
      <span i-ri-file-user-line />
    </span>
    <h1 id="resume-empty-title">
      {{ t('onboarding.title') }}
    </h1>
    <p>{{ t('onboarding.description') }}</p>
    <OnboardingSteps />

    <div class="resume-empty-state__links">
      <RouterLink class="command-button command-button--quiet" to="/explore">
        <span i-ri-compass-line aria-hidden="true" />
        <span>{{ t('onboarding.quick_explore') }}</span>
      </RouterLink>
      <button type="button" class="command-button command-button--quiet" @click="execute('resume.import-file')">
        <span i-ri-file-upload-line aria-hidden="true" />
        <span>{{ t('onboarding.quick_import') }}</span>
      </button>
      <button type="button" class="command-button command-button--quiet" @click="app.openAiAssistant({ tab: 'prompt', preset: 'from-text' })">
        <span i-ri-sparkling-2-line aria-hidden="true" />
        <span>{{ t('onboarding.quick_ai') }}</span>
      </button>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.resume-empty-state {
  width: min(620px, calc(100% - 28px));
  margin: 0 auto;
  padding: clamp(28px, 6vw, 58px) 0;

  h1 {
    margin: 16px 0 8px;
    font-size: clamp(25px, 5vw, 38px);
    line-height: 1.15;
  }

  > p {
    margin: 0;
    color: var(--wr-c-text-muted);
    line-height: 1.55;
  }
}

.resume-empty-state__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border: 1px solid color-mix(in srgb, var(--wr-c-link), transparent 78%);
  border-radius: 17px;
  color: var(--wr-c-link);
  font-size: 26px;
  background: var(--wr-c-brand-surface);
  box-shadow: 0 12px 30px rgb(0 0 0 / 9%);
}

.resume-empty-state__links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
</style>
