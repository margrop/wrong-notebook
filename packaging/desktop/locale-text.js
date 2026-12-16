/**
 * 桌面壳界面文案：按系统语言返回中文或英文，避免英文系统出现中文弹窗。
 * 纯函数，便于单元测试；main.js 复用同一套文案。
 */

/** app.getLocale() 返回 en、en-US 等英文区域时用英文，其余一律按中文处理 */
function resolveLocale(appLocale) {
    return /^en/i.test(String(appLocale || '')) ? 'en' : 'zh';
}

/** 动态文案用函数生成，静态文案直接返回；中文与英文键名保持一致 */
function desktopText(locale) {
    if (resolveLocale(locale) === 'en') {
        return {
            windowTitle: 'Wrong Notebook',
            loadingTitle: 'Wrong Notebook',
            loadingHint: 'Wrong Notebook is starting. The first launch initializes the database, please wait…',
            serviceStoppedTitle: 'Wrong Notebook service stopped',
            serviceStoppedDetail: (exitCode, logFile, signal) => {
                const reason = exitCode === null && signal ? `signal ${signal}` : `exit code ${exitCode}`;
                return `The service process exited unexpectedly (${reason}).\nLog: ${logFile}`;
            },
            startupFailedTitle: 'Wrong Notebook failed to start',
            crashTitle: 'Page process exited abnormally',
            crashDetail: (reason) => `The renderer process exited (${reason}). You can reload the page.`,
            loadFailedTitle: 'Page failed to load',
            loadFailedDetail: (errorDescription, errorCode, url) =>
                `${errorDescription || 'Failed to load'} (${errorCode})\n${url || ''}`,
            reloadButton: 'Reload',
            quitButton: 'Quit',
            menu: {
                file: 'File',
                openDataDir: 'Open Data Folder',
                openLogDir: 'Open Log Folder',
                quit: 'Quit',
            },
            download: {
                savedTitle: 'File saved',
                savedDetail: (savePath) => `Saved to: ${savePath}`,
                interruptedTitle: 'Download failed',
                interruptedDetail: (state) => `The download did not finish (${state}).`,
                openFolder: 'Open Containing Folder',
                close: 'Close',
            },
            openDirFailedTitle: 'Cannot open folder',
            contextMenu: {
                copy: 'Copy',
                cut: 'Cut',
                paste: 'Paste',
                selectAll: 'Select All',
                openInBrowser: 'Open in Browser',
            },
            errors: {
                serverStartFailed: (message) => `Service process failed to start: ${message}`,
                serverExited: 'Service process has exited',
                serverTimeout: 'Timed out waiting for the service to start',
                logSuffix: (logFile) => `Log: ${logFile}`,
            },
        };
    }
    return {
        windowTitle: '小马错题本',
        loadingTitle: '小马错题本',
        loadingHint: '小马错题本正在启动，首次运行需要初始化数据库，请稍候…',
        serviceStoppedTitle: '小马错题本服务已停止',
        serviceStoppedDetail: (exitCode, logFile, signal) => {
            const reason = exitCode === null && signal ? `信号 ${signal}` : `退出码 ${exitCode}`;
            return `服务进程意外退出（${reason}）。\n日志：${logFile}`;
        },
        startupFailedTitle: '小马错题本启动失败',
        crashTitle: '页面进程异常退出',
        crashDetail: (reason) => `渲染进程已退出（${reason}），可重新加载页面。`,
        loadFailedTitle: '页面加载失败',
        loadFailedDetail: (errorDescription, errorCode, url) =>
            `${errorDescription || '加载失败'}（${errorCode}）\n${url || ''}`,
        reloadButton: '重新加载',
        quitButton: '退出',
        menu: {
            file: '文件',
            openDataDir: '打开数据目录',
            openLogDir: '打开日志目录',
            quit: '退出',
        },
        download: {
            savedTitle: '文件已保存',
            savedDetail: (savePath) => `已保存到：${savePath}`,
            interruptedTitle: '下载失败',
            interruptedDetail: (state) => `下载未完成（${state}）。`,
            openFolder: '打开所在目录',
            close: '关闭',
        },
        openDirFailedTitle: '无法打开目录',
        contextMenu: {
            copy: '复制',
            cut: '剪切',
            paste: '粘贴',
            selectAll: '全选',
            openInBrowser: '在浏览器中打开',
        },
        errors: {
            serverStartFailed: (message) => `服务进程启动失败：${message}`,
            serverExited: '服务进程已退出',
            serverTimeout: '等待服务启动超时',
            logSuffix: (logFile) => `日志：${logFile}`,
        },
    };
}

module.exports = { resolveLocale, desktopText };
