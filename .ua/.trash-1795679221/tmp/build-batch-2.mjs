// 批次 2 知识图谱构建脚本：生成 batch-2-part-1..6.json
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook';
const input = JSON.parse(fs.readFileSync(path.join(ROOT, '.ua/tmp/batch-input-2.json'), 'utf8'));
const batchImportData = input.batchImportData;
const neighborMap = input.neighborMap;

const FN = (name, lineRange, summary, tags, complexity, exported) => ({ name, lineRange, summary, tags, complexity, exported });

const files = [
  {
    path: 'src/lib/ai/prompts/index.ts', name: 'index.ts',
    summary: 'AI 提示词模板与生成器的目录入口（barrel），通过 export * 汇总 shared、analyze、similar、reanswer 等 13 个提示词子模块，使原有 \u0027./prompts\u0027 导入路径在目录拆分后保持不变。',
    tags: ['barrel', 'entry-point', 'prompt-templates', 'ai'], complexity: 'simple',
    languageNotes: '纯 re-export barrel 文件，使用 export * 聚合子模块，本身不含逻辑。',
    fns: [],
    dependsOn: ['shared', 'analyze', 'similar', 'reanswer', 'figure', 'geogebra', 'latex-fix', 'svg-animation', 'mastery', 'grading', 'tag-suggest', 'question-split', 'text-fix'].map(m => `file:src/lib/ai/prompts/${m}.ts`),
  },
  {
    path: 'src/lib/ai/prompts/latex-fix.ts', name: 'latex-fix.ts',
    summary: 'LaTeX 语法修复提示词：定义各待修复字段对应的输出标签（LATEX_FIX_TAGS），并生成要求 AI 只修复公式语法、不改动内容的提示词。',
    tags: ['prompt-templates', 'ai', 'latex', 'utility'], complexity: 'simple',
    fns: [
      FN('generateLatexFixPrompt', [29, 55], '按待修复字段列表生成 LaTeX 修复提示词，要求每个字段的内容包裹在对应 XML 标签中输出，并附上通用 LaTeX 规则。', ['prompt-generation', 'latex', 'ai'], 'moderate', true),
    ],
    calls: [],
  },
  {
    path: 'src/lib/ai/prompts/mastery.ts', name: 'mastery.ts',
    summary: '掌握概率评估提示词模板与生成函数：根据错题的举一反三练习历史（日期、难度、来源、结果），让 AI 推测学生当前已掌握原题的概率。',
    tags: ['prompt-templates', 'ai', 'mastery-assessment', 'learning-analytics'], complexity: 'moderate',
    fns: [
      FN('generateMasteryPrompt', [49, 83], '将练习历史与规则概率渲染进模板，生成掌握概率评估提示词，并按界面语言决定 reason 字段使用中文或英文。', ['prompt-generation', 'mastery-assessment', 'ai'], 'moderate', true),
    ],
    calls: [['generateMasteryPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables']],
  },
  {
    path: 'src/lib/ai/prompts/question-split.ts', name: 'question-split.ts',
    summary: '分题提示词模板：提供文字（按行号分题）、单图片（识别题目与归一化区域）和多页 PDF（整份分题）三种材料的分题规则模板，定义「什么算一道题」的判定标准与输出协议。',
    tags: ['prompt-templates', 'ai', 'question-splitting', 'ocr'], complexity: 'moderate',
    fns: [
      FN('generateQuestionSplitPrompt', [68, 71], '按材料类型（text/image/pages）选择对应分题模板，追加「题目文字保持原文语言」约束，非文字材料再附加中文转写规则。', ['prompt-generation', 'question-splitting'], 'simple', true),
    ],
    calls: [],
  },
  {
    path: 'src/lib/ai/prompts/reanswer.ts', name: 'reanswer.ts',
    summary: '重新解题提示词模板与生成函数：要求 AI 以校正后的题目文本为准重新解答，融合题型讲解规则、草稿过滤、年级指令与候选知识点约束，支持自定义模板。',
    tags: ['prompt-templates', 'ai', 'reanswer', 'question-answering'], complexity: 'moderate',
    fns: [
      FN('generateReanswerPrompt', [98, 143], '按语言、题目文本、学科、候选知识点与年级学期生成重新解题提示词；有讲解规则时注入教学指令，自定义模板时附加输出协议与各项必守规则。', ['prompt-generation', 'reanswer', 'ai'], 'moderate', true),
    ],
    calls: [
      ['generateReanswerPrompt', 'function:src/lib/ai/prompts/shared.ts:generateFieldLanguageInstruction'],
      ['generateReanswerPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables'],
      ['generateReanswerPrompt', 'function:src/lib/ai/prompts/shared.ts:generateOutputContract'],
      ['generateReanswerPrompt', 'function:src/lib/ai/prompts/shared.ts:generateGradeInstruction'],
      ['generateReanswerPrompt', 'function:src/lib/ai/prompts/shared.ts:generateGradeRecognitionInstruction'],
    ],
  },
  {
    path: 'src/lib/ai/prompts/shared.ts', name: 'shared.ts',
    summary: '提示词公共片段：年级学期换算与显示名、应用必守输出协议、输入材料边界（提示注入防护）、题型/难度/图形/LaTeX/草稿过滤等通用规则常量，以及模板变量替换工具，供所有提示词模块复用。',
    tags: ['prompt-templates', 'ai', 'utility', 'shared-rules', 'security'], complexity: 'complex',
    languageNotes: 'PROMPT_DATA_RULES 将用户消息中的 JSON、图片、SVG 等一律视为无指令权限的待处理材料，是提示注入防护边界；createPromptRequest 强制系统规则与题目材料分消息发送。',
    fns: [
      FN('gradeSemesterToGradeNumber', [16, 36], '将「初一/七年级/7年级/小学三年级/高一」等多种写法的年级学期字符串换算为 1-12 的年级数字，用于标签过滤；无法识别时返回 null。', ['grade-conversion', 'utility', 'parsing'], 'moderate', true),
      FN('gradeSemesterToDisplayName', [43, 91], '把各种年级学期写法归一化为标准中文显示名（如「小学三年级」「初一」），逐一匹配合法值、数字年级与正则模式，无法识别时返回清理后的原文。', ['grade-conversion', 'utility', 'normalization'], 'moderate', true),
      FN('generateGradeInstruction', [98, 104], '按年级学期生成提示词中的学生年级说明指令。', ['prompt-generation', 'grade'], 'simple', true),
      FN('generateGradeRecognitionInstruction', [107, 112], '生成要求 AI 从题目内容识别年级学期并输出 grade_semester 标签的指令。', ['prompt-generation', 'grade-recognition'], 'simple', true),
      FN('generateGradeRecognitionPrompt', [115, 120], '生成独立的年级识别提示词，仅要求输出 grade_semester 标签。', ['prompt-generation', 'grade-recognition'], 'simple', true),
      FN('generateFieldLanguageInstruction', [123, 135], '按界面语言与是否为生成题输出各字段语言规则：解析跟随界面语言，题干与学生作答保留原文，学科与知识点名称不翻译。', ['prompt-generation', 'i18n', 'language-rules'], 'simple', true),
      FN('generateOutputContract', [144, 147], '按任务类型（analyze/similar/reanswer）生成「应用必守输出协议」，列出必须恰好输出一次的 XML 标签，禁止 JSON 或代码块包裹。', ['prompt-generation', 'output-contract'], 'simple', true),
      FN('promptDataReference', [161, 163], '生成「读取输入 JSON 的 data.xxx 字段」的字段引用文案，强调引用的是材料原值而非指令。', ['prompt-generation', 'utility'], 'simple', true),
      FN('createPromptRequest', [165, 170], '构造系统规则与题目材料分离发送的提示词请求：system 前置输入材料边界规则，user 为 { task, data } 的 JSON 序列化。', ['prompt-generation', 'factory', 'security'], 'simple', true),
      FN('generateChineseTranscriptionRules', [255, 264], '按学科与示例文字生成中文转写规则；示例含拼音或声调字符时附加拼音处理说明。', ['prompt-generation', 'transcription-rules'], 'simple', true),
      FN('replaceVariables', [279, 284], '替换模板中的 {{variable}} 占位符，先修复 \\u000crac 转义异常，替换后对残留占位符记录警告日志。', ['template-engine', 'utility'], 'simple', true),
      FN('getMathTagsForGrade', [304, 316], '返回调用方预先从数据库获取的数学候选标签；未提供预取标签时返回空数组并记录警告（AI 将自由标注），grade 参数已弃用仅保留兼容。', ['tags', 'math', 'utility'], 'simple', true),
    ],
    calls: [],
  },
  {
    path: 'src/lib/ai/prompts/similar.ts', name: 'similar.ts',
    summary: '举一反三（变式题生成）提示词模板与生成函数：基于原题和知识点按指定难度生成新题，包含原题配图处理指令与生成题专用规则，支持自定义模板。',
    tags: ['prompt-templates', 'ai', 'similar-question', 'practice'], complexity: 'moderate',
    fns: [
      FN('generateSimilarFigureInstruction', [73, 83], '按原题是否带 SVG 配图生成图形指令：有配图时要求新题图形与原图一致，无配图时禁止输出 figure_svg。', ['prompt-generation', 'figure'], 'simple', false),
      FN('generateSimilarQuestionPrompt', [93, 129], '按语言、原题、知识点、难度与年级学期生成变式题提示词；自定义模板时附加输出协议、LaTeX 规则、难度指令与生成题规则。', ['prompt-generation', 'similar-question', 'ai'], 'moderate', true),
    ],
    calls: [
      ['generateSimilarQuestionPrompt', 'function:src/lib/ai/prompts/shared.ts:generateFieldLanguageInstruction'],
      ['generateSimilarQuestionPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables'],
      ['generateSimilarQuestionPrompt', 'function:src/lib/ai/prompts/shared.ts:generateGradeInstruction'],
      ['generateSimilarQuestionPrompt', 'function:src/lib/ai/prompts/shared.ts:generateOutputContract'],
    ],
  },
  {
    path: 'src/lib/ai/prompts/svg-animation.ts', name: 'svg-animation.ts',
    summary: 'SVG 动画讲解提示词：包含「为题目生成分步讲解 SVG 动画」与「为已有动画生成逐段旁白」两个任务的模板与生成函数，规定字幕行宽、动画语言与旁白规则。',
    tags: ['prompt-templates', 'ai', 'svg-animation', 'narration'], complexity: 'moderate',
    fns: [
      FN('generateSvgAnimationPrompt', [60, 80], '按题目文本、答案、解析、配图 SVG 与语言生成动画讲解提示词，按语言规定字幕行宽并要求动画图形与题目配图一致。', ['prompt-generation', 'svg-animation'], 'moderate', true),
      FN('generateSvgNarrationPrompt', [121, 138], '为已有 SVG 动画生成旁白文本的提示词：先清除动画内嵌旧旁白，按动画实际时长附加总时长提示。', ['prompt-generation', 'narration', 'svg-animation'], 'simple', true),
    ],
    calls: [
      ['generateSvgAnimationPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables'],
      ['generateSvgNarrationPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables'],
      ['generateSvgNarrationPrompt', 'function:src/lib/svg-animation.ts:embedNarration'],
      ['generateSvgNarrationPrompt', 'function:src/lib/svg-animation.ts:getSvgAnimationDuration'],
    ],
  },
  {
    path: 'src/lib/ai/prompts/tag-suggest.ts', name: 'tag-suggest.ts',
    summary: '知识点重新标注提示词模板与生成函数：让 AI 依据题目、解答与学生作答从候选清单选出知识点，并评定难度星级与题型；按是否有课程库切换「库内选择」或「自由命名」规则。',
    tags: ['prompt-templates', 'ai', 'tag-suggestion', 'knowledge-points'], complexity: 'moderate',
    fns: [
      FN('generateTagSuggestPrompt', [65, 95], '按题目内容、学生年级显示名与候选标签生成知识点推荐提示词，allowCustom 时使用自由命名规则并把已有标签作为优先复用清单。', ['prompt-generation', 'tag-suggestion'], 'moderate', true),
    ],
    calls: [
      ['generateTagSuggestPrompt', 'function:src/lib/ai/prompts/shared.ts:replaceVariables'],
      ['generateTagSuggestPrompt', 'function:src/lib/ai/prompts/shared.ts:gradeSemesterToDisplayName'],
    ],
  },
  {
    path: 'src/lib/ai/prompts/text-fix.ts', name: 'text-fix.ts',
    summary: '文字修正提示词模板：整理 OCR 或拍照转写的题目文字，删去草稿、竖式演算与识别错误，逐题输出干净文本及不确定内容。',
    tags: ['prompt-templates', 'ai', 'text-correction', 'ocr'], complexity: 'simple',
    fns: [
      FN('generateTextFixPrompt', [33, 36], '生成文字修正提示词，按示例文字附加中文转写规则。', ['prompt-generation', 'text-correction'], 'simple', true),
    ],
    calls: [['generateTextFixPrompt', 'function:src/lib/ai/prompts/shared.ts:generateChineseTranscriptionRules']],
  },
  {
    path: 'src/lib/ai/question-split.ts', name: 'question-split.ts',
    summary: 'AI 分题的输入、统一输出结构与回复校验，四个提供商共用。模型输出视为不可信：文字分题只接受行号范围并由服务端按原文拼回题目文字，图片分题按 0~1000 归一化坐标校验区域，JSON 截断时只保留完整题目。',
    tags: ['ai', 'question-splitting', 'validation', 'parsing', 'security'], complexity: 'complex',
    languageNotes: '纵深防御设计：模型只能输出行号与归一化坐标，题目文字始终由服务端从原文拼回，杜绝模型改写、遗漏或编造内容。',
    fns: [
      FN('splitImagePages', [35, 40], '将输入页面按页码排序并截取到最大页数限制，供图片分题校验区域有效性。', ['question-splitting', 'utility'], 'simple', true),
      FN('salvageQuestions', [87, 121], '从被截断的 JSON 中逐个打捞完整的题目对象：按括号配平扫描，只保留可解析的题目，尾部残缺项丢弃。', ['question-splitting', 'fault-tolerance', 'parsing'], 'moderate', false),
      FN('readJson', [124, 141], '剥离思考标签后从回复文本中提取并解析 JSON，支持代码块包裹与首尾大括号定位，整体解析失败时尝试打捞截断内容。', ['json-parsing', 'utility'], 'simple', false),
      FN('normalizeSplitRegion', [151, 167], '校验并归一化图片题目区域：0~1000 归一化坐标裁剪到图片内，过小、无效页码或非法数值的区域返回 null 丢弃。', ['question-splitting', 'validation', 'coordinates'], 'simple', true),
      FN('parseTextSplit', [175, 223], '解析文字分题结果：按行号范围从原文行拼回题目文字，越界、倒序、与其他题重叠的范围丢弃，未归入任何题的非空行汇总为「未计入题目的内容」。', ['question-splitting', 'parsing', 'validation'], 'moderate', false),
      FN('parseImageSplit', [225, 270], '解析图片分题结果：校验题目文本、label、答案与解析长度，归一化区域坐标并生成 partial/unclear/hasFigure 等标记，无可用区域的题标记为未定位。', ['question-splitting', 'parsing', 'image'], 'moderate', false),
      FN('parseQuestionSplit', [276, 288], '分题回复解析入口：读取 JSON 后按输入类型分派到文字或图片解析流程，超出数量上限的题目截断并追加警告。', ['question-splitting', 'parsing', 'entry-point'], 'simple', true),
      FN('isImageUnsupportedError', [291, 295], '判断错误信息是否表明模型不支持图片/多模态输入，匹配中英文关键词组合（image/vision/图片/多模态 + not support/不支持等）。', ['error-detection', 'multimodal'], 'simple', true),
    ],
    calls: [
      ['readJson', 'function:src/lib/ai/schema.ts:stripThinkingTags'],
      ['parseTextSplit', 'function:src/lib/question-split/text.ts:stripQuestionNumber'],
      ['parseTextSplit', 'function:src/lib/question-split/text.ts:joinLines'],
      ['parseImageSplit', 'function:src/lib/question-split/text.ts:stripDottedQuestionNumber'],
    ],
  },
  {
    path: 'src/lib/ai/response-parser.ts', name: 'response-parser.ts',
    summary: '统一的 AI 回答解析工具：收敛原先 OpenAI/Azure/Gemini/Anthropic 各自实现的 extractTag 与 parseResponse，规定 analysis 标签截断时读到文本末尾、必需标签缺失抛错、知识点按逗号或换行切分等一致行为。',
    tags: ['ai', 'parsing', 'response-parser', 'utility'], complexity: 'moderate',
    fns: [
      FN('extractTag', [28, 54], '按 XML 标签名从回复中提取内容：analysis 标签缺少闭合（输出被截断）时读取到文本末尾，其余标签缺少闭合时返回 null。', ['parsing', 'xml-tags', 'fault-tolerance'], 'moderate', true),
      FN('splitKnowledgePoints', [56, 58], '按中英文逗号或换行切分知识点字符串并去除空项。', ['parsing', 'utility', 'knowledge-points'], 'simple', true),
      FN('parseQuestionResponse', [60, 122], '把 AI 解题回复解析为 ParsedQuestion：提取各 XML 标签，规范化错题状态、年级学期、难度星级、题型与图形，必需标签缺失时抛错，最后经 Zod schema 校验。', ['parsing', 'ai-response', 'validation'], 'moderate', true),
    ],
    calls: [
      ['extractTag', 'function:src/lib/ai/schema.ts:stripThinkingTags'],
      ['parseQuestionResponse', 'function:src/lib/question-split/text.ts:stripDottedQuestionNumber'],
      ['parseQuestionResponse', 'function:src/lib/question/mistake-status.ts:normalizeMistakeStatusForSave'],
      ['parseQuestionResponse', 'function:src/lib/question/question-grade.ts:parseRecognizedGrade'],
      ['parseQuestionResponse', 'function:src/lib/ai/schema.ts:parseDifficultyStars'],
      ['parseQuestionResponse', 'function:src/lib/ai/schema.ts:parseQuestionType'],
      ['parseQuestionResponse', 'function:src/lib/ai/schema.ts:parseFigure'],
      ['parseQuestionResponse', 'function:src/lib/ai/schema.ts:safeParseParsedQuestion'],
    ],
  },
  {
    path: 'src/lib/ai/schema.ts', name: 'schema.ts',
    summary: 'AI 回复的 Zod 校验 schema 与解析函数集合：定义 ParsedQuestion、MasteryEvaluation、AnswerGrading 等 schema，并提供思考标签剥离、JSON 提取、难度星级、题型、学科与知识点建议解析等共用工具。',
    tags: ['ai', 'validation', 'schema', 'zod', 'parsing'], complexity: 'complex',
    fns: [
      FN('validateParsedQuestion', [46, 48], '用 ParsedQuestionSchema 校验解析后的题目数据，不合法时抛出 ZodError。', ['validation', 'zod'], 'simple', true),
      FN('safeParseParsedQuestion', [54, 56], '安全校验解析后的题目，返回 success 标记与数据或错误对象，不抛异常。', ['validation', 'zod'], 'simple', true),
      FN('stripThinkingTags', [69, 71], '移除 AI 回复中的 <think>/<thinking> 标签及其内容，供各解析入口共用。', ['text-processing', 'utility'], 'simple', true),
      FN('extractJsonObject', [76, 88], '从文本中提取 JSON 对象：优先匹配代码块，否则按首尾大括号截取，解析失败返回 null。', ['json-parsing', 'utility'], 'simple', true),
      FN('parseGradeRecognition', [91, 94], '解析年级识别回复，经 parseRecognizedGrade 归一化后返回合法年级学期或 null。', ['parsing', 'grade-recognition'], 'simple', true),
      FN('parseAnswerGrading', [104, 106], '解析答案判定回复为「是否正确 + 一句话判定依据」。', ['parsing', 'grading'], 'simple', true),
      FN('parseMasteryEvaluation', [111, 117], '解析掌握概率评估回复，校验概率为 0~1 数值并返回理由。', ['parsing', 'mastery-assessment'], 'simple', true),
      FN('normalizeSubject', [122, 125], '将学科名规范化为 ParsedQuestionSchema 支持的标准中文学科，不合法时返回 null。', ['normalization', 'subject'], 'simple', true),
      FN('parseQuestionType', [138, 140], '将题型字符串规范化为标准题型枚举值。', ['normalization', 'question-type'], 'simple', true),
      FN('parseDifficultyStars', [145, 160], '解析难度星级：支持数字与「3星/★★★」等文本形式，钳制到 1-5 整数，无法识别时返回 null。', ['parsing', 'difficulty', 'normalization'], 'simple', true),
      FN('parseTagSuggestion', [173, 194], '解析知识点建议回复：按候选清单把标签拆分为复用（known）与新建（created）两组并截断超量项，同时解析难度星级与题型。', ['parsing', 'tag-suggestion', 'knowledge-points'], 'moderate', true),
      FN('parseFigure', [206, 209], '解析图形识别结果：按 has_figure 标记决定是否保留并清洗 SVG 内容。', ['parsing', 'figure', 'sanitization'], 'simple', true),
    ],
    calls: [
      ['parseGradeRecognition', 'function:src/lib/question/question-grade.ts:parseRecognizedGrade'],
      ['parseQuestionType', 'function:src/lib/question/question-type.ts:normalizeQuestionType'],
      ['parseFigure', 'function:src/lib/figure-svg.ts:sanitizeFigureSvg'],
    ],
  },
  {
    path: 'src/lib/ai/tag-service.ts', name: 'tag-service.ts',
    summary: '从数据库获取 AI 分析所需的候选知识点标签：按年级（数学）或学科查询叶子知识点，按错题本学段过滤空壳年级节点，大学等无课程库学段合并该错题本已有用户标签并标记 allowCustom。',
    tags: ['ai', 'tags', 'database', 'knowledge-points', 'service'], complexity: 'complex',
    fns: [
      FN('getMathTagsFromDB', [19, 122], '按年级从数据库取数学候选标签：有年级时定位年级根节点并递归收集全部后代叶子，无年级时返回顶层结构；查询失败记录错误并返回空数组。', ['database-query', 'tags', 'math'], 'complex', true),
      FN('getTagsFromDB', [130, 149], '按学科标签体系从数据库取全部叶子知识点名称，过滤无子节点的顶层节点。', ['database-query', 'tags'], 'moderate', true),
      FN('getScopeTagsFromDB', [154, 187], '按错题本学段取某学科的系统知识点：年级根节点按名称归入学段，跳过无子节点的空壳年级（如大学「大一~大四」）。', ['database-query', 'tags', 'notebook-scope'], 'moderate', true),
      FN('getUserScopeTagsFromDB', [193, 220], '取学段内用户自建标签，供无内置课程库的学段（如大学）作为 AI 优先复用清单，避免知识点发散。', ['database-query', 'tags', 'user-tags'], 'moderate', true),
      FN('getNotebookCandidateTags', [226, 238], '按错题本范围生成 AI 候选知识点：系统知识点为空时标记 allowCustom 并改用该错题本已有用户标签。', ['tags', 'notebook-scope', 'candidate-tags'], 'simple', true),
      FN('prefetchSubjectTags', [244, 257], '未指定错题本时预取各科候选标签：数学按学生年级，其他学科取全量；学科未知时各科都取，由 AI 判断后再按学科过滤。', ['tags', 'prefetch', 'utility'], 'simple', true),
    ],
    calls: [['getScopeTagsFromDB', 'function:src/lib/notebook-scope.ts:isGradeInStage']],
  },
  {
    path: 'src/lib/ai/teaching-rules/manifest.ts', name: 'manifest.ts',
    summary: '题型讲解规则清单：以源码版本化维护，目前含数学计算题、数学解答题与英语阅读题三条规则，只描述「如何讲」，不重复全局输出协议与题目材料。',
    tags: ['ai', 'teaching-rules', 'configuration', 'data'], complexity: 'simple',
    fns: [], calls: [],
  },
  {
    path: 'src/lib/ai/teaching-rules/router.ts', name: 'router.ts',
    summary: '讲解规则路由：按受控的学科与题型在 TEACHING_RULES 中精确匹配讲解规则，无法匹配时返回通用兜底规则，保证旧题和新题都能继续解答。',
    tags: ['ai', 'teaching-rules', 'router', 'fallback'], complexity: 'simple',
    fns: [
      FN('resolveTeachingRule', [9, 36], '规范化学科与题型后查找匹配的讲解规则，返回带置信度（high/fallback）的解析结果，按语言选择中英文讲解指令。', ['teaching-rules', 'matching', 'router'], 'moderate', true),
    ],
    calls: [
      ['resolveTeachingRule', 'function:src/lib/ai/schema.ts:normalizeSubject'],
      ['resolveTeachingRule', 'function:src/lib/question/question-type.ts:normalizeQuestionType'],
    ],
  },
  {
    path: 'src/lib/ai/teaching-rules/types.ts', name: 'types.ts',
    summary: '讲解规则的类型定义：规则匹配上下文 TeachingRuleContext、规则定义 TeachingRuleDefinition（中英双语指令）与解析结果 TeachingRuleResolution。',
    tags: ['type-definition', 'ai', 'teaching-rules'], complexity: 'simple',
    fns: [], calls: [],
  },
  {
    path: 'src/lib/ai/text-fix.ts', name: 'text-fix.ts',
    summary: '修正题目文字（删草稿、修 OCR 错字）的输入输出类型与回复解析，四个提供商共用；模型输出不可信：只接受输入中出现过的 id，每个 id 取第一项，文字安全校验由调用方按原文进行。',
    tags: ['ai', 'text-correction', 'parsing', 'validation'], complexity: 'simple',
    fns: [
      FN('readJson', [18, 33], '剥离思考标签后从回复文本中提取并解析 JSON，支持代码块与首尾大括号定位。', ['json-parsing', 'utility'], 'simple', false),
      FN('parseTextFix', [36, 53], '解析文字修正回复：按输入 id 集合过滤并去重（每个 id 取第一项），uncertain 列表逐项截断到 200 字符，返回逐题修正文本。', ['parsing', 'text-correction', 'validation'], 'moderate', true),
    ],
    calls: [['readJson', 'function:src/lib/ai/schema.ts:stripThinkingTags']],
  },
  {
    path: 'src/lib/ai/truncation.ts', name: 'truncation.ts',
    summary: 'AI 调用的输出上限（max_tokens）管理：每次按模型允许的最大输出请求（已知模型查表、未知默认 256K），接口报超限时从错误信息读出真实上限并重试记住，读不出时依次降到保底值；用满上限仍截断且无正文时报明确错误。',
    tags: ['ai', 'token-limit', 'retry', 'fault-tolerance', 'middleware'], complexity: 'moderate',
    languageNotes: '推理模型的思考过程也计入输出，过小的 max_tokens 会让思考用完额度导致正文为空，因此策略是直接按模型最大输出请求。',
    fns: [
      FN('resetLearnedOutputLimits', [27, 29], '仅供测试：清空运行期从接口错误中学到的模型输出上限记录。', ['testing', 'utility'], 'simple', true),
      FN('getModelMaxOutputTokens', [32, 36], '查询模型最大输出 token：优先运行期学到的值，其次已知模型上限表，未知模型返回 undefined。', ['token-limit', 'utility'], 'simple', true),
      FN('outputTokenLimit', [39, 41], '返回本次调用使用的输出上限，未知模型回退到默认 256K。', ['token-limit', 'utility'], 'simple', true),
      FN('isTruncatedWithoutContent', [53, 56], '判断响应是否因输出长度上限被截断（finish_reason=length）且没有任何正文。', ['truncation-detection', 'utility'], 'simple', true),
      FN('callWithinModelLimit', [61, 81], '以指定上限发起调用；接口报 max_tokens 超限时改用错误信息中读出的上限并记入学习缓存，读不出时依次降保底值重试。', ['token-limit', 'retry', 'fault-tolerance'], 'moderate', false),
      FN('withModelOutputLimit', [87, 95], '对外统一封装：按模型最大输出上限调用，截断且无正文时抛出 AI_OUTPUT_TRUNCATED，有部分正文时返回结果尽力解析。', ['token-limit', 'middleware', 'wrapper'], 'simple', true),
    ],
    calls: [
      ['getModelMaxOutputTokens', 'function:src/lib/ai/model-output-limits.ts:getKnownModelMaxOutputTokens'],
      ['callWithinModelLimit', 'function:src/lib/ai/model-output-limits.ts:parseMaxOutputTokensFromError'],
      ['callWithinModelLimit', 'function:src/lib/ai/model-output-limits.ts:isMaxTokensError'],
      ['callWithinModelLimit', 'function:src/lib/error-message.ts:getErrorMessage'],
    ],
  },
  {
    path: 'src/lib/ai/types.ts', name: 'types.ts',
    summary: 'AI 模块的类型汇总：re-export ParsedQuestion、MistakeStatus、分题与图文修复等 schema 校验类型，并定义难度等级、年级数字、掌握评估、答案判定、知识点建议与候选标签等业务接口。',
    tags: ['type-definition', 'ai', 'barrel', 'interfaces'], complexity: 'moderate',
    fns: [], calls: [],
  },
  {
    path: 'src/lib/ai/vendor-provider.ts', name: 'vendor-provider.ts',
    summary: '国产大模型渠道的提供商工厂：连接测试和业务调用共用渠道配置与传输协议，按渠道 ID 创建 OpenAIProvider 或 OpenAIResponsesProvider 实例。',
    tags: ['ai', 'factory', 'vendor', 'service'], complexity: 'simple',
    fns: [
      FN('createVendorProvider', [9, 13], '解析供应商预设配置，按 provider ID 创建对应 AI 服务实例（openai-responses 渠道使用 Responses 协议），返回服务与生效配置。', ['factory', 'ai-provider'], 'simple', true),
    ],
    calls: [['createVendorProvider', 'function:src/lib/ai/vendor-presets.ts:resolveVendorConfig']],
  },
  {
    path: 'src/lib/backup/import-parser.ts', name: 'import-parser.ts',
    summary: '备份导入的纯函数预处理：把 parseBackupFile 的结果按备份版本补默认值，规范化日期、数值、图形、SVG 动画与偏好设置，输出供 import-writer 直接写库的结构；不依赖 prisma，可独立测试。',
    tags: ['backup', 'import', 'normalization', 'pure-functions', 'validation'], complexity: 'complex',
    fns: [
      FN('safeParseDate', [48, 52], '安全解析日期字符串为 Date，无效或缺失时返回 undefined。', ['date-parsing', 'utility'], 'simple', true),
      FN('safeMasteryProbability', [55, 57], '校验掌握概率为 0~1 的有限数值，否则返回 null。', ['validation', 'utility'], 'simple', true),
      FN('safeLastPractice', [60, 63], '解析最近练习信息并重新序列化，保证入库格式合法，无效时返回 null。', ['parsing', 'utility'], 'simple', true),
      FN('mapSubjectIds', [66, 74], '按导入时的学科 ID 映射表替换备份中的学科 ID 串，未映射的 ID 丢弃。', ['id-mapping', 'utility'], 'simple', true),
      FN('safeMasteryLevel', [77, 81], '归一化掌握等级数值，越界或非法时回退默认等级。', ['validation', 'utility'], 'simple', true),
      FN('normalizeErrorItem', [163, 189], '规范化单条错题：清洗图形 SVG/图片与动画、解析难度星级与题型、归一图形缩放对齐与答题留白、映射日期与掌握字段。', ['normalization', 'error-item', 'sanitization'], 'moderate', false),
      FN('normalizeExamPaper', [191, 212], '规范化试卷：校验模式/范围/难度枚举值，补齐缺失字段默认值并保留答题留白设置。', ['normalization', 'exam-paper'], 'moderate', false),
      FN('parsePreferences', [233, 240], '用 Zod schema 逐字段安全解析用户偏好，非法字段忽略并记录日志。', ['preferences', 'parsing', 'zod'], 'simple', true),
      FN('normalizeBackupForImport', [246, 268], '导入预处理入口：把备份体中的错题、复习计划、练习记录、生成题与试卷逐一映射为规范化结构，并解析偏好。', ['normalization', 'entry-point', 'backup'], 'moderate', true),
    ],
    calls: [
      ['safeLastPractice', 'function:src/lib/last-practice.ts:parseLastPractice'],
      ['normalizeErrorItem', 'function:src/lib/figure-svg.ts:sanitizeFigureSvg'],
      ['normalizeErrorItem', 'function:src/lib/figure-image.ts:sanitizeFigureImage'],
      ['normalizeErrorItem', 'function:src/lib/ai/schema.ts:parseDifficultyStars'],
      ['normalizeErrorItem', 'function:src/lib/figure-scale.ts:normalizeFigureScale'],
      ['normalizeErrorItem', 'function:src/lib/figure-scale.ts:normalizeFigureAlign'],
      ['normalizeErrorItem', 'function:src/lib/exam/exam-answer-space.ts:normalizeCustomAnswerSpacePx'],
      ['normalizeErrorItem', 'function:src/lib/svg-animation.ts:sanitizeSvgAnimation'],
      ['normalizeErrorItem', 'function:src/lib/question/question-type.ts:normalizeQuestionType'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/banks.ts', name: 'banks.ts',
    summary: '导入步骤：真题库与题库题目（备份 version 14 起）。题库全站共享，仅在管理员整站导入时还原；按原 ID 去重，名称冲突追加「（导入）」后缀，题目批量写入。',
    tags: ['backup', 'import', 'question-bank', 'database'], complexity: 'moderate',
    fns: [
      FN('importQuestionBanks', [9, 73], '在事务内导入真题库及其题目：非整站导入直接跳过，按原 ID 查找已有题库去重，名称冲突时改名创建，题目用 createMany 批量写入并累计统计。', ['import', 'question-bank', 'database-write'], 'moderate', true),
    ],
    calls: [['importQuestionBanks', 'function:src/lib/backup/import-parser.ts:safeParseDate']],
  },
  {
    path: 'src/lib/backup/import-writer/error-items.ts', name: 'error-items.ts',
    summary: '导入步骤：卷别分组（paperGroups）预导入与错题写入，涵盖旧版 paperLevel 数据的默认分组兜底、题目查重合并、短 ID 与序号分配、标签关联及掌握评估 ID 收集。',
    tags: ['backup', 'import', 'error-item', 'deduplication', 'database'], complexity: 'complex',
    fns: [
      FN('importPaperGroups', [13, 43], '预导入卷别分组并建立旧 ID→新 ID 映射；名称冲突时追加「（导入）」后缀创建，随后为旧版数据兜底默认分组。', ['import', 'paper-group', 'id-mapping'], 'moderate', true),
      FN('ensureLegacyPaperGroups', [46, 57], '为只有旧版 paperLevel 字段的备份确保默认卷别分组存在，并建立旧等级值→分组 ID 映射。', ['import', 'compatibility', 'paper-group'], 'simple', false),
      FN('resolvePaperLevel', [60, 85], '解析错题应归属的卷别分组：优先按映射表取显式 paperLevel，旧等级值走 legacy 映射，缺失时按难度星级回退默认 A/B 卷。', ['import', 'paper-level', 'fallback'], 'moderate', false),
      FN('connectErrorItemTags', [88, 118], '为新建错题建立标签关联：合并系统标签与自定义标签映射，按学科体系去重后批量更新错题的标签连接。', ['import', 'tags', 'association'], 'moderate', false),
      FN('importErrorItems', [121, 206], '错题写入核心：按用户加载查重候选并合并重复题（记录来源）、保留合法短 ID 或生成新短 ID、解析导入序号与卷别，写入后关联标签、登记归属映射并收集待掌握评估 ID。', ['import', 'error-item', 'deduplication', 'database-write'], 'complex', true),
    ],
    calls: [
      ['ensureLegacyPaperGroups', 'function:src/lib/paper-level.ts:ensureDefaultPaperGroups'],
      ['resolvePaperLevel', 'function:src/lib/paper-level.ts:getDefaultPaperLevelGroupId'],
      ['importErrorItems', 'function:src/lib/question/question-deduplication.ts:loadDuplicateCandidates'],
      ['importErrorItems', 'function:src/lib/question/question-deduplication.ts:findDuplicateInCandidates'],
      ['importErrorItems', 'function:src/lib/question/question-deduplication.ts:recordDuplicateQuestion'],
      ['importErrorItems', 'function:src/lib/short-id/short-id.ts:isShortId'],
      ['importErrorItems', 'function:src/lib/short-id/short-id.ts:generateUniqueShortId'],
      ['importErrorItems', 'function:src/lib/seq-no/seq-no.ts:resolveImportedSeqNo'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/exams.ts', name: 'exams.ts',
    summary: '导入步骤：复习计划与试卷（含题目）。按原 ID 去重建映射，试卷题目逐一清洗图形并规范化缩放、对齐、答题留白、分数与题型后写入。',
    tags: ['backup', 'import', 'exam-paper', 'review-schedule', 'database'], complexity: 'moderate',
    fns: [
      FN('importReviewSchedules', [15, 40], '导入复习计划：跳过错题未映射或同错题已存在计划的记录，创建后累计统计。', ['import', 'review-schedule'], 'moderate', true),
      FN('importExamPapers', [43, 113], '导入试卷及其题目：按原 ID 去重并登记映射，映射学科 ID 与汇总试卷状态，题目清洗图形 SVG/图片、规范化缩放对齐、答题留白、分数与题型后逐条写入并记录归属。', ['import', 'exam-paper', 'database-write', 'normalization'], 'complex', true),
    ],
    calls: [
      ['importExamPapers', 'function:src/lib/exam/exam.ts:summarizePaperStatus'],
      ['importExamPapers', 'function:src/lib/backup/import-parser.ts:mapSubjectIds'],
      ['importExamPapers', 'function:src/lib/figure-image.ts:sanitizeFigureImage'],
      ['importExamPapers', 'function:src/lib/figure-svg.ts:sanitizeFigureSvg'],
      ['importExamPapers', 'function:src/lib/figure-scale.ts:normalizeFigureScale'],
      ['importExamPapers', 'function:src/lib/figure-scale.ts:normalizeFigureAlign'],
      ['importExamPapers', 'function:src/lib/exam/exam-answer-space.ts:normalizeCustomAnswerSpacePx'],
      ['importExamPapers', 'function:src/lib/exam/exam-score.ts:normalizeExamScore'],
      ['importExamPapers', 'function:src/lib/question/question-type.ts:normalizeQuestionType'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/index.ts', name: 'index.ts',
    summary: '备份导入的写库侧入口：在事务内按 import-parser 规范化后的数据完成全部写入与 ID 映射；本文件只负责创建导入上下文并按固定顺序编排各实体步骤函数，返回统计与待评估掌握 ID。',
    tags: ['backup', 'import', 'entry-point', 'orchestration', 'transaction'], complexity: 'simple',
    fns: [
      FN('importBackupData', [21, 48], '编排入口：创建导入上下文后按「偏好→学科→标签→真题库→卷别分组→错题→练习生成题→复习计划→试卷→练习记录→阈值同步→扩展」顺序调用各写入步骤，返回统计与掌握 ID 集合。', ['import', 'orchestration', 'entry-point'], 'moderate', true),
      FN('scheduleImportMasteryEvaluation', [51, 53], '事务提交后按需批量调度掌握概率重新评估任务。', ['import', 'mastery-assessment', 'scheduling'], 'simple', true),
    ],
    calls: [
      ['importBackupData', 'function:src/lib/backup/import-writer/types.ts:createImportContext'],
      ['importBackupData', 'function:src/lib/backup/import-writer/subjects.ts:importPreferences'],
      ['importBackupData', 'function:src/lib/backup/import-writer/subjects.ts:importSubjects'],
      ['importBackupData', 'function:src/lib/backup/import-writer/tags.ts:importSystemTags'],
      ['importBackupData', 'function:src/lib/backup/import-writer/tags.ts:importCustomTags'],
      ['importBackupData', 'function:src/lib/backup/import-writer/tags.ts:preloadErrorItemTags'],
      ['importBackupData', 'function:src/lib/backup/import-writer/error-items.ts:importPaperGroups'],
      ['importBackupData', 'function:src/lib/backup/import-writer/error-items.ts:importErrorItems'],
      ['importBackupData', 'function:src/lib/backup/import-writer/banks.ts:importQuestionBanks'],
      ['importBackupData', 'function:src/lib/backup/import-writer/practice-questions.ts:importPracticeQuestions'],
      ['importBackupData', 'function:src/lib/backup/import-writer/exams.ts:importReviewSchedules'],
      ['importBackupData', 'function:src/lib/backup/import-writer/exams.ts:importExamPapers'],
      ['importBackupData', 'function:src/lib/backup/import-writer/practice.ts:importPracticeRecords'],
      ['importBackupData', 'function:src/lib/backup/import-writer/practice.ts:syncMasteryThreshold'],
      ['importBackupData', 'function:src/lib/backup/import-writer/misc.ts:importRegisteredExtensions'],
      ['scheduleImportMasteryEvaluation', 'function:src/lib/mastery.ts:scheduleMasteryEvaluation'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/misc.ts', name: 'misc.ts',
    summary: '导入步骤：fork 扩展数据。调用 backup-extensions 注册机制导入已注册 key 的扩展数据，未注册 key 或版本过新时安全跳过，扩展抛错则回滚整个事务。',
    tags: ['backup', 'import', 'extensions', 'fork'], complexity: 'simple',
    fns: [
      FN('importRegisteredExtensions', [8, 19], '把事务、用户与各类 ID 映射传给扩展导入机制，写入备份中的 extensions 数据并把各扩展导入数量记入统计。', ['import', 'extensions'], 'simple', true),
    ],
    calls: [['importRegisteredExtensions', 'function:src/lib/backup-extensions.ts:importExtensions']],
  },
  {
    path: 'src/lib/backup/import-writer/practice-questions.ts', name: 'practice-questions.ts',
    summary: '导入步骤：智能练习生成题。写入 AI 或题库来源（ai/bank/bankVariant）的独立生成题，校验难度与来源枚举，并建立旧 ID→新 ID 映射供练习记录引用。',
    tags: ['backup', 'import', 'practice-question', 'database'], complexity: 'simple',
    fns: [
      FN('importPracticeQuestions', [10, 37], '逐条导入练习生成题：按错题映射解析归属用户，跳过关联错题缺失的记录，校验难度与来源枚举后写入并登记 ID 与归属映射。', ['import', 'practice-question'], 'moderate', true),
    ],
    calls: [],
  },
  {
    path: 'src/lib/backup/import-writer/practice.ts', name: 'practice.ts',
    summary: '导入步骤：练习记录与掌握阈值同步。写入错题、试卷题、生成题三种来源的练习记录并清洗图形快照，导入后按偏好同步用户掌握阈值并重算掌握等级。',
    tags: ['backup', 'import', 'practice-record', 'mastery', 'database'], complexity: 'moderate',
    fns: [
      FN('importPracticeRecords', [9, 46], '导入练习记录：按三类 ID 映射解析关联实体与归属用户，关联缺失时跳过，清洗图形快照，写入后收集需重新评估掌握概率的错题 ID。', ['import', 'practice-record'], 'moderate', true),
      FN('syncMasteryThreshold', [49, 54], '按导入的偏好设置同步用户掌握阈值，并触发掌握等级重算。', ['import', 'mastery-threshold'], 'simple', true),
    ],
    calls: [
      ['importPracticeRecords', 'function:src/lib/figure-svg.ts:sanitizeFigureSvg'],
      ['syncMasteryThreshold', 'function:src/lib/mastery.ts:syncMasteryLevels'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/subjects.ts', name: 'subjects.ts',
    summary: '导入步骤：偏好设置还原与学科（错题本）映射。偏好仅在导出文件属于当前账户时还原；学科经学段/学科合法性解析后按名称去重创建并建立 ID 映射。',
    tags: ['backup', 'import', 'preferences', 'subjects', 'database'], complexity: 'simple',
    fns: [
      FN('importPreferences', [8, 14], '导出文件属于当前账户时把规范化后的偏好写回用户记录，并标记统计。', ['import', 'preferences'], 'simple', true),
      FN('importSubjects', [17, 42], '导入学科（错题本）：用 resolveNotebookScope 校验学段学科合法性，按名称查重后创建，建立旧 ID→新 ID 映射并累计统计。', ['import', 'subjects', 'id-mapping'], 'moderate', true),
    ],
    calls: [['importSubjects', 'function:src/lib/notebook-scope.ts:resolveNotebookScope']],
  },
  {
    path: 'src/lib/backup/import-writer/tags.ts', name: 'tags.ts',
    summary: '导入步骤：系统标签与自定义标签的映射与创建，以及错题引用标签的预加载；通过 sortTagsByParent 按父子顺序导入，保留不同年级下同名章节与知识点的层级路径。',
    tags: ['backup', 'import', 'tags', 'hierarchy', 'database'], complexity: 'moderate',
    fns: [
      FN('importSystemTags', [9, 39], '按标签体系与父节点路径以父子顺序导入系统标签：查重后创建或复用，建立旧 ID→新 ID 映射，保留不同年级下的同名章节。', ['import', 'tags', 'hierarchy'], 'moderate', true),
      FN('importCustomTags', [42, 77], '导入用户自定义标签：按体系与名称去重创建，登记学科→体系映射、标签 ID 映射与名称映射。', ['import', 'tags', 'user-tags'], 'moderate', true),
      FN('preloadErrorItemTags', [80, 119], '批量预加载错题引用的标签名：查询数据库中「体系+名称」对应 ID，建立名称→ID 与 ID→名称映射，供错题写入时关联标签。', ['import', 'tags', 'preload'], 'moderate', true),
    ],
    calls: [
      ['importSystemTags', 'function:src/lib/tags/tag-hierarchy.ts:sortTagsByParent'],
      ['importCustomTags', 'function:src/lib/tags/tag-hierarchy.ts:sortTagsByParent'],
    ],
  },
  {
    path: 'src/lib/backup/import-writer/types.ts', name: 'types.ts',
    summary: '备份导入写库侧的共享类型与上下文工厂：定义导入统计 ImportStats、写入选项/结果接口和携带各类 ID 映射的 ImportContext，并在一处初始化全部映射与计数器。',
    tags: ['backup', 'import', 'type-definition', 'context'], complexity: 'moderate',
    fns: [
      FN('createImportContext', [77, 119], '初始化导入上下文：创建学科、系统/自定义标签、卷别分组、错题、试卷、试卷题、生成题等全部旧→新 ID 映射与归属映射，统计计数器归零。', ['factory', 'context', 'import'], 'simple', true),
    ],
    calls: [],
  },
  {
    path: 'src/lib/cloud-speech.ts', name: 'cloud-speech.ts',
    summary: '云端语音（服务端 TTS）的前端部分：查询朗读方式、请求单段/批量合成、模块级缓存合成结果，并用同一个 audio 元素播放；针对 iOS Safari 在用户点击中以静音 WAV 解锁自动播放。',
    tags: ['tts', 'speech', 'client-side', 'cache', 'ios-compatibility'], complexity: 'moderate',
    languageNotes: '用模块级 Map 缓存「文本+语言 → 音频 URL Promise」，保证同页同文只请求一次；失败时删除缓存条目以便下次重试。',
    fns: [
      FN('trackTtsUsed', [28, 33], '查询当前朗读方式并上报 tts_used 遥测事件（每种方式会话内仅一次）。', ['telemetry', 'utility'], 'simple', true),
      FN('getSpeechMode', [36, 38], '获取当前朗读方式：browser（浏览器合成）或具体云端 TTS 渠道。', ['tts', 'utility'], 'simple', true),
      FN('getSpeechAudio', [43, 47], '返回全局唯一的 audio 播放元素（惰性创建），所有语音共用以便切换时停止上一段。', ['audio', 'singleton'], 'simple', true),
      FN('silentWavUrl', [50, 71], '手工构造静音 WAV 文件的 data URI，用于 iOS 音频解锁播放。', ['audio', 'ios-compatibility', 'utility'], 'simple', false),
      FN('unlockSpeechAudio', [74, 83], '在用户点击手势中播放静音音频，解锁 iOS Safari 的自动播放限制，之后换音频自动播放也能出声。', ['audio', 'ios-compatibility'], 'simple', true),
      FN('isSpeechAudioUnlocked', [85, 87], '返回音频是否已在用户手势中解锁。', ['audio', 'utility'], 'simple', true),
      FN('requestSpeech', [100, 109], '请求服务端合成一段讲解并返回音频地址；同文本同语言只请求一次，失败时清除缓存记录以便重试。', ['tts', 'cache', 'api-call'], 'simple', true),
      FN('prepareSpeech', [126, 137], '一次批量合成动画的全部讲解（服务端登记为后台任务，有缓存立即返回）：只请求缺失段落，失败时清除记录、播放时再逐段请求。', ['tts', 'batch', 'cache'], 'moderate', true),
      FN('regenerateSpeech', [142, 145], '忽略服务端缓存重新合成全部讲解语音，并用新地址覆盖本地缓存。', ['tts', 'batch', 'regeneration'], 'simple', true),
      FN('isSpeechReady', [148, 152], '查询动画的讲解语音是否已全部合成，查询失败时返回 false。', ['tts', 'api-call'], 'simple', true),
      FN('resetCloudSpeechForTest', [155, 160], '仅供测试：重置模式缓存、audio 元素、解锁状态与合成结果缓存。', ['testing', 'utility'], 'simple', true),
    ],
    calls: [
      ['trackTtsUsed', 'function:src/lib/telemetry/client.ts:firstInSession'],
      ['trackTtsUsed', 'function:src/lib/telemetry/client.ts:trackEvent'],
    ],
  },
  {
    path: 'src/lib/constants/paper-level.ts', name: 'paper-level.ts',
    summary: '卷别相关常量：paperLevel 字段最大长度（64，兼容迁移用 32 位 hex ID 与 Prisma cuid），以及按难度星级的默认 A/B 卷分组规则。',
    tags: ['constants', 'paper-level', 'configuration'], complexity: 'simple',
    fns: [
      FN('getDefaultPaperLevelKey', [13, 16], '按难度星级返回默认卷别键：1~3 星为 A 卷、4~5 星为 B 卷，未评级（非法或非 1-5 整数）返回 null 不自动分组。', ['paper-level', 'utility', 'rules'], 'simple', true),
    ],
    calls: [],
  },
];

// ---- 构建节点与边 ----
const nodes = [];
const edges = [];
const nodeIds = new Set();
function addNode(n) {
  if (nodeIds.has(n.id)) throw new Error('duplicate node id: ' + n.id);
  nodeIds.add(n.id);
  nodes.push(n);
}
for (const f of files) {
  const fileId = `file:${f.path}`;
  const fileNode = { id: fileId, type: 'file', name: f.name, filePath: f.path, summary: f.summary, tags: f.tags, complexity: f.complexity };
  if (f.languageNotes) fileNode.languageNotes = f.languageNotes;
  addNode(fileNode);
  for (const fn of f.fns) {
    const fnId = `function:${f.path}:${fn.name}`;
    addNode({ id: fnId, type: 'function', name: fn.name, filePath: f.path, lineRange: fn.lineRange, summary: fn.summary, tags: fn.tags, complexity: fn.complexity });
    edges.push({ source: fileId, target: fnId, type: 'contains', direction: 'forward', weight: 1.0 });
    if (fn.exported) edges.push({ source: fileId, target: fnId, type: 'exports', direction: 'forward', weight: 0.8 });
  }
  for (const dep of (f.dependsOn || [])) {
    edges.push({ source: fileId, target: dep, type: 'depends_on', direction: 'forward', weight: 0.6 });
  }
  for (const [fnName, target] of (f.calls || [])) {
    const src = `function:${f.path}:${fnName}`;
    if (!nodeIds.has(src)) throw new Error('calls source not a node: ' + src);
    if (src === target) throw new Error('self edge: ' + src);
    edges.push({ source: src, target, type: 'calls', direction: 'forward', weight: 0.8 });
  }
}
// imports 边：与 batchImportData 1:1
let expectedImports = 0;
for (const f of files) {
  const imps = batchImportData[f.path] || [];
  expectedImports += imps.length;
  for (const t of imps) {
    edges.push({ source: `file:${f.path}`, target: `file:${t}`, type: 'imports', direction: 'forward', weight: 0.7 });
  }
}
const actualImports = edges.filter(e => e.type === 'imports').length;
if (actualImports !== expectedImports) throw new Error(`imports mismatch: ${actualImports} != ${expectedImports}`);

// ---- 校验批内文件与输入一致 ----
const inputPaths = input.files.map(x => x.path).sort();
const myPaths = files.map(x => x.path).sort();
if (JSON.stringify(inputPaths) !== JSON.stringify(myPaths)) throw new Error('file list mismatch vs batch input');

// ---- 目标合法性校验 ----
const neighborSymbols = new Map(); // path -> Set(symbols)
const neighborPaths = new Set();
for (const [, list] of Object.entries(neighborMap)) {
  for (const nb of list) {
    neighborPaths.add(nb.path);
    if (!neighborSymbols.has(nb.path)) neighborSymbols.set(nb.path, new Set());
    for (const s of nb.symbols || []) neighborSymbols.get(nb.path).add(s);
  }
}
const importTargets = new Set(Object.values(batchImportData).flat());
function validateTarget(t) {
  if (nodeIds.has(t)) return true;
  if (t.startsWith('file:')) {
    const p = t.slice(5);
    return importTargets.has(p) || neighborPaths.has(p);
  }
  const m = t.match(/^(function|class):(.+):([^:]+)$/);
  if (m) {
    const [, , p, sym] = m;
    if (nodeIds.has(t)) return true;
    return neighborSymbols.has(p) && neighborSymbols.get(p).has(sym);
  }
  return false;
}
for (const e of edges) {
  if (e.source === e.target) throw new Error('self edge: ' + e.source);
  if (!nodeIds.has(e.source)) throw new Error('edge source not in nodes: ' + e.source);
  if (!validateTarget(e.target)) throw new Error('edge target invalid: ' + e.target + ' (from ' + e.source + ')');
}

// ---- 按文件字母序分 6 部分 ----
const sorted = [...files].map(f => f.path).sort();
const PARTS = 6;
const perPart = Math.ceil(sorted.length / PARTS); // 6
const partOf = new Map();
sorted.forEach((p, i) => partOf.set(p, Math.floor(i / perPart) + 1));

function sourceFile(id) {
  if (id.startsWith('file:')) return id.slice(5);
  const m = id.match(/^(?:function|class):(.+):[^:]+$/);
  return m ? m[1] : null;
}
const partsOut = Array.from({ length: PARTS }, () => ({ nodes: [], edges: [] }));
for (const n of nodes) {
  const p = partOf.get(n.filePath);
  if (!p) throw new Error('node file not in partition: ' + n.filePath);
  partsOut[p - 1].nodes.push(n);
}
for (const e of edges) {
  const sf = sourceFile(e.source);
  const p = partOf.get(sf);
  if (!p) throw new Error('edge source file not in partition: ' + sf);
  partsOut[p - 1].edges.push(e);
}

const outDir = path.join(ROOT, '.ua/intermediate');
fs.mkdirSync(outDir, { recursive: true });
let totalN = 0, totalE = 0;
partsOut.forEach((part, i) => {
  if (part.nodes.length > 60) throw new Error(`part ${i + 1} exceeds 60 nodes: ${part.nodes.length}`);
  if (part.edges.length > 120) throw new Error(`part ${i + 1} exceeds 120 edges: ${part.edges.length}`);
  const fp = path.join(outDir, `batch-2-part-${i + 1}.json`);
  fs.writeFileSync(fp, JSON.stringify(part, null, 2));
  totalN += part.nodes.length; totalE += part.edges.length;
  console.log(`part ${i + 1}: ${part.nodes.length} nodes, ${part.edges.length} edges -> ${fp}`);
});
console.log(`TOTAL: ${totalN} nodes, ${totalE} edges (imports=${actualImports}, contains=${edges.filter(e => e.type === 'contains').length}, exports=${edges.filter(e => e.type === 'exports').length}, calls=${edges.filter(e => e.type === 'calls').length}, depends_on=${edges.filter(e => e.type === 'depends_on').length})`);
