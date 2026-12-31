/**
 * 错题本桌面壳（Electron）
 *
 *   - 启动时用 Electron 自带的 Node（ELECTRON_RUN_AS_NODE）运行 resources/server/launcher.js，
 *     服务始终只监听 127.0.0.1，端口被占用时自动顺延
 *   - 支持在完成初始化后按需开启局域网访问：通过受限的私有网段 HTTP 网关转发到本机服务，默认关闭
 *   - 支持后台全自动更新：并发探测 GitHub 与 CNB 加速源自动择优，SHA-256 校验后退出时静默安装
 *   - 数据目录为系统的应用数据目录（userData/data），卸载或升级不会删除
 *   - 全新安装还没有管理员时，直接打开一次性初始化链接设置管理员账号
 *   - 外部链接用系统浏览器打开；退出时结束服务进程与局域网网关
 */
const { app, BrowserWindow, Menu, Notification, shell, dialog, session, screen, clipboard } = require('electron');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { isSameOrigin, isSafeExternalUrl } = require('./url-policy');
const { cleanServerEnv, isAllowedPermission, isIgnorableLoadFailure, rotateServerLog, clampWindowSize } = require('./runtime-policy');
const {
    createLanProxy,
    formatLanUrls,
    hasPendingSetupToken,
    listLanAddresses,
    readDesktopSettings,
    writeDesktopSettings,
} = require('./lan-access');
const { createAutoUpdater, isAutoUpdateEnvDisabled } = require('./auto-updater');
const { resolveLocale, desktopText } = require('./locale-text');

// 系统全局代理或代理软件残留配置会劫持回环地址，导致内置服务窗口白屏或 502；固定直连本机
app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1;localhost;<local>');

const PREFERRED_PORT = 39300;
const HOST = '127.0.0.1';
/** 下载结果回传页面的事件名；src/lib/download-file.ts 在桌面版等待此事件 */
const DESKTOP_DOWNLOAD_EVENT = 'wrong-notebook-download-result';

const serverRoot = app.isPackaged
    ? path.join(process.resourcesPath, 'server')
    : path.join(__dirname, 'server');

let win = null;
let server = null;
let serverLog = null;
let serverLogClosed = false;
let serverPort = 0;
let baseUrl = '';
let dataDir = '';
let lanProxy = null;
/** 'off' | 'session' | 'persistent' */
let lanMode = 'off';
let autoUpdater = null;
let relaunchAfterUpdate = false;
let quitting = false;
/** spawn 失败（ENOENT/EACCES 等）时记录，让 waitForHealthy 立即报错而不是等满 180 秒 */
let serverError = null;
/** 退出流程正在等待服务进程结束；再次 before-quit 时只阻止退出，不重复启动等待 */
let shutdownPromise = null;
let exitConfirmed = false;
/** 界面文案：默认中文，app.whenReady 后按 app.getLocale() 切换到英文系统对应文案 */
let localeText = desktopText('zh');

function writeDesktopLog(message) {
    if (serverLog && !serverLogClosed) {
        serverLog.write(`${message}\n`);
    }
}

/** 退出前关闭日志写入流；多次 before-quit 只关闭一次 */
function closeServerLog() {
    if (!serverLog || serverLogClosed) return;
    serverLogClosed = true;
    serverLog.end();
}

function updateSourceLabel(sourceId) {
    return sourceId === 'cnb' ? localeText.update.sourceCnb : localeText.update.sourceGithub;
}

/** 若后台已下载并校验好更新包，退出前启动静默安装进程 */
function applyPendingUpdateOnQuit() {
    if (!autoUpdater) return;
    autoUpdater.stop();
    autoUpdater.applyPendingUpdate({ relaunch: relaunchAfterUpdate });
}

/** 立即退出并应用已就绪的更新包，完成后自动重新打开应用 */
function restartToInstallUpdate() {
    if (!autoUpdater || !autoUpdater.getPendingUpdate()) return;
    relaunchAfterUpdate = true;
    app.quit();
}

