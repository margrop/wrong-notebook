// 批次 10 图谱片段生成器：合并结构提取结果与语义标注，按输出协议拆分为 3 个 part 文件
import fs from "node:fs";

const UA = "D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua";
const input = JSON.parse(fs.readFileSync(`${UA}/tmp/batch-input-10.json`, "utf8"));
const batchImportData = input.batchImportData;
const neighborMap = input.neighborMap;

// ── 语义标注数据（files 按路径字母序，与 batch input 顺序一致）────────────
const FILES = [
  {
    path: "src/components/geogebra-demo.tsx",
    summary: "基于 GeoGebra applet 的交互几何演示组件：单例加载官方 deployggb.js 脚本，注入 applet 并批量执行绘图命令，支持全屏切换、重置、AI 重新生成与删除演示。",
    tags: ["component", "visualization", "geogebra", "singleton", "third-party-integration"],
    complexity: "complex",
    languageNotes: "用模块级单例 Promise 保证脚本只加载一次；GeoGebra DOM 通过 innerHTML 注入 React 永不渲染子节点的容器，避免与虚拟 DOM 调和冲突。",
    functions: [
      { name: "loadGeoGebraScript", range: [47, 65], exported: false, complexity: "simple",
        summary: "单例加载 GeoGebra 官方 deployggb.js 脚本：复用同一 Promise，加载失败时重置缓存以便重试。",
        tags: ["singleton", "script-loading", "geogebra"] },
      { name: "GeogebraDemo", range: [86, 300], exported: true, complexity: "complex",
        summary: "渲染 GeoGebra 交互几何 applet：解析并执行绘图命令，提供全屏/收起、重置、AI 重新生成（二次确认）与删除操作，失败命令记录日志并汇总提示。",
        tags: ["component", "visualization", "geogebra", "event-handler"],
        calls: ["function:src/lib/geogebra-commands.ts:parseCommands", "function:src/lib/geogebra-commands.ts:runCommands"] },
    ],
  },
  {
    path: "src/components/icons/github-icon.tsx",
    summary: "GitHub 品牌 SVG 图标组件，供关于页项目链接列表等处使用。",
    tags: ["component", "icon", "svg", "ui-primitive"],
    complexity: "simple",
    functions: [
      { name: "GithubIcon", range: [4, 23], exported: true, complexity: "simple",
        summary: "GitHub 标志 SVG 图标，接受标准 SVG props 并透传。",
        tags: ["icon", "svg", "ui-primitive"] },
    ],
  },
  {
    path: "src/components/import-file-button.tsx",
    summary: "通用「从文件导入」按钮：封装隐藏的 input[type=file]，负责文件类型与体积校验，通过后按类型读取文件内容并回调上层，移动端可用。",
    tags: ["component", "file-upload", "validation", "import"],
    complexity: "moderate",
    functions: [
      { name: "ImportFileButton", range: [26, 70], exported: true, complexity: "simple",
        summary: "渲染隐藏文件选择输入：按允许类型生成 accept，选中后校验扩展名与体积，通过后读取文件并回调，校验失败给出明确提示。",
        tags: ["file-upload", "validation", "event-handler"],
        calls: ["function:src/lib/import/file-read.ts:acceptedExtensions"] },
    ],
  },
  {
    path: "src/components/import-tasks/import-tasks-indicator.tsx",
    summary: "页头「识别任务」入口指示器：执行中显示任务数量与转圈图标，有新结果时显示未读数，回到前台立即刷新，本会话内任务结束时提示一次。",
    tags: ["component", "task-status", "notification", "polling"],
    complexity: "moderate",
    functions: [
      { name: "ImportTasksIndicator", range: [19, 68], exported: true, complexity: "moderate",
        summary: "轮询导入/识别任务列表：显示运行中数量与未读结果徽标，页面回前台时刷新，任务结束弹一次提示且不重复打扰。",
        tags: ["task-status", "notification", "polling"],
        calls: ["function:src/lib/hooks/use-import-tasks.ts:useImportTaskList"] },
    ],
  },
  {
    path: "src/components/import-tasks/review-figure-tools.tsx",
    summary: "导入任务校对页的配图工具条：组合「重新生成配图」（可框选区域）与「去掉配图」，去掉操作只修改草稿，确认入库时才生效。",
    tags: ["component", "toolbar", "figure", "review"],
    complexity: "simple",
    functions: [
      { name: "ReviewFigureTools", range: [24, 43], exported: true, complexity: "simple",
        summary: "校对页配图工具条：渲染重新生成配图按钮，草稿已有配图时额外显示「去掉配图」并回调变更。",
        tags: ["toolbar", "figure", "review"] },
    ],
  },
  {
    path: "src/components/notebook-card.tsx",
    summary: "错题本卡片：显示学科图标与配色、错题本名称、学段学科标签与题目数量，整卡可点击进入详情。",
    tags: ["component", "card", "notebook", "ui-display"],
    complexity: "moderate",
    functions: [
      { name: "NotebookCard", range: [34, 65], exported: true, complexity: "simple",
        summary: "渲染错题本卡片：按解析出的学科选择图标与配色，展示名称、学段学科标签与题目计数，点击触发跳转回调。",
        tags: ["card", "notebook", "ui-display"],
        calls: ["function:src/lib/notebook-scope.ts:resolveNotebookScope"] },
    ],
  },
  {
    path: "src/components/notebook-scope-label.tsx",
    summary: "错题本学段学科标签：导出 useNotebookScopeLabels hook 提供学段与学科的界面文案，并以「小学 · 数学」格式展示错题本范围。",
    tags: ["component", "hook", "notebook", "i18n"],
    complexity: "simple",
    functions: [
      { name: "useNotebookScopeLabels", range: [7, 17], exported: true, complexity: "simple",
        summary: "返回全部学段与学科的本地化界面文案映射，供下拉选择与标签渲染使用。",
        tags: ["hook", "i18n", "notebook"] },
      { name: "NotebookScopeLabel", range: [25, 33], exported: true, complexity: "simple",
        summary: "显示错题本的「学段 · 学科」标签，先用 resolveNotebookScope 从错题本字段解析范围再取文案。",
        tags: ["label", "notebook", "ui-display"],
        calls: ["function:src/lib/notebook-scope.ts:resolveNotebookScope"] },
    ],
  },
  {
    path: "src/components/outdated-browser-notice.tsx",
    summary: "浏览器内核过旧时（如安卓系统 WebView 停留在出厂版本）在页面顶部提示升级；只用纯色和普通定位保证旧内核可渲染，关闭后本次打开不再提示。",
    tags: ["component", "compatibility", "notice", "browser-detection"],
    complexity: "simple",
    functions: [
      { name: "OutdatedBrowserNotice", range: [12, 28], exported: true, complexity: "simple",
        summary: "客户端检测浏览器内核版本，低于最低要求时渲染升级提示条，支持关闭且会话内不再显示。",
        tags: ["compatibility", "notice", "browser-detection"],
        calls: ["function:src/lib/browser-support.ts:detectOutdatedEngine", "function:src/lib/hooks/use-is-client.ts:useIsClient"] },
    ],
  },
  {
    path: "src/components/practice/practice-history.tsx",
    summary: "智能练习独立入口：按错题本、知识点、难度与作答状态筛选并分页浏览 AI 已生成的变式题，支持单题 AI 重新生成与删除，无结果时显示空态。",
    tags: ["component", "practice", "list-filter", "pagination", "api-consumer"],
    complexity: "moderate",
    functions: [
      { name: "PracticeHistory", range: [24, 207], exported: true, complexity: "complex",
        summary: "练习题浏览组件：组合筛选条件请求 /api/practice/questions 分页数据，支持加载更多、跳转练习、AI 重新生成（二次确认）与删除练习题。",
        tags: ["list-filter", "pagination", "practice", "api-consumer"] },
    ],
  },
  {
    path: "src/components/providers.tsx",
    summary: "应用顶层 Provider 组装：嵌套 SessionProvider、主题、移动导航、语言、时区与题号上下文，挂载 AppShell、后台任务按钮、AI 同意对话框、反馈宿主等全局组件，并安装前端全局错误日志。",
    tags: ["entry-point", "provider", "context", "global-layout"],
    complexity: "simple",
    languageNotes: "React Context 嵌套组合模式：此文件是全部客户端上下文的组装根，Next.js RootLayout 通过它包裹页面内容，全局错误上报在挂载时安装。",
    functions: [
      { name: "Providers", range: [19, 43], exported: true, complexity: "simple",
        summary: "客户端根组装组件：安装全局错误日志，按序嵌套 Session、主题、移动导航、语言、时区、题号 Provider，并渲染 AppShell 与各全局浮层组件。",
        tags: ["provider", "context", "global-layout", "entry-point"],
        calls: ["function:src/lib/frontend-logger.ts:installGlobalErrorLogging"] },
    ],
  },
  {
    path: "src/components/question-similarity-dialog.tsx",
    summary: "题目判重对话框：调用服务端接口对比所选题目的相似度，把对比结果与重复阈值调整放在同一处，保存阈值后重新读取判重结果。",
    tags: ["component", "dialog", "duplicate-check", "api-consumer"],
    complexity: "moderate",
    functions: [
      { name: "QuestionSimilarityDialog", range: [20, 91], exported: true, complexity: "moderate",
        summary: "拉取所选题目的相似度对比结果并用 Markdown 渲染，内嵌阈值设置组件，阈值保存后自动重新判重。",
        tags: ["dialog", "duplicate-check", "api-consumer"] },
    ],
  },
  {
    path: "src/components/regenerate-answer-button.tsx",
    summary: "用 AI 重新生成题目完整答案与解析的按钮：覆盖前二次确认，按 target 防重复执行，刷新页面后若任务仍在进行则进入等待并在结束时通知上层重载。",
    tags: ["component", "ai-action", "background-task", "button"],
    complexity: "moderate",
    functions: [
      { name: "RegenerateAnswerButton", range: [24, 82], exported: true, complexity: "moderate",
        summary: "发起 AI 重新生成答案解析：确认对话框后调用接口，通过 useRunningTask 按 target 防重复，检测「刷新后等待的任务已结束」并触发重载。",
        tags: ["ai-action", "background-task", "button"],
        calls: ["function:src/lib/hooks/use-running-task.ts:useRunningTask"] },
    ],
  },
  {
    path: "src/components/regenerate-figure-button.tsx",
    summary: "用原题图片让 AI 重绘 SVG 配图的按钮：可先在原图上框选配图区域再交给 AI 生成；错题详情页按错题编号拼默认接口，其他页面传入 endpoint、target 与 reload。",
    tags: ["component", "ai-action", "image-processing", "background-task"],
    complexity: "moderate",
    functions: [
      { name: "RegenerateFigureButton", range: [35, 148], exported: true, complexity: "moderate",
        summary: "发起 AI 配图重绘：blobFromDataUrl 取原图、prepareImage 解码、裁剪框选后 renderRegion 生成预览并提交生成任务，任务结束后回调刷新。",
        tags: ["ai-action", "image-processing", "background-task"],
        calls: ["function:src/lib/hooks/use-running-task.ts:useRunningTask", "function:src/lib/image-crop.ts:blobFromDataUrl", "function:src/lib/image-pipeline.ts:prepareImage", "function:src/lib/image-pipeline.ts:renderRegion"] },
    ],
  },
  {
    path: "src/components/rename-notebook-dialog.tsx",
    summary: "错题本重命名对话框：受控输入新名称并校验提交，外部名称变化（如重命名成功后）时在渲染阶段同步输入框，避免多余的 effect 渲染。",
    tags: ["component", "dialog", "notebook", "form"],
    complexity: "moderate",
    functions: [
      { name: "RenameNotebookDialog", range: [26, 84], exported: true, complexity: "moderate",
        summary: "重命名表单对话框：校验非空与长度后调用 onRename 回调，处理提交中状态与错误提示，名称外部变化时同步输入框。",
        tags: ["dialog", "form", "notebook"] },
    ],
  },
  {
    path: "src/components/replace-question-image-button.tsx",
    summary: "替换原题图片按钮：与导入题目一致，先选图（支持 HEIC/HEIF）并截取题目所在区域，从原图裁剪后按尺寸与体积限制压缩再保存；已有原图时替换前二次确认。",
    tags: ["component", "image-processing", "file-upload", "button"],
    complexity: "moderate",
    functions: [
      { name: "ReplaceQuestionImageButton", range: [25, 99], exported: true, complexity: "moderate",
        summary: "替换原题图片流程：prepareImage 解码所选文件，ImageCropper 框选后 renderRegion 生成裁剪结果并上传保存，关闭时释放已解码资源。",
        tags: ["image-processing", "file-upload", "button"],
        calls: ["function:src/lib/image-pipeline.ts:prepareImage", "function:src/lib/image-pipeline.ts:renderRegion"] },
    ],
  },
  {
    path: "src/components/retag-item-button.tsx",
    summary: "单题用 AI 重新生成知识点的按钮：支持直接保存与预览回填两种模式，后台任务按 target 防重复，等待其他页面发起的任务结束时提示重载。",
    tags: ["component", "ai-action", "tagging", "background-task"],
    complexity: "moderate",
    functions: [
      { name: "RetagItemButton", range: [24, 86], exported: true, complexity: "moderate",
        summary: "发起单题 AI 重新打标：直接保存模式成功后回调刷新，预览模式只把 AI 建议的知识点交回调用方；用 useRunningTask 防重复并处理刷新后等待。",
        tags: ["ai-action", "tagging", "background-task"],
        calls: ["function:src/lib/hooks/use-running-task.ts:useRunningTask"] },
    ],
  },
  {
    path: "src/components/retag-notebook-button.tsx",
    summary: "错题本批量重新生成知识点按钮：发起后台批量任务并显示进度，进入页面时恢复正在运行任务的进度，任务结束（结果已写库）后触发上层刷新。",
    tags: ["component", "ai-action", "batch-task", "tagging"],
    complexity: "moderate",
    functions: [
      { name: "RetagNotebookButton", range: [28, 109], exported: true, complexity: "moderate",
        summary: "批量打标后台任务控制：与服务端 reserveBackgroundTask 的 target 约定一致防重复，轮询进度百分比，任务刚结束时回调刷新列表。",
        tags: ["ai-action", "batch-task", "progress"],
        calls: ["function:src/lib/hooks/use-running-task.ts:useRunningTask"] },
    ],
  },
  {
    path: "src/components/service-worker-register.tsx",
    summary: "注册 PWA Service Worker（public/sw.js）：仅生产环境注册，避免开发时缓存干扰热更新；Service Worker 需要安全上下文（HTTPS 或 localhost）。",
    tags: ["component", "pwa", "service-worker", "initialization"],
    complexity: "simple",
    functions: [
      { name: "ServiceWorkerRegister", range: [10, 19], exported: true, complexity: "simple",
        summary: "挂载后在生产环境注册 /sw.js，注册失败时记录前端日志，不渲染任何 UI。",
        tags: ["pwa", "service-worker", "initialization"] },
    ],
  },
  {
    path: "src/components/settings-dialog.tsx",
    summary: "设置主对话框：以 Tabs 聚合通用、账号、AI 提供商、提示词、AI 授权、卷别分组、数据备份、调试日志、遥测、关于、危险操作等设置面板，负责读取与保存应用配置、校验 AI 配置并上报遥测事件。",
    tags: ["component", "dialog", "settings-center", "tabs", "api-consumer"],
    complexity: "complex",
    functions: [
      { name: "SettingsDialog", range: [61, 229], exported: true, complexity: "complex",
        summary: "设置对话框主体：打开时拉取 /api/settings 配置，Tabs 切换各设置面板，保存前用 validateAiConfig 校验 AI 配置，成功后写入时区/题号上下文并 trackEvent 上报。",
        tags: ["dialog", "settings-center", "tabs", "api-consumer"],
        calls: ["function:src/lib/ai-config-validation.ts:validateAiConfig", "function:src/lib/telemetry/client.ts:trackEvent"] },
    ],
  },
  {
    path: "src/components/settings/about-settings.tsx",
    summary: "设置「关于」面板：显示应用版本号、项目链接（GitHub 仓库、发布说明、问题反馈），安卓 App 内额外渲染 AndroidAppSetting。",
    tags: ["component", "settings-panel", "about", "external-links"],
    complexity: "moderate",
    functions: [
      { name: "AboutSettings", range: [12, 62], exported: true, complexity: "moderate",
        summary: "关于面板：从项目常量拼出仓库、发布说明与反馈链接列表并展示版本号，安卓环境下追加 App 专属设置。",
        tags: ["settings-panel", "about", "external-links"] },
    ],
  },
  {
    path: "src/components/settings/ai-consent-setting.tsx",
    summary: "账户设置中的 AI 数据授权面板：查看当前同意状态，同意或撤回 AI 数据使用授权，并附隐私政策链接。",
    tags: ["component", "settings-panel", "privacy", "ai-consent"],
    complexity: "moderate",
    functions: [
      { name: "AiConsentSetting", range: [17, 75], exported: true, complexity: "moderate",
        summary: "AI 数据授权面板：读取当前同意时间戳，按钮调用 /api/user/ai-consent 同意或撤回授权，展示隐私政策链接。",
        tags: ["settings-panel", "privacy", "ai-consent"] },
    ],
  },
  {
    path: "src/components/settings/android-app-setting.tsx",
    summary: "仅在安卓 App 内显示的设置项：客户端版显示服务器地址与「更换服务器」按钮，单机版说明数据保存在本机；桥接接口由客户端注入，服务端渲染时视为不存在以避免水合不一致。",
    tags: ["component", "settings-panel", "android", "platform-specific"],
    complexity: "simple",
    languageNotes: "通过 useSyncExternalStore 订阅安卓客户端注入的桥接对象，服务端渲染返回 null，保证水合一致。",
    functions: [
      { name: "AndroidAppSetting", range: [13, 37], exported: true, complexity: "simple",
        summary: "安卓 App 面板：经 getAndroidAppBridge 读取注入的桥接对象，按客户端版/单机版渲染服务器信息或本机存储说明。",
        tags: ["settings-panel", "android", "platform-specific"],
        calls: ["function:src/lib/android-app.ts:getAndroidAppBridge"] },
    ],
  },
  {
    path: "src/components/settings/cnm-tag-import-settings.tsx",
    summary: "管理员导入人教版课标知识点标签体系（cn-math-taxonomy，约 3000 个知识点）的面板：显示已导入数量与数据来源链接，导入后创建错题本时可选择该标签体系。",
    tags: ["component", "settings-panel", "admin", "tag-import"],
    complexity: "moderate",
    functions: [
      { name: "CnmTagImportSettings", range: [18, 109], exported: true, complexity: "moderate",
        summary: "CNM 标签导入面板：打开时加载已导入知识点数量，管理员确认后调用导入接口（预留较长超时），完成后刷新计数。",
        tags: ["settings-panel", "admin", "tag-import"] },
    ],
  },
  {
    path: "src/components/settings/danger-zone-settings.tsx",
    summary: "危险操作面板：清空练习记录与错题；管理员可重置系统标签和初始化系统，最高危操作需输入 RESET 二次确认，成功后按需刷新页面。",
    tags: ["component", "settings-panel", "admin", "dangerous-actions"],
    complexity: "moderate",
    functions: [
      { name: "ActionCard", range: [33, 52], exported: false, complexity: "simple",
        summary: "危险操作卡片：统一展示标题、描述与警示色调，按钮触发操作并支持忙碌状态禁用。",
        tags: ["card", "ui-display", "dangerous-actions"] },
      { name: "DangerZoneSettings", range: [55, 154], exported: true, complexity: "moderate",
        summary: "危险区面板：编排清空练习记录、清空错题等操作卡片，管理员额外获得重置系统标签与初始化系统（需输入 RESET 确认），操作成功后提示并按需刷新。",
        tags: ["settings-panel", "admin", "dangerous-actions"] },
    ],
  },
  {
    path: "src/components/settings/data-backup-settings.tsx",
    summary: "数据备份面板：导出、导入 JSON 备份（新版为 gzip 压缩）；导入前校验体积上限并识别来自其他账号的备份，导入以后台任务执行并可恢复进度；管理员可导出、导入全部用户数据。",
    tags: ["component", "settings-panel", "backup", "import-export", "background-task"],
    complexity: "complex",
    functions: [
      { name: "formatImportResult", range: [26, 36], exported: false, complexity: "simple",
        summary: "把导入结果统计对象格式化为可读文本，逐项列出各数据类型的导入条数。",
        tags: ["utility", "formatting", "backup"] },
      { name: "DataBackupSettings", range: [39, 238], exported: true, complexity: "complex",
        summary: "备份面板逻辑：downloadFile 导出个人或全部数据，选文件后本地解压与体积校验、比对备份账号，导入经后台任务执行（useRunningTask 恢复进度），完成后格式化结果并刷新页面。",
        tags: ["settings-panel", "backup", "import-export", "background-task"],
        calls: ["function:src/lib/download-file.ts:downloadFile", "function:src/lib/hooks/use-running-task.ts:useRunningTask"] },
    ],
  },
  {
    path: "src/components/settings/debug-log-settings.tsx",
    summary: "管理员调试日志面板：开关调试模式、开启期间定时刷新已记录条数与状态，支持导出日志文件或清空记录。",
    tags: ["component", "settings-panel", "admin", "debug-log"],
    complexity: "moderate",
    functions: [
      { name: "DebugLogSettings", range: [22, 126], exported: true, complexity: "moderate",
        summary: "调试日志面板：加载调试状态，开关调试模式，定时刷新条数，导出日志文件（用户取消保存时不提示成功）或清空日志。",
        tags: ["settings-panel", "admin", "debug-log"],
        calls: ["function:src/lib/date-time.ts:formatDateTime", "function:src/lib/download-file.ts:downloadFile"] },
    ],
  },
  {
    path: "src/components/settings/delete-account-settings.tsx",
    summary: "注销账号面板：普通用户输入密码确认后永久删除账号及全部数据；管理员只显示不可注销的说明。",
    tags: ["component", "settings-panel", "account", "dangerous-actions"],
    complexity: "moderate",
    functions: [
      { name: "DeleteAccountSettings", range: [21, 103], exported: true, complexity: "moderate",
        summary: "注销账号流程：对话框内要求输入密码，确认后调用注销接口永久删除账号与数据，管理员看到禁止注销的提示。",
        tags: ["settings-panel", "account", "dangerous-actions"] },
    ],
  },
  {
    path: "src/components/settings/mobile-nav-preference-setting.tsx",
    summary: "手机底部导航偏好设置：选择底部导航栏第 4 个入口的功能，保存到当前账号，失败时恢复原值并记录日志。",
    tags: ["component", "settings-panel", "mobile-nav", "user-preference"],
    complexity: "simple",
    functions: [
      { name: "MobileNavPreferenceSetting", range: [13, 53], exported: true, complexity: "simple",
        summary: "底部导航第 4 入口下拉选择：读取当前偏好，变更即保存并更新 MobileNav 上下文，保存失败回滚选择并记录日志。",
        tags: ["settings-panel", "mobile-nav", "user-preference"],
        calls: ["function:src/contexts/MobileNavContext.tsx:useMobileNav"] },
    ],
  },
  {
    path: "src/components/settings/paper-group-settings.tsx",
    summary: "卷别分组管理面板：列出全部分组及使用数量，支持新增、重命名、删除与停用启用，操作后失效缓存并重新拉取。",
    tags: ["component", "settings-panel", "crud", "exam-paper"],
    complexity: "moderate",
    functions: [
      { name: "PaperGroupSettings", range: [16, 187], exported: true, complexity: "complex",
        summary: "卷别分组 CRUD：usePaperGroups 拉取分组与使用计数，行内编辑名称、新增分组、删除（二次确认）与停用启用，操作后刷新缓存。",
        tags: ["settings-panel", "crud", "exam-paper"],
        calls: ["function:src/lib/hooks/use-paper-groups.ts:usePaperGroups"] },
    ],
  },
  {
    path: "src/components/settings/question-grade-setting.tsx",
    summary: "题目年级设置面板：选择题目的年级识别模式（固定年级或 AI 识别）与固定年级学期，每个账户独立保存。",
    tags: ["component", "settings-panel", "user-preference", "grade"],
    complexity: "moderate",
    functions: [
      { name: "QuestionGradeSetting", range: [21, 104], exported: true, complexity: "moderate",
        summary: "年级偏好设置：加载账户当前的识别模式与固定年级学期，用 GradeSemesterSelect 选择后与模式一起提交保存。",
        tags: ["settings-panel", "user-preference", "grade"] },
    ],
  },
];

