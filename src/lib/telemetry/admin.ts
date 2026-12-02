import "server-only";

import { getAppConfig } from "@/lib/config";
import { EULA_VERSION } from "@/lib/eula";
import { prisma } from "@/lib/prisma";
import { getOutboxRuntime } from "@/lib/telemetry/outbox";
import { DEFAULT_TELEMETRY_ENDPOINT, getTelemetryState, isValidTelemetryEndpoint } from "@/lib/telemetry/state";
import type { TelemetryAdminResponse, TelemetryAdminStatus } from "@/lib/telemetry/types";

export { isValidTelemetryEndpoint };

const RECENT_LIMIT = 20;

export async function getTelemetryAdminStatus(): Promise<TelemetryAdminStatus> {
    const config = getAppConfig();
    const state = getTelemetryState();
    const telemetry = config.telemetry ?? {};
    const pendingWhere = { forwardedAt: null };
    const [pendingEvents, pendingErrors] = await Promise.all([
        prisma.telemetryEvent.count({ where: pendingWhere }),
        prisma.telemetryError.count({ where: pendingWhere }),
    ]);
    return {
        recording: state.recording,
        errors: state.errors,
        forwarding: state.forwardingConfigured,
        forwardingActive: state.forwarding,
        endpoint: telemetry.endpoint ?? "",
        defaultEndpoint: DEFAULT_TELEMETRY_ENDPOINT,
        retentionDays: state.retentionDays,
        lockedByEnv: state.lockedByEnv,
        consentPending: state.consentPending,
        eula: { current: EULA_VERSION, acceptedVersion: config.eula?.acceptedVersion ?? null, acceptedAt: config.eula?.acceptedAt ?? null },
        showNotice: !state.lockedByEnv && !state.consentGiven && !telemetry.forwarding && !telemetry.noticeDismissedAt,
        pending: pendingEvents + pendingErrors,
        lastFlushAt: telemetry.lastFlushAt ?? null,
        lastAttempt: getOutboxRuntime().lastAttempt,
    };
}

/** 状态 + 最近 20 条事件和错误（“本实例收集了什么”） */
export async function getTelemetryAdminResponse(): Promise<TelemetryAdminResponse> {
    const [status, events, errors] = await Promise.all([
        getTelemetryAdminStatus(),
        prisma.telemetryEvent.findMany({ orderBy: { createdAt: "desc" }, take: RECENT_LIMIT }),
        prisma.telemetryError.findMany({ orderBy: { createdAt: "desc" }, take: RECENT_LIMIT }),
    ]);
    return {
        ...status,
        events: events.map((event) => ({
            id: event.id, name: event.name, payload: event.payload,
            createdAt: event.createdAt.toISOString(), forwardedAt: event.forwardedAt?.toISOString() ?? null,
        })),
        errorRecords: errors.map((error) => ({
            id: error.id, kind: error.kind, scope: error.scope, name: error.name, fingerprint: error.fingerprint,
            message: error.message, path: error.path,
            createdAt: error.createdAt.toISOString(), forwardedAt: error.forwardedAt?.toISOString() ?? null,
        })),
    };
}
