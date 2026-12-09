// Batch 3 graph generator for wrong-notebook (Understand-Anything file-analyzer)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook';
const UA = path.join(ROOT, '.ua');
const extract = JSON.parse(fs.readFileSync(path.join(UA, 'tmp/ua-file-extract-results-3.json'), 'utf8'));
const batchInput = JSON.parse(fs.readFileSync(path.join(UA, 'tmp/batch-input-3.json'), 'utf8'));
const importData = batchInput.batchImportData;
const neighborMap = batchInput.neighborMap;

// ---------- semantic metadata (Chinese) ----------
const FILE_META = {
  'src/lib/error-codes.ts': { s: 'API 错误码常量：按认证、权限、资源、AI 额度、冲突、服务器错误分组的错误码枚举，领域模块与响应工具共用，不依赖 HTTP 层。', t: ['constants', 'error-handling', 'type-definition', 'utility'], c: 'simple' },
  'src/lib/figure-image.ts': { s: '识别时裁剪出的原配图（PNG data URI）的净化与长度限制，前后端共用；化学结构式等复杂图形用原图显示比 AI 重绘更准确，保存为独立字段便于切换。', t: ['utility', 'validation', 'image-processing'], c: 'simple' },
  'src/lib/figure-svg.ts': { s: 'AI 生成的题目配图 SVG 的安全净化：删除脚本与外链等危险元素、修复重复属性、补全 xmlns 并转换为 data URI；前后端共用，配合 <img> 安全显示。', t: ['utility', 'validation', 'svg', 'security'], c: 'moderate', n: '采用多轮迭代正则净化（上限 10 轮）处理嵌套危险元素；XML 不允许重复属性，需专门修复，否则 <img> 加载时整张图不渲染。' },
  'src/lib/grade-calculator.ts': { s: '根据教育阶段、入学年份与当前日期计算学生所在年级和学期（以 9 月学年为界，含寒暑假过渡），按语言输出中文或英文的年级学期名。', t: ['utility', 'date', 'grade-calculation'], c: 'moderate' },
  'src/lib/grade-options.ts': { s: '年级学期选项常量：小学到大学共 16 个年级名与上/下学期组合、各教育阶段的年级索引区间，以及年级学期字符串解析工具；统一用中文保存、按语言显示。', t: ['constants', 'grade-calculation', 'utility'], c: 'simple' },
  'src/lib/hooks/use-svg-narration.ts': { s: 'SVG 动画语音讲解的 React hook：管理讲解开关、语速与朗读解锁状态，创建播放控制实例，使分段朗读（云端 TTS 或浏览器语音）与动画时间轴同步。', t: ['hook', 'text-to-speech', 'svg', 'playback-control'], c: 'moderate', n: '客户端 hook（"use client"），通过可变 deps 对象把最新渲染状态注入非 React 的播放控制器，避免 hooks lint 对渲染期访问 ref 的限制。' },
  'src/lib/import/draft-to-parsed.ts': { s: '「按原样入库」路径：把分题草稿中的一道题直接转换为 AI 识别结果（ParsedQuestion）并经 schema 校验，不调用 AI；供多题批次 analysis=none 时使用。', t: ['import', 'data-transformation', 'validation'], c: 'moderate' },
  'src/lib/import/import-question-grade.ts': { s: '导入识别前的年级补充：判断是否需要 AI 年级识别并消耗额度、登记后台任务，把额度超限响应转换为领域失败结果；重复题不调用 AI 也不消耗额度。', t: ['import', 'ai-service', 'grade-recognition', 'quota-management'], c: 'moderate' },
  'src/lib/mcp/server.ts': { s: 'MCP 服务器工厂：为固定账号创建独立实例（无状态 Streamable HTTP），用 zod 参数 schema 注册错题本管理、题目增查、标签、到期复习、薄弱知识点、练习记录、变式题生成与判题等全部工具。', t: ['mcp', 'api-handler', 'service', 'zod-validation'], c: 'complex', n: '每次 HTTP 请求创建独立服务器实例，不跨请求保存会话状态；工具结果统一序列化为 JSON 文本内容。' },
  'src/lib/notebook-resolver.ts': { s: '按学科名为用户查找或创建错题本：精确与包含匹配（如「数学」匹配「初二数学」）优先，找不到时新建同名错题本，并用 upsert 防并发重复创建。', t: ['notebook-management', 'database', 'service'], c: 'simple' },
  'src/lib/notebook-scope.ts': { s: '错题本学段与学科的核心定义：学段/学科清单、各学段可选学科与显示名，以及学段学科校验、年级归属判断、从用户教育阶段和旧数据推断等工具；前后端共用。', t: ['constants', 'notebook-management', 'type-definition', 'validation'], c: 'moderate' },
  'src/lib/paper-level.ts': { s: '试卷默认分组（服务端）：按难度星级返回用户的默认分组 id（1～3 星→A 卷、4～5 星→B 卷），并确保用户存在 a/b/other 三个系统默认分组。', t: ['exam-paper', 'database', 'service'], c: 'moderate' },
  'src/lib/question-bank/import.ts': { s: '真题库导入（服务端）：把题库包写入全站共享真题库（名称重复时拒绝以免覆盖），可选同时经 saveQuestion 写入用户错题本；含年级学期生成与题干拼接。', t: ['question-bank', 'import', 'database', 'service'], c: 'moderate' },
  'src/lib/question-bank/selection.ts': { s: '从全站共享真题库按知识点选题（服务端）：只选知识点真正匹配错题标签的题目（同名 10 分、包含 5 分），再按同学段同学科与难度筛选，并排除最近已练过的题干；无匹配时返回 null 不做随机兜底。', t: ['question-bank', 'question-selection', 'database', 'service'], c: 'moderate' },
  'src/lib/question/mistake-status.ts': { s: '做答状态工具：归一化 not_attempted/wrong_attempt/unknown 三态（有错答文本即视为做错过），并提供中英文显示标签。', t: ['utility', 'constants', 'data-transformation'], c: 'simple' },
  'src/lib/question/question-analysis.ts': { s: 'AI 题目识别领域逻辑：按用户年级规则与错题本候选知识点调用 AI 识别图片题、解析文字题并分题，统一映射错误码、登记后台任务；/api/analyze 与识别导入任务共用。', t: ['ai-service', 'recognition', 'service', 'question-analysis'], c: 'moderate' },
  'src/lib/question/question-deduplication.ts': { s: '题目判重：分页加载用户全部题库为候选集、计算文本相似度找出重复题，重复时在同一事务内保存做错快照；判重与写入经进程内串行化事务提交，避免并发导入互锁或都判为新题。', t: ['deduplication', 'database', 'transaction', 'service'], c: 'moderate' },
  'src/lib/question/question-grade.ts': { s: '题目年级解析规则：按手工选择、固定年级、AI 识别的优先级解析最终年级学期，构造传给 AI 的年级上下文，并判断是否需要补充 AI 年级识别；保存/导入/识别路径共用。', t: ['grade-calculation', 'rule-engine', 'utility'], c: 'moderate' },
  'src/lib/question/question-save-failure.ts': { s: '保存题目失败的领域分类：把保存与年级识别阶段的异常归类为可公开的失败结果（错误码 + 可翻译参数），不泄漏原始 SQL、路径、凭据或 AI 服务商原文；HTTP 转换由 question-save-response 负责。', t: ['error-handling', 'security', 'type-definition'], c: 'moderate' },
  'src/lib/question/question-save-hooks.ts': { s: '题目保存全局钩子机制：fork 项目注册钩子，在错题写入的同一数据库事务内同步写自己的数据；定义了保存来源路径（manual/import-task/openclaw/mcp）与事件类型。', t: ['hook', 'extension-point', 'event-handler', 'type-definition'], c: 'simple', n: '钩子在事务内执行，任何抛错都会回滚整笔事务；不允许在钩子里调用外部网络或做耗时计算。' },
  'src/lib/question/question-save.ts': { s: '保存题目为错题的核心领域逻辑：校验输入、补充年级识别、解析卷别分组与知识点标签、判重与做错快照、分配流水号与短 ID 并写库；「添加错题」接口与识别导入任务共用，不依赖 HTTP 层。', t: ['service', 'database', 'transaction', 'mistake-saving', 'core-logic'], c: 'complex' },
  'src/lib/question/question-type.ts': { s: '题目类型常量与规范化：单选/多选/判断/填空等 10 种题型清单、中英文显示名映射与归一化函数；题型字段在导入、编辑、展示与备份中统一由此模块维护。', t: ['constants', 'type-definition', 'utility'], c: 'moderate' },
  'src/lib/question/reanswer-error.ts': { s: '校对页「重新解题」失败的提示文案：按后端返回的 AI 错误码（认证/连接/响应）选择对应中英文案，带默认兜底。', t: ['error-handling', 'internationalization', 'utility'], c: 'simple' },
  'src/lib/question/reanswer-request.ts': { s: '构建重新解题接口的请求体：组合题干、语言、学科、图片预览（base64）、年级学期与所在错题本（用于限定候选知识点）。', t: ['utility', 'request-building', 'data-transformation'], c: 'simple' },
  'src/lib/seq-no/seq-no.ts': { s: '错题流水号分配（服务端）：在创建错题的同一事务内原子自增用户计数器分配流水号；导入备份时旧编号空闲则保留并推进计数器；同时转出 seq-no-format 的格式化工具。', t: ['sequence-number', 'database', 'transaction', 'utility'], c: 'simple', n: 'barrel：formatSeqNo/parseSeqNoQuery/questionNoLabel 为对 seq-no-format 的 re-export。' },
  'src/lib/svg-animation.ts': { s: 'AI 生成的题目 SVG 动画讲解工具：净化（保留 SMIL/CSS 动画）、metadata 讲解稿的读写与校验、动画总时长解析、旧动画字幕提取讲解稿、宽高比与 sandbox iframe 文档构建；前后端共用。', t: ['svg', 'animation', 'sanitization', 'narration'], c: 'moderate', n: '讲解稿以 JSON 保存在 SVG 的 <metadata id="narration"> 内，随动画导入导出，不占数据库字段。' },
  'src/lib/svg-narration/browser-speech.ts': { s: '浏览器语音合成（Web Speech API）封装：按语言前缀选择语音（zh/cmn、en），iOS 需在用户点击中先朗读无声内容解锁，之后定时触发的朗读才会出声。', t: ['text-to-speech', 'browser-api', 'utility', 'ios-compatibility'], c: 'simple' },
  'src/lib/svg-narration/playback.ts': { s: 'SVG 动画语音讲解的播放控制：分段朗读队列、云端 TTS 优先并回退浏览器语音、上一段未读完时暂停画面等待；不依赖 React，通过可变 deps 对象注入状态，供 useSvgNarration 使用。', t: ['text-to-speech', 'playback-control', 'service'], c: 'moderate' },
  'src/lib/svg-narration/timing.ts': { s: 'SVG 动画语音讲解的纯工具函数：localStorage 安全读写、按文字长度估计最长朗读时长、时间段定位、语速循环切换与各类超时/等待常量；不依赖 React，可单独测试。', t: ['utility', 'text-to-speech', 'time-calculation', 'constants'], c: 'simple' },
  'src/lib/tags/knowledge-tags.ts': { s: '知识点标签通用工具：按教育阶段与入学年份计算当前年级数字（1-12，9 月开学为界），并从错题本名称的中英文关键词推断学科标识；课程数据本身已迁移到数据库。', t: ['tag-system', 'utility', 'grade-calculation'], c: 'moderate' },
  'src/lib/tags/retag.ts': { s: 'AI 重新标注知识点：为文本或单道错题推荐知识点、难度星级与题型（可预览不落库），并支持对整个错题本发起批量重标注后台任务（并发 2、按错题本防重复、可查询状态）。', t: ['ai-service', 'tag-system', 'background-task', 'service'], c: 'complex' },
  'src/lib/tags/tag-hierarchy.ts': { s: '标签层级排序：DFS 保证父节点排在子节点之前，兼容备份文件中的任意节点顺序，检测到循环父子关系时抛错。', t: ['tag-system', 'sorting', 'utility'], c: 'simple' },
  'src/lib/tags/tag-recognition.ts': { s: '为年级学期在指定学科与标签体系中找到年级父节点 ID：在该学科的系统根标签（年级）中按名称匹配，供新标签挂到正确年级下；找不到时返回 null。', t: ['tag-system', 'database', 'utility'], c: 'moderate' },
  'src/lib/tags/tag-resolver.ts': { s: '按名称查找或创建知识点标签的公共逻辑：在错题本的标签体系（tagSet）内找系统标签或当前用户标签，找不到时经年级父节点新建用户标签；添加错题、批量导入、编辑与数据导入等多处共用。', t: ['tag-system', 'database', 'service'], c: 'moderate' },
};

