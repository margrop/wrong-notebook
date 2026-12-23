"use client";

import { useRef, useState } from "react";
import { MarkdownEditor } from "@/components/markdown-editor";
import { PinyinToolbar } from "@/components/pinyin-toolbar";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { RegenerateFigureButton } from "@/components/regenerate-figure-button";
import { ReplaceQuestionImageButton } from "@/components/replace-question-image-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { EditButton, SaveCancelButtons, SectionHeader } from "./edit-controls";
import { CropFromOriginalImageButton } from "./crop-from-original-image-button";
import { FigureScaleEditor } from "./figure-scale-editor";
import { UploadFigureButton } from "./upload-figure-button";
import { QuestionMetadata } from "./question-metadata";
import { QuestionTags } from "./question-tags";
import { ToggleImage } from "./toggle-image";
import type { ErrorItemDetail, UpdateErrorItem } from "./types";
import { useEditableField } from "./use-editable-field";

interface QuestionCardProps {
    item: ErrorItemDetail;
    educationStage?: string;
    /** 保存字段到服务端并合并到页面状态，失败时抛出 */
    saveFields: (fields: Partial<ErrorItemDetail>) => Promise<void>;
    /** 只合并到页面状态（服务端已更新） */
    onUpdate: UpdateErrorItem;
    reload: () => Promise<void>;
    onEnlarge: (src: string) => void;
    /** 共享只读成员：隐藏编辑、标签、元数据、配图与 AI 重生成入口 */
    readOnly?: boolean;
}

/** 题目卡片：题干与配图、知识点标签、题目信息和原图 */
export function QuestionCard({ item, educationStage, saveFields, onUpdate, reload, onEnlarge, readOnly = false }: QuestionCardProps) {
    const { t } = useLanguage();
    const [showImage, setShowImage] = useState(false);
    const question = useEditableField({
        read: () => item.questionText,
        save: (questionText) => saveFields({ questionText }),
        logLabel: 'question',
    });
    const questionTextRef = useRef<HTMLTextAreaElement>(null);
    const removeFigure = async () => {
        const updated = await apiClient.delete<Partial<ErrorItemDetail>>(`/api/error-items/${item.id}/figure`);
        onUpdate(updated);
    };

    return (
        <Card>
            <CardHeader><SectionHeader title={<CardTitle>{t.detail.question}</CardTitle>} actions={!readOnly && !question.editing && <EditButton onClick={question.start} ariaLabel={`${t.common?.edit || "Edit"} ${t.detail.question}`} />} /></CardHeader>
            <CardContent className="space-y-4">
                {question.editing ? (
                    <div className="space-y-3">
                        <MarkdownEditor value={question.value} onChange={question.setValue} textareaRef={questionTextRef} placeholder={t.detail.questionPlaceholder} rows={8} className="w-full font-mono text-base md:text-sm" />
                        <PinyinToolbar value={question.value} onChange={question.setValue} textareaRef={questionTextRef} subject={item.subject?.name} />
                        <SaveCancelButtons onSave={question.submit} onCancel={question.cancel} />
                    </div>
                ) : <>
                    <MarkdownRenderer content={item.questionText} />
                    <FigureScaleEditor
                        key={`${item.id}-${item.figureScale ?? 100}-${item.figureAlign ?? "center"}-${item.figureSource ?? "svg"}`}
                        svg={item.figureSvg}
                        image={item.figureImage}
                        uploadImage={item.figureUploadImage}
                        source={item.figureSource}
                        scale={item.figureScale}
                        align={item.figureAlign}
                        onSave={(figureScale, figureAlign) => saveFields({ figureScale, figureAlign })}
                        onSaveSource={(figureSource) => saveFields({ figureSource })}
                        onRemove={removeFigure}
                        readOnly={readOnly}
                    />
                </>}

                <QuestionTags item={item} educationStage={educationStage} onChanged={reload} readOnly={readOnly} />
                <QuestionMetadata item={item} onChanged={reload} readOnly={readOnly} />

                <div className="pt-3">
                    <ToggleImage
                        src={item.originalImageUrl}
                        alt={t.detail.originalProblem || "Original Problem"}
                        showLabel={t.replaceImage?.view || "View original image"}
                        hideLabel={t.replaceImage?.hide || "Hide original image"}
                        variant="outline"
                        visible={showImage}
                        onVisibleChange={setShowImage}
                        onEnlarge={onEnlarge}
                        actions={!readOnly && <>
                            {item.originalImageUrl && (
                                <CropFromOriginalImageButton
                                    errorItemId={item.id}
                                    imageUrl={item.originalImageUrl}
                                    onDone={(originalImageUrl) => { onUpdate({ originalImageUrl }); setShowImage(true); }}
                                />
                            )}
                            <ReplaceQuestionImageButton
                                errorItemId={item.id}
                                hasImage={!!item.originalImageUrl}
                                onDone={(originalImageUrl) => { onUpdate({ originalImageUrl }); setShowImage(true); }}
                            />
                            <UploadFigureButton errorItemId={item.id} onDone={onUpdate} />
                            {item.originalImageUrl && <RegenerateFigureButton errorItemId={item.id} originalImageUrl={item.originalImageUrl} onDone={onUpdate} />}
                        </>}
                    />
                </div>
            </CardContent>
        </Card>
    );
}