// ── 构建节点与边 ──────────────────────────────────────────────────────────
const nodes = [];
const edges = [];
const nodeIds = new Set();
const errors = [];

for (const f of FILES) {
  const base = f.path.split("/").pop();
  const fileId = `file:${f.path}`;
  if (nodeIds.has(fileId)) errors.push(`duplicate node ${fileId}`);
  nodeIds.add(fileId);
  const fileNode = { id: fileId, type: "file", name: base, filePath: f.path, summary: f.summary, tags: f.tags, complexity: f.complexity };
  if (f.languageNotes) fileNode.languageNotes = f.languageNotes;
  nodes.push(fileNode);

  for (const fn of f.functions) {
    const fnId = `function:${f.path}:${fn.name}`;
    if (nodeIds.has(fnId)) errors.push(`duplicate node ${fnId}`);
    nodeIds.add(fnId);
    nodes.push({ id: fnId, type: "function", name: fn.name, filePath: f.path, lineRange: fn.range, summary: fn.summary, tags: fn.tags, complexity: fn.complexity });
    edges.push({ source: fileId, target: fnId, type: "contains", direction: "forward", weight: 1.0 });
    if (fn.exported) edges.push({ source: fileId, target: fnId, type: "exports", direction: "forward", weight: 0.8 });
    for (const t of fn.calls || []) edges.push({ source: fnId, target: t, type: "calls", direction: "forward", weight: 0.8 });
  }
}

