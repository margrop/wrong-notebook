import type { ParsedQuestion } from "@/lib/ai";

export interface ParsedQuestionSaveOptions {
    /** 指定错题本；为空时由服务端按识别学科匹配或新建错题本 */
    subjectId?: string | null;
    imageUrl?: string | null;
    paperLevel?: string | null;
    /** 错题来源；为空时使用识别结果中的来源 */
    source?: string | null;
    /** 显式指定的年级学期（如题库文件自带）；提供时优先于账号固定年级规则 */
    gradeSemester?: string | null;
}

/** 纯空白（含空串、全角/半角空格、制表符）还原为空串；非空白原样返回 */
function blankToEmpty(text: string): string {
    return text.trim() ? text : "";
}

/** 识别结果转为「添加错题」接口的请求内容；前端直接保存与服务端识别任务入库共用 */
export function parsedQuestionToSavePayload(parsed: ParsedQuestion, options: ParsedQuestionSaveOptions) {
    return {
        questionText: parsed.questionText,
        // 「按原样入库」路径中无答案/解析时用占位空格通过 ParsedQuestionSchema 的 min(1) 校验，
        // 此处还原为空串，落库与手工录入留空一致
        answerText: blankToEmpty(parsed.answerText),
        analysis: blankToEmpty(parsed.analysis),
        wrongAnswerText: parsed.wrongAnswerText || null,
        mistakeAnalysis: parsed.mistakeAnalysis || null,
        mistakeStatus: parsed.mistakeStatus || "unknown",
        knowledgePoints: parsed.knowledgePoints || [],
        difficultyStars: parsed.difficultyStars ?? null,
        ...(options.gradeSemester !== undefined ? { gradeSemester: options.gradeSemester } : {}),
        recognizedGradeSemester: parsed.gradeSemester ?? null,
        hasFigure: parsed.hasFigure ?? false,
        figureSvg: parsed.figureSvg ?? null,
        figureImage: parsed.figureImage ?? null,
        questionType: parsed.questionType ?? null,
        subjectId: options.subjectId || undefined,
        subjectName: options.subjectId ? undefined : parsed.subject,
        originalImageUrl: options.imageUrl || "",
        source: (options.source ?? parsed.source)?.trim() || null,
        paperLevel: options.paperLevel || undefined,
        subQuestions: parsed.subQuestions ?? [],
    };
}
