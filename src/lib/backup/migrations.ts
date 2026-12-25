import { BACKUP_VERSION } from "./format";

type RawBackupRecord = Record<string, unknown>;

interface BackupMigrationStep {
    /** 适用低于该版本号的旧备份 */
    targetVersion: number;
    migrate: (doc: RawBackupRecord) => void;
}

const MIGRATION_STEPS: readonly BackupMigrationStep[] = [
    {
        // v1 -> v7: 补齐扩展容器与可选集合默认空数组（不伪造未导出的用户偏好，保留 preferencesRestored 语义）
        targetVersion: 7,
        migrate: (doc) => {
            if (!doc.extensions || typeof doc.extensions !== "object" || Array.isArray(doc.extensions)) {
                doc.extensions = {};
            }
        },
    },
    {
        // v7 -> v10: 补齐错题本默认 tagSet
        targetVersion: 10,
        migrate: (doc) => {
            if (Array.isArray(doc.subjects)) {
                for (const subject of doc.subjects) {
                    if (subject && typeof subject === "object") {
                        const s = subject as Record<string, unknown>;
                        if (typeof s.tagSet !== "string" || !s.tagSet.trim()) {
                            s.tagSet = "default";
                        }
                    }
                }
            }
        },
    },
    {
        // v10 -> v27: 补齐共享关系、分组与自定义题型集合默认值
        targetVersion: 27,
        migrate: (doc) => {
            if (!Array.isArray(doc.notebookShares)) {
                doc.notebookShares = [];
            }
            if (!Array.isArray(doc.paperGroups)) {
                doc.paperGroups = [];
            }
            if (!Array.isArray(doc.customQuestionTypes)) {
                doc.customQuestionTypes = [];
            }
        },
    },
];

/**
 * 分阶段备份版本迁移链（v1..vN -> canonical）：
 * 将历史版本备份在进入 Schema 校验前统一规整到规范形态，避免兼容分支散落在解析与写入层。
 */
export function migrateBackupToCanonical(raw: unknown): unknown {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return raw;
    }
    const clone = structuredClone(raw) as RawBackupRecord;
    const rawVersion = typeof clone.version === "number" && Number.isFinite(clone.version)
        ? clone.version
        : 1;

    for (const step of MIGRATION_STEPS) {
        if (rawVersion < step.targetVersion) {
            step.migrate(clone);
        }
    }

    if (typeof clone.version !== "number") {
        clone.version = BACKUP_VERSION;
    }
    return clone;
}
