/**
 * 桌面壳运行时隔离策略：内置服务端环境变量清理、渲染进程权限白名单、
 * 日志轮转与窗口尺寸钳制。纯函数，便于单元测试；main.js 复用同一套判定。
 */
const fs = require('node:fs');
const { isSameOrigin } = require('./url-policy');

/** server.log 超过 5MB 时轮转为 server.log.1，避免长期运行无限增长 */
const MAX_LOG_BYTES = 5 * 1024 * 1024;

/** 宿主机全局设置后可能干扰内置服务端启动或污染会话密钥的变量 */
const SERVER_ENV_DENYLIST = [
    'NODE_OPTIONS',
    'NEXTAUTH_SECRET',
    'NEXTAUTH_SECRET_FILE',
    'NEXTAUTH_URL',
    'DATABASE_URL',
    'CONFIG_DIR',
    'WRONG_NOTEBOOK_HOME',
    'PORT',
    'HOSTNAME',
];

/** 渲染进程可申请的权限；通知、地理位置等其余权限一律拒绝 */
const ALLOWED_PERMISSIONS = ['clipboard-read', 'clipboard-sanitized-write', 'media'];

/** 复制宿主机环境变量时剔除冲突项，避免 NODE_OPTIONS 注入或宿主密钥覆盖应用数据目录密钥 */
function cleanServerEnv(env) {
    const result = {};
    for (const key of Object.keys(env || {})) {
        if (!SERVER_ENV_DENYLIST.includes(key)) result[key] = env[key];
    }
    return result;
}

/** 仅同源页面可申请白名单内的权限 */
function isAllowedPermission(url, baseUrl, permission) {
    return ALLOWED_PERMISSIONS.includes(permission) && isSameOrigin(url, baseUrl);
}

/** ERR_ABORTED 表示主动取消/替换的导航，不应弹出加载失败提示 */
function isIgnorableLoadFailure(errorCode) {
    return errorCode === -3;
}

/** 日志超过阈值时改名为 server.log.1，并覆盖上一次轮转副本；返回是否发生轮转 */
function rotateServerLog(logFile, maxBytes = MAX_LOG_BYTES) {
    let size = 0;
    try {
        size = fs.statSync(logFile).size;
    } catch {
        return false;
    }
    if (size < maxBytes) return false;
    const rotated = `${logFile}.1`;
    try {
        fs.rmSync(rotated, { force: true });
        fs.renameSync(logFile, rotated);
        return true;
    } catch {
        // 文件被占用等异常：继续追加，下一次启动再尝试
        return false;
    }
}

/** 按主显示器工作区钳制窗口初始尺寸，避免 1366×768 等小屏溢出任务栏 */
function clampWindowSize(width, height, workArea) {
    return {
        width: Math.min(width, workArea.width),
        height: Math.min(height, workArea.height),
    };
}

module.exports = {
    SERVER_ENV_DENYLIST,
    ALLOWED_PERMISSIONS,
    MAX_LOG_BYTES,
    cleanServerEnv,
    isAllowedPermission,
    isIgnorableLoadFailure,
    rotateServerLog,
    clampWindowSize,
};
