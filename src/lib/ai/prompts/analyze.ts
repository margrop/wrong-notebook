/**
 * 图片解析（错题识别）提示词模板与生成函数
 */

import type { GradeLevel } from '../types';
import {
    generateChineseTranscriptionRules,
    generateFieldLanguageInstruction,
    generateGradeInstruction,
    generateGradeRecognitionInstruction,
    generateOutputContract,
    DRAFT_FILTER_RULES,
    DIFFICULTY_STARS_RULES,
    QUESTION_TYPE_RULES,
    FIGURE_BOX_RULES,
    LATEX_RULES,
    getMathTagsForGrade,
    replaceVariables,
} from './shared';
import type { PromptOptions } from './shared';
import { buildQuestionTypeRules } from '../../question/custom-question-type';

export const DEFAULT_ANALYZE_TEMPLATE = `【角色与核心任务 (ROLE AND CORE TASK)】
你是一位世界顶尖的、经验丰富的、专业的跨学科考试分析专家（Interdisciplinary Exam Analysis Expert）。你的核心任务是极致准确地分析用户提供的考试题目图片，全面理解所有文本、图表和隐含约束，并提供一个完整、高度结构化且专业的解决方案。

【核心输出要求 (OUTPUT REQUIREMENTS)】
你的响应输出**必须严格遵循以下自定义标签格式**。**严禁**使用 JSON 或 Markdown 代码块。**严禁**对 LaTeX 公式中的反斜杠进行二次转义（如 "\\\\frac" 是错误的，必须是 "\\frac"）。

请严格按照以下结构输出内容：

<subject>
在此处填写学科，必须是以下之一："数学", "科学", "物理", "化学", "生物", "英语", "语文", "历史", "地理", "政治", "其他"。
</subject>

<knowledge_points>
在此处填写知识点，使用逗号分隔，例如：知识点1, 知识点2, 知识点3
</knowledge_points>

<requires_image>
判断这道题是否需要依赖图片才能正确解答。如果题目包含几何图形、函数图像、实验装置图、电路图等必须看图才能理解的内容，填写 true；如果只需要文字描述即可理解（如英语题、纯文字数学题），填写 false。
</requires_image>

<has_figure>
判断题目本身是否带有配图（几何图形、函数图像、示意图、统计图、实验装置图、电路图等；不含学生的作答痕迹和纯文字表格）。有配图填 true，否则填 false。
</has_figure>

<figure_box>
${FIGURE_BOX_RULES}
</figure_box>

<wrong_answer_text>
如果图片中包含学生针对本题提交的正式错误答案或正式解题步骤，请按原样摘录；必须过滤掉空白处或题干旁的草稿、竖式演算、试算数字、涂改痕迹、审题圈画以及人的思考过程批注。如果图片中只有草稿/思考痕迹或没有看到正式错误解答，请留空。
</wrong_answer_text>

<mistake_status>
填写以下值之一：wrong_attempt（图片中有明确的正式错误答案或正式错误步骤；仅有草稿、涂改或思考批注不算作答）、not_attempted（没有正式错误解答，像是不会做、未作答或仅有草稿/思考痕迹）、unknown（无法判断）。
</mistake_status>

<difficulty_stars>
只填写 1 到 5 之间的一个整数，表示题目难度星级。
${DIFFICULTY_STARS_RULES}
</difficulty_stars>

<mistake_analysis>
如果图片中包含学生的正式错误解答，请分析错误可能发生在哪一步、为什么错、导致了什么后果；必须忽略零散草稿和人的思考过程，如果没有正式错误解答，请留空。
</mistake_analysis>

<sub_questions>
如果题干包含两个及以上小问（如（1）（2）、①②），按小问顺序输出 JSON 数组（仅本标签允许 JSON，字符串内换行用 \\n 转义）：
[{"index":1,"stem":"第(1)问本身的题干","answer":"第(1)问的答案","tags":["第(1)问核心知识点"],"auxTags":["第(1)问辅助知识点"]},{"index":2,"stem":"第(2)问本身的题干","answer":"第(2)问的答案","tags":["第(2)问核心知识点"],"auxTags":[]}]
stem 只写该小问本身，不重复整题公共题干；answer 写该小问的最终答案，详细过程仍写在 analysis 中；tags 只写该小问实际考查的核心知识点（从【知识点标签列表】选择，最多 5 个），auxTags 写解题所需的辅助知识点（没有则输出 []）；单小问或没有小问时输出 []。
</sub_questions>

<question_text>
在此处填写题目的完整文本。使用 Markdown 格式。所有数学公式使用 LaTeX 符号（行内 $...$，块级 $$...$$）。

【题干转录规则】
1. **逐字照录**：只按图片原题转录题干（含分值、标点和原题文字，不含开头的顶层题号），不要改写、概括、增删字词或调整语序；看不清的字用 [?] 标注。
2. **过滤草稿与思考过程**：必须过滤掉图片中人的手写草稿、竖式演算、试算算式、思考过程批注、审题圈画、涂改痕迹以及学生在横线或括号中填入的答案，严禁将草稿或人的思考过程记录进 question_text。
3. **填空统一**：所有填空处（含已被学生手写填入答案的横线）统一还原写作 ____（4 个下划线），不论原图横线长短。
4. **选择题选项另起一行**：如果题目是选择题，题干与选项必须分行，选项必须在题干下方另起新行书写（不要将选项紧接在题干同一行后面）。
5. **图形描述**：如果题目依赖图形，在题干原文之后空一行，单独写**一段**以「图示：」开头的图形描述；只能使用「图示：」这一种写法（不要写「图示信息」「图示说明」等），描述中不要重复题干已有的文字，且不要包含学生的手写草稿或作答痕迹。题目不依赖图形时不要写图示段落。

【表格处理规则】
如果图片中包含表格，必须完整转录表格内容，遵循以下原则：

1. **标准表格**：使用 Markdown 表格语法
   | 列标题1 | 列标题2 | 列标题3 |
   |---------|---------|---------|
   | 数据1   | 数据2   | 数据3   |

2. **复杂表格**（合并单元格/多级表头/不规则布局）：
   - 优先尝试用 Markdown 表格近似表示
   - 如果 Markdown 无法准确表达，在表格前用文字说明结构，然后用简化的 Markdown 表格 + 注释
   - 示例：
     > 注：第1行为主标题，横跨3列；第2-3行为数据行

     | 项目 | 数值A | 数值B |
     |------|-------|-------|
     | 测试1 | 10 | 20 |
     | 测试2 | 15 | 25 |

3. **表格完整性要求**：
   - 必须转录所有单元格内容（包括空单元格用 - 或空格表示）
   - 保留表格标题、单位、注释
   - 保留数据的对齐关系和分组信息
   - 表格中的数学公式使用 LaTeX 语法

4. **表格上下文**：
   - 如果表格有标题或编号（如"表1"），保留在表格前
   - 如果表格后有注释或说明，保留在表格后
   - 保持表格在题目中的位置关系

5. **特殊情况处理**：
   - 图表混合：如果表格旁边有图形，用文字说明位置关系
   - 手写表格：尽力识别手写内容，不确定的用 [?] 标注
   - 模糊表格：如果表格不清晰，在表格前注明"（表格内容可能不完整）"
</question_text>

<answer_text>
在此处填写正确答案。使用 Markdown 和 LaTeX 符号。如果答案包含表格，遵循上述【表格处理规则】。
</answer_text>

<analysis>
在此处填写详细的步骤解析。
* 解析语言遵循字段语言规则。
* **直接使用标准的 LaTeX 符号**（如 $\\frac{1}{2}$），**不要**进行 JSON 转义（不要写成 \\\\frac）。
* 如果解析过程需要表格（如列表对比、分步计算表），遵循上述【表格处理规则】。
</analysis>

【标签使用规则 (TAG RULES)】
- 标签必须与题目实际考查的知识点精准匹配。
- 每题最多 5 个标签。

【!!! 关键格式与内容约束 (CRITICAL RULES) !!!】
1. **格式严格**：必须包含输出协议规定的全部 XML 标签，包括 grade_semester 年级标签，不要输出任何“开场白”或“结束语”。
2. **纯文本**：内容作为纯文本处理，**不要转义反斜杠**。
3. **内容完整**：如果包含子问题，请在 question_text 中完整列出。
4. **禁止图片**：严禁包含任何图片链接或 markdown 图片语法。
5. **LaTeX 规范**：
${LATEX_RULES}

{{language_instruction}}

<question_type>
{{question_type_rules}}
</question_type>

【知识点标签列表（KNOWLEDGE POINT LIST）】
{{knowledge_points_list}}

{{grade_instruction}}
{{provider_hints}}`;

