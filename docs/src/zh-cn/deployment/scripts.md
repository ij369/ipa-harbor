# 部署脚本

一条命令即可完成安装、升级与卸载，无需手动拼接一长串 `docker run` 命令。

## 本机

```bash
curl -fsSL https://raw.githubusercontent.com/ij369/ipa-harbor/main/scripts/quick-deploy.zh.sh | bash
```

::: tip TIP
`quick-deploy` 面向本机 Docker（如 Docker Desktop、OrbStack）。目前在 **Mac** 与部分 **Linux** 终端上可用；**Windows** 未单独适配，可在 **WSL 2** 中运行。
:::

## Linux 服务器 + Cloudflare Tunnel

在自有机器上通过 Cloudflare 管理的域名公网自托管：

```bash
curl -fsSL https://raw.githubusercontent.com/ij369/ipa-harbor/main/scripts/public-deploy-cf.zh.sh | bash
```

低内存主机请在首次 Apple ID 登录前配置 [Swap](/zh-cn/requirements#linux-宿主机内存与-swap)。
