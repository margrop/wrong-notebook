import type { ThinkingPolicyConfig } from '@/lib/ai/thinking-level';
import { ParsedQuestion } from "@/lib/ai/types";
import type { QuestionNumbering } from "@/lib/seq-no/seq-no-format";
import type { AiProviderId } from "@/lib/config/types";
import type { ThinkingLevel } from "@/lib/ai/thinking-level";
import type { VendorConfig, VendorProviderId } from "@/lib/ai/vendor-presets";
import type { MiniMaxCodeConfig } from "@/lib/minimax-code/constants";
import type { MasteryStatus } from "@/lib/mastery-status";

import type { TtsConfig } from "@/lib/tts/constants";

// 通用分页响应类型
export interface PaginatedResponse<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

/** 今日待复习列表中的错题，附带复习计划；不含原图等大字段 */
export interface DueReviewItem extends ErrorItemSummary {
    subjectId?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    figureSvg?: string | null;
    figureSource?: string | null;
    figureScale?: number;
    figureAlign?: string;
    subQuestions?: string | null;
    /** 是否有原图；原图内容走 /api/error-items/[id]/image 懒加载 */
    hasOriginalImage?: boolean;
    /** 当前所在轮次（从 0 开始），等于末尾连续做对的次数 */
    reviewStage: number;
    nextReviewAt: string;
}

export interface Tag {
    id: string;
    name: string;
    category: string;
    subject: string;
    subcategory?: string | null;
    createdAt: string;
    updatedAt: string;
    _count?: {
        errorItems: number;
    };
}

// AI Model types
export interface AIModel {
    id: string;
    name: string;
    owned_by?: string;
    /** 模型列表反馈的思考能力；缺省时按模型名推断 */
    thinking?: boolean;
    /** 模型支持的可选思考等级；缺省时按模型名推断 */
    thinkingLevels?: ThinkingLevel[];
}

export interface ModelsResponse {
    models: AIModel[];
    error?: string;
}

/** 错题本当前账号角色：所有者、可编辑共享成员、只读共享成员 */
export type NotebookRole = "owner" | "edit" | "read";

/** 错题本共享成员或待接受邀请 */
export interface NotebookShareEntry {
    id: string;
    memberId: string;
    memberName: string | null;
    role: "edit" | "read";
    status: "invited" | "active";
    createdAt: string;
}

export interface Notebook {
    id: string;
    name: string;
    stage?: string;              // 学段：primary / junior_high / senior_high
    subjectKey?: string | null;  // 学科：math / english 等
    tagSet?: string | null;      // 标签体系：default / cn-math-taxonomy 等
    userId: string;
    createdAt: string;
    updatedAt: string;
    /** 当前账号在该错题本的角色；旧接口缺省时视为 owner */
    role?: NotebookRole;
    /** 共享错题本的所有者显示名 */
    ownerName?: string | null;
    /** 成员与邀请列表；仅所有者可见 */
    shares?: NotebookShareEntry[];
    /** 共享成员自己的关系 ID，用于退出共享；所有者没有 */
    shareId?: string;
    /** 当前错题本今日待复习题数 */
    dueReviewCount?: number;
    _count?: {
        errorItems: number;
    };
}

/** 待接受的错题本共享邀请 */
export interface NotebookInvitation {
    id: string;
    role: "edit" | "read";
    createdAt: string;
    notebook: {
        id: string;
        name: string;
        stage: string;
        subjectKey: string | null;
        ownerName: string | null;
    };
    invitedByName: string | null;
}

export interface ErrorItem {
    id: string;
    shortId?: string | null;
    /** 用户内的错题流水号 */
    seqNo?: number | null;
    userId: string;
    subjectId?: string | null;
    subject?: Notebook | null;
    originalImageUrl: string;
    ocrText?: string | null;
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    analysisFigureSvg?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    mistakeStatus?: 'not_attempted' | 'wrong_attempt' | 'unknown' | string | null;
    knowledgePoints?: string | null;

    source?: string | null;
    errorType?: string | null;
    userNotes?: string | null;
    tags?: Tag[];

