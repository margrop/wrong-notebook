/**
 * 将错题本中的 ErrorItem 映射为题目交换格式 JSON v1 的 StructuredQuestion。
 * 纯函数，不依赖 Node 专有模块与 Prisma，可在浏览器和服务端同时使用。
 */
import { MAX_IMAGE_DATA_URL_LENGTH } from "@/lib/question-format/schema";
import type { StructuredQuestion } from "@/lib/question-format/types";

/** 导出时从 ErrorItem 读取的字段子集（由调用方按需求 select） */
export interface ErrorItemExportSource {
    id: string;
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    wrongAnswerText: string | null;
    difficultyStars: number | null;
    questionType?: string | null;
    gradeSemester: string | null;
    source: string | null;
    figureSvg?: string | null;
    /** 识别时裁剪出的题目原配图（data URL） */
    figureImage?: string | null;
    /** 用户手动上传的清晰配图（data URL） */
    figureUploadImage?: string | null;
    /** 配图显示来源：svg / image / upload */
    figureSource?: string | null;
    /** 整题拍照原图；按 includeImages 决定是否查询 */
    originalImageUrl?: string;
    subjectName: string | null;
    tags: { name: string }[];
}

/** 与 schema.ts 的图片前缀白名单保持一致 */
const IMAGE_DATA_URL_PATTERN = /^data:image\/(png|jpeg|webp);base64,/;

/**
 * 将单个 ErrorItem 映射为交换格式题目。
 * 题干为空（null、undefined 或去空白后无内容）时返回 null，由调用方计数到 warnings。
 * includeImages 为 true 且 originalImageUrl 是合法 data URL 且不超上限时写入 images。
 * includeFigures 为 true 时写入题目配图（figureSvg / figureImage / figureSource）；
 * 为 false 时三者一并省略，保证「包含题目配图」开关与导出内容一致。
 */
export function fromErrorItem(
    item: ErrorItemExportSource,
    includeImages?: boolean,
    includeFigures?: boolean,
): StructuredQuestion | null {
    const text = item.questionText;
    if (text === null || text === undefined || text.trim().length === 0) return null;

    const question: StructuredQuestion = { text };

    if (item.answerText) question.answer = item.answerText;
    if (item.analysis) question.analysis = item.analysis;
    if (item.wrongAnswerText) question.wrongAnswer = item.wrongAnswerText;
    if (item.difficultyStars !== null && item.difficultyStars !== undefined) question.difficultyStars = item.difficultyStars;
    if (item.questionType) question.questionType = item.questionType;
    if (item.subjectName) question.subject = item.subjectName;
    if (item.gradeSemester) question.gradeSemester = item.gradeSemester;
    if (item.source) question.source = item.source;

    if (item.tags.length > 0) question.knowledgePoints = item.tags.map((t) => t.name);

    if (includeFigures) {
        // 导出当前显示的题目配图（不含整题拍照原图）；上传配图按图片来源导出，
        // 因为交换格式只区分 svg 与 image，导入端会把它作为 figureImage 还原。
        const validImage = (value: string | null | undefined): string | undefined =>
            value && IMAGE_DATA_URL_PATTERN.test(value) && value.length <= MAX_IMAGE_DATA_URL_LENGTH
                ? value
                : undefined;
        const svg = item.figureSvg?.trim() ? item.figureSvg : undefined;
        const image = validImage(item.figureImage);
        const upload = validImage(item.figureUploadImage);
        const source = item.figureSource;
        if (source === "upload" && upload) {
            question.figureImage = upload;
            question.figureSource = "image";
        } else if (source === "image" && image) {
            question.figureImage = image;
            question.figureSource = "image";
        } else if (source === "svg" && svg) {
            question.figureSvg = svg;
            question.figureSource = "svg";
        } else if (svg) {
            question.figureSvg = svg;
            question.figureSource = "svg";
        } else if (image) {
            question.figureImage = image;
            question.figureSource = "image";
        } else if (upload) {
            question.figureImage = upload;
            question.figureSource = "image";
        }
    }

    if (includeImages && typeof item.originalImageUrl === 'string'
        && IMAGE_DATA_URL_PATTERN.test(item.originalImageUrl)
        && item.originalImageUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
        question.images = [{ dataUrl: item.originalImageUrl }];
    }

    return question;
}
