/**
 * 文字分题的公共类型与上限常量，供主入口与子模块共用。
 */

/** 一道题的分题结果（不含界面状态） */
export interface SplitTextQuestion {
    /** 原文中的题号，如 "1"；没有时为 null */
    label: string | null;
    /** 题目正文（已去掉顶层题号与行首标记段落） */
    text: string;
    /** 公共材料（阅读材料、题组说明），解析时拼在题干前 */
    material: string | null;
    /** 所在大题的分组标题，如「一、选择题」，只用于显示 */
    section: string | null;
    /** 参考答案（识别自【答案】等行首标记） */
    answer?: string | null;
    /** 参考解析（识别自【解析】等行首标记，多个标记分段落合并） */
    analysis?: string | null;
    /** 知识点名称（识别自【知识点】等行首标记） */
    knowledgePoints?: string[];
    /** 难度星级（识别自【难度】等行首标记，1～5） */
    difficultyStars?: number | null;
    /** 题型（识别自【题型】等行首标记，question-type.ts 中的 key） */
    questionType?: string | null;
    /** 学生的错误作答（识别自【错答】等行首标记） */
    wrongAnswer?: string | null;
    /**
     * 本题在分题输入行数组中的范围（含首行题号行，不含下一题首行）。
     * 仅当调用方按行数组语义传入（如 PDF/DOCX 解析器）时有值；粘贴文字导入未填充。
     */
    lineRange?: { from: number; to: number };
}

export interface TextSplitResult {
    questions: SplitTextQuestion[];
    /** 未计入任何题目的内容（标题、姓名栏、答案页等，以及超出题数上限的题），按段落列出 */
    ignored: string[];
    /** 是否检测到两道及以上的编号题 */
    detected: boolean;
    /**
     * 编号可能是同一道题的小问（如公共题干后的 1) 2)、「完成下列小题：」后的编号）：
     * 不自动拆分，按一道题返回，由用户选择「作为一道题」「仍按编号分题」或「用 AI 分题」
     */
    ambiguous: boolean;
    /** 按编号可分出的题数（ambiguous 时也给出，用于提示） */
    candidateCount: number;
    /** 超出题数上限、已列入 ignored 的题数 */
    overflow: number;
    /** 文字超过长度上限，超出部分未参与分题 */
    tooLong: boolean;
}

export interface TextSplitOptions {
    /** 即使编号像小问也按编号分题（用户在提示后明确选择） */
    forceNumbered?: boolean;
    /**
     * 文字长度上限（默认 MAX_SPLIT_TEXT_LENGTH）。
     * 仅浏览器端本地分题可显式放大到 MAX_CLIENT_SPLIT_TEXT_LENGTH，服务端 createImportBatch 不传此参数
     */
    maxLength?: number;
    /**
     * 题数上限（默认 MAX_SPLIT_QUESTIONS）。
     * 仅浏览器端本地分题可显式放大到 MAX_CLIENT_SPLIT_QUESTIONS，服务端 createImportBatch 不传此参数
     */
    maxQuestions?: number;
}

/** 单次分题最多处理的文字长度与题数（服务端建批次的默认上限） */
export const MAX_SPLIT_TEXT_LENGTH = 20000;
export const MAX_SPLIT_QUESTIONS = 60;

/**
 * 客户端（浏览器端）本地分题的绝对上限：只在浏览器端分批时使用，
 * 服务端 createImportBatch 不得传入超过服务端默认值的参数
 */
export const MAX_CLIENT_SPLIT_TEXT_LENGTH = 1_000_000;
export const MAX_CLIENT_SPLIT_QUESTIONS = 2000;
