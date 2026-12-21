---
layout: home

hero:
  name: IPA Harbor
  tagline: 'Search, download, and manage <span class="tagline-keep">ipa files</span><br /><span class="tagline-keep">in the browser via ipatool</span>'
  image:
    src: /logo-app-icon.svg
    alt: IPA Harbor
  actions:
    - theme: brand
      text: Quick Start
      link: /en/quick-start
    - theme: alt
      text: 简体中文
      link: /zh-cn/

features:
  - title: Multi-version downloads
    details: Search apps, download historical builds, and manage ipa files by version.
  - title: Wireless install
    details: OTA install downloaded packages directly to iPhone or iPad.
  - title: One-click deploy
    details: Quick install scripts for install, upgrade, and uninstall in one command. Deploy IPA Harbor fast on Mac.
  - title: Self-hosted
    details: Private deployment—credentials and ipa files stay on your environment.
  - title: Container deployment
    details: Official Docker images for VPS, cloud servers, bare-metal hosts, NAS, Raspberry Pi, and more.
  - title: Modern experience
    details: Passkey login; add to the Home Screen on iPhone or iPad for quick, app-like access.
---

## Important

- IPA Harbor is designed for **self-hosted** use—do not enter Apple ID credentials on untrusted third-party instances.
- Official Docker image: [`uuphy/ipa-harbor`](https://hub.docker.com/r/uuphy/ipa-harbor/tags)
- One Apple ID per container; use multiple containers for multiple accounts.