    masteryLevel: number;
    /** 列表接口根据举一反三记录与掌握概率推导的复习状态 */
    masteryStatus?: MasteryStatus;
    masteryProbability?: number | null;
    masteryReason?: string | null;
    masterySource?: 'ai' | 'rule' | 'manual' | string | null;
    masteryEvaluatedAt?: string | null;
    gradeSemester?: string | null;
    paperLevel?: string | null;
    difficultyStars?: number | null; // 难度星级 1~5
    hasFigure?: boolean;             // 是否有配图
    figureSvg?: string | null;       // AI 重绘的 SVG 配图
    figureImage?: string | null;     // 识别时裁剪的原配图（PNG data URI）
    figureUploadImage?: string | null; // 用户手动上传的清晰配图
    figureSource?: 'svg' | 'image' | 'upload' | string | null; // 配图显示来源
    figureScale?: number;            // 配图显示与打印比例，默认 100%
    figureAlign?: 'left' | 'center' | 'right' | string; // 配图显示与打印位置，默认 center
    answerSpacePx?: number | null;   // 打印时手动设置的题下留白（px），为空时按全局档位
    questionType?: string | null;    // 题型，取值来自 question-type.ts
    /** 多小问结构化内容（JSON：index/stem/answer）；旧单问题目为空 */
    subQuestions?: string | null;

    createdAt: string;
    updatedAt: string;
}

/** 列表卡片数据；不包含原图、解答和动画等详情字段。 */
export type ErrorItemSummary = Pick<ErrorItem,
    'id' | 'shortId' | 'seqNo' | 'questionText' | 'mistakeStatus' | 'knowledgePoints' |
    'difficultyStars' | 'masteryStatus' | 'masteryProbability' | 'masterySource' | 'createdAt' | 'updatedAt' |
    'hasFigure' | 'questionType'
> & { tags?: Pick<Tag, 'name'>[] };

/** 打印所需内容，独立于完整详情与列表卡片的数据类型。 */
export type PrintableErrorItem = ErrorItemSummary & Pick<ErrorItem,
    'subjectId' | 'originalImageUrl' | 'answerText' | 'analysis' | 'analysisFigureSvg' | 'figureSvg' | 'figureImage' | 'figureUploadImage' | 'figureSource' | 'figureScale' | 'figureAlign' | 'answerSpacePx' | 'gradeSemester' | 'paperLevel' | 'hasFigure'
> & { subject?: Pick<Notebook, 'name'> | null };

// For creation/updates
export interface CreateErrorItemRequest extends ParsedQuestion {
    originalImageUrl: string;
    figureScale?: number;
    figureAlign?: 'left' | 'center' | 'right';
    subjectId?: string;
    gradeSemester?: string | null;
    recognizedGradeSemester?: string | null;
    paperLevel?: string;
}

export type AnalyzeResponse = ParsedQuestion;

export interface QuestionSimilarityResponse {
    similarity: number;
    threshold: number;
    duplicate: boolean;
    items: { id: string; shortId: string | null; questionText: string; notebookName: string | null }[];
}

export interface UserProfile {
    id: string;
    email: string;
    name?: string | null;
    educationStage?: string | null;
    enrollmentYear?: number | null;
    role: string;
    isActive: boolean;
    confirmBeforeImport?: boolean;
    gradeRecognitionMode?: 'fixed' | 'ai';
    fixedGradeSemester?: string | null;
    enableGeogebra?: boolean;
    enableSvgAnimation?: boolean;
    /** 界面主题偏好：system / light / dark */
    themePreference?: string;
    /** 手机底部第 4 个入口：exams / review */
    mobileNavFourth?: 'exams' | 'review';
    adminOwnNotebookEnabled?: boolean;
    questionDuplicateThreshold?: number;
    masteryThreshold?: number;
}

