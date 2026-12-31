<script lang="ts" setup>
import { useCloudStore } from '~/stores/cloud'

const cloud = useCloudStore()
const router = useRouter()
const { t } = useI18n()

const failed = ref(false)

useHead({
  meta: [
    { name: 'robots', content: 'noindex, nofollow' },
  ],
})

onMounted(async () => {
  if (!cloud.config.loginEnabled) {
    failed.value = true
    return
  }
  const result = await cloud.completeLoginCallback(window.location.search)
  if (result.ok || result.cancelled) {
    await router.replace(result.returnTo)
    return
  }
  failed.value = true
})
</script>

<template>
  <main class="auth-callback">
    <section class="auth-callback__card" role="status" aria-live="polite">
      <template v-if="!failed">
        <span class="auth-callback__spinner" i-ri-loader-4-line animate-spin aria-hidden="true" />
        <h1>{{ t('cloud.callback_title') }}</h1>
        <p>{{ t('cloud.callback_loading') }}</p>
      </template>
      <template v-else>
        <span class="auth-callback__icon" i-ri-error-warning-line aria-hidden="true" />
        <h1>{{ t('cloud.callback_title') }}</h1>
        <p class="auth-callback__error" role="alert">
          {{ cloud.errorMessage || t('cloud.callback_unavailable') }}
        </p>
        <div class="auth-callback__actions">
          <button
            v-if="cloud.config.loginEnabled"
            type="button"
            class="command-button command-button--primary"
            :disabled="cloud.status === 'loading'"
            @click="cloud.login('/user')"
          >
            {{ t('cloud.callback_retry') }}
          </button>
          <RouterLink class="command-button" to="/user">
            {{ t('cloud.callback_back') }}
          </RouterLink>
        </div>
      </template>
    </section>
  </main>
</template>

<style lang="scss" scoped>
.auth-callback {
  display: grid;
  min-height: 60svh;
  place-items: center;
  padding: 32px 24px;
}

.auth-callback__card {
  display: grid;
  width: min(100%, 420px);
  justify-items: center;
  gap: 12px;
  border: 1px solid rgb(127 127 127 / 20%);
  border-radius: var(--wr-radius-surface);
  padding: 28px 24px;
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-surface);
  text-align: center;

  h1 {
    margin: 0;
    font-size: 20px;
  }

  p {
    margin: 0;
    color: var(--wr-c-text-muted);
    font-size: 13px;
    line-height: 1.6;
  }
}

.auth-callback__spinner {
  color: var(--wr-c-link);
  font-size: 28px;
}

.auth-callback__icon {
  color: var(--wr-c-danger);
  font-size: 28px;
}

.auth-callback__error {
  color: var(--wr-c-danger) !important;
}

.auth-callback__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 6px;
}
</style>