// function summaries: key = path + '::' + name → {s,t,c}
const FN = (s, t, c = 'simple') => ({ s, t, c });
const FN_META = {
  'src/lib/figure-image.ts::sanitizeFigureImage': FN('校验原配图输入：只接受不超长的 base64 PNG data URI，格式不符或超长时返回 null。', ['validation', 'image-processing', 'utility']),
  'src/lib/figure-svg.ts::repairDuplicateSvgAttributes': FN('修复 SVG 同一元素中重复出现的属性（XML 不允许，否则 <img> 整张不渲染）：多组 x2/y2 的折线按原意改写为 polyline，其余重复属性只保留第一个。', ['svg', 'repair', 'utility']),
  'src/lib/figure-svg.ts::sanitizeFigureSvg': FN('从 AI 回复中取出 <svg>…</svg> 并多轮净化：删除脚本/iframe 等危险元素、限定 <image> 只允许内嵌位图 data URI、去除事件属性并补全 xmlns；无有效 SVG、超长或净化后为空时返回 null。', ['svg', 'security', 'sanitization'], 'moderate'),
  'src/lib/figure-svg.ts::figureSvgToDataUri': FN('把 SVG 转为可用于 <img src> 的 data URI，同时修复已保存旧数据中的重复属性，旧配图不必重新生成。', ['svg', 'utility', 'serialization']),
  'src/lib/grade-calculator.ts::calculateGrade': FN('按教育阶段与入学年份计算当前年级学期：以 9 月为学年分界，结合当前月份推算年级数与上/下学期，输出中文（如「初二上」）或英文年级名。', ['grade-calculation', 'date', 'utility'], 'moderate'),
  'src/lib/grade-options.ts::gradesForStage': FN('返回某教育阶段对应的全部年级名（按 STAGE_GRADE_RANGES 索引区间截取）。', ['constants', 'grade-calculation', 'utility']),
  'src/lib/grade-options.ts::parseGradeSemester': FN('把年级学期字符串（如「初二上」）拆解为年级名与学期（上/下）。', ['parsing', 'grade-calculation', 'utility']),
  'src/lib/hooks/use-svg-narration.ts::useSpeechSupport': FN('查询当前朗读方式（云端 TTS 或浏览器语音）并跟踪系统语音列表，判断当前语言是否可朗读。', ['hook', 'text-to-speech', 'browser-api'], 'moderate'),
  'src/lib/hooks/use-svg-narration.ts::useSvgNarration': FN('SVG 动画语音讲解主 hook：由语音控制时间轴——播放到某段 begin 时朗读该段，画面快到下一段而未读完时暂停等待；管理开关/语速的本地持久化、iOS 解锁监听与云端语音预合成。', ['hook', 'text-to-speech', 'playback-control', 'svg'], 'complex'),
  'src/lib/import/draft-to-parsed.ts::draftItemToParsed': FN('草稿条目转 ParsedQuestion：公共材料拼在题干前，答案/解析为空时用单空格占位以通过 schema 校验，知识点去重后最多保留 5 个，有错答时 mistakeStatus 记为 wrong_attempt；题干为空返回 null。', ['import', 'data-transformation', 'validation']),
  'src/lib/import/import-question-grade.ts::quotaFailure': FN('把 AI 额度超限的 HTTP 响应转换为领域失败结果，状态码与错误码同响应保持一致。', ['error-handling', 'quota-management', 'utility']),
  'src/lib/import/import-question-grade.ts::prepareImportGrade': FN('导入时在数据库事务外补充年级识别：按用户规则判断是否需要 AI 识别，需要时先消耗额度并登记后台任务再调用 recognizeGrade；重复题直接返回不消耗额度，AI 失败经 classifyQuestionSaveError 转为可公开失败。', ['import', 'ai-service', 'grade-recognition', 'quota-management']),
  'src/lib/mcp/server.ts::createMcpServer': FN('为固定账号创建 MCP 服务器并注册全部工具：app_info、错题本列表/创建、题目查询/详情/添加、标签列表、到期复习、薄弱知识点、练习记录、变式题生成/查询与判题；每个工具用 zod 定义参数并把结果序列化为 JSON 文本。', ['mcp', 'factory', 'api-handler', 'zod-validation'], 'complex'),
  'src/lib/notebook-resolver.ts::resolveNotebookForSubject': FN('按学科名查找错题本：先精确再包含匹配；找不到时新建同名错题本（学段取用户教育阶段、学科由名称推断），学科记录用 upsert 防并发重复创建。', ['notebook-management', 'database', 'service'], 'moderate'),
  'src/lib/notebook-scope.ts::isNotebookStage': FN('校验值是否为合法的错题本学段（primary/junior_high/senior_high/university）。', ['validation', 'utility', 'notebook-management']),
  'src/lib/notebook-scope.ts::isNotebookSubject': FN('校验值是否为合法的错题本学科（math/english/chinese 等 10 科）。', ['validation', 'utility', 'notebook-management']),
  'src/lib/notebook-scope.ts::isValidNotebookScope': FN('校验学段与学科的组合是否为该学段可选项。', ['validation', 'utility', 'notebook-management']),
  'src/lib/notebook-scope.ts::isGradeInStage': FN('判断年级节点名称是否属于该学段（按各学段的年级正则匹配）。', ['validation', 'grade-calculation', 'utility']),
  'src/lib/notebook-scope.ts::stageFromEducationStage': FN('由用户资料的教育阶段得到错题本学段，未设置时按小学处理。', ['utility', 'notebook-management', 'inference']),
  'src/lib/notebook-scope.ts::resolveNotebookScope': FN('读取错题本的学段和学科；旧错题本未记录学科时按名称推断。', ['utility', 'notebook-management', 'inference']),
  'src/lib/paper-level.ts::getDefaultPaperLevelGroupId': FN('按难度星级返回用户默认分组 id：1～3 星对应 A 卷（key=a）、4～5 星对应 B 卷（key=b）；未评级或默认分组不存在时返回 null。', ['exam-paper', 'database', 'utility']),
  'src/lib/paper-level.ts::ensureDefaultPaperGroups': FN('确保用户存在默认系统分组（a/b/other，即 A 卷/B 卷/其他），缺失时创建并返回 key→id 映射；用于新用户首次创建错题或旧数据补分组。', ['exam-paper', 'database', 'initialization']),
  'src/lib/question-bank/import.ts::bankQuestionGradeSemester': FN('由题库题目的年级与学期生成年级学期字符串；高中真题没有学期信息时按上学期处理。', ['question-bank', 'data-transformation', 'utility']),
  'src/lib/question-bank/import.ts::composeBankQuestionText': FN('把题库单题转为错题题干：公共材料、题干与选项依次拼接。', ['question-bank', 'text-composition', 'utility']),
  'src/lib/question-bank/import.ts::importQuestionBank': FN('导入题库包到全站共享真题库：名称重复时拒绝以免覆盖已有题库，逐题写入题目与知识点等元数据；可选同时保存到用户错题本（经 saveQuestion，默认只进真题库不产生错题）。', ['question-bank', 'import', 'database', 'service'], 'complex'),
  'src/lib/question-bank/selection.ts::knowledgeScore': FN('计算题库题目与错题标签的知识点匹配分：名称归一化后同名 10 分、包含关系 5 分，无匹配返回 0。', ['question-selection', 'scoring', 'utility']),
  'src/lib/question-bank/selection.ts::selectBankQuestion': FN('从真题库按知识点选题：只返回知识点有匹配的题目（无匹配返回 null，不做同学科随机兜底），按同学段同学科筛选、排除最近练过的 20 条题干，同分题中优先所选难度、无候选时放宽。', ['question-selection', 'question-bank', 'database', 'service'], 'moderate'),
  'src/lib/question/mistake-status.ts::normalizeMistakeStatus': FN('把任意输入归一化为做答状态三态之一，非法值按 unknown 处理。', ['validation', 'utility', 'data-transformation']),
  'src/lib/question/mistake-status.ts::normalizeMistakeStatusForSave': FN('保存错题时归一化做答状态：错答文本非空时强制记为 wrong_attempt，否则按输入归一化。', ['validation', 'mistake-saving', 'utility']),
  'src/lib/question/mistake-status.ts::getMistakeStatusLabel': FN('按做答状态返回中文或英文显示标签。', ['internationalization', 'utility', 'display']),
  'src/lib/question/question-analysis.ts::parseImageDataUrl': FN('拆分图片 data URL 为 mimeType 与 base64 内容；不是 data URL 时原样返回。', ['utility', 'image-processing', 'parsing']),
  'src/lib/question/question-analysis.ts::analyzeQuestionForUser': FN('调用 AI 识别题目图片：按错题本学段学科取候选知识点、按用户年级规则确定年级上下文，识别后按年级规则解析最终年级并登记后台任务；AI 错误原样抛出由调用方映射错误码。', ['ai-service', 'recognition', 'service'], 'moderate'),
  'src/lib/question/question-analysis.ts::mapAnalysisError': FN('把识别异常映射为前端可翻译的错误码（额度、认证、连接、响应等）。', ['error-handling', 'internationalization', 'utility']),
  'src/lib/question/question-analysis.ts::analyzeQuestionTextForUser': FN('解析一道文字题（多题批次中的文字任务）：题干使用用户确认的原文不由 AI 改写，按错题本候选知识点与账户年级规则调用 AI。', ['ai-service', 'recognition', 'service'], 'moderate'),
  'src/lib/question/question-analysis.ts::splitQuestionsForUser': FN('调用 AI 分题（文字按行号、图片附带图片内容），并记入后台任务供前端跟踪。', ['ai-service', 'question-splitting', 'background-task']),
  'src/lib/question/question-deduplication.ts::loadDuplicateCandidates': FN('分页加载当前用户的完整题库作为判重候选集；不同错题本的题目也参与判重，不受导入时间限制。', ['deduplication', 'database', 'utility']),
  'src/lib/question/question-deduplication.ts::findDuplicateInCandidates': FN('在已加载的候选集中比较一道题的相似度，供批量导入复用同一候选集。', ['deduplication', 'similarity', 'utility']),
  'src/lib/question/question-deduplication.ts::findDuplicateQuestion': FN('分页加载并在用户全部题库中查找一道题的重复项。', ['deduplication', 'database', 'utility']),
  'src/lib/question/question-deduplication.ts::recordDuplicateQuestion': FN('与判重处于同一事务内为重复题保存本次做错快照，原题内容与历史记录均保留。', ['deduplication', 'database', 'transaction'], 'moderate'),
  'src/lib/question/question-deduplication.ts::runQuestionImportTransaction': FN('把判重与写入放在同一事务提交，并在进程内串行执行，避免同时导入的相同题目都判为新题或互相锁等待。', ['transaction', 'concurrency-control', 'database']),
  'src/lib/question/question-grade.ts::parseRecognizedGrade': FN('只接收年级清单中的 AI 识别结果，缺失或无法确定时保持未设置（返回 null）。', ['validation', 'grade-calculation', 'utility']),
  'src/lib/question/question-grade.ts::getFixedQuestionGrade': FN('取固定年级模式下的年级学期：用户指定了固定值则沿用（不随学年变化），否则按账户资料（教育阶段+入学年份）计算。', ['grade-calculation', 'rule-engine', 'utility']),
  'src/lib/question/question-grade.ts::getQuestionGradeContext': FN('构造传给 AI 的年级上下文：固定年级模式下传学生当前年级以约束知识点范围与解题方法，AI 识别模式不传。', ['grade-calculation', 'ai-service', 'utility']),
  'src/lib/question/question-grade.ts::resolveQuestionGrade': FN('解析题目最终年级学期：手工选择优先，其次应用用户规则（固定年级或按资料计算）；AI 结果缺失时不回填学生当前年级。', ['grade-calculation', 'rule-engine', 'utility']),
  'src/lib/question/question-grade.ts::needsQuestionGradeRecognition': FN('判断是否需要补充 AI 年级识别：仅当完全缺少识别字段时才需要，null 表示已尝试识别但无法确定。', ['grade-recognition', 'validation', 'utility']),
  'src/lib/question/question-save-failure.ts::classifyQuestionSaveError': FN('把保存/年级识别阶段的异常分类为可公开的保存失败结果：识别 AI 额度与拒绝、数据库只读、存储已满、数据库忙、JSON/Schema 校验失败等，不泄漏原始 SQL、路径、凭据或服务商原文。', ['error-handling', 'security', 'classification'], 'moderate'),
  'src/lib/question/question-save-hooks.ts::registerQuestionSaveHook': FN('注册一个题目保存钩子并返回取消注册函数；钩子在错题写入的同一事务内、afterWrite 之后按注册顺序执行。', ['hook', 'extension-point', 'event-handler']),
  'src/lib/question/question-save-hooks.ts::clearQuestionSaveHooksForTest': FN('仅供测试：清空所有已注册的全局题目保存钩子。', ['test-utility', 'hook']),
  'src/lib/question/question-save.ts::saveQuestion': FN('保存题目为错题的入口：返回领域结果——新题 created、重复题 duplicate（仅记录做错历史）、失败时携带可公开错误分类；失败记日志，HTTP 转换由 question-save-response 负责。', ['mistake-saving', 'service', 'transaction']),
  'src/lib/question/question-save.ts::saveQuestionInner': FN('错题保存主流程：schema 校验输入、事务外补充 AI 年级识别、解析卷别默认分组、解析或创建知识点标签、分配流水号与短 ID、判重（重复时保存做错快照）并在串行化事务内写入错题与执行保存钩子。', ['mistake-saving', 'transaction', 'core-logic', 'database'], 'complex'),
  'src/lib/question/question-type.ts::normalizeQuestionType': FN('把任意输入归一化为合法题型（QUESTION_TYPES 之一），无法识别时返回 null。', ['validation', 'utility', 'data-transformation']),
  'src/lib/question/reanswer-error.ts::getReanswerErrorMessage': FN('按后端返回的 AI 错误码（AI_AUTH_ERROR/AI_CONNECTION_FAILED/AI_RESPONSE_ERROR）选择重新解题失败的提示文案，多级回退到默认文案。', ['error-handling', 'internationalization', 'utility']),
  'src/lib/question/reanswer-request.ts::buildReanswerRequestBody': FN('组装重新解题请求体：题干、语言、学科必填，图片预览转 base64 附带，年级学期与所在错题本（subjectId，用于限定候选知识点）可选。', ['request-building', 'utility', 'data-transformation'], 'moderate'),
  'src/lib/seq-no/seq-no.ts::allocateSeqNo': FN('为用户分配下一个错题流水号：在创建错题的同一事务内原子自增用户计数器，并发保存不会重号。', ['sequence-number', 'transaction', 'database']),
  'src/lib/seq-no/seq-no.ts::resolveImportedSeqNo': FN('导入备份时确定错题流水号：备份编号仍空闲则保留并把用户计数器推进到不小于该编号，否则分配新编号。', ['sequence-number', 'import', 'transaction']),
  'src/lib/svg-animation.ts::sanitizeSvgAnimation': FN('从 AI 回复中取出动画 SVG 并净化（复用配图净化规则、保留 SMIL/CSS 动画）：删除改写链接属性的动画，内嵌讲解稿重新规范化，无效或超长返回 null。', ['svg', 'sanitization', 'security']),
  'src/lib/svg-animation.ts::decodeXmlText': FN('解码 XML 文本内容，还原常见转义实体。', ['utility', 'parsing', 'xml']),
  'src/lib/svg-animation.ts::parseNarration': FN('校验并规范化讲解稿（JSON 字符串或数组）：每段需有非负 begin（秒）与非空 text，按 begin 排序、同一时间的多段合并、过长文字截断；无有效段落返回 null。', ['narration', 'validation', 'parsing'], 'moderate'),
  'src/lib/svg-animation.ts::getEmbeddedNarration': FN('读取 SVG 内 <metadata id="narration"> 中保存的讲解稿；没有或无效时返回 null。', ['narration', 'svg', 'utility']),
  'src/lib/svg-animation.ts::embedNarration': FN('把讲解稿写入 SVG（替换已有讲解稿并放在根元素开头）；narration 为 null 时只删除已有讲解稿。', ['narration', 'svg', 'serialization']),
  'src/lib/svg-animation.ts::parseClockValue': FN('解析 SMIL 时钟值（如 2s、500ms、1.5、0:05、1min）为秒数，无法解析时返回 null。', ['svg', 'parsing', 'utility']),
  'src/lib/svg-animation.ts::getSvgAnimationDuration': FN('计算动画总时长（秒）：取各 SMIL 动画元素 begin + dur × repeatCount 的最大值；begin 引用其他元素（如 a.end）或无限循环的动画不计入。', ['svg', 'animation', 'time-calculation']),
  'src/lib/svg-animation.ts::getAppearTime': FN('求元素开始显示的时间：从自身向上查找控制可见性的 <set>/<animate> 并取显示动画的 begin；一直可见时为 0，无法确定时返回 null。', ['svg', 'animation', 'utility']),
  'src/lib/svg-animation.ts::extractSubtitleNarration': FN('为没有讲解稿的旧动画从画面底部字幕区的 <text> 提取朗读内容，按元素出现时间分段；参数为已渲染的 SVG 根元素，仅在浏览器中调用。', ['svg', 'narration', 'browser-api']),
  'src/lib/svg-animation.ts::getSvgAspectRatio': FN('由 viewBox（或 width/height）得出动画宽高比，缺省为 8:5。', ['svg', 'utility', 'layout']),
  'src/lib/svg-animation.ts::buildSvgAnimationDocument': FN('构建放进 sandbox iframe 的 HTML 文档：CSP 禁止加载任何外部资源，SVG 铺满画面。', ['svg', 'security', 'browser-api']),
  'src/lib/svg-narration/browser-speech.ts::getSynth': FN('获取浏览器 speechSynthesis 对象；不支持的环境（含 SSR）返回 null。', ['browser-api', 'text-to-speech', 'utility']),
  'src/lib/svg-narration/browser-speech.ts::findVoice': FN('按语言前缀（zh/cmn、en）筛选系统语音，优先匹配地区偏好（zh-CN/en-US）的本地语音。', ['text-to-speech', 'browser-api', 'utility']),
  'src/lib/svg-narration/browser-speech.ts::unlockSpeech': FN('iOS 语音解锁：在用户点击处理中朗读一段无声内容，此后定时触发的朗读才会出声；整个页面只需解锁一次。', ['text-to-speech', 'browser-api', 'ios-compatibility']),
  'src/lib/svg-narration/browser-speech.ts::resetSpeechUnlockForTest': FN('仅供测试：重置浏览器语音的解锁状态。', ['test-utility', 'text-to-speech']),
  'src/lib/svg-narration/browser-speech.ts::isSpeechUnlocked': FN('查询浏览器语音是否已解锁。', ['text-to-speech', 'utility', 'state-query']),
  'src/lib/svg-narration/playback.ts::createSvgNarrationPlayback': FN('创建讲解播放控制器：时间轴进入某段 begin 时朗读该段，上一段未读完且画面快到下一段时暂停等待；云端 TTS 优先、失败回退浏览器语音（每段只回退一次），提供 update/stop/dispose 接口，用 generation 标记忽略已取消的回调。', ['text-to-speech', 'playback-control', 'factory'], 'complex'),
  'src/lib/svg-narration/timing.ts::readStorage': FN('安全读取 localStorage（异常时返回 null，兼容 SSR 与隐私模式）。', ['utility', 'storage', 'browser-api']),
  'src/lib/svg-narration/timing.ts::writeStorage': FN('安全写入 localStorage；无痕模式等无法写入时静默失败，只在本次会话生效。', ['utility', 'storage', 'browser-api']),
  'src/lib/svg-narration/timing.ts::maxSpeakingMs': FN('按文字长度与语速估计最长朗读时长（毫秒）：超过后视为读完，防止浏览器不触发 onend 时画面一直等待。', ['time-calculation', 'text-to-speech', 'utility']),
  'src/lib/svg-narration/timing.ts::segmentIndexAt': FN('返回时间点所在的讲解段索引（最后一个 begin ≤ time 的段），在第一段之前为 -1。', ['time-calculation', 'narration', 'utility']),
  'src/lib/svg-narration/timing.ts::nextRate': FN('语速循环切换：返回 NARRATION_RATES 中当前值的下一个（到末尾回到开头）。', ['utility', 'text-to-speech', 'rate-control']),
  'src/lib/tags/knowledge-tags.ts::calculateGradeNumber': FN('根据教育阶段（小学/初中/高中）与入学年份计算当前年级数字（1-12）：当前月份在 9 月前视为未开学减 1，超出学段范围返回 null。', ['grade-calculation', 'utility', 'tag-system'], 'moderate'),
  'src/lib/tags/knowledge-tags.ts::inferSubjectFromName': FN('从错题本名称按中英文关键词推断学科标识（数学/物理/化学/英语等 10 科），推断不出返回 null。', ['utility', 'inference', 'tag-system']),
  'src/lib/tags/retag.ts::suggestTagsForText': FN('基于题目文本、答案解析与可选知识点范围调用 AI 选出知识点、评定难度星级与题型，可被单题与批量路径复用。', ['ai-service', 'tag-system', 'utility'], 'moderate'),
  'src/lib/tags/retag.ts::suggestTagsForItem': FN('用 AI 从当前知识点库为一道错题选取知识点并评定难度星级（不保存）：题目与解答过程一并交给 AI，系统标签换成 AI 选出的、保留自定义标签，并按年级规则确定年级上下文。', ['ai-service', 'tag-system', 'service'], 'moderate'),
  'src/lib/tags/retag.ts::previewRetagErrorItem': FN('只返回 AI 建议的知识点而不保存，供编辑标签界面预填。', ['ai-service', 'tag-system', 'preview']),
  'src/lib/tags/retag.ts::retagErrorItem': FN('用 AI 为一道错题重新选取知识点并评定难度星级后保存：替换原有系统标签、保留自定义标签；AI 未给出星级时保留原星级，仅在题目当前题型为空时写入 AI 判断的题型。', ['ai-service', 'tag-system', 'service']),
  'src/lib/tags/retag.ts::getRetagJob': FN('查询某错题本批量重新标注任务的当前状态（按 userId+subjectId 定位）。', ['background-task', 'state-query', 'utility']),
  'src/lib/tags/retag.ts::startRetagJob': FN('在后台为错题本中的全部题目重新生成知识点（并发 2）：同一错题本已在运行时直接返回当前状态；支持路由层用 reserveBackgroundTask 预占的任务句柄，便于额度不足等场景统一取消。', ['background-task', 'ai-service', 'tag-system', 'concurrency-control'], 'moderate'),
  'src/lib/tags/tag-hierarchy.ts::sortTagsByParent': FN('对标签做 DFS 拓扑排序，保证父节点排在子节点之前以兼容备份文件中的任意顺序；检测到循环父子关系时抛出错误。', ['tag-system', 'sorting', 'utility']),
  'src/lib/tags/tag-recognition.ts::findParentTagIdForGrade': FN('在指定学科与标签体系的系统根标签（年级节点）中按年级学期名称匹配，返回年级父节点 ID 供新标签挂靠；无年级或匹配不到时返回 null。', ['tag-system', 'database', 'utility'], 'moderate'),
  'src/lib/tags/tag-resolver.ts::inferTagScope': FN('从错题本记录推断标签写入的学科与标签体系：学科以创建时保存的 subjectKey 为准，旧数据按名称推断（推断不出为 other）；标签体系取错题本自身值，缺省 default。', ['tag-system', 'inference', 'utility']),
  'src/lib/tags/tag-resolver.ts::resolveOrCreateTags': FN('在错题本的 tagSet 内按名称查找系统标签或当前用户标签，找不到时经年级父节点新建用户标签；重复名称只处理一次（保持首次出现顺序），空白名称跳过。', ['tag-system', 'database', 'service'], 'moderate'),
};

