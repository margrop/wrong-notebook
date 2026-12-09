const fs = require('fs');
const ROOT = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook';
const input = JSON.parse(fs.readFileSync(ROOT + '/.ua/tmp/batch-input-6.json', 'utf8'));
const importData = input.batchImportData;

// [path, summary, tags, complexity, languageNotes?, functions[{name,range,summary,tags,complexity}], calls[[libpath,symbol]]]
const F = [];
function file(path, summary, tags, complexity, notes, fns, calls) {
  F.push({ path, summary, tags, complexity, notes, fns: fns || [], calls: calls || [] });
}

file('src/app/api/mcp/route.ts',
  'MCP Streamable HTTP 端点（无状态）：校验 Bearer/x-api-key 密钥后，为每个 JSON-RPC 请求创建独立的 MCP server 与传输实例并返回 JSON 响应。',
  ['api-handler', 'mcp', 'streamable-http', 'authentication'], 'moderate',
  '通过 force-dynamic 禁用路由缓存；GET/DELETE 返回 405 以符合无状态 Streamable HTTP 语义。',
  [
    { name: 'mcpHttpError', range: [15, 27], summary: '构造 HTTP 层的 JSON-RPC 错误响应（鉴权失败或配置错误时使用）。', tags: ['utility', 'json-rpc', 'error-handling'], complexity: 'simple' },
    { name: 'POST', range: [48, 70], summary: '处理 MCP JSON-RPC 请求：补齐 Accept 头、鉴权 API key、创建 server/transport 并返回响应。', tags: ['route-handler', 'mcp', 'authentication'], complexity: 'moderate' },
    { name: 'GET', range: [73, 77], summary: '无状态端点不提供 GET SSE 流，返回 405 JSON-RPC 错误提示客户端改用 POST。', tags: ['route-handler', 'mcp', 'error-handling'], complexity: 'simple' },
    { name: 'DELETE', range: [80, 84], summary: '无状态端点没有可终止的会话，返回 405 JSON-RPC 错误。', tags: ['route-handler', 'mcp', 'error-handling'], complexity: 'simple' },
  ],
  [['src/lib/mcp/auth.ts', 'authenticateMcpRequest'], ['src/lib/mcp/server.ts', 'createMcpServer']]);

file('src/app/api/minimax-code/checkin/route.ts',
  'POST /api/minimax-code/checkin：管理员手动触发一次 MiniMax Code 签到，?site=global 切换国际站，返回签到记录。',
  ['api-handler', 'minimax', '签到', 'admin-only'], 'simple', null, [],
  [['src/lib/minimax-code/checkin.ts', 'runCheckin'], ['src/lib/minimax-code/constants.ts', 'resolveMiniMaxCodeSite']]);

file('src/app/api/minimax-code/login/route.ts',
  'MiniMax Code 网页登录端点：POST 发起 OAuth 设备码登录并返回授权地址，GET 轮询一次授权结果，仅管理员可用。',
  ['api-handler', 'oauth', 'minimax', '登录'], 'simple', null, [],
  [['src/lib/minimax-code/auth.ts', 'startLogin'], ['src/lib/minimax-code/auth.ts', 'pollLogin'], ['src/lib/minimax-code/constants.ts', 'resolveMiniMaxCodeSite']]);