export interface UpdateUserProfileRequest {
    gradeRecognitionMode?: 'fixed' | 'ai';
    fixedGradeSemester?: string | null;
    questionDuplicateThreshold?: number;
    masteryThreshold?: number;
    mobileNavFourth?: 'exams' | 'review';
    adminOwnNotebookEnabled?: boolean;
    name?: string;
    email?: string;
    educationStage?: string;
    enrollmentYear?: number;
    password?: string;
    currentPassword?: string;
}

export interface OpenAIInstance {
    id: string;           // 唯一标识 (UUID)
    name: string;         // 用户自定义名称
    apiKey: string;
    baseUrl: string;
    model: string;
    thinkingLevel?: ThinkingLevel;
}

// MiniMax、GLM 等国产大模型官方渠道，每个渠道一组 { apiKey, baseUrl, model }
type VendorConfigs = { [K in VendorProviderId]?: VendorConfig };

export interface AppConfig extends VendorConfigs {
    aiProvider: AiProviderId;
    allowRegistration?: boolean;
    /** 普通用户每天可发起的 AI 调用次数，0 表示不限制；管理员不受限制 */
    aiDailyLimit?: number;
    /** 同一模型同时进行的 AI 调用上限，超出的调用排队；默认 5 */
    aiConcurrencyLimit?: number;
    timeZone?: string;
    /** 题目编号显示方式：shortId 为 6 位随机 ID（默认），seqNo 为用户内的流水号 #123 */
    questionNumbering?: QuestionNumbering;
    /** AI 配图比对校正：重绘配图后把原图与结果并排交给 AI 比对并修正差异；默认关闭 */
    figureReview?: boolean;
    /** 学生端答案与解析默认折叠；管理员视角始终展开 */
    collapseAnswersForStudents?: boolean;
    studentFocusMode?: boolean;
    /** 管理员完成（或跳过）安装向导的时间，ISO 字符串；未设置时新安装会自动进入向导 */
    setupCompletedAt?: string;
    openai?: {
        instances?: OpenAIInstance[];
        activeInstanceId?: string;
    };
    gemini?: {
        apiKey?: string;
        baseUrl?: string;
        model?: string;
        thinkingLevel?: ThinkingLevel;
    };
    azure?: {
        apiKey?: string;
        endpoint?: string;       // Azure 资源端点 (https://xxx.openai.azure.com)
        deploymentName?: string; // 部署名称
        apiVersion?: string;     // API 版本 (如 2024-02-15-preview)
        model?: string;          // 显示用模型名 (如 gpt-6.2-sol)
        thinkingLevel?: ThinkingLevel;
    };
    anthropic?: {
        apiKey?: string;
        baseUrl?: string;        // 不含 /v1，如 https://api.anthropic.com
        model?: string;
        thinkingLevel?: ThinkingLevel;
    };
    minimaxCode?: MiniMaxCodeConfig;
    minimaxCodeGlobal?: MiniMaxCodeConfig;
    /** 渠道分工：识别与文本分析可分开使用不同渠道，额度用完时改用备用渠道 */
    routing?: {
        vision?: AiProviderId | '';
        visionModel?: string;
        text?: AiProviderId | '';
        textModel?: string;
        fallback?: AiProviderId | '';
        fallbackModel?: string;
    };
    thinking?: ThinkingPolicyConfig;
    prompts?: {
        analyze?: string;
        similar?: string;
        reanswer?: string;
        /** 管理员对内置题型讲解规则的覆盖，键为规则 id；留空使用源码默认规则 */
        teachingRules?: Record<string, { zh?: string; en?: string }>;
    };
    timeouts?: {
        analyze?: number; // 毫秒
    };
    /** 动画语音讲解的朗读方式：浏览器本地语音或云端语音合成 */
    tts?: TtsConfig;
}


export type StatsRange = '7d' | '30d' | '6m' | 'all';