// imports 边：与 batchImportData 1:1
let importTotal = 0;
for (const f of FILES) {
  const list = batchImportData[f.path] || [];
  for (const dep of list) {
    edges.push({ source: `file:${f.path}`, target: `file:${dep}`, type: "imports", direction: "forward", weight: 0.7 });
    importTotal++;
  }
}
const expectedImports = Object.values(batchImportData).reduce((a, b) => a + b.length, 0);
if (importTotal !== expectedImports) errors.push(`imports count mismatch: ${importTotal} vs ${expectedImports}`);

// ── 校验 calls 目标是否在 neighborMap 符号中 ────────────────────────────────
for (const e of edges.filter((x) => x.type === "calls")) {
  const srcFile = e.source.replace(/^function:/, "").split(":")[0];
  const m = e.target.match(/^function:(.+):([^:]+)$/);
  const ok = (neighborMap[srcFile] || []).some((n) => n.path === m[1] && n.symbols.includes(m[2]));
  if (!ok) errors.push(`calls target not in neighborMap: ${e.source} -> ${e.target}`);
}
// 自环检查
for (const e of edges) if (e.source === e.target) errors.push(`self edge: ${e.source}`);

// ── 拆分 part 并写文件 ─────────────────────────────────────────────────────
const sortedPaths = FILES.map((f) => f.path).sort();
const parts = 3;
const perPart = Math.ceil(sortedPaths.length / parts);
const partOf = {};
sortedPaths.forEach((p, i) => { partOf[p] = Math.floor(i / perPart) + 1; });

