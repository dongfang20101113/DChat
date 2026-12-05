// 管理界面的那一页 HTML（内联进二进制，和 webd 的做法一致）//
// 为什么不拆成 .html 文件：那样部署时要多管一个"别弄丢"的文件，而它只有一页。
// 拼进二进制以后，`dchat-dsh-bot` 拷到哪都能直接开界面。
//
// 前端刻意不用任何框架：一页表单，用原生 fetch + DOM 就够；引入 React 等于
// 给一个改三个开关的界面加一整套构建流程。
#pragma once

namespace dchat {
namespace dshbot {

// 登录页：管理界面现在可以用 dchat 账号登录后从公网打开。
// 只有 op，或者机器人所加入的群的群主，才能进去改东西。
inline constexpr const char* kLoginPage = R"HTML(<!DOCTYPE html>
<html lang="zh-CN"><head>
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dchat 机器人 · 登录</title>
<link rel="stylesheet" href="/assets/bot/login/page.css"></head><body>
<div class="box">
  <h1>dchat 机器人</h1>
  <p class="tip">用你的 dchat 账号登录。只有 <b>op</b> 或<br>机器人所在群的 <b>群主</b> 能进来。</p>
  <form id="f">
    <label for="nick">昵称</label><input id="nick" autocomplete="username" autofocus>
    <label for="pass">密码</label><input id="pass" type="password" autocomplete="current-password">
    <button id="go" type="submit">登录</button>
  </form>
  <div id="msg" role="status" aria-live="polite"></div>
  <div class="theme-row"><label for="botLoginTheme">外观</label>
    <select id="botLoginTheme" data-dchat-theme-select aria-label="界面主题">
      <option value="dark">深色</option><option value="light">浅色</option><option value="system">跟随系统</option>
    </select></div>
</div>
<script src="/assets/bot/login/page.js"></script>
</body></html>)HTML";

inline constexpr const char* kNoManagedRoomsPage = R"HTML(<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>没有可管理的群 · DChat</title>
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">
<link rel="stylesheet" href="/assets/error/page.css"></head>
<body><main class="box"><h1>暂时没有可管理的群</h1>
<p>机器人加入群后，群主或管理员可从对应群的机器人入口管理设置。</p>
<p><a href="/bot/login">返回登录</a> · <a href="/">重新检查</a></p>
</main></body></html>)HTML";

inline constexpr const char* kUiPage = R"HTML(<!DOCTYPE html>
<html lang="zh-CN">
<head>
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">

