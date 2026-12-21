import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const customTranslations = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'components/VPNavTranslations.vue',
)

/** 替换默认主题的语言下拉，过滤 root locale */
export function overrideNavTranslationsPlugin(): Plugin {
  return {
    name: 'ipa-harbor-override-vp-nav-translations',
    enforce: 'pre',
    resolveId(source, importer) {
      if (
        source === './VPNavTranslations.vue' &&
        importer?.includes('vitepress/dist/client/theme-default/components/')
      ) {
        return customTranslations
      }
    },
  }
}
