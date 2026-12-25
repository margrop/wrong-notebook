"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { applyOverrides } from '@/lib/i18n/apply-overrides';
import { TRANSLATION_OVERRIDES } from '@/lib/i18n/overrides';
import { zh } from '@/lib/i18n/zh';
import { frontendLogger } from '@/lib/frontend-logger';
import type { Translations, Language } from '@/lib/translations';

interface LanguageContextType {
    language: Language;
    setLanguage: (lang: Language) => void;
    t: Translations;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

const STORAGE_KEY = 'app-language';
const DEFAULT_LANGUAGE: Language = 'zh';

// 界面语言保存在 localStorage，作为外部状态订阅；本页切换时通知订阅者，其他标签页切换时由 storage 事件通知
const languageListeners = new Set<() => void>();

function subscribeLanguage(listener: () => void) {
    languageListeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
        languageListeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
}

// 存储不可用（严格隐私模式、受限 WebView、配额耗尽）时的会话内回退：
// 写入失败后优先使用内存语言，保证当前会话仍能切换与渲染，而不是整站崩溃。
let memoryLanguage: Language | null = null;
let storageWritesFailed = false;

function readLanguage(): Language {
    if (storageWritesFailed && memoryLanguage) return memoryLanguage;
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        const language = saved === 'zh' || saved === 'en' ? saved : DEFAULT_LANGUAGE;
        memoryLanguage = language;
        return language;
    } catch (error) {
        frontendLogger.warn('[LanguageContext]', 'Failed to read language from storage, using in-memory fallback', { error });
        return memoryLanguage ?? DEFAULT_LANGUAGE;
    }
}

// 英文文案按需加载：模块级缓存 Promise 与结果，只加载一次，之后挂载的组件可直接同步取用；
// 加载失败时清空缓存的 Promise，弱网下再次切换语言可重新拉取，不会永久停留在 rejected 状态。
let enTranslationPromise: Promise<Translations> | null = null;
let loadedEnTranslations: Translations | null = null;
export function loadEnTranslations(): Promise<Translations> {
    if (!enTranslationPromise) {
        enTranslationPromise = import('@/lib/i18n/en').then((mod) => {
            const merged = applyOverrides(mod.en, TRANSLATION_OVERRIDES.en);
            loadedEnTranslations = merged;
            return merged;
        }).catch((error) => {
            enTranslationPromise = null;
            throw error;
        });
    }
    return enTranslationPromise;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
    // 服务端渲染与水合阶段使用默认语言，之后读取保存的语言
    const language = useSyncExternalStore(subscribeLanguage, readLanguage, () => DEFAULT_LANGUAGE);
    const [enTranslations, setEnTranslations] = useState<Translations | null>(() => loadedEnTranslations);

    useEffect(() => {
        if (typeof document !== 'undefined') {
            document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
        }
    }, [language]);

    useEffect(() => {
        if (language === 'en' && enTranslations === null) {
            let cancelled = false;
            loadEnTranslations().then((loaded) => {
                if (!cancelled) setEnTranslations(loaded);
            }).catch((error) => {
                // 英文包加载失败不产生未处理的 Promise Rejection；下次切换语言时重新加载
                frontendLogger.warn('[LanguageContext]', 'Failed to load English translations', { error });
            });
            return () => { cancelled = true; };
        }
    }, [language, enTranslations]);

    const handleSetLanguage = useCallback((lang: Language) => {
        memoryLanguage = lang;
        try {
            localStorage.setItem(STORAGE_KEY, lang);
            storageWritesFailed = false;
        } catch (error) {
            // 配额耗尽或被禁用时回退到内存态，当前会话仍可切换语言
            storageWritesFailed = true;
            frontendLogger.warn('[LanguageContext]', 'Failed to persist language, using in-memory fallback', { error });
        }
        languageListeners.forEach((listener) => listener());
    }, []);

    // 英文文案尚未加载完成时先回退到中文，避免整页闪白；统一经由 applyOverrides 合并定制文案
    const mergedZh = useMemo(() => applyOverrides(zh, TRANSLATION_OVERRIDES.zh), []);
    const t = language === 'en' && enTranslations ? enTranslations : mergedZh;

    const value = useMemo(() => ({
        language,
        setLanguage: handleSetLanguage,
        t,
    }), [language, handleSetLanguage, t]);

    return (
        <LanguageContext.Provider value={value}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    const context = useContext(LanguageContext);
    if (context === undefined) {
        throw new Error('useLanguage must be used within a LanguageProvider');
    }
    return context;
}