export interface AnalyticsData {
    totalErrors: number;
    newCount: number;
    reviewingCount: number;
    masteredCount: number;
    masteryRate: number;
    subjectStats: { name: string; value: number }[];
    /** 错因分布：按 mistakeStatus 分组（not_attempted / wrong_attempt / unknown） */
    mistakeStatusStats: { name: string; value: number }[];
    /** 错误类型分布：按 errorType 分组，自由文本取前 7 个，其余合并为 __other__ */
    errorTypeStats: { name: string; value: number }[];
    /** 难度分布：按 difficultyStars 分组，始终返回 1~5 星，未评定（null）数量大于 0 时附加 */
    difficultyStarsStats: { stars: number | null; total: number; mastered: number }[];
    activityData: { date: string; count: number; added: number; mastered: number }[];
    range: StatsRange;
    granularity: 'day' | 'month';
}

export interface PracticeStatsData {
    subjectStats: { name: string; value: number }[];
    activityStats: { date: string; total: number; correct: number;[key: string]: number | string }[];
    difficultyStats: { name: string; value: number }[];
    overallStats: { total: number; correct: number; attempted: number; rate: string };
    activeDays: number;
    range: StatsRange;
    granularity: 'day' | 'month';
}

/** 学习活动热力图数据 */
export interface ActivityStatsData {
    days: { date: string; errors: number; practices: number }[];
    currentStreak: number;
    longestStreak: number;
    totalActiveDays: number;
    subjectId?: string;
    subjectName?: string;
}

/** 薄弱知识点排行中的一条 */
export interface WeakTagItem {
    tag: string;
    tagSet: string;
    subjectId: string | null;
    subjectName: string;
    total: number;
    unmastered: number;
    recentAttempted: number;
    recentCorrect: number;
    recentErrorRate: number;
    unmasteredRatio: number;
}

export interface WeakTagsData {
    weakTags: WeakTagItem[];
    range: StatsRange;
    /** 统计口径：item 整题 | sub 按小问 */
    scope?: 'item' | 'sub';
    subjectId?: string;
    subjectName?: string;
}

export interface TagStats {
    tag: string;
    count: number;
    /** 学科标识，如 math */
    subject: string;
    /** 标签体系，default 为内置体系 */
    tagSet: string;
    /** 计入该条统计的标签 ID（同一体系、学科下的同名标签） */
    tagIds: string[];
}

export interface TagStatsResponse {
    stats: TagStats[];
}

export interface TagSuggestionsResponse {
    suggestions: string[];
}

export interface AdminUser extends UserProfile {
    createdAt: string;
    _count: {
        errorItems: number;
        practiceRecords: number;
    };
    /** 今日发起的 AI 调用次数 */
    aiUsageToday: number;
    /** 今日 AI 补全消耗的输入、输出 token（含后台掌握概率评估） */
    aiTokensToday: { input: number; cached?: number; output: number };
}

export interface AdminDashboardData {
    overview: {
        totalUsers: number;
        totalErrorItems: number;
        totalPracticeRecords: number;
        totalSubjects: number;
    };
    userStats: AdminUserStats[];
    subjectDistribution: { name: string; count: number }[];
    dailyTrend: { date: string; count: number }[];
    masteryDistribution: {
        new: number;
        reviewing: number;
        mastered: number;
    };
}

export interface AdminUserStats {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
    educationStage: string | null;
    enrollmentYear: number | null;
    errorCount: number;
    practiceCount: number;
    notebookCount: number;
    /** 近 7 天新增错题数 */
    recentErrorCount: number;
    /** 已掌握错题占比（0~100） */
    masteryRate: number;
    /** 待复习错题数（掌握状态为「待复习」） */
    dueReviewCount: number;
}

export interface AdminUserDetail {
    user: {
        id: string;
        name: string | null;
        email: string;
        role: string;
        isActive: boolean;
        createdAt: string;
        educationStage: string | null;
        enrollmentYear: number | null;
    };
    notebooks: { id: string; name: string; errorCount: number }[];
    errorCount: number;
    practiceCount: number;
    notebookCount: number;
    recent7DaysCount: number;
    masteryDistribution: {
        new: number;
        reviewing: number;
        mastered: number;
    };
    subjectDistribution: { name: string; count: number }[];
    recentErrorItems: {
        id: string;
        questionText: string | null;
        ocrText: string | null;
        masteryStatus: MasteryStatus;
        createdAt: string;
        subject: { name: string } | null;
    }[];
}

