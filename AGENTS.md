# NeteaseCloudMusicApi Agent 说明

- **当前仓库**：`MFC-Creations/NeteaseCloudMusicApi`（https://github.com/MFC-Creations/NeteaseCloudMusicApi），默认分支为 `main`。
- **发布标识**：现有 npm 包名与第三方依赖名称保持兼容；更新仓库归属信息时不要直接替换 npm scope。

## 快速开始
- **包管理器**：开发与 CI 使用 `pnpm` 12，`Dockerfile` 也用 pnpm（`pnpm@12 --frozen-lockfile`，匹配 `pnpm-lock.yaml`）。仓库没有 `yarn.lock`，不要引入 yarn。
- **Node 版本**：`package.json` 的 `engines` 声明 `>=22`；CI/打包在 Node 22–24 上运行。现代 Node 均可。
- **环境变量**：`server.js` 调用了 `dotenv.config()`，本地 `.env` 会被自动加载；所有支持的变量见 `.env.prod.example`。

## 常用命令
- 安装依赖：`pnpm i`
- 启动服务：`pnpm start`（等价 `node app.js`）；热重载开发：`pnpm dev`（nodemon）
- 跑测试：`pnpm test`（Mocha，超时 60s）
- Lint：`pnpm lint`；自动修复：`pnpm lint-fix`
- 文档格式化检查/修复：`pnpm docs:check` / `pnpm docs:format`
- 打包独立二进制：`pnpm pkgwin` / `pkglinux` / `pkgmacos`（@yao-pkg/pkg，node22 目标，`--no-bytecode` + `--public` 规避 node22 bytecode 回归）

## 目录内非路由文件
- `plugins/`——内部上传辅助（`upload.js`、`songUpload.js`），被 `module/*` require，本身不是路由。
- `module_example/`——接口模板与 `main.js` 库调用示例（含 `test.js` 演示 `login_cellphone`→`song_url` 链路），不是运行时代码。
- `examples/get_static_moddef.js`——用 `getModulesDefinitions(..., false)`（`doRequire=false`）把全部路由导出为 `moddef.json`。改路由注册逻辑时可跑它核对。
- `module_types/` 为空目录；类型声明在根目录 `interface.d.ts`（`types` 字段）。

## 架构
- `app.js`（也是 `bin`）——服务入口。执行 `generateConfig()` 刷新 xeapi/neapi 配置与进程级 deviceId，再调用 `server.serveNcmApi()`。游客 cookie 由调用方传入，服务端不生成/落盘。
- `server.js`——Express 工厂。`constructServer()` 自动扫描 `module/*.js`，每个文件注册一条路由（文件名 `_` 转 `/`，如 `album_new.js` → `/album/new`；特例 `daily_signin` 硬编码在 `server.js` 的 `special` 对象里）。`serveNcmApi()` 监听 `PORT`（默认 3000）/`HOST`。
- `main.js`——作为依赖被引入时的入口（`main` 字段）。把每个 `module/*` 导出为同名函数 `name(data)`，另导出 `server`、`serveNcmApi`、`getModulesDefinitions`。
- `module/*.js`——每个接口一个文件，标准写法：`module.exports = (query, request) => request(path, data, createOption(query))`。`createOption` 在 `util/option.js`，负责 crypto、cookie（回退到 `NETEASE_COOKIE`）、proxy、realIP/randomCNIP、headers、timeout。
- `util/request.js`——唯一的对外 HTTP 层（axios）。按 `crypto`（`api`/`eapi`/`weapi`/`linuxapi`/`xeapi`）加密并设置 IP 头；读取 `os.tmpdir()` 里的 xeapi/neapi 配置。游客 `MUSIC_A` 只使用调用方传入的 cookie，不自动注入。
- `util/config.json`——运行时配置：网易域名 + `APP_CONF.encrypt: true`（默认走 eapi 加密）。已被 git 跟踪，改动会改变全局默认行为。
- `index.js` / `index.mjs`——`require('./app.js')` 的薄包装，供 Vercel（`vercel.json`）和 ESM 导入使用。
- `server.js` 里有一段非显而易见的逻辑：环境变量 `ENABLE_GENERAL_UNBLOCK=true` 时，`/song/url/v1` 的响应会被自动解灰（走 `@neteasecloudmusicapienhanced/unblockmusic-utils`）；另外 `query.noCookie` 为真时不向响应写 `Set-Cookie`。

## 新增/修改接口
- 新建 `module/xxx.js` 会自动挂载路由，无需注册；**文件名即路由**。
- 照抄同目录模块的写法（选对 `crypto`），用 `createOption(query)` 生成请求选项。
- 改文件名/路由会破坏已有客户端，尽量保持旧路径兼容。

