"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { MarkdownEditor } from "@/components/markdown-editor";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { confirmDialog } from "@/lib/feedback";
import { EditButton, SaveCancelButtons, SectionHeader } from "./edit-controls";
import { useEditableField } from "./use-editable-field";

interface MarkdownFieldCardProps {
    title: string;
    value: string | null | undefined;
    onSave: (value: string) => Promise<void>;
    logLabel: string;
    rows: number;
    placeholder?: string;
    /** 编辑框上方的说明文字 */
    editorLabel?: string;
    /** 内容为空时显示的提示，不传则直接渲染空内容 */
    emptyText?: string;
    cardClassName?: string;
    titleClassName?: string;
    contentClassName?: string;
    /** 非编辑状态下标题右侧、编辑按钮之前的按钮 */
    headerActions?: ReactNode;
    /** 显示在内容下方（编辑与查看状态都显示） */
    children?: ReactNode;
    /** 共享只读成员：隐藏编辑按钮与标题右侧的 AI 写操作 */
    readOnly?: boolean;
    /** 学生视角可折叠：查看状态下默认收起，点击标题右侧按钮展开 */
    collapsible?: boolean;
    /** 初始是否收起；仅 collapsible 时生效 */
    defaultCollapsed?: boolean;
    /** 展开前弹出轻量二次确认文案（学生专注防误触模式） */
    confirmBeforeExpand?: string;
}

/** 可编辑的 Markdown 字段卡片：答案、解析、错因分析等 */
export function MarkdownFieldCard({ title, value, onSave, logLabel, rows, placeholder, editorLabel, emptyText, cardClassName, titleClassName, contentClassName, headerActions, children, readOnly = false, collapsible = false, defaultCollapsed = false, confirmBeforeExpand }: MarkdownFieldCardProps) {
    const { t } = useLanguage();
    const field = useEditableField({ read: () => value || "", save: onSave, logLabel });
    const [collapsed, setCollapsed] = useState(collapsible && defaultCollapsed);
    // 页面先按未加载角色渲染、会话到达后再确定折叠策略；跟随 prop 同步初始状态
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 跟随页面异步加载后的折叠策略
        setCollapsed(collapsible && defaultCollapsed);
    }, [collapsible, defaultCollapsed]);
    const editor = <MarkdownEditor value={field.value} onChange={field.setValue} placeholder={placeholder} rows={rows} className="w-full font-mono text-base md:text-sm" />;

    const handleExpand = async () => {
        if (confirmBeforeExpand) {
            const confirmed = await confirmDialog(confirmBeforeExpand);
            if (!confirmed) return;
        }
        setCollapsed(false);
    };

    const handleToggleCollapse = async () => {
        if (collapsed) {
            await handleExpand();
        } else {
            setCollapsed(true);
        }
    };

    // 展开/收起按钮在查看状态显示；编辑时内容必须完整可见
    const collapseToggle = collapsible && !field.editing ? (
        <Button variant="ghost" size="sm" className="h-7 px-2" onClick={handleToggleCollapse}>
            {collapsed ? <ChevronDown className="mr-1 h-3.5 w-3.5" /> : <ChevronUp className="mr-1 h-3.5 w-3.5" />}
            {collapsed ? t.common?.expand || "Expand" : t.common?.collapse || "Collapse"}
        </Button>
    ) : null;

    return (
        <Card className={cardClassName}>
            <CardHeader>
                <SectionHeader
                    title={<CardTitle className={titleClassName}>{title}</CardTitle>}
                    actions={!field.editing && <div className="flex flex-wrap justify-end">{collapseToggle}{!readOnly && headerActions}{!readOnly && <EditButton onClick={field.start} ariaLabel={`${t.common?.edit || "Edit"} ${title}`} />}</div>}
                />
            </CardHeader>
            <CardContent className="space-y-4">
                {field.editing ? (
                    <div className="space-y-3">
                        {editorLabel ? <div className="space-y-2"><label className="text-sm text-muted-foreground">{editorLabel}</label>{editor}</div> : editor}
                        <SaveCancelButtons onSave={field.submit} onCancel={field.cancel} />
                    </div>
                ) : collapsed ? (
                    <Button variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground" onClick={handleExpand}>
                        <ChevronDown className="mr-1 h-4 w-4" />
                        {t.common?.expand || "Expand"}
                    </Button>
                ) : (!value && emptyText) ? (
                    <p className="text-sm text-muted-foreground italic">{emptyText}</p>
                ) : <MarkdownRenderer content={value} className={contentClassName} />}
                {!collapsed && children}
            </CardContent>
        </Card>
    );
}
