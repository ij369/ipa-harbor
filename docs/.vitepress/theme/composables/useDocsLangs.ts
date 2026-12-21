import { useRoute } from 'vitepress/dist/client/app/router.js'
import { useData } from 'vitepress/dist/client/theme-default/composables/data.js'
import { computed } from 'vue'
import { resolveLocaleLink } from 'vitepress/dist/client/theme-default/composables/langs.js'

/** 语言菜单只展示正文 locale（/en、/zh-cn），不含 root（/ 入口） */
export function useDocsLangs({ linkToCorrespondingPage = false } = {}) {
  const data = useData()
  const route = useRoute()
  const { site, localeIndex } = data

  const currentLang = computed(() => ({
    label: site.value.locales[localeIndex.value]?.label,
    link:
      site.value.locales[localeIndex.value]?.link ||
      (localeIndex.value === 'root' ? '/' : `/${localeIndex.value}/`),
  }))

  return {
    currentLang,
    localeLinks: computed(() =>
      Object.entries(site.value.locales).flatMap(([key, value]) => {
        if (key === 'root') return []
        if (currentLang.value.label === value.label) return []
        return [
          {
            text: value.label,
            link: resolveLocaleLink(data, route, {
              targetLocale: key,
              targetLocaleLink: value.link || (key === 'root' ? '/' : `/${key}/`),
              currentLocaleLink: currentLang.value.link,
              linkToCorrespondingPage,
            }),
            lang: value.lang,
            dir: value.dir,
          },
        ]
      }),
    ),
  }
}