// ---------- build node sets ----------
const resultsByPath = new Map(extract.results.map(r => [r.path, r]));
const fileNodeIds = new Map(); // path -> node id (all are 'file:' since all are code)
const fnNodeSet = new Map(); // path -> Set of function names with nodes
const fnLineRange = new Map(); // path::name -> [start,end]
const fnExported = new Map(); // path::name -> bool

for (const r of extract.results) {
  const exportNames = new Set((r.exports || []).map(e => e.name));
  const set = new Set();
  for (const f of (r.functions || [])) {
    const lines = f.endLine - f.startLine + 1;
    const exported = exportNames.has(f.name);
    if (exported || lines >= 10) {
      set.add(f.name);
      fnLineRange.set(r.path + '::' + f.name, [f.startLine, f.endLine]);
      fnExported.set(r.path + '::' + f.name, exported);
    }
  }
  fnNodeSet.set(r.path, set);
  fileNodeIds.set(r.path, 'file:' + r.path);
}

// sanity: every function node has metadata
const missingMeta = [];
for (const [p, set] of fnNodeSet) for (const n of set) if (!FN_META[p + '::' + n]) missingMeta.push(p + '::' + n);
for (const p of fileNodeIds.keys()) if (!FILE_META[p]) missingMeta.push('FILE:' + p);
if (missingMeta.length) { console.error('MISSING META:', missingMeta); process.exit(1); }

