<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useData } from 'vitepress/dist/client/theme-default/composables/data.js'
import { useNavOverflow } from 'vitepress/dist/client/theme-default/composables/nav-overflow.js'
import VPFlyout from 'vitepress/dist/client/theme-default/components/VPFlyout.vue'
import VPLink from 'vitepress/dist/client/theme-default/components/VPLink.vue'
import VPMenuLink from 'vitepress/dist/client/theme-default/components/VPMenuLink.vue'
import { useDocsLangs } from '../composables/useDocsLangs.js'

const props = defineProps<{
  screen?: boolean
  menu?: boolean
}>()

const { theme } = useData()
const { localeLinks, currentLang } = useDocsLangs({ linkToCorrespondingPage: true })
const show = computed(() => !!(localeLinks.value.length && currentLang.value.label))

const overflow = props.screen || props.menu ? null : useNavOverflow()
const isCollapsed = computed(() => !!overflow && !overflow.state.translations)
const isOpen = ref(false)
const listId = useId()

function toggle() {
  isOpen.value = !isOpen.value
}

const localeProps = (locale: { lang?: string; dir?: string }) => ({
  lang: locale.lang,
  hreflang: locale.lang,
  rel: 'alternate',
  dir: locale.dir,
  'data-allow-mismatch': 'attribute',
})
</script>

<template>
  <div
    v-if="screen && show"
    class="VPNavTranslations VPNavScreenTranslations"
    :class="{ open: isOpen }"
  >
    <button
      type="button"
      class="title"
      :aria-expanded="isOpen"
      :aria-controls="listId"
      @click="toggle"
    >
      <span class="vpi-languages icon lang" aria-hidden="true" />
      {{ currentLang.label }}
      <span class="vpi-chevron-down icon chevron" aria-hidden="true" />
    </button>

    <ul v-show="isOpen" :id="listId" class="list">
      <li v-for="locale in localeLinks" :key="locale.link" class="item">
        <VPLink
          class="link"
          :href="locale.link"
          :external="false"
          v-bind="localeProps(locale)"
        >
          {{ locale.text }}
        </VPLink>
      </li>
    </ul>
  </div>

  <div v-else-if="menu && show" class="VPNavTranslations group translations">
    <p class="title">{{ currentLang.label }}</p>

    <ul>
      <template v-for="locale in localeLinks" :key="locale.link">
        <VPMenuLink :item="locale" :external="false" v-bind="localeProps(locale)" />
      </template>
    </ul>
  </div>

  <VPFlyout
    v-else-if="!menu && show"
    class="VPNavTranslations VPNavBarTranslations"
    :class="{ collapsed: isCollapsed }"
    icon="vpi-languages"
    :button="currentLang.label"
    :label="theme.langMenuLabel || 'Change language'"
    :ref="(inst: { $el?: HTMLElement } | null) => overflow?.setClusterEl('translations', inst?.$el ?? null)"
  >
    <p class="title">{{ currentLang.label }}</p>

    <ul class="items">
      <template v-for="locale in localeLinks" :key="locale.link">
        <VPMenuLink :item="locale" :external="false" v-bind="localeProps(locale)" />
      </template>
    </ul>
  </VPFlyout>
</template>

<style scoped>
.VPNavBarTranslations {
  display: none;
}

@media (min-width: 48rem) {
  .VPNavBarTranslations {
    display: flex;
    align-items: center;
  }
}

/* 与移动端折叠标题一致：图标 + 当前语言名 + 下拉箭头 */
.VPNavBarTranslations :deep(.option-icon) {
  margin-right: 0.5rem;
}

.VPNavBarTranslations .title {
  padding: 0 1.5rem 0 0.75rem;
  line-height: 2.2857143;
  font-size: 0.875rem;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.group > .title {
  padding: 0 0.75rem;
  line-height: 2.2857143;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.VPNavScreenTranslations .title {
  display: flex;
  align-items: center;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--vp-c-text-1);
}

.VPNavScreenTranslations .icon {
  font-size: 1rem;
}

.VPNavScreenTranslations .icon.lang {
  margin-right: 0.5rem;
}

.VPNavScreenTranslations .icon.chevron {
  margin-left: 0.25rem;
  transition: transform 0.25s;
}

.VPNavScreenTranslations.open .icon.chevron {
  transform: rotate(180deg);
}

.VPNavScreenTranslations .list {
  padding: 0.25rem 0 0 1.5rem;
}

.VPNavScreenTranslations .link {
  line-height: 2.4615385;
  font-size: 0.8125rem;
  color: var(--vp-c-text-1);
}
</style>
