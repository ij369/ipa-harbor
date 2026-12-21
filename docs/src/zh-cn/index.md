---
layout: home

hero:
  name: IPA Harbor
  tagline: '基于 <span class="tagline-keep">ipatool</span>，<br /><span class="tagline-keep">在浏览器中</span><span class="tagline-keep">搜索、下载与管理 ipa 文件</span>'
  image:
    src: /logo-app-icon.svg
    alt: IPA Harbor
  actions:
    - theme: brand
      text: 快速开始
      link: /zh-cn/quick-start
    - theme: alt
      text: English
      link: /en/

features:
  - title: 多版本下载
    details: 搜索 App、下载历史版本，按需管理不同版本的 ipa 文件。
  - title: 无线安装
    details: 通过 OTA 将下载好的安装包直接 OTA 安装到 iPhone 或 iPad。
  - title: 一键部署
    details: 提供快速安装脚本，一条命令即可：安装、升级与卸载。支持快速在 Mac 上部署 IPA Harbor。
  - title: 自托管
    details: 私有化部署，凭据与 ipa 文件留在你的环境内。
  - title: 容器化部署
    details: 提供 Docker 镜像，可部署在 VPS、云服务器、独立主机、NAS、树莓派等设备上。
  - title: 现代化体验
    details: 支持 Passkey 登录，添加到 iPhone 或 iPad 主屏幕，像 App 一样快速访问。
---

## 重要提示

- IPA Harbor 设计为**自托管**使用，请勿在不可信的第三方实例输入 Apple ID 凭据。
- 官方 Docker 镜像：[`uuphy/ipa-harbor`](https://hub.docker.com/r/uuphy/ipa-harbor/tags)
- 每个容器建议只登录**一个** Apple ID；多账号请使用多个容器。