// ---------- nodes ----------
const nodes = [];
for (const r of extract.results) {
  const meta = FILE_META[r.path];
  const node = {
    id: 'file:' + r.path,
    type: 'file',
    name: path.basename(r.path),
    filePath: r.path,
    summary: meta.s,
    tags: meta.t,
    complexity: meta.c,
  };
  if (meta.n) node.languageNotes = meta.n;
  nodes.push(node);
  for (const fname of fnNodeSet.get(r.path)) {
    const fm = FN_META[r.path + '::' + fname];
    nodes.push({
      id: `function:${r.path}:${fname}`,
      type: 'function',
      name: fname,
      filePath: r.path,
      lineRange: fnLineRange.get(r.path + '::' + fname),
      summary: fm.s,
      tags: fm.t,
      complexity: fm.c,
    });
  }
}

// ---------- edges ----------
const edges = [];
const seen = new Set();
function addEdge(source, target, type, weight) {
  if (source === target) return;
  const key = source + '|' + target + '|' + type;
  if (seen.has(key)) return;
  seen.add(key);
  edges.push({ source, target, type, direction: 'forward', weight });
}

// contains + exports
for (const r of extract.results) {
  for (const fname of fnNodeSet.get(r.path)) {
    const fid = `function:${r.path}:${fname}`;
    addEdge('file:' + r.path, fid, 'contains', 1.0);
    if (fnExported.get(r.path + '::' + fname)) addEdge('file:' + r.path, fid, 'exports', 0.8);
  }
}

