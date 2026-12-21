import { env } from 'node:process'
import { defineConfig } from 'vitepress'
import { appendHreflangHead, appendOgImageHead } from './hreflang.js'
import { overrideNavTranslationsPlugin } from './theme/overrideNavTranslationsPlugin.js'

const REPO = 'ij369/ipa-harbor'
const DOCKER_HUB = 'https://hub.docker.com/r/uuphy/ipa-harbor'
const EDIT_BASE = `https://github.com/${REPO}/edit/main/docs/src`
const DOCS_DEV_PORT = 5190

const DOCS_ORIGIN_DEFAULT = 'https://ipa-harbor.uuphy.com'
const siteOrigin = (env.DOCS_SITE_ORIGIN ?? DOCS_ORIGIN_DEFAULT).replace(/\/$/, '')

const CONTACT_URL = 'https://contact.uuphy.com/'

const FOOTER_START_YEAR = 2025

const footerCopyright = `Copyright © ${FOOTER_START_YEAR}-${new Date().getFullYear()} IPA-Harbor`

const navContactLink = {
  en: {
    text: 'Contact',
    link: CONTACT_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
  'zh-cn': {
    text: '联系我',
    link: CONTACT_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
} as const

const localSearch = {
  provider: 'local' as const,
  options: {
    locales: {
      en: {
        translations: {
          button: {
            buttonText: 'Search',
            buttonAriaLabel: 'Search documentation',
          },
          modal: {
            displayDetails: 'Display detailed list',
            resetButtonTitle: 'Reset search',
            backButtonTitle: 'Close search',
            noResultsText: 'No results found',
            footer: {
              selectText: 'to select',
              selectKeyAriaLabel: 'Enter',
              navigateText: 'to navigate',
              navigateUpKeyAriaLabel: 'Up arrow',
              navigateDownKeyAriaLabel: 'Down arrow',
              closeText: 'to close',
              closeKeyAriaLabel: 'Escape',
            },
          },
        },
      },
      'zh-cn': {
        translations: {
          button: {
            buttonText: '搜索',
            buttonAriaLabel: '搜索文档',
          },
          modal: {
            displayDetails: '显示详细列表',
            resetButtonTitle: '重置搜索',
            backButtonTitle: '关闭搜索',
            noResultsText: '未找到结果',
            footer: {
              selectText: '选择',
              selectKeyAriaLabel: 'Enter',
              navigateText: '导航',
              navigateUpKeyAriaLabel: '上箭头',
              navigateDownKeyAriaLabel: '下箭头',
              closeText: '关闭',
              closeKeyAriaLabel: 'Esc',
            },
          },
        },
      },
    },
    async _render(src: string, env: { relativePath?: string; frontmatter?: { search?: boolean } }, md: {
      renderAsync: (src: string, env: unknown) => Promise<string>
    }) {
      const html = await md.renderAsync(src, env)
      // `/` 语言入口不进入索引
      if (env.relativePath === 'index.md') return ''
      if (env.frontmatter?.search === false) return ''
      return html
    },
  },
}

const sharedTheme = {
  logo: {
    light: '/logo-light.svg',
    dark: '/logo-dark.svg',
  },
  socialLinks: [
    { icon: 'github', link: `https://github.com/${REPO}` },
    { icon: 'docker', link: DOCKER_HUB },
  ],
  editLink: {
    pattern: `${EDIT_BASE}/:path`,
  },
  search: localSearch,
}

/** /en 与 /zh-cn 为稳定内容前缀；/ 仅为语言入口 */
type LocalePrefix = '/en' | '/zh-cn'

function link(prefix: LocalePrefix, path: string) {
  return `${prefix}/${path}`
}

function sidebarItems(prefix: LocalePrefix) {
  const en = prefix === '/en'
  return [
    {
      text: en ? 'Getting Started' : '快速开始',
      collapsed: false,
      items: [
        { text: en ? 'Quick Start' : '快速开始', link: link(prefix, 'quick-start') },
        { text: en ? 'Requirements' : '系统要求', link: link(prefix, 'requirements') },
      ],
    },
    {
      text: en ? 'Deployment' : '部署',
      collapsed: false,
      items: [
        { text: en ? 'Docker deployment' : 'Docker 部署', link: link(prefix, 'deployment/docker') },
        { text: en ? 'VPS deployment' : 'VPS 部署', link: link(prefix, 'deployment/vps') },
        { text: en ? 'Nginx reverse proxy' : 'Nginx 反向代理', link: link(prefix, 'deployment/nginx') },
        { text: en ? 'Deploy scripts' : '部署脚本', link: link(prefix, 'deployment/scripts') },
      ],
    },
    {
      text: en ? 'Security' : '安全',
      collapsed: false,
      items: [
        { text: en ? 'Overview' : '安全概览', link: link(prefix, 'security/overview') },
        { text: en ? 'Cloudflare Access' : 'Cloudflare Access 配置', link: link(prefix, 'security/cloudflare-access') },
      ],
    },
    {
      text: en ? 'Usage' : '使用指南',
      collapsed: false,
      items: [
        { text: en ? 'Feature guide' : '功能介绍', link: link(prefix, 'usage/web-interface') },
        { text: en ? 'Admin' : '管理后台', link: link(prefix, 'usage/admin') },
        {
          text: en ? 'Forgot admin password' : '忘记管理员密码',
          link: link(prefix, 'usage/admin-recovery'),
        },
        {
          text: en ? 'Apple ID login troubleshooting' : 'Apple ID 登录故障排查',
          link: link(prefix, 'usage/apple-id-troubleshooting'),
        },
        { text: en ? 'OTA install' : 'OTA 安装', link: link(prefix, 'usage/ota-install') },
      ],
    },
    {
      text: en ? 'Reference' : '参考',
      collapsed: false,
      items: [
        { text: en ? 'Environment variables' : '环境变量', link: link(prefix, 'reference/env') },
      ],
    },
  ]
}

export default defineConfig({
  // public 目录在 srcDir 下：本仓库为 docs/src/public/（见 VitePress Asset Handling）
  srcDir: 'src',

  // 构建 local search 插件读取此处（不能只写在 locales.*.themeConfig）
  themeConfig: {
    search: localSearch,
  },

  // GitHub Pages 项目站：取消下一行注释
  // base: '/ipa-harbor/',
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: [/^http:\/\/localhost(:\d+)?(\/|$)/],

  head: [
    ['link', { rel: 'icon', href: '/favicon.ico', sizes: 'any' }],
    ['link', { rel: 'icon', href: '/logo-light.svg', type: 'image/svg+xml' }],
  ],

  transformHead(ctx) {
    const base = ctx.siteData.base || '/'
    const opts = { origin: siteOrigin, base }
    let head = appendHreflangHead(ctx.pageData, ctx.head, opts)
    head = appendOgImageHead(ctx.pageData, head, opts)
    return head
  },

  vite: {
    plugins: [overrideNavTranslationsPlugin()],
    server: { port: DOCS_DEV_PORT, strictPort: true },
    preview: { port: DOCS_DEV_PORT, strictPort: true },
  },

  locales: {
    root: {
      label: 'Choose language',
      lang: 'en',
      title: 'IPA Harbor',
      description:
        'IPA Harbor is an open-source, self-hosted web UI for searching, downloading, and installing iOS app versions.',
      themeConfig: {
        ...sharedTheme,
        search: undefined,
        nav: [
          { text: 'English', link: '/en/' },
          { text: '简体中文', link: '/zh-cn/' },
          navContactLink.en,
        ],
        sidebar: [],
        footer: {
          copyright: footerCopyright,
        },
      },
    },
    en: {
      label: 'English',
      lang: 'en',
      link: '/en/',
      title: 'IPA Harbor',
      description:
        'IPA Harbor is an open-source, self-hosted web UI for searching, downloading, and installing iOS app versions.',
      themeConfig: {
        ...sharedTheme,
        nav: [
          { text: 'Docs', link: '/en/', activeMatch: '^/en/' },
          navContactLink.en,
        ],
        sidebar: sidebarItems('/en'),
        outline: { label: 'On this page' },
        docFooter: { prev: 'Previous', next: 'Next' },
        lastUpdated: {
          text: 'Last updated',
          formatOptions: { dateStyle: 'short', timeStyle: 'medium' },
        },
        editLink: { ...sharedTheme.editLink, text: 'Edit this page on GitHub' },
        footer: {
          copyright: footerCopyright,
        },
      },
    },
    'zh-cn': {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/zh-cn/',
      title: 'IPA Harbor',
      description: '自托管 ipa 版本管理、归档与 OTA 安装，适用于 iPhone 与 iPad。',
      themeConfig: {
        ...sharedTheme,
        nav: [
          { text: '文档', link: '/zh-cn/', activeMatch: '^/zh-cn/' },
          navContactLink['zh-cn'],
        ],
        sidebar: sidebarItems('/zh-cn'),
        outline: { label: '本页目录' },
        docFooter: { prev: '上一页', next: '下一页' },
        lastUpdated: {
          text: '最后更新于',
          formatOptions: { dateStyle: 'short', timeStyle: 'medium' },
        },
        langMenuLabel: '选择语言',
        darkModeSwitchLabel: '主题',
        sidebarMenuLabel: '菜单',
        returnToTopLabel: '回到顶部',
        editLink: { ...sharedTheme.editLink, text: '在 GitHub 上编辑此页' },
        footer: {
          copyright: footerCopyright,
        },
      },
      markdown: {
        container: {
          tipLabel: '提示',
          warningLabel: '警告',
          dangerLabel: '危险',
          infoLabel: '信息',
          detailsLabel: '详细信息',
        },
        codeCopyButton: {
          tooltipText: '复制代码',
          copiedText: '已复制',
        },
      },
    },
  },
})