function fileOfNode(n) { return n.filePath; }
function fileOfEdgeSource(e) {
  const s = e.source;
  if (s.startsWith("file:")) return s.slice(5);
  if (s.startsWith("function:")) return s.slice(9).split(":")[0];
  return null;
}

const partData = { 1: { nodes: [], edges: [] }, 2: { nodes: [], edges: [] }, 3: { nodes: [], edges: [] } };
for (const n of nodes) partData[partOf[fileOfNode(n)]].nodes.push(n);
for (const e of edges) partData[partOf[fileOfEdgeSource(e)]].edges.push(e);

// part 级边目标校验
const neighborFilePaths = new Set();
const neighborSymbols = new Map(); // path -> Set(symbols)
for (const arr of Object.values(neighborMap)) for (const n of arr) {
  neighborFilePaths.add(n.path);
  if (!neighborSymbols.has(n.path)) neighborSymbols.set(n.path, new Set());
  for (const s of n.symbols) neighborSymbols.get(n.path).add(s);
}
const importTargets = new Set(Object.values(batchImportData).flat());

for (const k of [1, 2, 3]) {
  const ids = new Set(partData[k].nodes.map((n) => n.id));
  for (const e of partData[k].edges) {
    for (const ref of [e.source, e.target]) {
      if (ids.has(ref)) continue;
      if (ref.startsWith("file:") && (importTargets.has(ref.slice(5)) || neighborFilePaths.has(ref.slice(5)))) continue;
      const m = ref.match(/^function:(.+):([^:]+)$/);
      if (m && neighborSymbols.get(m[1])?.has(m[2])) continue;
      errors.push(`part${k} unresolved ref: ${ref}`);
    }
  }
  fs.writeFileSync(`${UA}/intermediate/batch-10-part-${k}.json`, JSON.stringify(partData[k], null, 2));
  console.log(`part${k}: nodes=${partData[k].nodes.length} edges=${partData[k].edges.length}`);
}

console.log(`TOTAL nodes=${nodes.length} edges=${edges.length} imports=${importTotal}`);
if (errors.length) { console.error("ERRORS:\n" + errors.join("\n")); process.exit(1); }
console.log("VALIDATION_OK");
