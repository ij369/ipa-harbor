export type DocsLocale = 'en' | 'zh-cn'

/** Accept-Language：中文 → zh-cn，其余 → en */
export function localeFromAcceptLanguage(): DocsLocale {
  const langs =
    typeof navigator !== 'undefined'
      ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
      : []
  for (const raw of langs) {
    const tag = String(raw).toLowerCase()
    if (tag.startsWith('zh')) return 'zh-cn'
  }
  return 'en'
}

export function localeHomePath(locale: DocsLocale): string {
  return locale === 'en' ? '/en/' : '/zh-cn/'
}