export interface RegisterRequest {
    name: string;
    email: string;
    password: string;
    educationStage: string;
    enrollmentYear: number;
}

// ============ 举一反三记录与掌握概率 ============

export type PracticeResult = 'correct' | 'wrong' | 'not_attempted';

export interface PracticeHistoryRecord {
    id: string;
    result: PracticeResult | string;
    /** 逐小问结果 JSON（index/result/score/wrongAnswerText/mistakeAnalysis）；整题记录为空 */
    subResults?: string | null;
    /** 本次作答的整题得分（各小问得分之和） */
    score?: number | null;
    difficulty?: string | null;
    source: string;
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    originalImageUrl?: string | null;
    figureSvg?: string | null;
    createdAt: string;
    exam: { paperId: string; order: number; title: string } | null;
}

export interface PracticeHistoryResponse {
    masteryLevel: number;
    masteryStatus: MasteryStatus;
    masteryProbability: number | null;
    masteryReason: string | null;
    masterySource: string | null;
    masteryEvaluatedAt: string | null;
    /** 当前用户的已掌握阈值（百分比） */
    masteryThreshold: number;
    records: PracticeHistoryRecord[];
}

/** 智能练习历史题（独立生成题实体） */
export interface PracticeQuestionSummary {
    id: string;
    questionText: string;
    difficulty: string | null;
    source: string;
    generatedAt: string;
    createdAt: string;
    errorItem: {
        id: string;
        shortId: string | null;
        seqNo: number | null;
        questionText: string | null;
        subject: { id: string; name: string } | null;
        tags?: { name: string }[];
    } | null;
    attemptCount: number;
    lastAttempt: { id: string; result: string | null; isCorrect: boolean | null; createdAt: string } | null;
}

export interface PracticeQuestionListResponse {
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
    items: PracticeQuestionSummary[];
}

export interface PracticeQuestionAttempt {
    id: string;
    result: string | null;
    isCorrect: boolean | null;
    createdAt: string;
}

export interface PracticeQuestionDetail {
    id: string;
    subject: string | null;
    difficulty: string | null;
    source: string;
    questionText: string;
    answerText: string;
    analysis: string;
    figureSvg: string | null;
    generatedAt: string;
    createdAt: string;
    errorItem: PracticeQuestionSummary["errorItem"];
    attempts: PracticeQuestionAttempt[];
}

// ============ 错题试卷 ============

export type ExamScope = 'unmastered' | 'mastered' | 'all';
export type ExamPickRule = 'least_practiced' | 'random';
export type ExamStatus = 'generating' | 'ready' | 'partial' | 'failed';
export type ExamMode = 'generate' | 'original';

export interface ExamPaperSummary {
    id: string;
    title: string;
    status: ExamStatus;
    scope: ExamScope;
    difficulty: string;
    mode: ExamMode;
    requestedCount: number;
    questionCount: number;
    readyCount: number;
    /** 已生成题目中录入过结果的题数（批改进度） */
    gradedCount: number;
    /** 卷内原题直出题数（用于判断混合卷） */
    originalCount?: number;
    /** 卷内举一反三变式题数（用于判断混合卷） */
    generateCount?: number;
    resultsRecordedAt: string | null;
    createdAt: string;
}

