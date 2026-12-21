<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import { inBrowser, useRoute } from 'vitepress'
import { onMounted, watch } from 'vue'
import { localeFromAcceptLanguage, localeHomePath } from './localePreference'

const route = useRoute()

/** 仅 `/` 入口：按 Accept-Language 跳转，不读写 localStorage */
function runLanguageEntryRedirect() {
  const path = route.path
  if (path !== '/' && path !== '/index.html') return
  const target = localeHomePath(localeFromAcceptLanguage())
  if (path !== target) window.location.replace(target)
}

onMounted(() => {
  if (!inBrowser) return
  runLanguageEntryRedirect()
})

watch(
  () => route.path,
  () => {
    if (!inBrowser) return
    runLanguageEntryRedirect()
  },
)
</script>

<template>
  <DefaultTheme.Layout />
</template>
