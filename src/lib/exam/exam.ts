import "server-only";

/** 组卷服务兼容入口：按选题、生成、状态、重生成、作答与建卷拆分到同目录子模块。 */

export * from "@/lib/exam/exam-types";

export {
    buildSourceWhere,
    sampleItems,
    pickLeastPracticed,
    pickBalancedByTag,
    parseTagNames,
    selectSourceItems,
} from "@/lib/exam/exam-selection";

export {
    generateExamPaper,
    isPaperGenerating,
} from "@/lib/exam/exam-generation";

export {
    summarizePaperStatus,
    refreshPaperStatus,
} from "@/lib/exam/exam-status";

export {
    EXAM_REGENERATE_MODES,
    validateExamRegenerateTarget,
    regenerateExamQuestion,
} from "@/lib/exam/exam-regenerate";

export type {
    ExamRegenerateMode,
    RegeneratedExamQuestion,
    ExamRegenerateErrorCode,
} from "@/lib/exam/exam-regenerate";

export {
    recordExamResults,
    snapshotOriginalQuestion,
    ORIGINAL_SNAPSHOT_SELECT,
} from "@/lib/exam/exam-results";

export type { ExamResultInput } from "@/lib/exam/exam-results";

export {
    createExamPaperFromSources,
} from "@/lib/exam/exam-create";

export type { CreateExamPaperFromSourcesArgs } from "@/lib/exam/exam-create";