<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>dchat 机器人 · 设置</title>
<link rel="stylesheet" href="/assets/bot/manage/page.css">
</head>
<body>
<div class="wrap">
  <header>
    <h1>dchat 机器人</h1>
    <span id="st" class="badge">…</span>
    <span id="addr" class="badge"></span>
    <a class="u-inline-1" id="backAll" href="/bot/">← 总览</a>
    <span class="u-inline-2"></span>
    <label class="theme-inline" for="botManageTheme">外观</label>
    <select id="botManageTheme" data-dchat-theme-select aria-label="界面主题">
      <option value="dark">深色</option><option value="light">浅色</option><option value="system">跟随系统</option>
    </select>
    <button id="refresh">刷新</button>
    <button id="logout" type="button">退出</button>
  </header>

  <div class="card u-inline-3" id="cardRoomNav">
    <h2>群机器人</h2>
    <p class="hint">这个群的管理入口都在这儿：</p>
    <div class="row">
      <span class="name">API Key（这个群单独用一个 key）</span>
      <a id="toApiKey" class="tag u-inline-4" href="#">去设置 ›</a>
    </div>
  </div>

  <div class="card" id="cardRoomManage">
    <h2>群管理</h2>
    <p class="hint">每个群有自己的管理页：群主和群管理员能在那一页改自己群的 Key，看不到别的群。</p>
    <div id="roomLinks" class="tags"></div>
  </div>

  <div class="card" id="cardRooms">
    <h2>接入的群</h2>
    <p class="hint">只回这里打开的群；没打开的群就算有人 @ 它也不理。机器人不是群成员时收不到消息，所以要先加群。</p>
    <div id="rooms"></div>
    <div class="lg">
      <input id="addRoom" type="text" aria-label="要加入的群 ID" placeholder="群 ID（例如 test）">
      <button id="btnAddRoom">加入并接入</button>
    </div>
    <div class="lg">
      <input id="searchQ" type="text" aria-label="搜索公开群的关键词" placeholder="搜索公开的群（关键词）">
      <button id="btnSearch">搜索</button>
    </div>
    <div id="hits" class="tags"></div>
  </div>

  <div class="card" id="cardReply">
    <h2>谁能让它开口</h2>
    <p class="hint">@ 它的人还必须在允许范围内，否则它保持沉默（日志里会记一句）。</p>
    <div class="seg" id="mode">
      <button data-m="all">谁都回</button>
      <button data-m="whitelist">只回白名单</button>
      <button data-m="blacklist">名单里的人不回</button>
    </div>
    <div class="tags" id="list"></div>
    <div class="lg">
      <input id="addWho" type="text" aria-label="加入名单的昵称" placeholder="昵称">
      <button id="btnAddWho">加入名单</button>
    </div>
  </div>

  <div class="card" id="cardTrigger">
    <h2>触发方式</h2>
    <div class="row">
      <span class="name">只有被 @ 时才回复</span>
      <button id="mentionOnly" type="button" class="switch" role="switch" aria-checked="false" aria-label="仅在提及时回复"></button>
    </div>
    <p class="hint u-inline-5">额外别名（不带 @）——别人 @ds 也算叫它。</p>
    <div class="tags" id="aliases"></div>
    <div class="lg">
      <input id="addAlias" type="text" aria-label="添加触发别名" placeholder="别名">
      <button id="btnAddAlias">添加别名</button>
    </div>
  </div>

  <div class="card" id="cardLocal">
    <h2>本机操作</h2>
    <p class="hint">打开后它能在这个目录里读文件、改文件、改名、跑命令，也能把目录里的文件发到群里。
      群里<strong>任何能 @ 它的人</strong>都能让它做这些 —— 只在信任这个群的时候打开。</p>
    <div class="row">
      <span class="name">允许改本机文件（关掉 = 只能聊天）</span>
      <button id="brainMode" type="button" class="switch" role="switch" aria-checked="false" aria-label="使用本机模式"></button>
    </div>
    <div class="row"><label class="name" for="workDir">工作目录（它能碰到的全部范围）</label><input id="workDir" type="text" placeholder="例如 D:\codes\dchat-bot\work"></div>
    <div class="row"><label class="name" for="fileMaxMb">单文件上限（MB，0 = 不许发文件）</label><input id="fileMaxMb" type="number" min="0" max="256"></div>
    <div class="row"><label class="name" for="fileRoots">额外可发送的目录（只读，分号分隔）</label><input id="fileRoots" type="text" placeholder="例如 C:\Users\你\Desktop"></div>
    <p class="hint u-inline-6" id="patchHint"></p>
  </div>

  <div class="card" id="cardBrain">
    <h2>大脑</h2>
    <p class="hint">「本机 DeepSeek Harness」= 起子进程跑 dsh（需要本机装 DSH）；
      「DeepSeek API」= 直接调接口，工具由机器人自己做 —— 这样它可以整个跑在服务器上，
      改的也是服务器上的文件。API Key 只保存在这台机器的配置文件里（权限 600），
      页面永远不回显。</p>
    <div class="row" id="rowBrainType">
      <label class="name" for="brainType">用哪个大脑</label>
      <select id="brainType">
        <option value="dsh">本机 DeepSeek Harness（子进程）</option>
        <option value="api">DeepSeek API（直连，不需要装 DSH）</option>
      </select>
    </div>
    <div class="row" id="rowApiUrl"><label class="name" for="apiUrl">接口地址</label><input id="apiUrl" type="text" placeholder="https://api.deepseek.com/chat/completions"></div>
    <div class="row" id="rowApiModel"><label class="name" for="apiModel">模型</label>
      <select id="apiModel">
        <option value="deepseek-flash">deepseek-flash（快，日常聊天）</option>
        <option value="deepseek-v4-pro">deepseek-v4-pro（更强，慢一些）</option>
        <option value="__custom__">其它（自己填）</option>
      </select>
      <input class="u-inline-7" id="apiModelCustom" type="text" aria-label="自定义模型名" placeholder="模型名">
    </div>
    <div class="row" id="rowApiKey"><label class="name" for="apiKey">默认 API Key（只写：留空 = 不修改，填 - 清空）</label><input id="apiKey" type="password" autocomplete="off" placeholder="sk-…"></div>
    <div class="row u-inline-8" id="rowRoomKey">
      <label class="name" id="roomKeyLabel" for="apiRoomKeyText">每个群单独的 Key（一行一个：<code>房间ID = sk-...</code>；<code>房间ID = -</code> 清空；留空用默认）</label>
      <textarea class="u-inline-9" id="apiRoomKeyText" rows="3" autocomplete="off" placeholder="test = sk-xxxxxxxx"></textarea>
    </div>
    <!-- 单群页用这个：只填 key，群名由页面决定，不需要（也不允许）手写房间 ID -->
    <div class="row u-inline-10" id="rowSingleRoomKey">
      <label class="name" id="singleRoomKeyLabel" for="singleRoomKey">这个群的 API Key（只写：留空 = 不修改，填 - 清空）</label>
      <input id="singleRoomKey" type="password" autocomplete="off" placeholder="sk-…">
    </div>
    <p class="hint u-inline-11" id="apiKeyHint"></p>
  </div>

  <div class="card" id="cardTyping">
    <h2>回答怎么分条发</h2>
    <p class="hint">字太多会刷屏，字太少像卡壳。改动保存后立刻生效。</p>
    <div class="row"><label class="name" for="maxChars">每条最多几个字</label><input id="maxChars" type="number" min="8" max="4000"></div>
    <div class="row"><label class="name" for="minChars">多短的句子并到下一句</label><input id="minChars" type="number" min="0" max="4000"></div>
    <div class="row"><label class="name" for="minGap">两条之间最少等（毫秒）</label><input id="minGap" type="number" min="0" max="60000"></div>
    <div class="row"><label class="name" for="perChar">每多一个字多等（毫秒）</label><input id="perChar" type="number" min="0" max="5000"></div>
    <div class="row"><label class="name" for="maxGap">间隔上限（毫秒）</label><input id="maxGap" type="number" min="0" max="60000"></div>
    <div class="row"><label class="name" for="ack">被 @ 后先说一句</label><input id="ack" type="text" placeholder="留空 = 不说"></div>
  </div>

  <div class="card">
    <h2>最近的日志</h2>
    <pre id="log">…</pre>
  </div>
</div>

<footer><div class="inner">
  <span id="msg" role="status" aria-live="polite"></span>
  <button id="reload" disabled>撤销修改</button>
  <button id="save" class="primary" disabled>保存</button>
</div></footer>

<script src="/assets/bot/manage/page.js"></script>
</body>
</html>)HTML";

}  // namespace dshbot
}  // namespace dchat