/** 新版本在后台下载并校验完成后，发送非打扰系统通知；点击通知可立即重启更新 */
function notifyUpdateReady(update) {
    buildApplicationMenu();
    if (quitting || !Notification || typeof Notification.isSupported !== 'function' || !Notification.isSupported()) {
        return;
    }
    try {
        const notice = new Notification({
            title: localeText.update.readyNotificationTitle(update.version),
            body: localeText.update.readyNotificationBody,
            icon: path.join(__dirname, 'icon.png'),
        });
        notice.on('click', () => restartToInstallUpdate());
        notice.show();
    } catch {
        // 部分 Linux 桌面环境无通知守护进程，静默忽略
    }
}

/** 菜单/右键入口：手动检查更新（若更新已就绪则直接提供立即重启或退出时自动安装） */
async function triggerManualUpdateCheck() {
    const owner = win && !win.isDestroyed() ? win : undefined;
    const showBox = (options) => (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));

    if (isAutoUpdateEnvDisabled(process.env)) {
        await showBox({
            type: 'info',
            title: localeText.update.disabledTitle,
            message: localeText.update.disabledTitle,
            detail: localeText.update.disabledDetail,
            buttons: [localeText.update.closeButton],
            defaultId: 0,
            noLink: true,
        });
        return;
    }

    if (!autoUpdater) return;

    const existing = autoUpdater.getPendingUpdate();
    if (existing) {
        const { response } = await showBox({
            type: 'info',
            title: localeText.update.title,
            message: localeText.update.readyDialogMessage(existing.version),
            detail: localeText.update.readyDialogDetail(updateSourceLabel(existing.source)),
            buttons: [localeText.update.restartNowButton, localeText.update.installOnQuitButton],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        if (response === 0) restartToInstallUpdate();
        return;
    }

    const result = await autoUpdater.checkAndDownload({ manual: true });
    if (quitting) return;

    if (result.status === 'ready' && result.update) {
        const { response } = await showBox({
            type: 'info',
            title: localeText.update.title,
            message: localeText.update.readyDialogMessage(result.update.version),
            detail: localeText.update.readyDialogDetail(updateSourceLabel(result.update.source)),
            buttons: [localeText.update.restartNowButton, localeText.update.installOnQuitButton],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        if (response === 0) restartToInstallUpdate();
        return;
    }

    if (result.status === 'up-to-date') {
        await showBox({
            type: 'info',
            title: localeText.update.upToDateTitle,
            message: localeText.update.upToDateTitle,
            detail: localeText.update.upToDateDetail(result.currentVersion, updateSourceLabel(result.source)),
            buttons: [localeText.update.closeButton],
            defaultId: 0,
            noLink: true,
        });
        return;
    }

    if (result.status === 'manual-required') {
        const { response } = await showBox({
            type: 'info',
            title: localeText.update.title,
            message: localeText.update.manualRequiredTitle(result.latestVersion),
            detail: localeText.update.manualRequiredDetail(result.installType),
            buttons: [localeText.update.openReleaseButton, localeText.update.closeButton],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        });
        if (response === 0 && result.releaseUrl && isSafeExternalUrl(result.releaseUrl)) {
            shell.openExternal(result.releaseUrl);
        }
        return;
    }

    if (result.status === 'error') {
        await showBox({
            type: 'warning',
            title: localeText.update.checkFailedTitle,
            message: localeText.update.checkFailedTitle,
            detail: localeText.update.checkFailedDetail,
            buttons: [localeText.update.closeButton],
            defaultId: 0,
            noLink: true,
        });
    }
}

function buildUpdateMenuItems() {
    const state = autoUpdater
        ? autoUpdater.getState()
        : { enabled: !isAutoUpdateEnvDisabled(process.env), envDisabled: isAutoUpdateEnvDisabled(process.env), checking: false, pendingUpdate: null };

    const actionItem = state.pendingUpdate
        ? {
            label: localeText.menu.restartToUpdate(state.pendingUpdate.version),
            click: () => restartToInstallUpdate(),
        }
        : {
            label: state.checking ? localeText.menu.checkingUpdates : localeText.menu.checkForUpdates,
            enabled: !state.checking && !state.envDisabled,
            click: () => { void triggerManualUpdateCheck(); },
        };

    const toggleItem = {
        label: localeText.menu.autoUpdateToggle,
        type: 'checkbox',
        checked: state.enabled,
        enabled: !state.envDisabled && Boolean(autoUpdater),
        click: (menuItem) => {
            if (!autoUpdater) return;
            autoUpdater.setEnabled(Boolean(menuItem.checked));
        },
    };

    return [actionItem, toggleItem];
}

function findFreePort(port, attempts = 50) {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.unref();
        probe.once('error', () => {
            if (attempts <= 1) reject(new Error('没有可用端口'));
            else resolve(findFreePort(port + 1, attempts - 1));
        });
        probe.listen(port, HOST, () => probe.close(() => resolve(port)));
    });
}

async function waitForHealthy(url, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (serverError) throw new Error(localeText.errors.serverStartFailed(serverError.message));
        if (!server || server.exitCode !== null) throw new Error(localeText.errors.serverExited);
        try {
            const res = await fetch(`${url}/api/health`);
            if (res.ok) return;
        } catch {
            // 服务尚未监听
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(localeText.errors.serverTimeout);
}

async function startServer() {
    dataDir = path.join(app.getPath('userData'), 'data');
    const logDir = path.join(dataDir, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'server.log');
    // 超过 5MB 先轮转为 server.log.1，再重新追加
    rotateServerLog(logFile);
    serverLog = fs.createWriteStream(logFile, { flags: 'a' });
    const log = serverLog;
    log.write(`\n===== ${new Date().toISOString()} v${app.getVersion()} =====\n`);

    serverPort = await findFreePort(PREFERRED_PORT);
    baseUrl = `http://${HOST}:${serverPort}`;
    // 不注入 NEXTAUTH_URL，复用 launcher.js 的 AUTH_TRUST_HOST=true，
    // 使本机 127.0.0.1 与局域网设备访问时都能按实际 Host 正确完成登录跳转
    server = spawn(nodeExecutable(), [
        path.join(serverRoot, 'launcher.js'),
        '--port', String(serverPort),
        '--host', HOST,
        '--data-dir', dataDir,
    ], {
        cwd: serverRoot,
        env: {
            ...cleanServerEnv(process.env),
            ELECTRON_RUN_AS_NODE: '1',
            WN_PLATFORM: 'desktop',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    server.stdout.pipe(log);
    server.stderr.pipe(log);
    server.on('error', (error) => {
        serverError = error;
        log.write(`[desktop] 服务进程启动失败：${error.message}\n`);
    });
    server.on('exit', (code, signal) => {
        const reason = signal ? `信号 ${signal}` : `退出码 ${code}`;
        log.write(`[desktop] 服务进程退出，${reason}\n`);
        if (!quitting) {
            dialog.showErrorBox(
                localeText.serviceStoppedTitle,
                localeText.serviceStoppedDetail(code, logFile, signal),
            );
            app.quit();
        }
    });

    try {
        await waitForHealthy(baseUrl, 180_000);
    } catch (error) {
        throw new Error(`${error.message}\n${localeText.errors.logSuffix(logFile)}`);
    }
}

/** 同步窗口标题与菜单状态，让用户随时能感知局域网访问是否处于开启状态 */
function refreshLanUiState() {
    buildApplicationMenu();
    if (win && !win.isDestroyed()) {
        win.setTitle(lanProxy ? localeText.windowTitleLan : localeText.windowTitle);
    }
}

async function closeLanProxy() {
    if (!lanProxy) return;
    const active = lanProxy;
    lanProxy = null;
    lanMode = 'off';
    try {
        await active.close();
        writeDesktopLog('[desktop] 局域网访问网关已关闭');
    } catch (error) {
        writeDesktopLog(`[desktop] 关闭局域网访问网关失败：${String((error && error.message) || error)}`);
    }
}

async function enableLanAccess(persistent) {
    if (!serverPort) return false;
    if (lanProxy) await closeLanProxy();
    const proxy = await createLanProxy({
        targetPort: serverPort,
        targetHost: HOST,
        onLog: writeDesktopLog,
    });
    lanProxy = proxy;
    lanMode = persistent ? 'persistent' : 'session';
    writeDesktopSettings(dataDir, { lanAccess: persistent });
    writeDesktopLog(`[desktop] 局域网访问网关已启动，端口 ${proxy.port}（模式：${lanMode}）`);
    refreshLanUiState();
    return true;
}

async function disableLanAccess() {
    await closeLanProxy();
    if (dataDir) writeDesktopSettings(dataDir, { lanAccess: false });
    refreshLanUiState();
}

async function showLanStatusDialog() {
    if (!lanProxy) return;
    const owner = win && !win.isDestroyed() ? win : undefined;
    const urls = formatLanUrls(listLanAddresses(), lanProxy.port);
    const urlsText = urls.length > 0 ? urls.join('\n') : localeText.lan.noLanAddress;
    const modeLabel = lanMode === 'persistent' ? localeText.lan.modePersistent : localeText.lan.modeSession;
    const buttons = urls.length > 0
        ? [localeText.lan.copyAddressButton, localeText.lan.disableButton, localeText.lan.closeButton]
        : [localeText.lan.disableButton, localeText.lan.closeButton];
    const options = {
        type: 'info',
        title: localeText.lan.title,
        message: localeText.lan.statusMessage,
        detail: localeText.lan.statusDetail(urlsText, modeLabel),
        buttons,
        defaultId: 0,
        cancelId: buttons.length - 1,
        noLink: true,
    };
    const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
    if (urls.length > 0 && response === 0) {
        clipboard.writeText(urls[0]);
        const copiedOptions = {
            type: 'info',
            title: localeText.lan.copiedTitle,
            message: localeText.lan.copiedTitle,
            detail: localeText.lan.copiedDetail(urls[0]),
            buttons: [localeText.lan.closeButton],
            defaultId: 0,
            noLink: true,
        };
        if (owner) await dialog.showMessageBox(owner, copiedOptions);
        else await dialog.showMessageBox(copiedOptions);
    } else if ((urls.length > 0 && response === 1) || (urls.length === 0 && response === 0)) {
        await disableLanAccess();
    }
}

/** 菜单/右键入口：配置或查看局域网访问状态 */
async function openLanAccessDialog() {
    const owner = win && !win.isDestroyed() ? win : undefined;
    if (!serverPort || !dataDir) {
        const options = {
            type: 'info',
            title: localeText.lan.notReadyTitle,
            message: localeText.lan.notReadyTitle,
            detail: localeText.lan.notReadyDetail,
            buttons: [localeText.lan.closeButton],
            defaultId: 0,
            noLink: true,
        };
        if (owner) await dialog.showMessageBox(owner, options);
        else await dialog.showMessageBox(options);
        return;
    }

    if (lanProxy) {
        await showLanStatusDialog();
        return;
    }

    if (hasPendingSetupToken(dataDir)) {
        const options = {
            type: 'warning',
            title: localeText.lan.setupPendingTitle,
            message: localeText.lan.setupPendingTitle,
            detail: localeText.lan.setupPendingDetail,
            buttons: [localeText.lan.closeButton],
            defaultId: 0,
            noLink: true,
        };
        if (owner) await dialog.showMessageBox(owner, options);
        else await dialog.showMessageBox(options);
        return;
    }

    const promptOptions = {
        type: 'question',
        title: localeText.lan.title,
        message: localeText.lan.enableMessage,
        detail: localeText.lan.enableDetail,
        buttons: [
            localeText.lan.enableSessionButton,
            localeText.lan.enablePersistentButton,
            localeText.lan.cancelButton,
        ],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
    };
    const { response } = owner ? await dialog.showMessageBox(owner, promptOptions) : await dialog.showMessageBox(promptOptions);
    if (response !== 0 && response !== 1) return;

    try {
        await enableLanAccess(response === 1);
        await showLanStatusDialog();
    } catch (error) {
        dialog.showErrorBox(
            localeText.lan.startFailedTitle,
            localeText.lan.startFailedDetail(String((error && error.message) || error)),
        );
    }
}

/** macOS 上用主程序跑 Node 会在程序坞多出一个图标，改用不显示图标的 Helper 程序 */
function nodeExecutable() {
    if (process.platform !== 'darwin' || !app.isPackaged) return process.execPath;
    const name = `${path.basename(process.execPath)} Helper`;
    const helper = path.join(path.dirname(process.execPath), '..', 'Frameworks', `${name}.app`, 'Contents', 'MacOS', name);
    return fs.existsSync(helper) ? helper : process.execPath;
}

/**
 * 启动后打开的地址：服务端在全新安装（还没有管理员）时把一次性初始化令牌写到配置目录，
 * 有令牌就直接打开初始化页；创建管理员后令牌被删除，之后打开首页
 */
function startUrl() {
    let token = '';
    try {
        token = fs.readFileSync(path.join(dataDir, 'config', 'setup-token'), 'utf8').trim();
    } catch {
        // 没有令牌：已经创建过管理员
    }
    return /^[\w-]{16,128}$/.test(token) ? `${baseUrl}/initialize?token=${token}` : baseUrl;
}

/**
 * 结束服务进程并等待其退出：Windows 下 launcher 派生的 prisma/seed 子进程需要 taskkill /T /F 清理，
 * 避免孤儿进程占用端口、锁住 SQLite WAL 或让升级/卸载报文件被占用。
 */
async function shutdownServer(timeoutMs = 5000) {
    await closeLanProxy();
    if (!server || server.exitCode !== null || serverError) return;
    const child = server;
    await new Promise((resolve) => {
        let settled = false;
        let forceTimer = null;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(forceTimer);
            resolve();
        };
        child.once('exit', finish);
        try {
            child.kill();
        } catch {
            // 进程已退出
        }
        forceTimer = setTimeout(() => {
            if (settled || child.exitCode !== null) return;
            try {
                if (process.platform === 'win32') {
                    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
                } else {
                    child.kill('SIGKILL');
                }
            } catch {
                // 进程已不存在
            }
            // 强杀后再等最多 1 秒；仍未退出则放行主进程，避免永久挂起
            setTimeout(finish, 1000);
        }, timeoutMs);
    });
}

/** 按当前界面语言生成服务就绪前的加载过渡页 */
function loadingHtml(text) {
    return `<!doctype html><meta charset="utf-8"><title>${text.loadingTitle}</title>
<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,sans-serif;color:#555;background:#fafafa}
@media(prefers-color-scheme:dark){body{background:#1f1f1f;color:#ccc}}</style>
<p>${text.loadingHint}</p>`;
}

let recoveryPromptOpen = false;

/** 渲染进程崩溃或主帧加载失败时提示并可一键重载；同时只保留一个对话框 */
function offerReload(contents, title, detail) {
    if (quitting || !contents || contents.isDestroyed() || recoveryPromptOpen) return;
    recoveryPromptOpen = true;
    const owner = BrowserWindow.fromWebContents(contents) || undefined;
    const options = {
        type: 'error',
        title,
        message: title,
        detail,
        buttons: [localeText.reloadButton, localeText.quitButton],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
    };
    const prompted = owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options);
    prompted.then(({ response }) => {
        recoveryPromptOpen = false;
        if (response === 0 && !contents.isDestroyed()) contents.reload();
        else app.quit();
    }).catch(() => {
        recoveryPromptOpen = false;
    });
}

/**
 * 主窗口与站内新窗口共用的导航处理：外链交给系统浏览器，右键菜单提供复制/粘贴/打开链接。
 * 站内子窗口同样注册，避免打印预览等窗口直接导航到外网。
 */
function attachNavigationHandlers(contents) {
    contents.setWindowOpenHandler(({ url }) => {
        if (isSameOrigin(url, baseUrl)) {
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    autoHideMenuBar: true,
                    webPreferences: { contextIsolation: true, sandbox: true },
                },
            };
        }
        if (isSafeExternalUrl(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
        // data: 只用于服务就绪前的加载过渡页；启动地址确定后不再放行
        if (isSameOrigin(url, baseUrl) || (!baseUrl && url.startsWith('data:'))) return;
        event.preventDefault();
        if (isSafeExternalUrl(url)) shell.openExternal(url);
    });
    contents.on('did-create-window', (child) => {
        if (child && child.webContents) attachNavigationHandlers(child.webContents);
    });
    contents.on('render-process-gone', (event, details) => {
        if (quitting || (details && details.reason === 'clean-exit')) return;
        const reason = (details && details.reason) || 'unknown';
        offerReload(contents, localeText.crashTitle, localeText.crashDetail(reason));
    });
    contents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (!isMainFrame || quitting || isIgnorableLoadFailure(errorCode)) return;
        offerReload(
            contents,
            localeText.loadFailedTitle,
            localeText.loadFailedDetail(errorDescription, errorCode, validatedURL),
        );
    });
    contents.on('context-menu', (event, params) => {
        const template = [];
        if (params.selectionText) template.push({ role: 'copy', label: localeText.contextMenu.copy });
        if (params.isEditable) {
            template.push({ role: 'cut', label: localeText.contextMenu.cut }, { role: 'paste', label: localeText.contextMenu.paste });
        }
        template.push({ role: 'selectAll', label: localeText.contextMenu.selectAll });
        template.push(
            { type: 'separator' },
            {
                label: lanProxy ? localeText.menu.lanAccessOn : localeText.menu.lanAccessOff,
                click: () => { void openLanAccessDialog(); },
            },
            ...buildUpdateMenuItems(),
            { label: localeText.menu.openDataDir, click: () => openDirectory(path.join(app.getPath('userData'), 'data')) },
            { label: localeText.menu.openLogDir, click: () => openDirectory(path.join(app.getPath('userData'), 'data', 'logs')) },
        );
        if (params.linkURL && isSafeExternalUrl(params.linkURL)) {
            template.push({ type: 'separator' }, {
                label: localeText.contextMenu.openInBrowser,
                click: () => shell.openExternal(params.linkURL),
            });
        }
        Menu.buildFromTemplate(template).popup({ window: BrowserWindow.fromWebContents(contents) || undefined });
    });
}

/** 下载结果回传页面：页面据真实完成/取消/失败决定是否提示成功 */
function sendDownloadResult(contents, detail) {
    if (!contents || contents.isDestroyed()) return;
    const script = `window.dispatchEvent(new CustomEvent(${JSON.stringify(DESKTOP_DOWNLOAD_EVENT)}, { detail: ${JSON.stringify(detail)} }))`;
    contents.executeJavaScript(script, true).catch(() => {
        // 页面已关闭或脚本被拦截；不影响下载本身
    });
}

/** 打开数据目录或日志目录；失败时弹窗说明，避免入口点了没反应 */
function openDirectory(targetDir) {
    shell.openPath(targetDir).then((errorMessage) => {
        if (errorMessage) dialog.showErrorBox(localeText.openDirFailedTitle, errorMessage);
    }).catch((error) => {
        dialog.showErrorBox(localeText.openDirFailedTitle, String((error && error.message) || error));
    });
}

/** 下载完成后提示保存位置，并提供打开所在目录；取消时不打扰，失败时弹错误 */
function handleDownloadFinished(item, contents, state) {
    const savePath = item.getSavePath();
    sendDownloadResult(contents, {
        fileName: item.getFilename(),
        state,
        path: savePath || undefined,
        error: state === 'interrupted' ? localeText.download.interruptedDetail(state) : undefined,
    });
    if (quitting) return;
    if (state === 'completed' && savePath) {
        const options = {
            type: 'info',
            title: localeText.download.savedTitle,
            message: localeText.download.savedTitle,
            detail: localeText.download.savedDetail(savePath),
            buttons: [localeText.download.openFolder, localeText.download.close],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
        };
        const owner = win && !win.isDestroyed() ? win : undefined;
        const prompted = owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options);
        prompted.then(({ response }) => {
            if (response === 0) shell.showItemInFolder(savePath);
        }).catch(() => {
            // 对话框被关闭或窗口已销毁
        });
    } else if (state === 'interrupted') {
        dialog.showErrorBox(localeText.download.interruptedTitle, localeText.download.interruptedDetail(state));
    }
}