file('src/app/api/notebooks/[id]/retag/route.ts',
  '错题本批量重新生成知识点：GET 查询后台 retag 任务进度，POST 校验 AI 额度与任务占用后启动后台重新打标任务。',
  ['api-handler', '知识点标签', 'background-task', '批量操作'], 'moderate', null,
  [
    { name: 'handleGet', range: [24, 35], summary: '按错题本 ID 查询进行中的批量 retag 任务进度，错题本不存在时返回 404。', tags: ['route-handler', 'polling', 'background-task'], complexity: 'simple' },
    { name: 'handlePost', range: [50, 80], summary: '启动错题本批量 retag：校验归属、占用后台任务槽位、扣减 AI 额度后调用 startRetagJob。', tags: ['route-handler', 'ai-quota', 'background-task'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'notFound'], ['src/lib/tags/retag.ts', 'getRetagJob'], ['src/lib/background-tasks.ts', 'reserveBackgroundTask'], ['src/lib/api-errors.ts', 'taskAlreadyRunning'], ['src/lib/background-tasks.ts', 'findRunningTask'], ['src/lib/ai-quota.ts', 'consumeAiQuota'], ['src/lib/tags/retag.ts', 'startRetagJob']]);

file('src/app/api/notebooks/[id]/route.ts',
  '单个错题本的增删改查路由：GET 返回错题本详情，PUT 经 zod schema 校验更新信息，DELETE 删除错题本，均校验归属权。',
  ['api-handler', 'crud', '错题本', '鉴权'], 'moderate', null,
  [
    { name: 'handleGet', range: [17, 44], summary: '读取单个错题本详情（含标签与统计信息），无权限或不存在时返回错误。', tags: ['route-handler', 'crud', '错题本'], complexity: 'moderate' },
    { name: 'handlePut', range: [59, 99], summary: '用 updateNotebookSchema 校验请求体后更新错题本字段并返回最新数据。', tags: ['route-handler', 'validation', 'crud'], complexity: 'moderate' },
    { name: 'handleDelete', range: [114, 150], summary: '校验归属后删除错题本及其关联数据，记录删除日志。', tags: ['route-handler', 'crud', 'deletion'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'notFound'], ['src/lib/api-errors.ts', 'forbidden'], ['src/lib/api-errors.ts', 'badRequest']]);

file('src/app/api/notebooks/route.ts',
  '错题本列表与创建路由：GET 返回用户全部错题本及统计，POST 创建新错题本并校验学段/学科范围定义。',
  ['api-handler', 'crud', '错题本', 'validation'], 'moderate', null,
  [
    { name: 'handleGet', range: [16, 72], summary: '聚合用户错题本列表，附带题数、标签数等统计信息返回。', tags: ['route-handler', 'aggregation', '错题本'], complexity: 'moderate' },
    { name: 'handlePost', range: [87, 132], summary: '用 createNotebookSchema 校验并创建错题本，重名时返回 conflict。', tags: ['route-handler', 'validation', 'crud'], complexity: 'moderate' },
  ],
  [['src/lib/notebook-scope.ts', 'stageFromEducationStage'], ['src/lib/api-errors.ts', 'badRequest'], ['src/lib/api-errors.ts', 'conflict']]);

file('src/app/api/openclaw/batch-upload/route.ts',
  'Openclaw 批量图片上传接口：支持 API Key 或用户名密码双模式认证与 IP 限流，校验图片后调用 Openclaw agent 识别题目并逐题保存为错题，全程记录后台任务进度。',
  ['api-handler', '批量上传', 'ai-recognition', 'openclaw', 'background-task'], 'complex',
  '认证模式由 OPENCLAW_AUTH_MODE 环境变量切换；API Key 比对使用 timingSafeEqual 防时序攻击。',
  [
    { name: 'POST', range: [52, 352], summary: '批量上传主流程：限流、认证、请求体与图片校验、逐图调用 Openclaw agent 识别、按 schema 解析后 saveQuestion 入库并跟踪后台任务。', tags: ['route-handler', 'authentication', 'ai-recognition', 'batch'], complexity: 'complex' },
  ],
  [['src/lib/rate-limit.ts', 'getClientIp'], ['src/lib/api-errors.ts', 'tooManyRequests'], ['src/lib/request-body.ts', 'readJsonBody'], ['src/lib/api-errors.ts', 'badRequest'], ['src/lib/api-errors.ts', 'createErrorResponse'], ['src/lib/background-tasks.ts', 'startBackgroundTask'], ['src/lib/openclaw/image-validation.ts', 'validateImage'], ['src/lib/openclaw/agent-client.ts', 'callOpenclawAgent'], ['src/lib/ai/schema.ts', 'parseDifficultyStars'], ['src/lib/question/question-save.ts', 'saveQuestion'], ['src/lib/ai-limit-message.ts', 'isAiRejectionCode'], ['src/lib/error-message.ts', 'getErrorMessage']]);

file('src/app/api/paper-groups/[id]/route.ts',
  '试卷分组单组操作：PATCH 重命名/排序/切换启用，DELETE 删除分组——组内有错题时返回 409 或按 clear/migrateTo 参数清空、迁移后再删除，系统默认分组禁止删除。',
  ['api-handler', '试卷分组', 'crud'], 'moderate', null,
  [
    { name: 'handlePatch', range: [19, 53], summary: '校验归属与 zod 字段后更新试卷分组的名称、顺序与启用状态。', tags: ['route-handler', 'validation', 'crud'], complexity: 'moderate' },
    { name: 'handleDelete', range: [57, 96], summary: '删除试卷分组：默认分组拒绝，有错题时依据 clear/migrateTo 参数处置关联错题后删除。', tags: ['route-handler', 'deletion', '试卷分组'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'notFound'], ['src/lib/api-errors.ts', 'validationError'], ['src/lib/api-errors.ts', 'badRequest']]);

file('src/app/api/paper-groups/route.ts',
  '试卷分组列表与创建：GET 返回用户分组及题数统计，POST 经 db 写队列串行化创建分组以避免排序冲突。',
  ['api-handler', '试卷分组', 'serialization'], 'moderate', null,
  [
    { name: 'handlePost', range: [26, 61], summary: '校验名称后在 serializeWrite 事务中创建试卷分组并维护排序。', tags: ['route-handler', 'validation', 'serialization'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'validationError'], ['src/lib/db-write-queue.ts', 'serializeWrite']]);

file('src/app/api/practice/generate/route.ts',
  '举一反三生成路由：GET 读取某错题最近一次生成的练习题，POST 预留后台任务并校验 AI 额度后，从题库选题或调用 AI 生成变式题目并序列化写入练习记录。',
  ['api-handler', '举一反三', 'ai-generation', 'background-task'], 'complex', null,
  [
    { name: 'handleGet', range: [25, 45], summary: '按 errorItemId 读取最近一次举一反三生成结果，没有时返回 { practice: null }。', tags: ['route-handler', 'practice', 'cache-read'], complexity: 'simple' },
    { name: 'handlePostInner', range: [49, 225], summary: '生成举一反三核心流程：占位后台任务、扣减 AI 额度、优先题库选题、调用 AI 生成、序列化写练习记录并保存最近一次生成缓存。', tags: ['route-handler', 'ai-generation', 'background-task', 'serialization'], complexity: 'complex' },
  ],
  [['src/lib/api-errors.ts', 'notFound'], ['src/lib/last-practice.ts', 'parseLastPractice'], ['src/lib/api-errors.ts', 'internalError'], ['src/lib/api-errors.ts', 'badRequest'], ['src/lib/background-tasks.ts', 'reserveBackgroundTask'], ['src/lib/background-tasks.ts', 'describeQuestion'], ['src/lib/api-errors.ts', 'taskAlreadyRunning'], ['src/lib/background-tasks.ts', 'findRunningTask'], ['src/lib/background-tasks.ts', 'runReservedTask'], ['src/lib/question-bank/selection.ts', 'selectBankQuestion'], ['src/lib/db-write-queue.ts', 'serializeWrite'], ['src/lib/ai-quota.ts', 'consumeAiQuota'], ['src/lib/ai/index.ts', 'getAIService'], ['src/lib/db-write-queue.ts', 'runSerializedTransaction'], ['src/lib/last-practice.ts', 'serializeLastPractice']]);

file('src/app/api/practice/grade/route.ts',
  'POST /api/practice/grade：由 AI 对照服务端暂存的最近一次举一反三题目与标准答案判定学生作答，不信任客户端传入的答案，并记录练习判分遥测。',
  ['api-handler', 'ai-grading', 'practice', 'telemetry'], 'moderate', null,
  [
    { name: 'handlePost', range: [28, 72], summary: '解析上次练习缓存取出标准答案，校验额度后调用 AI 判分并上报 trackPracticeGrading。', tags: ['route-handler', 'ai-grading', 'ai-quota'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'validationError'], ['src/lib/last-practice.ts', 'parseLastPractice'], ['src/lib/api-errors.ts', 'notFound'], ['src/lib/ai-quota.ts', 'consumeAiQuota'], ['src/lib/telemetry/events.ts', 'trackPracticeGrading'], ['src/lib/ai/index.ts', 'getAIService'], ['src/lib/api-errors.ts', 'internalError']]);

file('src/app/api/practice/questions/[id]/route.ts',
  '单条历史练习题操作：GET 读取题干、答案与作答记录用于重复练习，DELETE 删除自己保存的练习题（作答记录由数据库级联保留）。',
  ['api-handler', 'practice', 'crud'], 'moderate', null, [],
  []);

file('src/app/api/practice/questions/route.ts',
  'GET /api/practice/questions：返回当前用户已生成的智能练习历史题目，支持按错题本、知识点、难度与作答状态筛选。',
  ['api-handler', 'practice', 'filtering', 'pagination'], 'moderate', null, [],
  []);

file('src/app/api/practice/record/[id]/route.ts',
  'DELETE /api/practice/record/:id：删除一条举一反三作答记录（用于更正误录结果），并重新评估原题的掌握概率。',
  ['api-handler', 'practice', 'mastery'], 'simple', null,
  [
    { name: 'handleDelete', range: [17, 35], summary: '删除指定练习记录后调用 scheduleMasteryEvaluation 触发掌握度重估。', tags: ['route-handler', 'deletion', 'mastery'], complexity: 'simple' },
  ],
  [['src/lib/api-errors.ts', 'notFound'], ['src/lib/mastery.ts', 'scheduleMasteryEvaluation']]);

file('src/app/api/practice/record/route.ts',
  'POST /api/practice/record：录入一次练习作答，zod 校验（含 SVG 图形清洗），支持 practice/manual/review 三种来源，可补写错题题干、答案与解析，并调度掌握度评估。',
  ['api-handler', 'practice', 'validation', 'mastery'], 'moderate', null,
  [
    { name: 'handlePost', range: [31, 130], summary: '校验作答记录字段、清洗 figureSvg、按来源写入或补建错题内容，更新练习结果并触发掌握度重估。', tags: ['route-handler', 'validation', 'mastery'], complexity: 'complex' },
  ],
  [['src/lib/api-errors.ts', 'validationError'], ['src/lib/figure-svg.ts', 'sanitizeFigureSvg'], ['src/lib/api-errors.ts', 'notFound'], ['src/lib/mastery-status.ts', 'masteryLevelOf'], ['src/lib/mastery.ts', 'scheduleMasteryEvaluation'], ['src/lib/api-errors.ts', 'internalError']]);

file('src/app/api/question-banks/[id]/route.ts',
  '题库详情与维护路由：GET 返回题库信息及按关键词、年级、知识点分页的题目列表；PATCH 重命名或修改说明；DELETE 删除题库与全部题目（仅管理员，已生成的错题不受影响）。',
  ['api-handler', 'question-bank', 'crud', 'admin-only'], 'moderate', null,
  [
    { name: 'toSummary', range: [22, 41], summary: '把题库数据库行映射为对外摘要 DTO（含题目数等统计字段）。', tags: ['utility', 'serialization', 'question-bank'], complexity: 'simple' },
  ],
  []);

file('src/app/api/question-banks/route.ts',
  '全站共享真题库 API：GET 列出题库摘要，POST 供管理员导入题库包文件（解析校验后经 importQuestionBank 入库，可选同时写入自己的错题本）。',
  ['api-handler', 'question-bank', 'import', 'admin-only'], 'moderate', null,
  [
    { name: 'toSummary', range: [17, 36], summary: '把题库行转换为摘要 DTO，统一列表与详情返回结构。', tags: ['utility', 'serialization', 'question-bank'], complexity: 'simple' },
    { name: 'handleGet', range: [39, 53], summary: '查询全站题库列表及题目统计，返回摘要数组。', tags: ['route-handler', 'question-bank', 'listing'], complexity: 'simple' },
    { name: 'handlePost', range: [56, 94], summary: '管理员导入题库包：限制体积、parseBankFile 解析校验、importQuestionBank 事务入库，重名返回 conflict。', tags: ['route-handler', 'import', 'validation'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'internalError'], ['src/lib/api-errors.ts', 'badRequest'], ['src/lib/question-bank/format.ts', 'parseBankFile'], ['src/lib/question-bank/import.ts', 'importQuestionBank'], ['src/lib/api-errors.ts', 'conflict']]);

file('src/app/api/reanswer/route.ts',
  'AI 重新作答接口：读取限大的请求体并校验，扣减 AI 额度、解析年级与候选知识点标签后调用 AI 重新解答错题，记录遥测并支持可恢复响应取回。',
  ['api-handler', 'ai-reanswer', 'ai-quota', 'recoverable-response'], 'moderate', null,
  [
    { name: 'handlePost', range: [22, 99], summary: '重答主流程：reanswerBodySchema 校验、消耗额度、解析错题本范围与候选标签、调用 AI reanswer 并跟踪后台任务与遥测。', tags: ['route-handler', 'ai-reanswer', 'validation'], complexity: 'moderate' },
  ],
  [['src/lib/request-body.ts', 'readJsonBody'], ['src/lib/api-errors.ts', 'badRequest'], ['src/lib/ai/tag-service.ts', 'getNotebookCandidateTags'], ['src/lib/notebook-scope.ts', 'resolveNotebookScope'], ['src/lib/ai-quota.ts', 'consumeAiQuota'], ['src/lib/ai/index.ts', 'getAIService'], ['src/lib/question/question-grade.ts', 'getFixedQuestionGrade'], ['src/lib/config/index.ts', 'getAppTimeZone'], ['src/lib/background-tasks.ts', 'trackBackgroundTask'], ['src/lib/background-tasks.ts', 'describeQuestion'], ['src/lib/telemetry/events.ts', 'trackReanswer'], ['src/lib/question/question-grade.ts', 'resolveQuestionGrade'], ['src/lib/api-errors.ts', 'reportApiError'], ['src/lib/api-errors.ts', 'createErrorResponse']]);

file('src/app/api/register/route.ts',
  '用户注册接口：检查配置是否开放注册、按 IP 限流、zod 校验邮箱与密码后以 bcrypt 哈希创建用户。',
  ['api-handler', 'registration', 'authentication', 'rate-limit'], 'moderate', null,
  [
    { name: 'POST', range: [18, 79], summary: '注册主流程：allowRegistration 开关、registerIpLimiter 限流、字段校验、查重后哈希密码写入用户。', tags: ['route-handler', 'registration', 'validation'], complexity: 'moderate' },
  ],
  [['src/lib/config/index.ts', 'getAppConfig'], ['src/lib/rate-limit.ts', 'getClientIp'], ['src/lib/api-errors.ts', 'tooManyRequests'], ['src/lib/api-errors.ts', 'validationError']]);

file('src/app/api/register/status/route.ts',
  'GET /api/register/status：返回是否开放注册、是否已创建管理员，供登录/注册页判断展示初始化链接提示。',
  ['api-handler', 'registration', 'status'], 'simple', null,
  [
    { name: 'GET', range: [6, 12], summary: '读取应用配置与初始化状态，返回 allowRegistration 与 initialized 标志。', tags: ['route-handler', 'status'], complexity: 'simple' },
  ],
  [['src/lib/config/index.ts', 'getAppConfig'], ['src/lib/initialization.ts', 'isInitialized']]);

file('src/app/api/requests/[id]/route.ts',
  'GET /api/requests/:id：按请求 ID 取回被浏览器中断的耗时请求结果，返回 { state: running } 或 { state: done, status, body }，未命中或过期返回 404。',
  ['api-handler', 'recoverable-response', 'polling'], 'simple', null, [],
  [['src/lib/recoverable-response.ts', 'parseRequestId'], ['src/lib/recoverable-response.ts', 'getStoredResponse'], ['src/lib/api-errors.ts', 'notFound']]);

file('src/app/api/review/due/route.ts',
  '今日待复习列表：基于作答历史与间隔复习计划推算到期错题，最早到期排前，支持分页与学科筛选，并附掌握度状态。',
  ['api-handler', 'review', 'spaced-repetition', 'pagination'], 'moderate', null,
  [
    { name: 'handleGet', range: [22, 106], summary: '解析复习到期查询参数，结合 getReviewPlan/isReviewDue 与掌握度阈值筛选到期错题并分页返回。', tags: ['route-handler', 'review', 'filtering'], complexity: 'moderate' },
  ],
  [['src/lib/api-errors.ts', 'badRequest'], ['src/lib/config/index.ts', 'getAppTimeZone'], ['src/lib/mastery.ts', 'getMasteryThreshold'], ['src/lib/review-schedule.ts', 'getReviewPlan'], ['src/lib/review-schedule.ts', 'isReviewDue'], ['src/lib/mastery-status.ts', 'masteryStatusOf'], ['src/lib/api-errors.ts', 'internalError']]);

file('src/app/api/setup/route.ts',
  '安装向导状态路由：GET 判断是否需进入向导（未完成且无任何错题本，旧实例升级不打扰），POST 标记向导完成或跳过后不再自动进入。',
  ['api-handler', 'setup', 'onboarding', 'admin-only'], 'simple', null,
  [
    { name: 'handlePost', range: [33, 43], summary: '写入 setupCompletedAt 到应用配置，记录向导完成日志并返回时间戳。', tags: ['route-handler', 'setup', 'configuration'], complexity: 'simple' },
  ],
  [['src/lib/config/index.ts', 'updateAppConfig'], ['src/lib/api-errors.ts', 'internalError']]);

file('src/app/api/stats/activity/route.ts',
  '学习活跃热力图统计：按用户时区聚合最近 26 周的每日作答量（练习题与错题复习），并用 computeStreaks 计算当前与最长连续学习天数。',
  ['api-handler', 'statistics', 'heatmap', 'streak'], 'moderate', null, [],
  []);

file('src/app/api/stats/practice/clear/route.ts',
  'DELETE /api/stats/practice/clear：清空当前用户全部练习作答记录，用于重置练习统计数据。',
  ['api-handler', 'statistics', 'cleanup'], 'simple', null, [],
  []);

file('src/app/api/stats/practice/route.ts',
  '练习统计路由：按时间范围与粒度聚合已作答/答对数量与正确率，支持学科筛选，兼容 result 为空的旧记录按 isCorrect 判断。',
  ['api-handler', 'statistics', 'practice', 'aggregation'], 'moderate', null, [],
  []);

file('src/app/api/stats/repeated-mistakes/route.ts',
  '重复错题统计：聚合选定范围内多次答错的错题，返回题干预览、错误次数与掌握状态，按重复错误次数排序。',
  ['api-handler', 'statistics', 'repeated-mistakes'], 'moderate', null, [],
  []);

file('src/app/api/stats/weak-tags/route.ts',
  '薄弱知识点排行：按（学科、体系、标签名）聚合错题与答错记录，用 buildWeakTags 计算排行取前 10，时间口径与 /api/analytics 一致。',
  ['api-handler', 'statistics', 'weak-tags', 'aggregation'], 'moderate', null, [],
  []);

file('src/app/api/tags/route.ts',
  '知识点标签 API：GET 按学科/标签体系返回构建好的标签树（buildTagTree），POST 创建自定义标签，DELETE 删除自定义标签。',
  ['api-handler', 'tags', 'crud', 'tree-structure'], 'complex', null,
  [
    { name: 'buildTagTree', range: [29, 55], summary: '把扁平标签行按父子关系组装成嵌套标签树。', tags: ['utility', 'tree-structure', 'tags'], complexity: 'moderate' },
    { name: 'handleGet', range: [65, 135], summary: '按 subject/tagSet 查询标签并构建树返回，支持 includeStats 等查询参数。', tags: ['route-handler', 'tags', 'tree-structure'], complexity: 'moderate' },
    { name: 'handlePost', range: [151, 208], summary: '用 createTagSchema 校验后创建用户自定义标签，处理重名与父节点校验。', tags: ['route-handler', 'validation', 'tags'], complexity: 'moderate' },
    { name: 'handleDelete', range: [224, 250], summary: '按 deleteTagQuerySchema 校验后删除自定义标签并清理引用。', tags: ['route-handler', 'deletion', 'tags'], complexity: 'moderate' },
  ],
  []);

file('src/app/api/tags/stats/route.ts',
  'GET /api/tags/stats：统计当前用户标签使用频率，按标签体系+学科+标签名分组，传 tagSet 时仅统计该体系。',
  ['api-handler', 'tags', 'statistics', 'aggregation'], 'moderate', null,
  [
    { name: 'handleGet', range: [18, 66], summary: '聚合错题的标签使用次数并分组排序，返回各体系的标签使用频率。', tags: ['route-handler', 'aggregation', 'tags'], complexity: 'moderate' },
  ],
  []);

file('src/app/api/tags/suggestions/route.ts',
  'GET /api/tags/suggestions：按搜索词、学科、学段从数据库 KnowledgeTag 表检索标签建议，同时包含系统标签与用户自定义标签。',
  ['api-handler', 'tags', 'search', 'suggestions'], 'moderate', null,
  [
    { name: 'GET', range: [20, 124], summary: '会话鉴权后解析 q/subject/stage 参数，组合系统标签与用户标签的候选查询并去重返回。', tags: ['route-handler', 'search', 'tags'], complexity: 'moderate' },
  ],
  []);

// ---- build nodes & edges ----
const nodes = [];
const edges = [];
const fileNodeIds = {};
for (const f of F) {
  const id = 'file:' + f.path;
  fileNodeIds[f.path] = id;
  const name = f.path.split('/').pop();
  const node = { id, type: 'file', name, filePath: f.path, summary: f.summary, tags: f.tags, complexity: f.complexity };
  if (f.notes) node.languageNotes = f.notes;
  nodes.push(node);
  // imports edges (1:1 from batchImportData)
  for (const target of importData[f.path] || []) {
    edges.push({ source: id, target: 'file:' + target, type: 'imports', direction: 'forward', weight: 0.7 });
  }
  // contains + exports edges
  for (const fn of f.fns) {
    const fid = 'function:' + f.path + ':' + fn.name;
    nodes.push({ id: fid, type: 'function', name: fn.name, filePath: f.path, lineRange: fn.range, summary: fn.summary, tags: fn.tags, complexity: fn.complexity });
    edges.push({ source: id, target: fid, type: 'contains', direction: 'forward', weight: 1.0 });
  }
  // exports edges only when the function name appears in the script exports list for this file
  const exportNames = new Set(extractExports(f.path));
  for (const fn of f.fns) {
    if (exportNames.has(fn.name)) {
      edges.push({ source: id, target: 'function:' + f.path + ':' + fn.name, type: 'exports', direction: 'forward', weight: 0.8 });
    }
  }
  // calls edges (deduped)
  const seen = new Set();
  for (const [p, s] of f.calls) {
    const key = p + '#' + s;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ source: id, target: 'function:' + p + ':' + s, type: 'calls', direction: 'forward', weight: 0.8 });
  }
}

function extractExports(path) {
  const r = JSON.parse(fs.readFileSync(ROOT + '/.ua/tmp/ua-file-extract-results-6.json', 'utf8'));
  const hit = r.results.find((x) => x.path === path);
  return (hit && hit.exports ? hit.exports : []).map((e) => e.name);
}

// ---- verify import self-check ----
let expectImports = 0;
for (const f of F) expectImports += (importData[f.path] || []).length;
const gotImports = edges.filter((e) => e.type === 'imports').length;
if (expectImports !== gotImports) { console.error('IMPORT MISMATCH', expectImports, gotImports); process.exit(1); }

// ---- partition ----
const paths = F.map((f) => f.path).sort();
const nodeCount = nodes.length, edgeCount = edges.length;
console.log('nodes', nodeCount, 'edges', edgeCount, 'imports', gotImports);

function nodesOf(path) { return new Set([fileNodeIds[path], ...F.find((f) => f.path === path).fns.map((fn) => 'function:' + path + ':' + fn.name)]); }

let parts = Math.ceil(Math.max(nodeCount / 60, edgeCount / 120));
// ensure sequential chunks respect caps (edge load varies); grow parts until every part fits
const out = ROOT + '/.ua/intermediate';
let chosen = null;
for (; parts <= 6; parts++) {
  const per = Math.ceil(paths.length / parts);
  const chunks = [];
  for (let i = 0; i < paths.length; i += per) chunks.push(paths.slice(i, i + per));
  let ok = true;
  for (const ch of chunks) {
    const ids = new Set();
    for (const p of ch) for (const n of nodesOf(p)) ids.add(n);
    const ec = edges.filter((e) => ids.has(e.source)).length;
    if (ids.size > 60 || ec > 120) { ok = false; break; }
  }
  if (ok) { chosen = chunks; break; }
}
if (!chosen) { console.error('could not partition'); process.exit(1); }
console.log('parts', chosen.length);

chosen.forEach((ch, k) => {
  const ids = new Set();
  for (const p of ch) for (const n of nodesOf(p)) ids.add(n);
  const pn = nodes.filter((n) => ids.has(n.id));
  const pe = edges.filter((e) => ids.has(e.source));
  const fname = chosen.length === 1 ? 'batch-6.json' : 'batch-6-part-' + (k + 1) + '.json';
  fs.writeFileSync(out + '/' + fname, JSON.stringify({ nodes: pn, edges: pe }, null, 2));
  console.log(fname, 'nodes', pn.length, 'edges', pe.length);
});

// ---- validation: all edge sources/targets resolvable ----
const allNodeIds = new Set(nodes.map((n) => n.id));
const neighborSymbols = new Set();
for (const list of Object.values(input.neighborMap)) for (const n of list) for (const s of n.symbols) neighborSymbols.add('function:' + n.path + ':' + s);
const importTargets = new Set();
for (const list of Object.values(importData)) for (const p of list) importTargets.add('file:' + p);
const batchPaths = new Set(F.map((f) => f.path));
let bad = 0;
for (const e of edges) {
  if (e.source === e.target) { console.error('self edge', e); bad++; continue; }
  const srcOk = allNodeIds.has(e.source);
  const tgtOk = allNodeIds.has(e.target) || importTargets.has(e.target) || neighborSymbols.has(e.target);
  if (!srcOk || !tgtOk) { console.error('BAD EDGE', e.source, e.type, e.target, srcOk, tgtOk); bad++; }
}
for (const n of nodes) { if (!n.filePath || !batchPaths.has(n.filePath)) { console.error('BAD NODE', n.id); bad++; } }
const ids = nodes.map((n) => n.id);
if (new Set(ids).size !== ids.length) { console.error('DUP NODE IDS'); bad++; }
console.log(bad === 0 ? 'VALIDATION OK' : 'VALIDATION ISSUES: ' + bad);
if (bad) process.exit(1);
