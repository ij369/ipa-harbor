import fs from 'node:fs'
import path from 'node:path'
import type { HeadConfig, PageData } from 'vitepress'

const srcRoot = path.join(process.cwd(), 'src')

type ContentLocale = 'en' | 'zh-cn'

function walkMdFiles(dir: string, prefix: string, out: Set<string>) {
  if (!fs.existsSync(dir)) return
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    if (fs.statSync(full).isDirectory()) {
      walkMdFiles(full, prefix ? `${prefix}/${name}` : name, out)
    } else if (name.endsWith('.md')) {
      const stem = name === 'index.md' ? 'index' : name.slice(0, -3)
      const slug = prefix ? `${prefix}/${stem}` : stem
      out.add(slug === 'index' ? '' : slug.replace(/\/index$/, '') || '')
    }
  }
}

function loadSlugSet(locale: ContentLocale): Set<string> {
  const set = new Set<string>()
  walkMdFiles(path.join(srcRoot, locale), '', set)
  return set
}

const enSlugs = loadSlugSet('en')
const zhSlugs = loadSlugSet('zh-cn')

function joinUrl(origin: string, base: string, pathname: string): string {
  const baseNorm = base.endsWith('/') ? base.slice(0, -1) : base
  const pathNorm = pathname.startsWith('/') ? pathname : `/${pathname}`
  if (!baseNorm) return `${origin}${pathNorm}`
  return `${origin}${baseNorm}${pathNorm}`
}

function contentUrl(origin: string, base: string, locale: ContentLocale, slug: string): string {
  if (!slug) return joinUrl(origin, base, `/${locale}/`)
  return joinUrl(origin, base, `/${locale}/${slug}`)
}

function parsePage(relativePath: string): { kind: 'root' } | { kind: 'content'; locale: ContentLocale; slug: string } | null {
  if (relativePath === 'index.md') return { kind: 'root' }
  const m = relativePath.match(/^(en|zh-cn)\/(.+)\.md$/)
  if (!m) return null
  const locale = m[1] as ContentLocale
  let slug = m[2]
  if (slug === 'index') slug = ''
  else if (slug.endsWith('/index')) slug = slug.slice(0, -'/index'.length)
  return { kind: 'content', locale, slug }
}

function hasPair(slug: string): boolean {
  return enSlugs.has(slug) && zhSlugs.has(slug)
}

/** 为 /en、/zh-cn 正文页注入 hreflang；/ 为 noindex 入口 */
export function appendHreflangHead(
  pageData: PageData,
  head: HeadConfig[],
  options: { origin: string; base: string },
): HeadConfig[] {
  const parsed = parsePage(pageData.relativePath)
  if (!parsed) return head

  const { origin, base } = options
  const extra: HeadConfig[] = []

  if (parsed.kind === 'root') {
    extra.push(['meta', { name: 'robots', content: 'noindex, follow' }])
    extra.push(['link', { rel: 'alternate', hreflang: 'en', href: contentUrl(origin, base, 'en', '') }])
    extra.push(['link', { rel: 'alternate', hreflang: 'zh-CN', href: contentUrl(origin, base, 'zh-cn', '') }])
    extra.push(['link', { rel: 'alternate', hreflang: 'x-default', href: contentUrl(origin, base, 'en', '') }])
    return [...head, ...extra]
  }

  const { locale, slug } = parsed
  if (!hasPair(slug)) return head

  const self = contentUrl(origin, base, locale, slug)
  const enHref = contentUrl(origin, base, 'en', slug)
  const zhHref = contentUrl(origin, base, 'zh-cn', slug)

  extra.push(['link', { rel: 'canonical', href: self }])
  extra.push(['link', { rel: 'alternate', hreflang: 'en', href: enHref }])
  extra.push(['link', { rel: 'alternate', hreflang: 'zh-CN', href: zhHref }])
  extra.push(['link', { rel: 'alternate', hreflang: 'x-default', href: enHref }])

  return [...head, ...extra]
}

const OG_IMAGE_WIDTH = 1200
const OG_IMAGE_HEIGHT = 630

/** 注入英文 OG 图（1200×630） */
export function appendOgImageHead(
  pageData: PageData,
  head: HeadConfig[],
  options: { origin: string; base: string },
): HeadConfig[] {
  const parsed = parsePage(pageData.relativePath)
  if (!parsed) return head

  const imageUrl = joinUrl(options.origin, options.base, '/og-en.png')
  const alt =
    'IPA Harbor — open-source web UI for searching, downloading and installing iOS apps'

  const extra: HeadConfig[] = [
    ['meta', { property: 'og:image', content: imageUrl }],
    ['meta', { property: 'og:image:width', content: String(OG_IMAGE_WIDTH) }],
    ['meta', { property: 'og:image:height', content: String(OG_IMAGE_HEIGHT) }],
    ['meta', { property: 'og:image:alt', content: alt }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: imageUrl }],
  ]
  return [...head, ...extra]
}