/** 应用菜单：文件菜单提供局域网访问、自动更新、数据目录、日志目录与退出入口；非 macOS 菜单栏隐藏，按 Alt 可显示 */
function buildApplicationMenu() {
    const template = [];
    if (process.platform === 'darwin') template.push({ role: 'appMenu' });
    template.push({
        label: localeText.menu.file,
        submenu: [
            {
                label: lanProxy ? localeText.menu.lanAccessOn : localeText.menu.lanAccessOff,
                click: () => { void openLanAccessDialog(); },
            },
            { type: 'separator' },
            ...buildUpdateMenuItems(),
            { type: 'separator' },
            { label: localeText.menu.openDataDir, click: () => openDirectory(path.join(app.getPath('userData'), 'data')) },
            { label: localeText.menu.openLogDir, click: () => openDirectory(path.join(app.getPath('userData'), 'data', 'logs')) },
            { type: 'separator' },
            { role: 'quit', label: localeText.menu.quit },
        ],
    });
    template.push({ role: 'editMenu' }, { role: 'viewMenu' });
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** 渲染进程默认自动批准所有权限请求；这里只放行同源页面的剪贴板与音视频，并跟踪下载完成 */
function configureSession() {
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
        const url = (details && details.requestingUrl) || (contents && contents.getURL()) || '';
        callback(isAllowedPermission(url, baseUrl, permission));
    });
    session.defaultSession.on('will-download', (_event, item, webContents) => {
        item.once('done', (_doneEvent, state) => handleDownloadFinished(item, webContents, state));
    });
}