// imports (1:1 from batchImportData)
let importCount = 0;
for (const r of extract.results) {
  for (const dep of (importData[r.path] || [])) {
    addEdge('file:' + r.path, 'file:' + dep, 'imports', 0.7);
    importCount++;
  }
}

// calls: match callGraph callees against symbols of imported files
const BLOCK = new Set(['prisma', 'logger', 'translations']);
// symbol index: file -> symbols (for in-batch: exported function-node names; for cross-batch: neighborMap symbols)
const neighborSyms = new Map(); // srcPath -> Map(file -> Set(symbols))
for (const r of extract.results) {
  const m = new Map();
  for (const nb of (neighborMap[r.path] || [])) m.set(nb.path, new Set(nb.symbols || []));
  neighborSyms.set(r.path, m);
}
let callsCount = 0;
for (const r of extract.results) {
  const nodeFns = fnNodeSet.get(r.path);
  const imported = importData[r.path] || [];
  // symbol -> candidate files
  const symFiles = new Map();
  for (const dep of imported) {
    let syms;
    if (resultsByPath.has(dep)) syms = fnNodeSet.get(dep); // in-batch: only function nodes
    else syms = (neighborSyms.get(r.path) || new Map()).get(dep);
    if (!syms) continue;
    for (const s of syms) {
      if (BLOCK.has(s) || s.length < 4) continue;
      // calls edges must target functions: skip constants/schemas (non-camelCase symbols)
      if (!/^[a-z]/.test(s)) continue;
      if (!symFiles.has(s)) symFiles.set(s, []);
      symFiles.get(s).push(dep);
    }
  }
  // map lineNumber -> smallest enclosing function node (for calls made inside nested closures)
  const ranges = [...nodeFns].map(n => ({ n, ...{ s: fnLineRange.get(r.path + '::' + n)[0], e: fnLineRange.get(r.path + '::' + n)[1] } }));
  const enclosing = (line) => {
    let best = null;
    for (const rg of ranges) if (line >= rg.s && line <= rg.e && (!best || (rg.e - rg.s) < (best.e - best.s))) best = rg;
    return best ? best.n : null;
  };
  for (const e of (r.callGraph || [])) {
    let caller = e.caller;
    if (!nodeFns.has(caller)) {
      caller = e.lineNumber ? enclosing(e.lineNumber) : null;
      if (!caller) continue;
    }
    const callee = e.callee || '';
    for (const [sym, files] of symFiles) {
      if (files.length !== 1) continue; // ambiguous
      const re = new RegExp('\\b' + sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
      if (re.test(callee)) {
        addEdge(`function:${r.path}:${caller}`, `function:${files[0]}:${sym}`, 'calls', 0.8);
        callsCount++;
      }
    }
  }
}

// ---------- partition & write ----------
const files = extract.results.map(r => r.path).sort();
const nodeCount = nodes.length, edgeCount = edges.length;
const nodeById = new Map(nodes.map(n => [n.id, n]));

function buildParts(parts) {
  const chunk = Math.ceil(files.length / parts);
  const out = [];
  for (let k = 0; k < parts; k++) {
    const partFiles = new Set(files.slice(k * chunk, (k + 1) * chunk));
    if (partFiles.size === 0) continue;
    const partNodes = nodes.filter(n => partFiles.has(n.filePath));
    const partEdges = edges.filter(e => {
      const src = nodeById.get(e.source);
      return src && partFiles.has(src.filePath);
    });
    out.push({ partNodes, partEdges });
  }
  return out;
}

let parts = Math.max(1, Math.ceil(Math.max(nodeCount / 60, edgeCount / 120)));
let built = buildParts(parts);
while (built.some(p => p.partNodes.length > 60 || p.partEdges.length > 120) && parts < files.length) {
  parts++;
  built = buildParts(parts);
}
console.log(`nodes=${nodeCount} edges=${edgeCount} (imports=${importCount}, calls=${callsCount}) parts=${parts}`);

const outDir = path.join(UA, 'intermediate');
fs.mkdirSync(outDir, { recursive: true });
built.forEach(({ partNodes, partEdges }, i) => {
  const fname = built.length === 1 ? 'batch-3.json' : `batch-3-part-${i + 1}.json`;
  fs.writeFileSync(path.join(outDir, fname), JSON.stringify({ nodes: partNodes, edges: partEdges }, null, 1));
  console.log(`${fname}: nodes=${partNodes.length} edges=${partEdges.length}`);
});

// ---------- validation ----------
const inBatchFnIds = new Set(nodes.filter(n => n.type === 'function').map(n => n.id));
const allFileIds = new Set(nodes.filter(n => n.type === 'file').map(n => n.id));
const importTargets = new Set();
for (const arr of Object.values(importData)) for (const p of arr) importTargets.add('file:' + p);
const neighborFnTargets = new Set();
for (const arr of Object.values(neighborMap)) for (const nb of arr) for (const s of (nb.symbols || [])) {
  neighborFnTargets.add(`function:${nb.path}:${s}`);
  neighborFnTargets.add(`class:${nb.path}:${s}`);
}
let bad = 0;
for (const e of edges) {
  for (const end of [e.source, e.target]) {
    if (nodeById.has(end)) continue;
    if (importTargets.has(end)) continue;
    if (neighborFnTargets.has(end)) continue;
    if (allFileIds.has(end)) continue;
    console.error('UNRESOLVED EDGE END:', end, JSON.stringify(e));
    bad++;
  }
}
// duplicate node ids
const ids = nodes.map(n => n.id);
if (new Set(ids).size !== ids.length) { console.error('DUPLICATE NODE IDS'); bad++; }
// import edge count check
const expectedImports = Object.values(importData).reduce((a, b) => a + b.length, 0);
const actualImports = edges.filter(e => e.type === 'imports').length;
console.log(`imports expected=${expectedImports} actual=${actualImports}`);
if (expectedImports !== actualImports) { console.error('IMPORT COUNT MISMATCH'); bad++; }
console.log(bad === 0 ? 'VALIDATION OK' : `VALIDATION FAILED (${bad})`);
process.exit(bad === 0 ? 0 : 1);
