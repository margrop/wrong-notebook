"use client";

import { useMemo } from "react";
import { buildExamQuestionQr, examQuestionQrPayload } from "@/lib/exam/exam-qr";

interface ExamQuestionQrMarkerProps {
    paperId: string;
    questionId: string;
}

/** 打印稿上的题目定位二维码：编码试卷 ID 与题目 ID，供拍照批改时映射题目 */
export function ExamQuestionQrMarker({ paperId, questionId }: ExamQuestionQrMarkerProps) {
    const payload = examQuestionQrPayload(paperId, questionId);
    const qr = useMemo(() => buildExamQuestionQr(payload), [payload]);
    return (
        <svg
            className="exam-qr-marker"
            viewBox={qr.viewBox}
            shapeRendering="crispEdges"
            data-qr-payload={payload}
            aria-hidden="true"
        >
            <rect width="100%" height="100%" fill="#fff" />
            <path d={qr.path} fill="#000" />
        </svg>
    );
}
