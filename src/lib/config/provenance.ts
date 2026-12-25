import "server-only";

import fs from "fs";
import path from "path";
import { getAppConfig } from "./store";
import { DEFAULT_TIME_ZONE } from "../date-time";
import { DEFAULT_QUESTION_NUMBERING } from "../seq-no/seq-no-format";

export type ConfigSource = "env" | "app-config.json" | "default";

export interface ConfigProvenanceEntry {
    key: string;
    value: string;
    source: ConfigSource;
}

function readRawAppConfig(): Record<string, unknown> {
    try {
        const file = path.join(process.env.CONFIG_DIR || path.join(process.cwd(), "config"), "app-config.json");
        const content = fs.readFileSync(file, "utf-8");
        const parsed: unknown = JSON.parse(content);
        return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

function redactUrl(raw: string | undefined): string {
    if (!raw) return "(not set)";
    if (raw.startsWith("file:")) {
        return `file:.../${path.basename(raw.slice(5))}`;
    }
    try {
        const parsed = new URL(raw);
        return `${parsed.protocol}//${parsed.host}`;
    } catch {
        return "(configured)";
    }
}

/**
 * 返回脱敏后的生效配置及其来源（env / app-config.json / default），
 * 供管理员在后台快速排查环境变量与网页保存配置的优先级，绝不暴露密钥或密码。
 */
export function getEffectiveConfigProvenance(): ConfigProvenanceEntry[] {
    const raw = readRawAppConfig();
    const effective = getAppConfig();
    const env = process.env;

    const entries: ConfigProvenanceEntry[] = [
        {
            key: "DATABASE_URL",
            value: redactUrl(env.DATABASE_URL),
            source: env.DATABASE_URL ? "env" : "default",
        },
        {
            key: "CONFIG_DIR",
            value: env.CONFIG_DIR ? path.basename(env.CONFIG_DIR) || "(custom)" : "./config",
            source: env.CONFIG_DIR ? "env" : "default",
        },
        {
            key: "NEXTAUTH_URL",
            value: redactUrl(env.NEXTAUTH_URL),
            source: env.NEXTAUTH_URL ? "env" : "default",
        },
        {
            key: "MEDIA_STORAGE",
            value: env.MEDIA_STORAGE || "inline",
            source: env.MEDIA_STORAGE ? "env" : "default",
        },
        {
            key: "aiProvider",
            value: effective.aiProvider || "openai",
            source: typeof raw.aiProvider === "string" ? "app-config.json" : env.AI_PROVIDER ? "env" : "default",
        },
        {
            key: "timeZone",
            value: effective.timeZone || DEFAULT_TIME_ZONE,
            source: typeof raw.timeZone === "string" ? "app-config.json" : env.TZ ? "env" : "default",
        },
        {
            key: "questionNumbering",
            value: effective.questionNumbering || DEFAULT_QUESTION_NUMBERING,
            source: typeof raw.questionNumbering === "string" ? "app-config.json" : "default",
        },
        {
            key: "allowRegistration",
            value: String(effective.allowRegistration !== false),
            source: typeof raw.allowRegistration === "boolean" ? "app-config.json" : "default",
        },
        {
            key: "telemetry.recording",
            value: String(effective.telemetry?.recording === true),
            source: typeof (raw.telemetry as { recording?: unknown } | undefined)?.recording === "boolean"
                ? "app-config.json"
                : "default",
        },
    ];

    return entries;
}