function createWindow() {
    // 小屏笔记本（1366×768）按工作区钳制初始尺寸，避免窗口被任务栏遮挡
    const workArea = screen.getPrimaryDisplay().workAreaSize;
    const initialSize = clampWindowSize(1280, 860, workArea);
    win = new BrowserWindow({
        width: initialSize.width,
        height: initialSize.height,
        minWidth: 360,
        minHeight: 560,
        title: lanProxy ? localeText.windowTitleLan : localeText.windowTitle,
        icon: path.join(__dirname, 'icon.png'),
        autoHideMenuBar: true,
        show: false,
        webPreferences: { contextIsolation: true, sandbox: true },
    });
    win.once('ready-to-show', () => win.show());
    win.on('page-title-updated', (event) => {
        if (!lanProxy || !win || win.isDestroyed()) return;
        event.preventDefault();
        win.setTitle(localeText.windowTitleLan);
    });
    win.on('closed', () => { win = null; });
    attachNavigationHandlers(win.webContents);
    // 服务已就绪时统一走 startUrl：全新安装期间关窗再重开仍进入一次性初始化页
    if (baseUrl) win.loadURL(startUrl());
    else win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml(localeText))}`);
}

async function boot() {
    // 就绪后 app.getLocale() 才能可靠反映系统语言；英文系统切换英文文案
    localeText = desktopText(resolveLocale(app.getLocale()));
    // 各平台都提供文件菜单（局域网访问/自动更新/数据目录/日志目录）；其他平台菜单栏隐藏，按 Alt 可显示
    buildApplicationMenu();
    configureSession();
    createWindow();
    try {
        await startServer();
    } catch (error) {
        // 启动期间用户已关闭窗口（window-all-closed 触发退出）时不再误弹启动失败
        if (quitting) return;
        dialog.showErrorBox(localeText.startupFailedTitle, String(error.message || error));
        quitting = true;
        app.quit();
        return;
    }
    if (readDesktopSettings(dataDir).lanAccess && !hasPendingSetupToken(dataDir)) {
        try {
            await enableLanAccess(true);
        } catch (error) {
            writeDesktopLog(`[desktop] 自动恢复局域网访问失败：${String((error && error.message) || error)}`);
        }
    }
    autoUpdater = createAutoUpdater({
        currentVersion: app.getVersion(),
        dataDir,
        isPackaged: app.isPackaged,
        onLog: writeDesktopLog,
        onStateChange: () => buildApplicationMenu(),
        onUpdateReady: (update) => notifyUpdateReady(update),
    });
    buildApplicationMenu();
    autoUpdater.start();
    if (win) win.loadURL(startUrl());
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        // 冷启动瞬间连续启动时可能早于 app.whenReady，此时创建窗口会抛异常
        if (!app.isReady()) return;
        if (!win) createWindow();
        else {
            if (win.isMinimized()) win.restore();
            win.focus();
        }
    });
    app.whenReady().then(boot);
    app.on('activate', () => {
        if (!win && baseUrl) createWindow();
    });
    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
    app.on('before-quit', (event) => {
        quitting = true;
        // 服务与局域网网关均已退出或已经确认过退出：应用待安装更新并关闭日志流后放行
        if (exitConfirmed || (!lanProxy && (!server || server.exitCode !== null))) {
            applyPendingUpdateOnQuit();
            closeServerLog();
            return;
        }
        event.preventDefault();
        if (shutdownPromise) return;
        shutdownPromise = shutdownServer().then(() => {
            applyPendingUpdateOnQuit();
            exitConfirmed = true;
            closeServerLog();
            app.quit();
        });
    });
}
