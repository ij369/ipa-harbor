# Nginx 反向代理

IPA Harbor 运行在 Docker 内部网络，由 nginx 反代 HTTP。示例：网络 `my_network`，容器 hostname `ipa_harbor`：

```bash
docker run -d \
  -e KEYCHAIN_PASSPHRASE=$(openssl rand -base64 15 | tr -dc 'A-Za-z0-9' | head -c10) \
  -e ADMIN_INIT_PIN=$(openssl rand -base64 24 | tr -dc '0-9' | head -c8) \
  -e PORT=3080 \
  -e ALLOW_LAN_ACCESS=false \
  -e ALLOWED_DOMAINS=example.com \
  -e TRUST_PROXY=1 \
  -v ipa_data:/app/data \
  --hostname ipa_harbor \
  --network my_network \
  --name ipa-harbor \
  --restart unless-stopped \
  uuphy/ipa-harbor:latest
```

Nginx 配置示例：

```nginx
server {
    listen 80;
    server_name example.com;

    location = /robots.txt {
        add_header Content-Type text/plain;
        return 200 "User-agent: *\nDisallow: /\n";
    }

    location / {
        proxy_pass http://ipa_harbor:3080;

        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

下载进度依赖 WebSocket，必须保留 `Upgrade` / `Connection` 头。在 nginx 上配置 `:443` 证书即可提供 HTTPS。
