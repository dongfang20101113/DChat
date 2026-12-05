# 网页界面维护说明

## 结构

`web/shared/` 定义语义颜色、间距、组件、主题启动脚本和本地图标；`web/chat/`、`web/room-settings/`、`web/admin/`、`web/download/`、`web/bot/`、`web/error/` 保留页面专用 CSS 和 JS。页面 HTML 仍由 `webd/webd.cpp` 与 `plugins/dsh-bot/ui_page.h` 提供，动态值通过经过验证或正确转义的 `data-*` 属性交给脚本。

`cmake/EmbedWebAssets.cmake` 在配置阶段把资源生成到构建目录的 `web_assets.h`，webd 和 Bot 都使用同一份 `FindAsset()` 资源表。所有 `/assets/*` 路径有 ETag 和强制再验证缓存；修改文件后重新构建二进制即可更新。不要在 C++ 模板里重新加入完整 CSS、内联脚本、`style` 属性或第三方 CDN。

## 设计与交互

- 新浏览器默认深色。`dchat_theme` 允许 `dark`、`light`、`system`，由 `/assets/theme.js` 在 CSS 加载前应用；`storage` 事件负责跨标签同步。
- `dchat_accent` 只保存非敏感的主题色。颜色与当前主题表面的对比度不足时，脚本调整亮度至至少 3:1，并为文字选择能达到 4.5:1 的前景色。
- `tokens.css` 是语义颜色与尺寸的唯一来源；页面 CSS 可定义局部别名，但不要复制主题颜色表。系统字体、本地 SVG、可见焦点和减少动态效果统一由共享层提供。
- 聊天页面保留 WebSocket 协议、房间切换、Markdown、文件/图片上传、个人菜单和命令面板。整块历史记录不设高频 `aria-live`。
- Bot 登录只预填昵称，不读取或保存密码。Bot API Key 仍只写；状态接口不返回完整 Key。
- 网页附件通过同源 `X-Dchat-Ticket` 请求头读取，再转为临时 Blob URL 显示或下载；旧客户端的查询参数入口暂留用于兼容。

## 会话与安全边界

- `/ws` 只接受准确路径的 GET 升级，Origin 必须与 Host 匹配。
- 管理员认证基于聊天登录后的 op 判定。WebSocket 只发 60 秒、一次性兑换票据；`POST /admin/session` 验证 Origin 后设置服务端 `HttpOnly` Cookie。保存规则使用独立 CSRF 值，只发送与服务端当前值不同的规则；`POST /admin/logout` 清除会话。管理员页使用 `Referrer-Policy: same-origin`，让浏览器表单提交保留同源 Origin 供校验。
- Bot 对 POST 同时校验自定义头、Origin 与 Host。登录与退出 Cookie 为 `HttpOnly; SameSite=Strict`，HTTPS 来源加 `Secure`。Bot 直接服务可用于本地 HTTP 开发；生产入口应通过 HTTPS 代理。
- HTML 页面使用不允许内联脚本/样式的 CSP。动态 HTML 文本用 `EscapeHtml`；路径文件名和下载头编码在 `webd/web_security.h`。不得把票据、密码、API Key 放进 URL、日志或浏览器持久存储。

## 本地检查

```text
node tests/web/check-ui.js
cmake -S . -B build-linux -DDCHAT_DSH_BOT=ON
cmake --build build-linux -j2
ctest --test-dir build-linux --output-on-failure
```

CTest 在找到 Python 3 时运行 `tests/web/smoke_webd.py` 和 `tests/web/smoke_bot.py`，它们分别在随机回环端口启动隔离网关和 Bot，检查路由、安全头、资源缓存、未授权请求和 WebSocket 升级。找到 Node.js 时另运行 `tests/web/check-ui.js`，检查模板与 JavaScript；Node.js 只用于构建机测试，生产不需要。

手工验收至少覆盖桌面 1440/1024、平板 768、手机 390/320 宽度，深色、浅色和系统主题，键盘焦点、登录、房间切换、设置保存、管理员会话、Bot 登录/退出、下载清单与 CSP 控制台。若测试环境没有真实聊天账号或管理员权限，不要把未跑的认证路径写成已通过。

部署与回滚见 [webd-deploy.md](webd-deploy.md)。

## 本轮隔离验收记录（2026-12-05）

- 在 Ubuntu 22.04 的独立源码/构建目录编译，CTest 20/20 通过；本地 `node tests/web/check-ui.js` 通过。
- Edge 浏览器连接隔离的测试服务，验证真实账号登录、普通消息、`.md` 文件作为消息、附件上传、建群与切换、房间设置保存、op 管理规则保存、Bot 登录和退出。op 管理页只修改一项时，确认回显“已保存 1 项”。
- 390px 下对聊天登录、已连接聊天、下载、房间设置、管理员、Bot 登录和管理页运行 axe 的 WCAG 2.0/2.1/2.2 A/AA 规则扫描，最终无报告的违规项。此前还检查了 1440/1024/768/390/320 的横向溢出与深浅主题。隔离测试服务已停止，未替换生产二进制。
- 尚未完成真实浏览器 200%/400% 缩放、高对比度模式和正式截图差异基线；已有的截图是人工检查材料，不作为自动化视觉回归基线。登录页的 Bot 状态探测会返回预期 401；另有 404 控制台记录，尚未定位请求路径。