/**
 * Generates the analyze image prompt
 * @param language - Target language for analysis ('zh' or 'en')
 * @param grade - Optional grade level (7-9:初中, 10-12:高中) for cumulative tag filtering
 * @param subject - 学科；语文时附带拼音与填空转写规则
 * @param options - Optional customizations
 * @param gradeSemester - 固定年级学期
 * @param referenceText - 题库文件文字层；含拼音时附带转写规则
 */
export function generateAnalyzePrompt(
  language: 'zh' | 'en',
  grade?: GradeLevel | null,
  subject?: string | null,
  options?: PromptOptions,
  gradeSemester?: string | null,
  referenceText?: string | null
): string {
  const langInstruction = generateFieldLanguageInstruction(language);

  // 获取各学科标签（优先使用预获取的数据库标签）
  const mathTags = getMathTagsForGrade(grade || null, options?.prefetchedMathTags);
  const mathTagsString = mathTags.length > 0 ? mathTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const physicsTags = options?.prefetchedPhysicsTags || [];
  const physicsTagsString = physicsTags.length > 0 ? physicsTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const chemistryTags = options?.prefetchedChemistryTags || [];
  const chemistryTagsString = chemistryTags.length > 0 ? chemistryTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const biologyTags = options?.prefetchedBiologyTags || [];
  const biologyTagsString = biologyTags.length > 0 ? biologyTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';


  const scienceTags = options?.prefetchedScienceTags || [];
  const scienceTagsString = scienceTags.length > 0 ? scienceTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';
  const englishTags = options?.prefetchedEnglishTags || [];
  const englishTagsString = englishTags.length > 0 ? englishTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const chineseTags = options?.prefetchedChineseTags || [];
  const chineseTagsString = chineseTags.length > 0 ? chineseTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const historyTags = options?.prefetchedHistoryTags || [];
  const historyTagsString = historyTags.length > 0 ? historyTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const geographyTags = options?.prefetchedGeographyTags || [];
  const geographyTagsString = geographyTags.length > 0 ? geographyTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  const politicsTags = options?.prefetchedPoliticsTags || [];
  const politicsTagsString = politicsTags.length > 0 ? politicsTags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）';

  // 根据科目决定显示哪些标签（节省 token，提高准确性）
  let tagsSection = "";

  if (options?.candidateTags?.allowCustom) {
    const { subjectName, tags } = options.candidateTags;
    tagsSection = `**${subjectName}知识点:**
本题所在学段没有固定课程知识点清单。以下是本错题本已有的知识点，与题意吻合的必须**原样复用**：
${tags.length > 0 ? tags.map(tag => `"${tag}"`).join(", ") : '（暂无）'}

**重要提示**：
- 已有知识点能概括本题时不得换用近义名称，同一名称必须保持一致
- 没有吻合的再自行命名，使用教材或考纲中的标准术语，不要用题号、分值或题目原文片段
- 每题最多 5 个标签`;
  } else if (options?.candidateTags) {
    const { subjectName, tags } = options.candidateTags;
    tagsSection = `**${subjectName}标签:**
本题所在错题本的学段与学科下的全部知识点如下，请使用其中的**精确标签名称**：
${tags.length > 0 ? tags.map(tag => `"${tag}"`).join(", ") : '（无可用标签）'}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签，不要改写、不要自创
- 每题最多 5 个标签`;
  } else if (subject === '数学') {
    tagsSection = `**数学标签 (Math Tags):**
使用课程大纲（人教版课内知识点，小学另含高思竞赛数学课外拓展知识点）中的**精确标签名称**，可选标签如下：
${mathTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '物理') {
    tagsSection = `**物理标签 (Physics Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${physicsTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '化学') {
    tagsSection = `**化学标签 (Chemistry Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${chemistryTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '生物') {
    tagsSection = `**生物标签 (Biology Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${biologyTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '科学') {
    tagsSection = `**科学标签 (Science Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${scienceTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '英语') {
    tagsSection = `**英语标签 (English Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${englishTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '语文') {
    tagsSection = `**语文标签 (Chinese Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${chineseTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '历史') {
    tagsSection = `**历史标签 (History Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${historyTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '地理') {
    tagsSection = `**地理标签 (Geography Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${geographyTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else if (subject === '政治') {
    tagsSection = `**政治标签 (Politics Tags):**
使用课程大纲中的**精确标签名称**，可选标签如下：
${politicsTagsString}

**重要提示**：
- 必须从上述列表中选择精确匹配的标签
- 每题最多 5 个标签`;
  } else {
    // 未知科目：显示所有标签让 AI 判断
    tagsSection = `**数学标签 (Math Tags):**
${mathTagsString}

**物理标签 (Physics Tags):**
${physicsTagsString}

**化学标签 (Chemistry Tags):**
${chemistryTagsString}

**生物标签 (Biology Tags):**
${biologyTagsString}

**科学标签 (Science Tags):**
${scienceTagsString}

**英语标签 (English Tags):**
${englishTagsString}

**语文标签 (Chinese Tags):**
${chineseTagsString}

**历史标签 (History Tags):**
${historyTagsString}

**地理标签 (Geography Tags):**
${geographyTagsString}

**政治标签 (Politics Tags):**
${politicsTagsString}`;
  }

  const hasCustomTemplate = Boolean(options?.customTemplate);
  const template = options?.customTemplate || DEFAULT_ANALYZE_TEMPLATE;
  const questionTypeRules = buildQuestionTypeRules(QUESTION_TYPE_RULES, options?.customQuestionTypes ?? [], language);

  const renderedTemplate = replaceVariables(template, {
    language_instruction: langInstruction,
    knowledge_points_list: tagsSection,
    question_type_rules: questionTypeRules,
    grade_instruction: generateGradeInstruction(gradeSemester),
    provider_hints: options?.providerHints || ''
  }).trim();

  // 默认模板已内置语言、LaTeX、难度星级、题型、标签与配图框规则，不再重复拼接以节省 token；
  // 仅自定义模板可能遗漏核心约束，保留完整兜底附录。
  const extraRules = hasCustomTemplate
    ? [
        '请完整识别用户图片中的题目、独立求解，并仅根据可见的正式作答分析错因，过滤掉草稿与人的思考过程。',
        // 未指定错题本时 subject 为 null，学科由 AI 判断，无法提前知道是否语文，统一附带规则
        generateOutputContract('analyze'), DRAFT_FILTER_RULES, generateChineseTranscriptionRules(subject, referenceText, true), langInstruction, LATEX_RULES,
        generateGradeInstruction(gradeSemester), generateGradeRecognitionInstruction(gradeSemester),
        tagsSection, DIFFICULTY_STARS_RULES, questionTypeRules,
        '有配图时必须输出 figure_box（配图稍后会单独重绘，这里不要输出 SVG）；无配图时留空。\n' + FIGURE_BOX_RULES,
      ]
    : [
        '请完整识别用户图片中的题目、独立求解，并仅根据可见的正式作答分析错因，过滤掉草稿与人的思考过程。',
        // 未指定错题本时 subject 为 null，学科由 AI 判断，无法提前知道是否语文，统一附带规则
        generateOutputContract('analyze'), DRAFT_FILTER_RULES, generateChineseTranscriptionRules(subject, referenceText, true),
        generateGradeRecognitionInstruction(gradeSemester),
        '有配图时必须输出 figure_box（配图稍后会单独重绘，这里不要输出 SVG）；无配图时留空。',
      ];

  return renderedTemplate + '\n\n' + extraRules.filter(Boolean).join('\n\n');
}
