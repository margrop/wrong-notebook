// 生成 batch-1 知识图谱分片文件
import fs from "fs";
import path from "path";

const OUT_DIR = "D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/intermediate";
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------- 文件节点 ----------
const fileNodes = [
  { p: "scripts/migrate-error-tags.ts", summary: "数据迁移脚本：把错题的 knowledgePoints 文本字段迁移为结构化 KnowledgeTag 标签，按学科与年级查找或创建标签并重建关联。", tags: ["migration", "script", "tags", "data-migration"], complexity: "moderate" },
  { p: "scripts/migrate-tags.ts", summary: "数据迁移脚本：解析错题的知识点字符串并推断学科，为每条错题查找或创建知识点标签后批量建立关联，输出迁移进度统计。", tags: ["migration", "script", "tags", "data-migration"], complexity: "moderate" },
  { p: "scripts/test-ai-gemini.ts", summary: "手工测试脚本：验证 GeminiProvider 的举一反三生成与图片识别能力，从环境或测试图片读取输入并打印 JSON 结果。", tags: ["test", "script", "ai", "gemini"], complexity: "moderate" },
  { p: "scripts/test-ai-openai.ts", summary: "手工测试脚本：验证 OpenAIProvider 的举一反三生成与图片识别能力，支持从环境变量或配置文件读取 API 配置。", tags: ["test", "script", "ai", "openai"], complexity: "moderate" },
  { p: "scripts/test-grade-calc.ts", summary: "手工测试脚本：以多组用例验证 calculateGrade 在小学、初中等教育阶段及不同日期下的年级与学期计算结果。", tags: ["test", "script", "grade-calculation"], complexity: "moderate" },
  { p: "src/app/api/ai/test/route.ts", summary: "API 路由 POST /api/ai/test：对指定 AI 提供商（OpenAI/Gemini/Anthropic/Azure/MiniMax Coding/国产厂商预设）实际执行图片识别或举一反三调用来测试连通性，并把失败归类为配置类错误码返回诊断信息。", tags: ["api-handler", "ai", "connection-test", "validation"], complexity: "complex" },
  { p: "src/app/api/error-items/[id]/route.ts", summary: "API 路由：GET 获取单条错题详情（含标签、学科等关联数据），PUT 更新错题的题干、答案、错因、配图缩放对齐、难度星级与题型等字段，均经 withUser 鉴权并校验归属。", tags: ["api-handler", "crud", "error-items", "validation"], complexity: "moderate" },
  { p: "src/app/api/question-banks/[id]/questions/[qid]/route.ts", summary: "API 路由：PATCH/DELETE 供管理员修改或删除题库单题，POST 供用户把题库题目写入自己的错题本并返回保存结果或错误码。", tags: ["api-handler", "question-bank", "crud"], complexity: "moderate" },
  { p: "src/components/correction-editor.tsx", summary: "校对编辑器主组件：展示并编辑 AI 识别结果（题干、答案、错因、知识点标签、年级学期、卷别、GeoGebra 配图），加载错题本与用户偏好，处理重新解答请求与保存提交。", tags: ["component", "editor", "ai-review", "form"], complexity: "complex" },
  { p: "src/components/correction-editor/mistake-fields.tsx", summary: "校对编辑器的错因信息子组件：编辑错误答案文本（Markdown）、选择错因状态并填写错因分析。", tags: ["component", "form", "sub-component"], complexity: "moderate" },
  { p: "src/components/correction-editor/types.ts", summary: "校对编辑器类型定义：CorrectionDraft 在 AI 解析结果 ParsedQuestion 基础上扩展错题本、年级学期、卷别、题型与 GeoGebra 命令字段，以及 UpdateDraft 更新函数类型。", tags: ["type-definition", "editor", "types"], complexity: "simple" },
  { p: "src/lib/ai-limit-message.ts", summary: "AI 限额错误码与提示文案集合：定义 AI_DAILY_LIMIT、AI_QUOTA_INSUFFICIENT 等错误码的判断函数及中英文用户提示映射。", tags: ["utility", "ai", "error-messages", "i18n"], complexity: "simple" },
  { p: "src/lib/ai/anthropic-provider.ts", summary: "Anthropic (Claude) 提供商：创建官方或兼容端点的 SDK 客户端，实现 complete 传输（多模态图片块、按模型输出上限请求、用量统计与请求 ID 提取）并做错误归类。", tags: ["ai-provider", "anthropic", "service"], complexity: "moderate", languageNotes: "遵循项目约定：提供商只负责 complete 传输，业务方法统一在 BaseAIProvider 实现。" },
  { p: "src/lib/ai/azure-provider.ts", summary: "Azure OpenAI 提供商：继承 OpenAIProvider，仅覆写客户端创建与部署名/模型映射，把 endpoint、deployment 配置转换为 OpenAI 形态。", tags: ["ai-provider", "azure", "service"], complexity: "moderate", languageNotes: "通过继承复用 OpenAI 兼容通道，是提供商分层约定的典型示例。" },
  { p: "src/lib/ai/base-provider.ts", summary: "所有 AI 业务方法的统一抽象基类 BaseAIProvider：实现图片识别、举一反三、重新解答、GeoGebra 分析、掌握度评估、年级识别、判题、标签建议、配图绘制/审查/修复、SVG 动画与旁白、分题、LaTeX/文本修复等 20 余个业务流程，子类只需实现 complete 传输与错误处理。", tags: ["base-class", "ai", "orchestration", "template-method"], complexity: "complex", languageNotes: "模板方法模式：run/completeBeforeDeadline 统一超时与观测，业务流程与提供商传输解耦。" },
  { p: "src/lib/ai/completion.ts", summary: "补全调用底层工具：从多种响应头形态提取提供商请求 ID、规范化 token 用量统计，并把补全错误映射为统一 AI 错误码。", tags: ["utility", "ai", "completion", "observability"], complexity: "moderate" },
  { p: "src/lib/ai/error-classification.ts", summary: "AI 错误归类：按错误消息关键词把各 SDK 与网络错误解析为统一的 AI_* 错误码（认证、限流、超时、配额、内容策略、图片不支持等）。", tags: ["utility", "ai", "error-handling", "classification"], complexity: "moderate" },
  { p: "src/lib/ai/figure-box.ts", summary: "配图边界框工具：把 AI 输出的 figure_box 字符串解析为归一化 0-1 坐标框，并按图片尺寸换算为像素级裁剪区域。", tags: ["utility", "ai", "figure", "parsing"], complexity: "moderate" },
  { p: "src/lib/ai/figure-image.ts", summary: "配图图像处理：用 sharp 按 figure_box 裁剪并缩放原图区域，以及渲染原图与 SVG 重绘结果的左右对比图供 AI 审查，sharp 不可用时优雅降级。", tags: ["utility", "ai", "image-processing", "figure"], complexity: "moderate", languageNotes: "sharp 通过动态 import 懒加载，缺失时回退原图而非报错。" },
  { p: "src/lib/ai/figure-validate.ts", summary: "SVG 配图校验与修复：用 SAX 解析器定位 SVG 的首个 XML 语法错误，并修复未转义实体等常见问题。", tags: ["utility", "ai", "svg", "validation"], complexity: "simple" },
  { p: "src/lib/ai/gemini-provider.ts", summary: "Google Gemini 提供商：经 @google/genai SDK 调用 generateContent，构建多模态 contents，对限流与瞬时错误做指数退避重试并统计用量。", tags: ["ai-provider", "gemini", "service", "retry"], complexity: "moderate" },
  { p: "src/lib/ai/generated-question.ts", summary: "AI 生成题目规范化：去除分值标注与题号前缀，识别字母或圈码选项格式并统一规整，推断是否为选择题。", tags: ["utility", "ai", "normalization"], complexity: "simple" },
  { p: "src/lib/ai/index.ts", summary: "AI 服务入口（server-only）：getAIService 按用户级配置覆盖或角色路由获取提供商实例，统一叠加用量观测、模型并发限制与主备通道回退。", tags: ["entry-point", "ai", "service-factory", "routing"], complexity: "moderate", languageNotes: "createRoutedService 用 Proxy 按方法角色动态分发到对应提供商通道，失败时回退默认通道。" },
  { p: "src/lib/ai/knowledge-points.ts", summary: "AI 输出知识点标签规范化：对标签去重、去空白，按允许的候选池过滤并截断到数量上限。", tags: ["utility", "ai", "tags", "normalization"], complexity: "simple" },
  { p: "src/lib/ai/latex-fix.ts", summary: "解析 LaTeX 修复提示词的响应：按字段起止标记从回复文本中提取各字段的修复结果。", tags: ["utility", "ai", "latex", "parsing"], complexity: "simple" },
  { p: "src/lib/ai/minimax-code-provider.ts", summary: "MiniMax Coding 提供商：以 OAuth 访问令牌包装请求，把全部 AI 业务方法委托给内部按站点动态创建的 Anthropic 兼容提供商。", tags: ["ai-provider", "minimax", "adapter", "delegation"], complexity: "moderate" },
  { p: "src/lib/ai/model-output-limits.ts", summary: "模型输出上限注册表：按模型名正则匹配已知模型的最大输出 token 数，并支持从错误消息解析服务商实际允许的上限。", tags: ["utility", "ai", "model-limits", "configuration"], complexity: "moderate" },
  { p: "src/lib/ai/openai-provider.ts", summary: "OpenAI 兼容提供商：SDK 与原生 fetch 双通道对接 OpenAI 及国产兼容端点，适配 LongCat 多模态消息格式，经 withModelOutputLimit 请求模型最大输出并做错误归类。", tags: ["ai-provider", "openai", "service", "compatibility"], complexity: "moderate", languageNotes: "国产大模型官方渠道（MiniMax、GLM、DeepSeek、Kimi 等）复用此类，仅配置不同。" },
  { p: "src/lib/ai/openai-responses-provider.ts", summary: "OpenAI Responses API 提供商：基于 responses.create 接口实现 complete 传输，单独归类图片不支持错误以便上层降级。", tags: ["ai-provider", "openai", "responses-api", "service"], complexity: "moderate" },
  { p: "src/lib/ai/prompt-requests.ts", summary: "提示词请求构建器：把识别、举一反三、重答、判题、掌握度、标签建议、配图、GeoGebra、LaTeX/SVG/文本修复、分题等各类 AI 任务组装为统一的 PromptRequest，处理参考数据白名单注入与输入安全过滤。", tags: ["ai", "prompt-engineering", "factory"], complexity: "moderate" },
  { p: "src/lib/ai/prompts/analyze.ts", summary: "题目识别提示词模板：定义默认识别模板与生成逻辑，按年级组装各学科知识点候选列表，并拼接语言指令、输出契约、草稿过滤、年级识别与配图框规则。", tags: ["ai", "prompt-template", "analysis", "knowledge-tags"], complexity: "complex" },
  { p: "src/lib/ai/prompts/figure.ts", summary: "配图相关提示词：SVG 配图绘制、XML 错误修复与配图一致性审查三个提示词生成函数，附带准确性规则与默认绘制模板。", tags: ["ai", "prompt-template", "figure", "svg"], complexity: "moderate" },
  { p: "src/lib/ai/prompts/geogebra.ts", summary: "GeoGebra 动态配图提示词：约束 AI 仅使用白名单绘图命令与 API 方法生成交互式几何/函数配图，支持携带上次错误重试。", tags: ["ai", "prompt-template", "geogebra"], complexity: "moderate" },
  { p: "src/lib/ai/prompts/grading.ts", summary: "答案判题提示词：按题目文本、参考答案、解析与用户作答生成判题模板，并按界面语言指定 reason 字段的输出语言。", tags: ["ai", "prompt-template", "grading"], complexity: "simple" },
];

