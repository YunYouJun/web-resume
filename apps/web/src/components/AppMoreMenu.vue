<script lang="ts" setup>
import type { ResumeCommand } from '~/commands'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ToolbarButton,
} from 'reka-ui'
import { useResumeCommands } from '~/commands'
import { formatShortcut, isApplePlatform } from '~/utils/shortcuts'

const props = withDefaults(defineProps<{
  compact?: boolean
  includePreview?: boolean
}>(), {
  compact: false,
  includePreview: false,
})

const { commands: allCommands, execute, find } = useResumeCommands()
const { t } = useI18n()
const isApple = ref(false)

onMounted(() => {
  isApple.value = isApplePlatform()
})

const commands = computed(() => [
  ...(props.includePreview ? ['resume.preview'] : []),
  'app.commands',
  'ai.assistant',
  'resume.import-file',
  'resume.share',
  'resume.share-content',
  'resume.export-yaml',
  'resume.export-markdown',
  'resume.export-html',
  'resume.export-portable',
  'resume.restore-example',
  'view.toggle-dark',
  'navigate.settings',
  'help.onboarding',
  'help.docs',
  'help.support',
  'help.privacy',
  'help.language',
].map(find).filter(Boolean) as ResumeCommand[])
const helpStartIndex = computed(() => commands.value.findIndex(command => command.id === 'help.onboarding'))
const overrideCommand = computed(() => find('view.override-info'))
const templateCommands = computed(() => allCommands.value.filter(command => command.id.startsWith('resume.template:')))

function select(command: ResumeCommand) {
  void execute(command.id)
}
</script>

<template>
  <DropdownMenuRoot>
    <ToolbarButton as-child>
      <DropdownMenuTrigger class="command-button command-button--quiet">
        <div i-ri-more-2-fill aria-hidden="true" />
        <span :class="{ 'sr-only': props.compact }">{{ t('toolbar.more') }}</span>
      </DropdownMenuTrigger>
    </ToolbarButton>
    <DropdownMenuPortal>
      <DropdownMenuContent class="app-menu-content" :side-offset="8" align="end">
        <DropdownMenuLabel class="app-menu-label">
          {{ t('command.templates') }}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup :model-value="templateCommands.find(command => command.checked)?.id">
          <DropdownMenuRadioItem
            v-for="command in templateCommands"
            :key="command.id"
            class="app-menu-item"
            :value="command.id"
            @select="select(command)"
          >
            <div :class="command.icon" aria-hidden="true" />
            <span>{{ command.label }}</span>
            <DropdownMenuItemIndicator class="app-menu-indicator">
              <div i-ri-check-line aria-hidden="true" />
            </DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator class="app-menu-separator" />
        <template v-for="(command, index) in commands" :key="command.id">
          <DropdownMenuSeparator v-if="index === helpStartIndex" class="app-menu-separator" />
          <DropdownMenuItem
            class="app-menu-item"
            :disabled="!command.enabled"
            @select="select(command)"
          >
            <div :class="command.icon" aria-hidden="true" />
            <span>{{ command.label }}</span>
            <kbd v-if="command.shortcut" class="app-menu-shortcut">{{ formatShortcut(command.shortcut, isApple) }}</kbd>
          </DropdownMenuItem>
        </template>
        <DropdownMenuCheckboxItem
          v-if="overrideCommand"
          class="app-menu-item"
          :model-value="overrideCommand.checked"
          @select.prevent="select(overrideCommand)"
        >
          <div :class="overrideCommand.icon" aria-hidden="true" />
          <span>{{ overrideCommand.label }}</span>
          <DropdownMenuItemIndicator class="app-menu-indicator">
            <div i-ri-check-line aria-hidden="true" />
          </DropdownMenuItemIndicator>
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