## 易盾 anticheat
- 需要 checkToken 的接口用 `createOption(query, crypto, anticheat)` 的第三个参数声明默认来源；调用方可用 `?anticheat=none|web|android|random|fixed` 覆盖。
- `fixed` 必须同时传 `?checkToken=<token>`；`none` 时 header 和 body 都不出现 checkToken。
- token 在 `util/anticheat` 本地生成：`web` 是 r=1（`d` 由 `/v3/d` 注册），`android` 是 r=5（`dt` 由 `/v2/m/d` 注册），`d`/`dt` 进程内缓存 20 小时；`android` 注册失败时冷却 60 秒并回退为离线 `d=""` + `t` 签名。
- `anticheat=web` 会自动剥离 App 设备 cookie；web 在 xeapi 上按接口而异（`comment_add`/`comment_reply` 实测 250，`ad_get`/`share_resource` 等可过），客户端不做拦截。
- 写接口默认用 `android`；`none` 只作为显式 opt-out，默认保留 token 注入，避免账号风控收紧后失效。
- 生成端点：`/register/checktoken/web`、`/register/checktoken/android`。旧的 `register/checktoken/v2|v3` 和 `APP_CONF.checkToken` 已移除。

## 测试
- `pnpm test` 跑 `server.test.js` + `main.test.js`。`server.test.js` 在 `before()` 里启动真实服务器，`test/*.test.js` 全部请求**真实网易云 API**——必须联网，且可能因上游风控/限流偶发失败。`main.test.js` 是纯单测，不需要网络。
- **CI 门禁只看稳定项**：`ci-check.yml` 在 Node 22/24 上跑 `pnpm lint` + `main.test.js` + `pnpm docs:check`；完整集成测试（`server.test.js`）是 `continue-on-error`，不阻塞合并。本地跑全量测试失败先怀疑上游风控。
- 测试使用 `power-assert`（经 `intelli-espower-loader`），普通 `assert` 写法也会输出详细 diff。
- 只跑单个用例：`pnpm exec mocha -r intelli-espower-loader -t 60000 --grep "<describe/it 名字>" server.test.js main.test.js --exit`
- 只跑离线单测：`pnpm exec mocha -r intelli-espower-loader -t 60000 main.test.js --exit`

## 坑与注意
- **改 `package.json` 的 `version` 会触发自动发布**：`release-on-version-change.yml` 按 paths 过滤——只要 push 到 `main` 时 `package.json` 有改动且 version 变了，就自动打 tag + GitHub Release（`pkg` 三平台二进制）并推送当前仓库的 GHCR 多架构镜像；tag 已存在则跳过。Docker Hub 需配置 `DOCKERHUB_IMAGE` 变量及对应 secrets，npm 需配置 trusted publishing 并设置 `NPM_PUBLISH_ENABLED=true`。别顺手改版本号，也别往 `package.json` 里写无关改动凑提交。
- **没有实际 git hooks**：`package.json` 里配了 `lint-staged` 和 husky，但 `.husky/` 下只有 `_` 脚手架目录、没有真正的 hook 文件，commit 时不会自动跑任何检查，自己记得 `pnpm lint-fix`。
- **代理环境变量不生效**：`util/request.js` 用 axios + 自定义 keep-alive agent，且显式 `proxy: false`。按请求走 `query.proxy` 参数（支持 PAC 和 http 隧道）。
- **启动配置在系统临时目录**：`xeapi_public_key`、`neapi_key` 存放在 `os.tmpdir()`。`generateConfig()` 会生成进程级 deviceId 并刷新这些配置。游客 `anonymous_token` 不再由服务端保存，调用方需要自己保存并通过 `cookie`/`MUSIC_A` 传入。
- **`docs:check` 校验的是 `public/docs/home.md`（docsify 站点）**，不是 README；脚本默认只处理该文件，换行会被统一为 `\n`、连续空行压缩到 2 行，PR 改动它后记得跑 `pnpm docs:format`。
- **ESLint 9 flat config**：`eslint.config.js`，风格由 `eslint-plugin-prettier` 强制（2 空格缩进、单引号、分号、`endOfLine: auto`），并 `globalIgnores(['**/public/'])`——`public/` 下的前端页面不参与 lint。
- **`pnpm-workspace.yaml` 是单包工作区**（`packages: ['.']`），并带 `allowBuilds`（core-js/es5-ext/esbuild）与 `minimumReleaseAgeExclude` 白名单；改依赖安装行为时先看它。
