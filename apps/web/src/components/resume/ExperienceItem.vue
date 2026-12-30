<script lang="ts" setup>
import type { ProjectSet } from '~/types/base'
import { sanitizeResumeHref, sanitizeResumeHtml, sanitizeResumeImageSource } from '~/utils'
import { isImageLogo } from '~/utils/resume'

const props = defineProps<{
  set: ProjectSet
}>()

async function getRepoStars(repo: string) {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}`)
    if (!res.ok)
      return 0
    const data = await res.json()
    return typeof data?.stargazers_count === 'number' ? data.stargazers_count : 0
  }
  catch {
    return 0
  }
}

const stars = ref(0)

const dateRange = computed(() => [props.set.start, props.set.end].filter(Boolean).join(props.set.start && props.set.end ? ' ~ ' : ''))
const safeLogo = computed(() => isImageLogo(props.set.logo) ? sanitizeResumeImageSource(props.set.logo) : undefined)
const safeUrl = computed(() => sanitizeResumeHref(props.set.url))

onMounted(async () => {
  if (props.set.repo)
    stars.value = await getRepoStars(props.set.repo)
})
</script>

<template>
  <details
    :key="set.name"
    class="resume-experience"
    :open="set.open ?? true"
  >
    <summary class="resume-experience__summary">
      <img v-if="safeLogo" :src="safeLogo" :alt="`${set.name} logo`" class="brand-favicon">
      <iconify-icon v-else :icon="set.logo" />
      <span class="project-name font-bold">
        {{ set.name }}
      </span>
      <span v-if="set.type">
        {{ `，${set.type}` }}
      </span>
      <a v-if="set.repo" :href="`https://github.com/${set.repo}`" target="_blank" rel="noopener noreferrer" class="repo-star">
        <span class="inline-block align-sub" i-ri-github-line />
        <span v-if="stars" class="count">{{ stars }}</span>
      </a>
      <span v-if="dateRange" class="resume-experience__date">
        {{ dateRange }}
      </span>
    </summary>
    <div class="project-content">
      <div v-if="set.keywords?.length || safeUrl" class="resume-project-keywords resume-experience__meta">
        <span
          v-for="(keyword, index) in set.keywords"
          :key="index"
          class="resume-chip"
        >
          <span v-if="typeof keyword === 'string'">
            {{ keyword }}
          </span>
          <template v-else>
            <span v-if="keyword.icon" class="resume-chip__icon">
              <iconify-icon :icon="keyword.icon" />
            </span>
            <span v-else-if="sanitizeResumeImageSource(keyword.logo)" class="resume-chip__icon">
              <img :src="sanitizeResumeImageSource(keyword.logo)" class="brand-favicon" alt="">
            </span>
            <span>{{ keyword.name }}</span>
          </template>
        </span>
        <a
          v-if="safeUrl"
          class="resume-experience__url"
          :href="safeUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ set.url }}
        </a>
      </div>

      <div v-if="set.badges || set.summary" class="ml-3 my-1">
        <template v-if="set.badges">
          <span v-for="(badge, name) in set.badges" :key="name" class="mr-1">
            <img :src="sanitizeResumeImageSource(badge)" :alt="name.toString()">
          </span>
        </template>
        <span v-if="set.summary" v-html="sanitizeResumeHtml(set.summary)" />
      </div>
      <ul v-if="set.highlights" class="list-disc mb-2">
        <li
          v-for="highlight in set.highlights"
          :key="highlight"
          mb-1
        >
          <span v-html="sanitizeResumeHtml(highlight)" />
        </li>
      </ul>
    </div>
  </details>
  <hr last:hidden>
</template>
