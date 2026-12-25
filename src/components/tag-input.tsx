"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { TagSuggestionsResponse } from "@/types/api";

const SUGGESTION_DEBOUNCE_MS = 200;

interface TagInputProps {
    value: string[];
    onChange: (tags: string[]) => void;
    placeholder?: string;
    className?: string;
    enterHint?: string;
    subject?: string; // 新增：用于过滤标签建议的学科
    gradeStage?: string; // 新增：用于过滤标签建议的学段 (primary, junior_high, senior_high)
}

export function TagInput({ value = [], onChange, placeholder = "Enter tags...", className = "", enterHint, subject, gradeStage }: TagInputProps) {
    const { t } = useLanguage();
    const [input, setInput] = useState("");
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const suggestionsRef = useRef<HTMLDivElement>(null);

    // 获取标签建议
    const fetchSuggestions = useCallback(async (query: string) => {
        try {
            // 从服务器获取标签建议（现在从数据库查询）
            const params = new URLSearchParams({ q: query });
            if (subject) {
                params.append('subject', subject);
            }
            if (gradeStage) {
                params.append('stage', gradeStage);
            }
            const data = await apiClient.get<TagSuggestionsResponse>(`/api/tags/suggestions?${params.toString()}`);
            const serverSuggestions = data.suggestions || [];

            // 过滤已选中的标签
            const filtered = serverSuggestions.filter(
                (tag) => !value.includes(tag)
            );

            setSuggestions(filtered.slice(0, 20));
            setShowSuggestions(filtered.length > 0);
            setSelectedIndex(0);
        } catch (error) {
            frontendLogger.error('[TagInput]', 'Failed to fetch suggestions', { error });
        }
    }, [subject, gradeStage, value]);

    // 输入变化时 200ms 防抖拉取标签建议
    useEffect(() => {
        const trimmed = input.trim();
        if (!trimmed) return;
        const timer = setTimeout(() => {
            void fetchSuggestions(trimmed);
        }, SUGGESTION_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [input, fetchSuggestions]);

    const addTag = (tag: string) => {
        if (tag.trim() && !value.includes(tag.trim())) {
            onChange([...value, tag.trim()]);
            setInput("");
            setSuggestions([]);
            setShowSuggestions(false);
            setSelectedIndex(0);
        }
    };

    const removeTag = (tagToRemove: string) => {
        onChange(value.filter((tag) => tag !== tagToRemove));
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        // 拦截中文/日文等输入法组合态，避免按回车选词时误把未完成拼音建成标签
        if (e.nativeEvent.isComposing || e.keyCode === 229) {
            return;
        }
        if (e.key === "Enter") {
            e.preventDefault();
            if (showSuggestions && selectedIndex >= 0 && suggestions[selectedIndex]) {
                addTag(suggestions[selectedIndex]);
            } else if (input.trim()) {
                addTag(input);
            }
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIndex((prev) => Math.max(prev - 1, 0));
        } else if (e.key === "Escape") {
            setShowSuggestions(false);
            setSelectedIndex(0);
        } else if (e.key === "Backspace" && !input && value.length > 0) {
            removeTag(value[value.length - 1]);
        }
    };

    // 点击外部关闭建议列表
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                suggestionsRef.current &&
                !suggestionsRef.current.contains(event.target as Node) &&
                !inputRef.current?.contains(event.target as Node)
            ) {
                setShowSuggestions(false);
            }
        };

        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    return (
        <div className={`relative ${className}`}>
            {/* 标签显示区域 */}
            <div className="flex flex-wrap items-center gap-2 p-2 border rounded-lg bg-background min-h-[42px]">
                {value.map((tag) => (
                    <Badge key={tag} variant="secondary" className="flex items-center gap-1 px-2 py-1">
                        {tag}
                        <button
                            type="button"
                            onClick={() => removeTag(tag)}
                            className="hover:text-destructive ml-1"
                        >
                            <X className="h-3 w-3" />
                        </button>
                    </Badge>
                ))}

                {/* 输入框 + 显式添加按钮 */}
                <div className="flex flex-1 min-w-[140px] items-center gap-1.5">
                    <Input
                        ref={inputRef}
                        type="text"
                        value={input}
                        onChange={(e) => {
                            setInput(e.target.value);
                            if (!e.target.value.trim()) {
                                setSuggestions([]);
                                setShowSuggestions(false);
                            }
                        }}
                        onKeyDown={handleKeyDown}
                        onFocus={() => {
                            if (suggestions.length > 0) {
                                setShowSuggestions(true);
                            } else {
                                void fetchSuggestions(input.trim());
                            }
                        }}
                        placeholder={value.length === 0 ? placeholder : ""}
                        className="flex-1 min-w-[100px] border-none focus-visible:ring-0 focus-visible:ring-offset-0 h-8 px-0"
                    />
                    {input.trim() && (
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            data-testid="tag-input-add-button"
                            onClick={() => addTag(input)}
                            className="h-7 shrink-0 gap-1 px-2 text-xs"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            {t.common.add}
                        </Button>
                    )}
                </div>
            </div>

            {/* 建议列表 */}
            {showSuggestions && suggestions.length > 0 && (
                <div
                    ref={suggestionsRef}
                    data-testid="tag-input-suggestions"
                    className="absolute z-50 w-full mt-1 bg-popover border rounded-md shadow-md max-h-48 overflow-y-auto"
                >
                    {suggestions.map((suggestion, index) => (
                        <div
                            key={suggestion}
                            className={`px-3 py-2 cursor-pointer hover:bg-accent ${index === selectedIndex ? "bg-accent" : ""
                                }`}
                            onClick={() => addTag(suggestion)}
                            onMouseEnter={() => setSelectedIndex(index)}
                        >
                            {suggestion}
                        </div>
                    ))}
                </div>
            )}

            {/* 提示文本 */}
            {input && !showSuggestions && (
                <div className="text-xs text-muted-foreground mt-1">
                    {enterHint ? `${enterHint} "${input}"` : `Press Enter to create "${input}"`}
                </div>
            )}
        </div>
    );
}