export interface ExamQuestionDetail {
    id: string;
    order: number;
    errorItemId: string | null;
    /** 真题库来源题目 ID 快照；题库题目没有错题记录 */
    bankQuestionId?: string | null;
    sourceShortId: string;
    /** 单题出题方式；缺省回退整卷 mode */
    mode?: ExamMode | null;
    /** 单题变式难度；原题为 null，变式缺省回退整卷 difficulty */
    difficulty?: string | null;
    status: 'pending' | 'ready' | 'failed';
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    figureSvg?: string | null;
    /** 来源错题识别时裁剪的原配图快照（PNG data URI） */
    figureImage?: string | null;
    /** 来源错题手动上传的清晰配图快照 */
    figureUploadImage?: string | null;
    /** 配图显示来源：svg（AI 重绘）| image（裁剪原图）| upload（上传配图） */
    figureSource?: 'svg' | 'image' | 'upload' | string | null;
    figureScale?: number;
    figureAlign?: 'left' | 'center' | 'right' | string;
    /** 打印时手动设置的题下留白（px），为空时按全局档位 */
    answerSpacePx?: number | null;
    /** 打印定位二维码开启时保存的题目区域 JSON（页号 + 归一化坐标）；关闭标记后保留 */
    printRegions?: string | null;
    /** 打印定位二维码的实际位置 JSON（页号 + 归一化坐标），拍照批改配准用 */
    qrMarkers?: string | null;
    /** 拍照批改切出的作答区域图像，按上传顺序 */
    answerCrops?: ExamAnswerCropDetail[];
    /** 每题分值（最多一位小数），空表示未设分值 */
    score?: number | null;
    /** 创建时快照的题型 key（内置 key 或 custom_N），空表示旧数据未快照 */
    questionType?: string | null;
    /** 关联错题当前的题型 key（原题可能已删除，为 null）；分组时 questionType 为空回退使用 */
    errorItemQuestionType?: string | null;
    error: string | null;
    notebookName: string | null;
    /** 来源错题流水号，用于按编号设置显示 */
    sourceSeqNo?: number | null;
    /** 题目的小问边界（原题直出沿用错题保存的小问，举一反三按题目文字拆分）；单问题目为空 */
    subQuestions?: { index: number; stem: string; answer: string }[];
    /** 历次录入的结果，按时间正序 */
    attempts: ExamQuestionAttempt[];
}

export interface ExamQuestionAttempt {
    id: string;
    result: PracticeResult;
    createdAt: string;
    /** 逐小问结果 JSON */
    subResults?: string | null;
    /** 本次作答的整题得分 */
    score?: number | null;
    /** 人工录入的错因或 AI 批改评语 */
    mistakeAnalysis?: string | null;
    /** 本次作答的原文 */
    wrongAnswerText?: string | null;
}

/** 试卷逐题 AI 批改的单题失败状态 */
export interface ExamGradingFailure {
    questionId: string;
    code: string;
    message?: string | null;
}

/** 试卷逐题 AI 批改的单题成功结果 */
export interface ExamGradingSuccess {
    questionId: string;
    attemptId: string;
    verdict: 'correct' | 'partial' | 'wrong';
    scorePercent: number;
    score: number | null;
    comment: string;
}

export interface ExamGradingResponse {
    graded: ExamGradingSuccess[];
    failures: ExamGradingFailure[];
    quotaCode: string | null;
}

/** 照片页中某道题的切图归属（图像随题目返回，避免详情响应重复整份图像） */
export interface ExamAnswerCropRef {
    id: string;
    questionId: string;
    source: 'qr' | 'manual' | string;
}

/** 试卷拍照批改上传的整页作答照片 */
export interface ExamAnswerSheet {
    id: string;
    /** 打印稿内容页号，从 1 开始 */
    page: number;
    /** 压缩后的整页照片 JPEG data URI */
    image: string;
    width: number;
    height: number;
    createdAt: string;
    crops: ExamAnswerCropRef[];
}

/** 按题目切出的作答区域图像；source 为 qr 时按定位二维码配准，manual 为人工框选 */
export interface ExamAnswerCropDetail {
    id: string;
    questionId: string;
    image: string;
    source: 'qr' | 'manual' | string;
}

export interface ExamPaperDetail {
    id: string;
    title: string;
    status: ExamStatus;
    scope: ExamScope;
    difficulty: string;
    mode: ExamMode;
    requestedCount: number;
    /** 是否按题型分大题显示与打印 */
    groupByType: boolean;
    /** 来源错题本 ID 列表（JSON 数组） */
    subjectIds?: string;
    resultsRecordedAt: string | null;
    createdAt: string;
    questions: ExamQuestionDetail[];
    /** 已上传的作答照片页；无拍照批改数据时为空数组 */
    answerSheets?: ExamAnswerSheet[];
}
