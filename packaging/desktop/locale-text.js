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
            windowTitleLan: 'Wrong Notebook (LAN Enabled)',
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
                lanAccessOff: 'LAN Access…',
                lanAccessOn: 'LAN Access (Enabled)…',
                openDataDir: 'Open Data Folder',
                openLogDir: 'Open Log Folder',
                quit: 'Quit',
            },
            lan: {
                title: 'LAN Access',
                notReadyTitle: 'Service is starting',
                notReadyDetail: 'Wait until the local service finishes starting before changing LAN access.',
                setupPendingTitle: 'Finish initial setup first',
                setupPendingDetail: 'Create the administrator account on this computer before enabling LAN access.',
                enableMessage: 'Enable LAN access for devices on your home network?',
                enableDetail:
                    '• Only private LAN IP addresses are allowed; public IPs and setup pages are blocked.\n' +
                    '• Devices still need an account and password to sign in.\n' +
                    '• If Windows Firewall prompts, allow Private networks only — do not allow Public networks.\n' +
                    '• Turn this off on public Wi-Fi and check that open registration is not enabled unintentionally.',
                enableSessionButton: 'Enable for This Session',
                enablePersistentButton: 'Keep Enabled on Startup',
                cancelButton: 'Cancel',
                statusMessage: 'LAN access is enabled',
                statusDetail: (urlsText, modeLabel) =>
                    `Mode: ${modeLabel}\n\nOpen one of these addresses on another device on the same network:\n${urlsText}\n\nKeep Windows Firewall set to Private networks only, and disable LAN access on public Wi-Fi.`,
                modeSession: 'This session only (resets on quit)',
                modePersistent: 'Enabled on startup',
                noLanAddress: 'No private IPv4 LAN address detected. Check your Wi-Fi or Ethernet connection.',
                copyAddressButton: 'Copy Address',
                disableButton: 'Disable LAN Access',
                closeButton: 'Close',
                copiedTitle: 'Address copied',
                copiedDetail: (url) => `Copied to clipboard: ${url}`,
                startFailedTitle: 'Failed to enable LAN access',
                startFailedDetail: (message) => `Could not start the LAN gateway: ${message}`,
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
        windowTitleLan: '小马错题本（局域网访问已开启）',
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
            lanAccessOff: '局域网访问…',
            lanAccessOn: '局域网访问（已开启）…',
            openDataDir: '打开数据目录',
            openLogDir: '打开日志目录',
            quit: '退出',
        },
        lan: {
            title: '局域网访问',
            notReadyTitle: '服务尚未就绪',
            notReadyDetail: '请等待本地服务启动完成后再配置局域网访问。',
            setupPendingTitle: '请先完成管理员初始化',
            setupPendingDetail: '为保障安全，请先在本机创建管理员账号，再开启局域网访问。',
            enableMessage: '是否允许家庭局域网内的其他设备访问？',
            enableDetail:
                '• 仅放行私有局域网 IP，自动拒绝公网来源并禁止局域网访问初始化页面。\n' +
                '• 其他设备访问时仍需使用账号和密码登录。\n' +
                '• 若弹出 Windows 防火墙提示，请仅勾选「专用网络」，切勿勾选「公用网络」。\n' +
                '• 连接公共 Wi-Fi 时请关闭此功能，并确认未误开免审核开放注册。',
            enableSessionButton: '仅本次开启',
            enablePersistentButton: '长期开启（下次自动生效）',
            cancelButton: '取消',
            statusMessage: '局域网访问已开启',
            statusDetail: (urlsText, modeLabel) =>
                `当前模式：${modeLabel}\n\n同一局域网内的手机或平板可通过以下地址访问：\n${urlsText}\n\n请确保防火墙仅放行「专用网络」，离开家庭网络时及时关闭。`,
            modeSession: '仅本次运行有效（退出后自动关闭）',
            modePersistent: '长期开启（下次启动自动生效）',
            noLanAddress: '暂未检测到私有 IPv4 局域网地址，请检查 Wi-Fi 或网线连接。',
            copyAddressButton: '复制地址',
            disableButton: '关闭局域网访问',
            closeButton: '关闭',
            copiedTitle: '已复制访问地址',
            copiedDetail: (url) => `已复制到剪贴板：${url}`,
            startFailedTitle: '开启局域网访问失败',
            startFailedDetail: (message) => `无法启动局域网转发网关：${message}`,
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
