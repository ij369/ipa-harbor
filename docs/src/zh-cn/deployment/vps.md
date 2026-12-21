# VPS 部署

公网 VPS 上可先不把 HTTP 暴露到 `0.0.0.0`：容器绑定 `127.0.0.1`，在本机用 SSH 隧道打开 Web 完成 `/setup`，再改回常规端口映射。主机端口映射到容器内 `PORT`（默认 `3080`），见 [环境变量](/zh-cn/reference/env)。

## 安装 Docker

SSH 登录 VPS，打开终端：

```bash
apt install -y curl && curl -sSL https://get.docker.com | sudo sh
```

## 初始化

在 VPS 上生成 `KEYCHAIN_PASSPHRASE` 并写入当前 shell：

```bash
export KEYCHAIN_PASSPHRASE=$(openssl rand -base64 15 | tr -dc 'A-Za-z0-9' | head -c10)
```

启动容器（`-p` 左侧为 `127.0.0.1:3080`，公网扫不到该端口）：

```bash
docker run -d \
  -p 127.0.0.1:3080:3080 \
  -e KEYCHAIN_PASSPHRASE="$KEYCHAIN_PASSPHRASE" \
  -e ADMIN_INIT_PIN=20251024 \
  -e PORT=3080 \
  -v ipa_data:/app/data \
  --name ipa-harbor \
  --restart unless-stopped \
  uuphy/ipa-harbor:latest
```

`/setup` 初始化 PIN：**`20251024`**（与 [快速上手](/zh-cn/quick-start) 相同）。

在你电脑上另开终端，建立隧道（将 `VPS_IP`、`root` 换成实际 SSH 用户与地址）：

```bash
ssh -L 3000:127.0.0.1:3080 root@VPS_IP
```

浏览器打开 http://localhost:3000。首次访问进入 `/setup`，初始化 PIN 填写 **`20251024`**。本地 3000 已占用时可改为 `-L 3388:127.0.0.1:3080`，访问 http://localhost:3388。

::: warning 首次 Apple ID 登录
首次 Apple ID 认证会运行 Unicorn/SAP 模拟。建议宿主机 **>1 GB 可用内存**，或 [配置 ≥2 GB Swap](/zh-cn/requirements#linux-宿主机内存与-swap)。
:::

## 改回常规映射

`/setup` 完成后，在 VPS 上：

```bash
docker stop ipa-harbor
docker rm ipa-harbor
```

仍在同一 SSH 会话中，用常规 `-p` 启动，例如主机 **3388**（`ADMIN_INIT_PIN` 改为随机值，见 [Docker 部署](/zh-cn/deployment/docker)）：

```bash
docker run -d \
  -p 3388:3080 \
  -e KEYCHAIN_PASSPHRASE="$KEYCHAIN_PASSPHRASE" \
  -e ADMIN_INIT_PIN=$(openssl rand -base64 24 | tr -dc '0-9' | head -c8) \
  -e PORT=3080 \
  -v ipa_data:/app/data \
  --name ipa-harbor \
  --restart unless-stopped \
  uuphy/ipa-harbor:latest
```

请妥善保存命令中的 `ADMIN_INIT_PIN`。之后通过 http://VPS_IP:3388 访问即可；SSH 隧道可关闭。公网与 HTTPS 见 [Docker 部署](/zh-cn/deployment/docker)、[Nginx 反向代理](/zh-cn/deployment/nginx)。
