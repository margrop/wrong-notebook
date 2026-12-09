# 用户注册与登录流程

> 本文档基于 `.ua/knowledge-graph.json` 知识图谱（commit `572610bb`）梳理，描述 wrong-notebook 中用户注册和登录的完整过程。

## 整体架构

认证相关代码分布在四个层：

| 层 | 内容 |
| --- | --- |
| UI 层 | 登录页、注册页、初始化页及认证外壳组件 |
| API 路由层 | 注册接口、NextAuth 路由、页面保护中间件（proxy） |
| 共享基础层 | NextAuth 配置、限流器、鉴权包装、认证错误码 |
| 数据层 | Prisma User 表 |

技术栈：NextAuth v4 credentials 登录 + bcrypt 密码哈希 + JWT 会话策略。

## 一、首次初始化（注册的前置条件）

1. `src/app/initialize/page.tsx` 查询 `GET /api/register/status` 判断系统是否已初始化，未完成时渲染 SetupGuide 与 InitializeForm 创建首个管理员。
2. `src/app/api/register/status/route.ts` 的 `GET` 读取应用配置与初始化状态，返回两个标志，供登录/注册页决定展示哪种入口提示：
   - `allowRegistration`：是否开放注册；
   - `initialized`：是否已创建管理员。
3. `src/lib/initialization.ts` 负责判断是否已有用户、创建预置管理员（含 EULA 接受与遥测记录）。
4. `src/lib/default-admin.ts` 定义默认管理员邮箱与密码常量，并提供「是否仍在用默认密码」的判断，用于登录后强制改密提示。

## 二、注册流程

### 前端（`src/app/register/page.tsx`）

`RegisterPage` 组件：

1. `checkRegistrationStatus` 查询注册开关；
2. `handleSubmit` 校验昵称、邮箱、密码、时区及两次密码一致后，提交到 `POST /api/register`；
3. 错误经 `getApiErrorMessage` 展示；成功后提示并跳转登录页。

页面外壳与帮助文案由 `src/components/auth-shell.tsx` 和 `src/components/login-help.tsx` 提供（后者按注册开关显示「去注册」或「联系管理员」）。

### 后端（`src/app/api/register/route.ts` 的 `POST`）

按顺序执行：

1. 检查 `allowRegistration` 开关，未开放直接拒绝；
2. 用 `registerIpLimiter` 按 IP 限流：
   - 依赖 `src/lib/rate-limit.ts` 的 `getClientIp` 从代理头解析客户端 IP；
   - 超限返回 `tooManyRequests`（`src/lib/api-errors.ts`）；
3. zod 校验邮箱与密码格式；
4. 查重后用 **bcrypt 哈希**密码写入用户。

## 三、登录流程

### 前端（`src/app/login/page.tsx`）

`LoginPage` 组件：

1. `handleSubmit` 调用 next-auth 的 `signIn("credentials")`；
2. 成功后跳转来源页（callbackUrl）并 `router.refresh()`；
3. 失败按错误类型分类提示，如 `TOO_MANY_ATTEMPTS`（常量定义在 `src/lib/auth-errors.ts`，登录页与 auth 配置共享）。

### HTTP 入口（`src/app/api/auth/[...nextauth]/route.ts`）

catch-all 路由，把 GET/POST 直接委托给由 `authOptions` 生成的 NextAuth 处理器，是整个应用认证流程（登录、登出、会话管理）的 HTTP 入口。

### 核心配置（`src/lib/auth.ts`）

首行 `import "server-only"`，防止被客户端组件误引：

- credentials `authorize` 回调用 **bcrypt 比对**用户名密码；
- 登录按**账号 + IP 双维度限速**（复用 `rate-limit.ts` 的内存滑动窗口限流器；单进程计数、重启清零，匹配 SQLite 单实例部署形态）；
- 采用 **JWT 会话策略**，`jwt` 回调中**复查用户与密码有效性**——改密或删号后旧会话立即失效；
- 检测到默认管理员密码登录时给出改密提示。

### 页面级保护（`src/proxy.ts`）

Next.js 16 中 middleware 更名为 proxy。每个页面请求上：

1. 校验 JWT 之外**再查库确认账号有效与角色**；
2. 未登录重定向到 `/login` 并携带 callbackUrl；
3. 仍用默认密码的强制跳 `/setup` 改密；
4. 非管理员拦截 `/admin`；
5. 异常时失败即拒绝（fail-closed）。

matcher 排除 api、`_next` 静态资源与 PWA 文件（`sw.js`、`manifest` 等未登录也要可访问）。

## 四、登录后的会话消费

| 模块 | 职责 |
| --- | --- |
| `src/lib/current-user.ts` | 服务端 `getServerSession` 后按邮箱查库返回 User 或 null |
| `src/lib/api-handler.ts` 的 `wrapWithAuth` | `withUser`/`withAdmin` 的底层：解析用户、管理员校验（403）、写操作 EULA 待接受拦截、异常统一记日志并返回 500 |
| `src/lib/auth-utils.ts` | `isAdmin` / `requireAdmin` 小工具 |

## 五、旁路：非网页登录

- **MCP 接口**走 API Key 而非会话：`src/lib/mcp/auth.ts` 从 `Authorization: Bearer` 或 `X-API-Key` 头提取密钥，用 `crypto.timingSafeEqual` **恒定时间比对**后映射到用户。
- `src/app/api/minimax-code/login/route.ts` 是管理员用的 MiniMax OAuth 设备码登录，与用户认证体系无关。

## 安全要点小结

- bcrypt 密码哈希；
- 注册按 IP 限流，登录按账号 + IP 双维度限流；
- JWT 回调复查密码有效性，改密后旧会话失效；
- proxy 层查库二次确认账号与角色，异常 fail-closed；
- MCP 密钥恒定时间比对，防时序攻击；
- 默认管理员密码强制改密。

这些节点集中通过 imports/calls 边连接到 `rate-limit.ts`、`api-errors.ts` 和 `auth-errors.ts` 三个共享基础模块。
