# GitHub Star 入口

Web 网关可选接入 GitHub App，仅允许用户主动为 `dongfang20101113/DChat` 点星。网页聊天账号和 GitHub 身份互相独立。用户授权窗口返回后，服务端只调用一次星标 PUT。GitHub 返回 204 后才显示成功。刷新主页不会重新执行，页面也不保存长期的星标状态。

## 配置

1. Linux 安装 libcurl 和开发头文件，使用 `cmake -S . -B out -DDCHAT_GITHUB_STAR=ON` 构建。默认关闭，不影响其他客户端。
2. [注册 GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)，关闭 Webhook。设置公开可用，回调地址为 `https://<host>/github/star/callback`。仅授权账户权限 Starring 读写和仓库 Metadata 只读。无需 App 私钥或访问个人仓库的额外权限。
3. 在服务器创建仅 root 可读的 `/etc/dchat/github-star`。依次写入主机名、Client ID 和 Client secret，每行一项。不要写入 Git、日志、启动参数或前端脚本。通过 systemd 的 `[Service]` 配置 `LoadCredential=github-star:/etc/dchat/github-star`，然后重载 systemd 和重启 webd。
4. 限制网关仅监听回环地址。在可信反向代理上覆盖 Host 和 X-Forwarded-Proto，禁止缓存和记录授权回调的查询参数。下面展示 HTTPS server 中的 Nginx 配置。

```nginx
location = /github/star/callback {
    access_log off;
    error_log /dev/null crit;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_pass http://127.0.0.1:8080;
}
```

缺少构建选项、凭据、匹配的 HTTPS 主机或转发协议时隐藏按钮，保留原有 GitHub 仓库链接。更换主机时要同步更新应用回调与凭据首行。

## 验收

- `ctest --test-dir out -R github_star_integration --output-on-failure` 验证发起授权、来源限制、PKCE 参数、Cookie 绑定、取消和防重放，无需 GitHub 账号。
- 浏览器首次点击时应打开授权窗口。取消后首页草稿保持不变。仅使用有意给项目点星的账号进行真实验收，并在 GitHub 仓库页确认结果。
- 有效期 10 分钟。每次点击重新向 GitHub 请求授权码。是否再次出现授权确认由 GitHub 决定。服务端不会保存用户访问令牌或刷新令牌。