// ---------- 子节点（function/class） ----------
// [filePath, kind, name, startLine, endLine, summary, tags, complexity, exported, languageNotes?]
const subNodes = [
  ["scripts/migrate-error-tags.ts", "function", "main", 13, 115, "迁移主流程：遍历全部错题，解析知识点文本（JSON 数组或逗号分隔），按学科与年级父节点查找或创建 KnowledgeTag 并重建错题关联。", ["migration", "cli", "tags"], "moderate", false],
  ["scripts/migrate-tags.ts", "function", "main", 8, 124, "迁移主流程：解析错题 knowledgePoints 字符串并推断学科，查找或创建知识点标签后批量去重连接，输出进度与统计。", ["migration", "cli", "tags"], "moderate", false],
  ["scripts/test-ai-gemini.ts", "function", "testGemini", 18, 60, "测试 Gemini 提供商的举一反三生成，若存在测试图片则再验证图片识别，打印 JSON 结果或错误。", ["test", "gemini", "cli"], "simple", false],
  ["scripts/test-ai-openai.ts", "function", "testOpenAI", 19, 82, "测试 OpenAI 提供商的举一反三生成与可选的图片识别，从环境变量或 config/app-config.json 读取配置。", ["test", "openai", "cli"], "moderate", false],
  ["src/app/api/ai/test/route.ts", "function", "handlePost", 24, 229, "AI 连接测试核心处理：zod 校验请求体，按 provider 类型构建实例并执行 analyzeImage 或 generateSimilarQuestion，把失败映射为配置类错误码并记录诊断日志。", ["api-handler", "ai", "connection-test"], "complex", false],
  ["src/app/api/error-items/[id]/route.ts", "function", "GET", 19, 47, "获取单条错题详情（含标签与学科关联），不存在或非当前用户所有时返回 404。", ["api-handler", "read", "error-items"], "simple", true],
  ["src/app/api/error-items/[id]/route.ts", "function", "PUT", 49, 190, "更新错题字段：zod 校验请求体，检查配图缩放/对齐、难度星级与题型合法性，构建增量更新数据并解析知识点标签后写库。", ["api-handler", "update", "validation"], "complex", true],
  ["src/app/api/question-banks/[id]/questions/[qid]/route.ts", "function", "PATCH", 28, 55, "管理员更新题库单题内容（题干、答案、解析、分组等字段）。", ["api-handler", "admin", "question-bank"], "simple", true],
  ["src/app/api/question-banks/[id]/questions/[qid]/route.ts", "function", "DELETE", 58, 78, "管理员删除题库单题及其关联数据。", ["api-handler", "admin", "question-bank"], "simple", true],
  ["src/app/api/question-banks/[id]/questions/[qid]/route.ts", "function", "POST", 81, 127, "把题库单题写入用户错题本：组装题目数据并复用题库导入与保存逻辑，返回去重状态或错误码。", ["api-handler", "question-bank", "error-items"], "moderate", true],
  ["src/components/correction-editor.tsx", "function", "CorrectionEditor", 44, 253, "校对编辑器主组件：管理草稿编辑状态，加载错题本列表与用户偏好（GeoGebra 开关、固定年级），处理重新解答与保存流程，组合元信息、错因、预览与 GeoGebra 子组件。", ["component", "editor", "state-management"], "complex", true],
  ["src/components/correction-editor/mistake-fields.tsx", "function", "MistakeFields", 17, 60, "错因信息编辑组件：Markdown 编辑错误答案、Select 选择错因状态、文本域填写错因分析。", ["component", "form", "sub-component"], "simple", true],
  ["src/lib/ai-limit-message.ts", "function", "isAiLimitCode", 14, 16, "判断给定错误码是否属于 AI 限额类错误码集合。", ["utility", "validation", "ai"], "simple", true],
  ["src/lib/ai-limit-message.ts", "function", "isAiRejectionCode", 18, 20, "判断给定错误码是否属于 AI 拒绝类错误码（每日限额或配额不足）。", ["utility", "validation", "ai"], "simple", true],
  ["src/lib/ai/anthropic-provider.ts", "function", "imageBlock", 31, 42, "把 base64 图片（可含 data URI 前缀）转换为 Anthropic 消息所需的 image 内容块并推断媒体类型。", ["utility", "anthropic", "multimodal"], "simple", false],
  ["src/lib/ai/anthropic-provider.ts", "function", "createAnthropicClient", 62, 75, "创建 Anthropic SDK 客户端：官方域名用 x-api-key，第三方兼容端点改用 authToken 并附兼容版本头。", ["factory", "anthropic", "client"], "simple", true],
  ["src/lib/ai/anthropic-provider.ts", "class", "AnthropicProvider", 88, 185, "Anthropic 提供商类：实现 complete 传输（系统提示、多模态图片块、按模型输出上限请求、用量与请求 ID 统计）及 handleError 错误归类。", ["ai-provider", "anthropic", "service"], "moderate", true],
  ["src/lib/ai/azure-provider.ts", "class", "AzureOpenAIProvider", 26, 81, "Azure OpenAI 提供商类：继承 OpenAIProvider，把 endpoint/deployment/apiVersion 配置转换为 OpenAI 形态并覆写客户端创建与请求模型、输出上限模型映射。", ["ai-provider", "azure", "service"], "moderate", true],
  ["src/lib/ai/base-provider.ts", "function", "aiCallDeadlineMs", 46, 48, "返回当前环境下单次 AI 调用的超时毫秒数（Vercel 部署使用更短 deadlines）。", ["utility", "timeout", "ai"], "simple", true],
  ["src/lib/ai/base-provider.ts", "function", "extractJsonObject", 561, 573, "从 AI 回复文本中提取并解析 JSON 对象，兼容代码块包裹与前后多余文字。", ["utility", "parsing", "json"], "simple", false],
  ["src/lib/ai/base-provider.ts", "class", "BaseAIProvider", 108, 558, "AI 业务能力抽象基类：统一实现图片识别、举一反三、重答、GeoGebra 分析、掌握度评估、年级识别、判题、标签建议、配图绘制/审查/XML 修复、SVG 动画与旁白、分题、LaTeX/文本修复等业务流程，内置截止时间控制与完成事件观测，子类仅覆写 complete 与 handleError。", ["base-class", "ai", "orchestration", "template-method"], "complex", true],
  ["src/lib/ai/completion.ts", "function", "readRequestId", 47, 64, "从 Headers 实例或普通对象响应头中按多个候选头名提取提供商请求 ID，用于日志追踪。", ["utility", "http", "observability"], "simple", true],
  ["src/lib/ai/completion.ts", "function", "tokenCount", 67, 69, "把 token 数规范化为非负整数，非法值返回 undefined。", ["utility", "tokens"], "simple", true],
  ["src/lib/ai/completion.ts", "function", "compactUsage", 72, 75, "构建紧凑的输入/输出 token 用量统计对象。", ["utility", "tokens", "usage"], "simple", true],
  ["src/lib/ai/completion.ts", "function", "completionErrorCode", 78, 81, "把补全过程抛出的错误映射为统一 AI 错误码。", ["utility", "error-handling"], "simple", true],
  ["src/lib/ai/error-classification.ts", "function", "isAIErrorCode", 20, 22, "判断错误消息文本中是否已包含统一的 AI_* 错误码。", ["utility", "error-handling"], "simple", true],
  ["src/lib/ai/error-classification.ts", "function", "parseErrorCode", 29, 84, "按错误消息关键词把任意异常归类为 AI_* 统一错误码：认证失败、限流、超时、配额、内容策略、图片不支持、服务不可用等。", ["utility", "error-classification", "ai"], "moderate", true],
  ["src/lib/ai/figure-box.ts", "function", "parseFigureBox", 34, 50, "解析 AI 输出的 figure_box 字符串为四个 0-1 归一化坐标并钳位，保证左上/右下顺序合法。", ["utility", "figure", "parsing"], "simple", true],
  ["src/lib/ai/figure-box.ts", "function", "figureBoxToRegion", 53, 61, "把归一化边界框按图片宽高换算为整数像素裁剪区域（left/top/width/height）。", ["utility", "figure", "geometry"], "simple", true],
  ["src/lib/ai/figure-image.ts", "function", "loadSharp", 17, 25, "动态导入 sharp 图像库并缓存结果，环境不支持时记录警告并返回 null。", ["utility", "image-processing", "lazy-loading"], "simple", true],
  ["src/lib/ai/figure-image.ts", "function", "prepareFigureImage", 47, 71, "按 figure_box 用 sharp 裁剪原图配图区域并缩放输出 base64 PNG，sharp 缺失或失败时回退原图。", ["utility", "image-processing", "figure"], "moderate", true],
  ["src/lib/ai/figure-image.ts", "function", "renderFigureComparison", 81, 106, "把原图配图与 SVG 重绘渲染结果合成为带分隔线的左右对比 PNG，供 AI 审查配图一致性。", ["utility", "image-processing", "figure", "comparison"], "moderate", true],
  ["src/lib/ai/figure-validate.ts", "function", "findSvgXmlError", 9, 22, "用 SAX 解析器解析 SVG 文本，返回首个 XML 错误的位置与原因，无错误返回 null。", ["utility", "svg", "validation"], "simple", true],
  ["src/lib/ai/figure-validate.ts", "function", "repairSvgEntities", 31, 37, "修复 SVG 中未转义的 & 等 XML 实体问题。", ["utility", "svg", "repair"], "simple", true],
  ["src/lib/ai/gemini-provider.ts", "class", "GeminiProvider", 21, 152, "Gemini 提供商类：经 @google/genai 调用 generateContent 实现 complete，构建文本+图片 contents，对限流与瞬时网络错误做指数退避重试，并统计含思考 token 的用量。", ["ai-provider", "gemini", "retry", "service"], "moderate", true],
  ["src/lib/ai/generated-question.ts", "function", "normalizeGeneratedQuestion", 4, 33, "清洗 AI 生成的题目：去除分值标注与题号前缀，识别字母选项或圈码选项格式并统一规范，推断选择题类型。", ["utility", "ai", "normalization"], "simple", true],
  ["src/lib/ai/index.ts", "function", "getAIService", 52, 70, "获取 AI 服务实例：优先使用用户级配置覆盖，否则按调用角色路由或退回单一提供商，统一叠加用量观测与模型并发限制。", ["factory", "ai", "routing", "entry-point"], "moderate", true],
  ["src/lib/ai/index.ts", "function", "createRoutedService", 77, 111, "创建按角色路由的 AI 服务 Proxy：每个方法调用解析目标提供商并复用通道缓存，主通道出现可回退错误时自动切换默认通道。", ["factory", "ai", "routing", "proxy"], "moderate", false],
  ["src/lib/ai/index.ts", "function", "methodRole", 127, 136, "把 AI 业务方法名（结合个别参数）映射为路由角色名，用于按任务分配提供商。", ["utility", "ai", "routing"], "simple", false],
  ["src/lib/ai/index.ts", "function", "createProviderService", 153, 183, "按提供商 ID 实例化对应提供商类（openai/azure/gemini/anthropic/openai-responses/minimax-code/国产厂商预设），并生成并发限制键。", ["factory", "ai-provider", "instantiation"], "moderate", false],
  ["src/lib/ai/knowledge-points.ts", "function", "normalizeAiQuestionTags", 15, 36, "对 AI 输出的知识点标签做去空白、去重，按学科允许的候选标签池过滤并截断到数量上限。", ["utility", "tags", "normalization"], "simple", true],
  ["src/lib/ai/latex-fix.ts", "function", "parseLatexFix", 11, 24, "按字段起止标记从 LaTeX 修复响应文本中提取每个待修复字段的修复结果。", ["utility", "latex", "parsing"], "simple", true],
  ["src/lib/ai/minimax-code-provider.ts", "class", "MiniMaxCodeProvider", 12, 95, "MiniMax Coding 提供商类：实现 AIService 接口，每次调用经 withAccessToken 获取 OAuth 令牌后委托给按站点创建的 Anthropic 兼容提供商执行业务方法。", ["ai-provider", "minimax", "adapter", "delegation"], "moderate", true],
  ["src/lib/ai/model-output-limits.ts", "function", "getKnownModelMaxOutputTokens", 62, 66, "按模型名正则匹配注册表，返回已知模型的最大输出 token 数。", ["utility", "model-limits", "lookup"], "simple", true],
  ["src/lib/ai/model-output-limits.ts", "function", "parseMaxOutputTokensFromError", 79, 87, "从 max_tokens 类错误消息中解析服务商实际允许的输出上限数值。", ["utility", "error-parsing", "model-limits"], "simple", true],
  ["src/lib/ai/model-output-limits.ts", "function", "isMaxTokensError", 90, 92, "判断错误消息是否为 max_tokens/output tokens 相关的上限错误。", ["utility", "error-handling"], "simple", true],
  ["src/lib/ai/openai-provider.ts", "class", "OpenAIProvider", 32, 218, "OpenAI 兼容提供商类：SDK chat.completions 与原生 fetch 双通道，适配 LongCat 多模态消息格式，经 withModelOutputLimit 请求模型最大输出并在超限时降级，统计用量并归类错误。", ["ai-provider", "openai", "service", "compatibility"], "complex", true],
  ["src/lib/ai/openai-responses-provider.ts", "class", "OpenAIResponsesProvider", 15, 79, "OpenAI Responses API 提供商类：基于 responses.create 实现 complete 传输（instructions + input 消息、max_output_tokens、不存储会话），并把图片不支持错误单独归类供上层降级。", ["ai-provider", "openai", "responses-api"], "moderate", true],
  ["src/lib/ai/prompt-requests.ts", "function", "referenceOptions", 36, 56, "从输入选项中提取可注入提示词引用的字段白名单（年级、学科、知识点等），避免任意数据直接进入提示词。", ["utility", "prompt", "sanitization"], "simple", false],
  ["src/lib/ai/prompt-requests.ts", "function", "generateAnalyzeRequest", 68, 78, "构建题目图片识别的 PromptRequest：拼装识别提示词并注入年级、学科、候选标签与参考文本等引用数据。", ["prompt-builder", "ai", "analysis"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateSimilarQuestionRequest", 80, 86, "构建举一反三（变式题生成）的 PromptRequest，难度限定为 easy/medium/hard/harder。", ["prompt-builder", "ai", "practice"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateReanswerRequest", 88, 93, "构建重新解答题目的 PromptRequest，可注入按学科解析的教学规则。", ["prompt-builder", "ai", "reanswer"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateGradeRecognitionRequest", 95, 97, "构建从题目文本识别年级学期的 PromptRequest。", ["prompt-builder", "ai", "grade"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateGradingRequest", 99, 104, "构建答案判题的 PromptRequest：注入题目、参考答案、解析与用户作答。", ["prompt-builder", "ai", "grading"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateMasteryRequest", 106, 120, "构建掌握程度评估的 PromptRequest：注入评估时间、规范错因状态并截断练习历史。", ["prompt-builder", "ai", "mastery"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateTagSuggestRequest", 122, 129, "构建知识点标签建议的 PromptRequest：注入题目信息、候选标签池与年级学科。", ["prompt-builder", "ai", "tags"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateFigureRequest", 138, 140, "构建 SVG 配图绘制的 PromptRequest（题目文本与画布尺寸）。", ["prompt-builder", "ai", "figure"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateFigureFixRequest", 142, 144, "构建配图 XML 错误修复的 PromptRequest，附具体错误信息。", ["prompt-builder", "ai", "svg", "repair"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateFigureReviewRequest", 147, 151, "构建配图一致性审查的 PromptRequest：对比原图与重绘 SVG 输出差异或修正。", ["prompt-builder", "ai", "figure", "review"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateGeogebraRequest", 153, 155, "构建 GeoGebra 动态配图生成的 PromptRequest，可携带上次生成错误用于重试修正。", ["prompt-builder", "ai", "geogebra"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateLatexFixRequest", 157, 163, "构建 LaTeX 公式修复的 PromptRequest：仅注入白名单内的待修复字段。", ["prompt-builder", "ai", "latex"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateSvgAnimationRequest", 165, 167, "构建 SVG 解题动画生成的 PromptRequest。", ["prompt-builder", "ai", "svg", "animation"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateSvgNarrationRequest", 169, 171, "构建 SVG 动画旁白/字幕生成的 PromptRequest：注入动画时长与已内嵌的旁白。", ["prompt-builder", "ai", "narration"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateQuestionSplitRequest", 174, 194, "构建批量题目切分的 PromptRequest：支持文本行、多页图片或节选文本三种输入形态。", ["prompt-builder", "ai", "question-split"], "simple", true],
  ["src/lib/ai/prompt-requests.ts", "function", "generateTextFixRequest", 197, 203, "构建题目文本批量修正的 PromptRequest。", ["prompt-builder", "ai", "text-fix"], "simple", true],
  ["src/lib/ai/prompts/analyze.ts", "function", "generateAnalyzePrompt", 157, 348, "生成题目识别系统提示词：按年级组装数学/物理/化学/生物/英语/语文等学科的知识点候选列表，拼接语言指令、输出契约、草稿过滤、中文转写、年级识别与配图框规则，支持自定义模板覆盖。", ["prompt-template", "ai", "analysis", "knowledge-tags"], "complex", true],
  ["src/lib/ai/prompts/figure.ts", "function", "generateFigurePrompt", 68, 73, "生成 SVG 配图绘制提示词：注入题目文本与画布尺寸指令到默认模板。", ["prompt-template", "ai", "figure"], "simple", true],
  ["src/lib/ai/prompts/figure.ts", "function", "generateFigureFixPrompt", 78, 89, "生成配图 XML 错误修复提示词：附待修复 SVG 与具体错误位置信息。", ["prompt-template", "ai", "svg", "repair"], "simple", true],
  ["src/lib/ai/prompts/figure.ts", "function", "generateFigureReviewPrompt", 94, 122, "生成配图审查提示词：要求对比原图与重绘 SVG，输出差异说明或修正后的 SVG。", ["prompt-template", "ai", "figure", "review"], "simple", true],
  ["src/lib/ai/prompts/geogebra.ts", "function", "generateGeogebraPrompt", 113, 125, "生成 GeoGebra 配图提示词：注入题目、答案、解析与上次错误，约束仅使用白名单命令集。", ["prompt-template", "ai", "geogebra"], "simple", true],
  ["src/lib/ai/prompts/grading.ts", "function", "generateGradingPrompt", 44, 60, "生成答案判题提示词：注入题目文本、参考答案、解析与用户作答，按界面语言指定 reason 字段输出语言。", ["prompt-template", "ai", "grading"], "simple", true],
];

// ---------- 边 ----------
const E = (source, target, type, weight) => ({ source, target, type, direction: "forward", weight });
const edges = [];

// imports（1:1 来自 batchImportData，共 164 条）
const importData = JSON.parse(fs.readFileSync("D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/batch-input-1.json", "utf8")).batchImportData;
let importCount = 0;
for (const [file, targets] of Object.entries(importData)) {
  for (const t of targets) {
    edges.push(E(`file:${file}`, `file:${t}`, "imports", 0.7));
    importCount++;
  }
}

// contains + exports
for (const [fp, kind, name, s, e2, , , , exported] of subNodes) {
  const id = `${kind}:${fp}:${name}`;
  edges.push(E(`file:${fp}`, id, "contains", 1.0));
  if (exported) edges.push(E(`file:${fp}`, id, "exports", 0.8));
}

// inherits
edges.push(E("class:src/lib/ai/anthropic-provider.ts:AnthropicProvider", "class:src/lib/ai/base-provider.ts:BaseAIProvider", "inherits", 0.9));
edges.push(E("class:src/lib/ai/azure-provider.ts:AzureOpenAIProvider", "class:src/lib/ai/openai-provider.ts:OpenAIProvider", "inherits", 0.9));
edges.push(E("class:src/lib/ai/gemini-provider.ts:GeminiProvider", "class:src/lib/ai/base-provider.ts:BaseAIProvider", "inherits", 0.9));
edges.push(E("class:src/lib/ai/openai-provider.ts:OpenAIProvider", "class:src/lib/ai/base-provider.ts:BaseAIProvider", "inherits", 0.9));
edges.push(E("class:src/lib/ai/openai-responses-provider.ts:OpenAIResponsesProvider", "class:src/lib/ai/base-provider.ts:BaseAIProvider", "inherits", 0.9));

// calls
const C = (s, t) => edges.push(E(s, t, "calls", 0.8));
// scripts
C("function:scripts/migrate-error-tags.ts:main", "function:src/lib/tags/tag-recognition.ts:findParentTagIdForGrade");
C("function:scripts/migrate-tags.ts:main", "function:src/lib/tags/knowledge-tags.ts:inferSubjectFromName");
C("function:scripts/migrate-tags.ts:main", "function:src/lib/tags/tag-recognition.ts:findParentTagIdForGrade");
C("file:scripts/test-grade-calc.ts", "function:src/lib/grade-calculator.ts:calculateGrade");
// ai/test route
const HP = "function:src/app/api/ai/test/route.ts:handlePost";
C(HP, "function:src/lib/ai/error-classification.ts:parseErrorCode");
C(HP, "function:src/lib/ai/vendor-presets.ts:isVendorProvider");
C(HP, "function:src/lib/ai/vendor-presets.ts:hasDefaultApiKey");
C(HP, "function:src/lib/ai/vendor-provider.ts:createVendorProvider");
C(HP, "function:src/lib/error-message.ts:getErrorDetail");
C(HP, "class:src/lib/ai/minimax-code-provider.ts:MiniMaxCodeProvider");
// correction editor
const CE = "function:src/components/correction-editor.tsx:CorrectionEditor";
C(CE, "function:src/contexts/TimeZoneContext.tsx:useTimeZone");
C(CE, "function:src/contexts/LanguageContext.tsx:useLanguage");
C(CE, "function:src/lib/hooks/use-paper-groups.ts:usePaperGroups");
C(CE, "function:src/lib/constants/paper-level.ts:getDefaultPaperLevelKey");
C(CE, "function:src/lib/question/question-grade.ts:getFixedQuestionGrade");
C(CE, "function:src/lib/question/reanswer-request.ts:buildReanswerRequestBody");
C(CE, "function:src/lib/question/reanswer-error.ts:getReanswerErrorMessage");
C(CE, "function:src/lib/question/mistake-status.ts:normalizeMistakeStatusForSave");
C(CE, "function:src/lib/tags/knowledge-tags.ts:inferSubjectFromName");
C("function:src/components/correction-editor/mistake-fields.tsx:MistakeFields", "function:src/contexts/LanguageContext.tsx:useLanguage");
// anthropic
const AP = "class:src/lib/ai/anthropic-provider.ts:AnthropicProvider";
C(AP, "function:src/lib/ai/truncation.ts:withModelOutputLimit");
C(AP, "function:src/lib/utils.ts:trimTrailingSlashes");
C(AP, "function:src/lib/ai/completion.ts:readRequestId");
C(AP, "function:src/lib/ai/completion.ts:compactUsage");
C(AP, "function:src/lib/ai/error-classification.ts:parseErrorCode");
C(AP, "function:src/lib/ai/error-classification.ts:isAIErrorCode");
// base provider
const BP = "class:src/lib/ai/base-provider.ts:BaseAIProvider";
const bpInBatch = [
  "function:src/lib/ai/error-classification.ts:parseErrorCode",
  "function:src/lib/ai/figure-box.ts:parseFigureBox",
  "function:src/lib/ai/figure-image.ts:prepareFigureImage",
  "function:src/lib/ai/figure-image.ts:renderFigureComparison",
  "function:src/lib/ai/figure-validate.ts:findSvgXmlError",
  "function:src/lib/ai/figure-validate.ts:repairSvgEntities",
  "function:src/lib/ai/knowledge-points.ts:normalizeAiQuestionTags",
  "function:src/lib/ai/generated-question.ts:normalizeGeneratedQuestion",
  "function:src/lib/ai/latex-fix.ts:parseLatexFix",
];
const bpPrompts = ["generateAnalyzeRequest", "generateSimilarQuestionRequest", "generateReanswerRequest", "generateGradeRecognitionRequest", "generateGradingRequest", "generateMasteryRequest", "generateTagSuggestRequest", "generateFigureRequest", "generateFigureFixRequest", "generateFigureReviewRequest", "generateGeogebraRequest", "generateLatexFixRequest", "generateSvgAnimationRequest", "generateSvgNarrationRequest", "generateQuestionSplitRequest", "generateTextFixRequest"].map(n => `function:src/lib/ai/prompt-requests.ts:${n}`);
const bpCross = [
  "function:src/lib/ai/response-parser.ts:parseQuestionResponse",
  "function:src/lib/ai/response-parser.ts:extractTag",
  "function:src/lib/ai/response-parser.ts:splitKnowledgePoints",
  "function:src/lib/ai/schema.ts:normalizeSubject",
  "function:src/lib/ai/schema.ts:parseGradeRecognition",
  "function:src/lib/ai/schema.ts:parseAnswerGrading",
  "function:src/lib/ai/schema.ts:parseMasteryEvaluation",
  "function:src/lib/ai/schema.ts:parseQuestionType",
  "function:src/lib/ai/schema.ts:parseDifficultyStars",
  "function:src/lib/ai/schema.ts:parseTagSuggestion",
  "function:src/lib/ai/schema.ts:parseFigure",
  "function:src/lib/ai/tag-service.ts:prefetchSubjectTags",
  "function:src/lib/ai/teaching-rules/router.ts:resolveTeachingRule",
  "function:src/lib/ai/text-fix.ts:parseTextFix",
  "function:src/lib/ai/question-split.ts:splitImagePages",
  "function:src/lib/ai/question-split.ts:parseQuestionSplit",
  "function:src/lib/ai/question-split.ts:isImageUnsupportedError",
  "function:src/lib/figure-svg.ts:sanitizeFigureSvg",
  "function:src/lib/svg-animation.ts:sanitizeSvgAnimation",
  "function:src/lib/svg-animation.ts:parseNarration",
  "function:src/lib/config/index.ts:getAppConfig",
  "function:src/lib/question/mistake-status.ts:normalizeMistakeStatusForSave",
  "function:src/lib/question/question-grade.ts:parseRecognizedGrade",
];
for (const t of [...bpInBatch, ...bpPrompts, ...bpCross]) C(BP, t);
// completion / figure-image / gemini
C("function:src/lib/ai/completion.ts:completionErrorCode", "function:src/lib/ai/error-classification.ts:parseErrorCode");
C("function:src/lib/ai/figure-image.ts:prepareFigureImage", "function:src/lib/ai/figure-box.ts:figureBoxToRegion");
C("class:src/lib/ai/gemini-provider.ts:GeminiProvider", "function:src/lib/ai/completion.ts:compactUsage");
C("class:src/lib/ai/gemini-provider.ts:GeminiProvider", "function:src/lib/ai/completion.ts:readRequestId");
// index.ts
C("function:src/lib/ai/index.ts:getAIService", "function:src/lib/ai/account-provider.ts:getAiAccountProvider");
C("function:src/lib/ai/index.ts:getAIService", "function:src/lib/ai/concurrency.ts:limitModelConcurrency");
C("function:src/lib/ai/index.ts:getAIService", "function:src/lib/ai/routing.ts:resolveProviderAssignment");
C("function:src/lib/ai/index.ts:getAIService", "function:src/lib/config/index.ts:getAppConfig");
C("function:src/lib/ai/index.ts:createRoutedService", "function:src/lib/ai/routing.ts:resolveProviderAssignment");
C("function:src/lib/ai/index.ts:createProviderService", "function:src/lib/ai/vendor-provider.ts:createVendorProvider");
C("function:src/lib/ai/index.ts:createProviderService", "function:src/lib/ai/vendor-presets.ts:isVendorProvider");
C("function:src/lib/ai/index.ts:createProviderService", "function:src/lib/config/index.ts:getActiveOpenAIConfig");
// minimax
C("class:src/lib/ai/minimax-code-provider.ts:MiniMaxCodeProvider", "function:src/lib/minimax-code/auth.ts:withAccessToken");
C("class:src/lib/ai/minimax-code-provider.ts:MiniMaxCodeProvider", "class:src/lib/ai/anthropic-provider.ts:AnthropicProvider");
// openai
const OP = "class:src/lib/ai/openai-provider.ts:OpenAIProvider";
C(OP, "function:src/lib/ai/truncation.ts:withModelOutputLimit");
C(OP, "function:src/lib/ai/completion.ts:readRequestId");
C(OP, "function:src/lib/ai/completion.ts:compactUsage");
C(OP, "function:src/lib/ai/error-classification.ts:isAIErrorCode");
C(OP, "function:src/lib/ai/error-classification.ts:parseErrorCode");
// openai-responses
const ORP = "class:src/lib/ai/openai-responses-provider.ts:OpenAIResponsesProvider";
C(ORP, "function:src/lib/ai/truncation.ts:withModelOutputLimit");
C(ORP, "function:src/lib/ai/completion.ts:compactUsage");
C(ORP, "function:src/lib/ai/completion.ts:readRequestId");
C(ORP, "function:src/lib/utils.ts:normalizeHttpBaseUrl");
C(ORP, "function:src/lib/ai/question-split.ts:isImageUnsupportedError");
// prompt-requests
const PR = n => `function:src/lib/ai/prompt-requests.ts:${n}`;
C(PR("generateAnalyzeRequest"), "function:src/lib/ai/prompts/analyze.ts:generateAnalyzePrompt");
C(PR("generateFigureRequest"), "function:src/lib/ai/prompts/figure.ts:generateFigurePrompt");
C(PR("generateFigureFixRequest"), "function:src/lib/ai/prompts/figure.ts:generateFigureFixPrompt");
C(PR("generateFigureReviewRequest"), "function:src/lib/ai/prompts/figure.ts:generateFigureReviewPrompt");
C(PR("generateGeogebraRequest"), "function:src/lib/ai/prompts/geogebra.ts:generateGeogebraPrompt");
C(PR("generateGradingRequest"), "function:src/lib/ai/prompts/grading.ts:generateGradingPrompt");
C(PR("generateQuestionSplitRequest"), "function:src/lib/ai/question-split.ts:splitImagePages");
C(PR("generateSvgNarrationRequest"), "function:src/lib/svg-animation.ts:getSvgAnimationDuration");
C(PR("generateSvgNarrationRequest"), "function:src/lib/svg-animation.ts:embedNarration");
C("file:src/lib/ai/prompt-requests.ts", "function:src/lib/ai/prompts/shared.ts:createPromptRequest");

// ---------- 组装节点对象 ----------
const nodesByFile = new Map();
for (const f of fileNodes) {
  const name = path.basename(f.p);
  const node = { id: `file:${f.p}`, type: "file", name, filePath: f.p, summary: f.summary, tags: f.tags, complexity: f.complexity };
  if (f.languageNotes) node.languageNotes = f.languageNotes;
  nodesByFile.set(f.p, [node]);
}
for (const [fp, kind, name, s, e2, summary, tags, complexity] of subNodes) {
  nodesByFile.get(fp).push({ id: `${kind}:${fp}:${name}`, type: kind, name, filePath: fp, lineRange: [s, e2], summary, tags, complexity });
}

// ---------- 校验 ----------
const allNodeIds = new Set([...nodesByFile.values()].flat().map(n => n.id));
if (allNodeIds.size !== [...nodesByFile.values()].flat().length) throw new Error("重复节点 ID");
const knownImportPaths = new Set(Object.values(importData).flat());
const neighborSymbols = new Map(); // path -> Set(symbols)
const neighborData = JSON.parse(fs.readFileSync("D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/batch-input-1.json", "utf8")).neighborMap;
for (const arr of Object.values(neighborData)) for (const n of arr) {
  if (!neighborSymbols.has(n.path)) neighborSymbols.set(n.path, new Set());
  for (const s of n.symbols || []) neighborSymbols.get(n.path).add(s);
}
function sourcePathOf(id) {
  const rest = id.slice(id.indexOf(":") + 1);
  if (id.startsWith("file:")) return rest;
  const idx = rest.lastIndexOf(":");
  return rest.slice(0, idx);
}
function validateEdge(e) {
  const sp = sourcePathOf(e.source);
  if (!nodesByFile.has(sp)) throw new Error(`边 source 不在批次内: ${e.source}`);
  // target 校验
  const t = e.target;
  if (allNodeIds.has(t)) return; // 批次内节点（含跨 part）
  if (t.startsWith("file:")) {
    const tp = t.slice(5);
    if (knownImportPaths.has(tp)) return;
    for (const arr of Object.values(neighborData)) for (const n of arr) if (n.path === tp) return;
    throw new Error(`边 target 文件未知: ${t}`);
  }
  const m = t.match(/^(?:function|class):([^:]+(?:\/[^:]*)*):([^:]+)$/);
  if (m) {
    const syms = neighborSymbols.get(m[1]);
    if (syms && syms.has(m[2])) return;
    throw new Error(`边 target 符号未在 neighborMap 中: ${t}`);
  }
  throw new Error(`无法解析的边 target: ${t}`);
}
for (const e of edges) {
  if (e.source === e.target) throw new Error(`自引用边: ${e.source}`);
  validateEdge(e);
}
console.log(`imports 边数: ${importCount} (期望 164)`);
if (importCount !== 164) throw new Error("imports 边数不符");

// ---------- 分片 ----------
const sortedFiles = fileNodes.map(f => f.p).sort();
const PARTS = 5;
const chunkSize = Math.ceil(sortedFiles.length / PARTS);
const totalNodes = [...nodesByFile.values()].flat().length;
console.log(`总节点: ${totalNodes}, 总边: ${edges.length}, 分片: ${PARTS} (每片 ${chunkSize} 文件)`);
for (let k = 0; k < PARTS; k++) {
  const partFiles = new Set(sortedFiles.slice(k * chunkSize, (k + 1) * chunkSize));
  const nodes = [...partFiles].sort().flatMap(fp => nodesByFile.get(fp));
  const partEdges = edges.filter(e => partFiles.has(sourcePathOf(e.source)));
  const out = { nodes, edges: partEdges };
  const file = path.join(OUT_DIR, `batch-1-part-${k + 1}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`part ${k + 1}: ${nodes.length} 节点, ${partEdges.length} 边 -> ${file}`);
}
