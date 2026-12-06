
export async function register() {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        const { setupGlobalProxy } = await import('./lib/global-proxy');
        setupGlobalProxy();

        // 构建阶段不启动定时任务与数据库 PRAGMA 初始化
        if (process.env.NEXT_PHASE !== 'phase-production-build') {
            const { ensureSqlitePragmas } = await import('./lib/sqlite-pragmas');
            await ensureSqlitePragmas();

            const { startCheckinScheduler } = await import('./lib/minimax-code/checkin');
            startCheckinScheduler();

            // 匿名遥测：过期记录清理（与开关状态无关）
            const { startTelemetryScheduler } = await import('./lib/telemetry/scheduler');
            startTelemetryScheduler();

            // 识别任务与批次：按保留期定期清理，不依赖用户打开识别任务页
            const { startImportCleanupScheduler } = await import('./lib/import/import-cleanup');
            startImportCleanupScheduler();

            // AI 用量明细：按保留期定期清理，避免长期运行后 SQLite 无限增长
            const { startAiCompletionCleanupScheduler } = await import('./lib/ai/completion-cleanup');
            startAiCompletionCleanupScheduler();

            // 全新安装还没有管理员时，在启动日志中打印一次性初始化链接
            const { announceSetupLink } = await import('./lib/initialization');
            await announceSetupLink();
        }
    }
}
