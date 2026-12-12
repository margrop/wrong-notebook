import QRCode from "qrcode";

/** 试卷题目定位二维码的负载前缀；扫描后按分隔符还原试卷与题目 ID */
export const EXAM_QR_PREFIX = "WN1";

/** 二维码四周的静区（模块数）；打印时留白保证扫码稳定 */
const QR_MARGIN = 2;

/** 试卷题目定位二维码的负载：试卷 ID + 题目 ID */
export function examQuestionQrPayload(paperId: string, questionId: string, end = false): string {
    return `${EXAM_QR_PREFIX}|${paperId}|${questionId}${end ? "|END" : ""}`;
}

/** 解析扫描到的二维码文本；不是试卷定位标记时返回 null */
export function parseExamQuestionQrPayload(text: string): { paperId: string; questionId: string; end?: true } | null {
    const [prefix, paperId, questionId, suffix, extra] = text.split("|");
    if (prefix !== EXAM_QR_PREFIX || !paperId || !questionId || extra !== undefined) return null;
    if (suffix === "END") return { paperId, questionId, end: true };
    return suffix === undefined ? { paperId, questionId } : null;
}

export interface ExamQrSvg {
    /** 含静区的正方形 viewBox，模块坐标已换算 */
    viewBox: string;
    /** 黑色模块的填充路径 */
    path: string;
    /** 二维码数据区的模块数（不含静区），拍照批改按它换算数据区占比 */
    moduleCount: number;
}

/**
 * 生成二维码 SVG 数据：同步生成，打印前无需等待异步渲染。
 * 黑色模块按行合并为连续矩形，避免每格一个节点导致 HTML 体积过大。
 */
export function buildExamQuestionQr(text: string): ExamQrSvg {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const size = qr.modules.size;
    const data = qr.modules.data;
    const total = size + QR_MARGIN * 2;
    let path = "";
    for (let row = 0; row < size; row += 1) {
        let col = 0;
        while (col < size) {
            if (!data[row * size + col]) {
                col += 1;
                continue;
            }
            const start = col;
            while (col < size && data[row * size + col]) col += 1;
            const length = col - start;
            path += `M${start + QR_MARGIN} ${row + QR_MARGIN}h${length}v1h-${length}z`;
        }
    }
    return { viewBox: `0 0 ${total} ${total}`, path, moduleCount: size };
}

