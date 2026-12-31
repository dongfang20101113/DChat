# DChat 网页网关部署与回滚

`dchat_webd` 在一个二进制中提供聊天、设置、管理、下载、错误页和 `/assets/*`。Bot 管理页由网关转发到本机 `127.0.0.1:8731`；Bot 二进制也内嵌同一份共享资源。运行时不需要 Node.js、CDN 或单独的网页目录。

## 构建与验证

```bash
cmake -S . -B build-linux -DDCHAT_DSH_BOT=ON
cmake --build build-linux -j2
ctest --test-dir build-linux --output-on-failure
```

共享资源由 `cmake/EmbedWebAssets.cmake` 在配置阶段读入并生成 `web_assets.h`。改动 `web/` 下的资源后重新运行构建；CMake 会检测文件变化并重新配置。`tests/web/check-ui.js` 只在构建机找到 Node.js 时注册为 CTest 测试；Python 3 可运行独立路由冒烟测试。生产机不需要 Node.js 或 Python 3。

## 独立应用

`tools/nginx-dchat-ip.conf` 在域名和 IP 的两个 HTTPS 站点中加载 `/etc/nginx/dchat-apps-enabled/*.conf`。每个文件由管理员安装，只为审核过的静态应用注册固定地址。禁止将用户上传目录挂到这里。聊天上传的 HTML 仍然由原有的沙箱加载。

[微光岛发布说明](https://github.com/dongfang20101113/Glimmer-Isle#托管与存档) 说明如何构建和安装独立的 `/apps/glimmer`，部署后仅需检查并重载 Nginx。游戏入口、三个下载和存档功能应在同一 HTTPS 来源上验证。单独运行 webd 只提供广场和旧路径的相对跳转。没有安装游戏时，聊天和用户上传的小程序仍可使用。

## 生产拓扑

公网应使用有效 HTTPS/WSS 反向代理，再转发到仅监听回环地址的网关。浏览器到网关之间会传输登录密码和聊天内容；直接开放 HTTP 不适合作为生产登录入口。代理须保留原始 `Host`，并正确代理 `/ws` 的 Upgrade 请求。不要根据未经配置为可信的 `X-Forwarded-*` 头推断安全连接。

网关示例：

```text
/opt/dchat/dchat_webd --bind 127.0.0.1 --port 8080 \
  --server 127.0.0.1:5555 --dl /srv/dchat-downloads \
  --admin 127.0.0.1:5556 \
  --admin-token /var/lib/dchat/dchat-admin-token.txt \
  --admins /var/lib/dchat/dchat-admins.txt
```

`--admin` 是可选的；省略后 `/admin` 返回 404。路径应改成实际部署中的服务端管理监听地址、令牌文件和 op 名单。Bot 服务应单独以回环地址提供 `8731`，网关会代理 `/bot/*` 与房间 Bot 页面。

systemd 基础示例在 `tools/dchat-webd.service`。需要管理员功能时用 drop-in 覆盖 `ExecStart`，填入上方环境特定参数。部署前确认 `dchat` 用户能读取下载目录、管理员名单和令牌文件。

反向代理至少应转发：

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_http_version 1.1;
    proxy_read_timeout 3600s;
}
```

此片段须放在已配置 TLS 证书的服务器块里，并定义 `$connection_upgrade`。网关和 Bot 会检查 POST/WS 的 `Origin` 与 `Host`；代理不保留 `Host` 会导致请求被拒。页面响应使用 CSP、`nosniff`、`Referrer-Policy`、`Permissions-Policy` 和防嵌套头。管理员与 Bot 会话 Cookie 由服务端设置为 `HttpOnly; SameSite=Strict`，HTTPS 请求还会带 `Secure`。

## 发布下载文件

把发布包放入 `--dl` 目录，在同一目录放 `SHA256SUMS`、`VERSION`、`REVISION`。每个下载包必须有校验和记录才会出现在 `/download/manifest.json` 与下载页；页面从实际文件大小和修改时间生成元数据。源码包若要展示，必须发布对应版本的源码归档并加入 `SHA256SUMS`，页面不会跳转到可能已经变化的主分支。

```bash
cd /srv/dchat-downloads
printf '%s\n' 'vX.Y.Z' > VERSION
printf '%s\n' '<该批发布对应的提交号>' > REVISION
sha256sum dchat-*.zip dchat-*.apk dchat-*.tar.gz > SHA256SUMS
```

只把真实存在的文件名传给 `sha256sum`。`/dl/<文件名>` 仅接受安全的 ASCII 文件名。替换发布包、校验值和版本元数据时，先准备临时目录，校验后再整体切换目录，避免清单与文件短暂不一致。

## 上线、验证、回滚

先在隔离端口运行新二进制，检查 `/`、`/room/<id>/settings`、`/admin`、`/download`、`/download/manifest.json`、`/assets/tokens.css`、`/bot/` 和 WebSocket。管理员启用与否会改变 `/admin` 的预期状态。

正式替换时保留旧版本，例如：

```bash
sudo install -m 0755 build-linux/dchat_webd /opt/dchat/dchat_webd.new
sudo cp -a /opt/dchat/dchat_webd /opt/dchat/dchat_webd.previous
sudo mv -T /opt/dchat/dchat_webd.new /opt/dchat/dchat_webd
sudo systemctl restart dchat-webd
sudo systemctl is-active dchat-webd
```

Bot 使用相同的 `.new` → `.previous` → 原子改名流程，并在验证 `/bot/` 后重启。若验证失败，`mv -T` 将 `.previous` 恢复到正式路径，再重启对应服务。替换可执行文件会使现有 WebSocket 会话断开，浏览器会重连；选择维护窗口操作。

本文件描述部署方法，修改仓库不会自动部署到生产环境。
