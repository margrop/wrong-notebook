/** 安卓 App 原生保存结果：saved 表示已写入文件，canceled 表示用户取消 */
interface AndroidSaveResult {
    saved: boolean;
    canceled?: boolean;
    message?: string;
}

type WindowWithAndroidSave = Window & {
    /** 由 packaging/android 的 bridge.js 注入；直接接收 Blob，分块交给原生保存 */
    __wrongNotebookSaveAndWait?: (blob: Blob, name: string) => Promise<AndroidSaveResult>;
};

/** 桌面壳在下载完成后派发的结果；由 packaging/desktop/main.js 注入 */
interface DesktopDownloadDetail {
    fileName: string;
    state: 'completed' | 'cancelled' | 'interrupted';
    path?: string;
    error?: string;
}

const DESKTOP_DOWNLOAD_EVENT = 'wrong-notebook-download-result';
/** 等待桌面下载结果的兜底时限；超时按已完成处理，兼容旧版桌面壳没有事件回传 */
const DESKTOP_DOWNLOAD_TIMEOUT_MS = 120_000;

/** 监听桌面壳的下载结果，按文件名匹配本次下载 */
function waitForDesktopDownload(fileName: string): Promise<DesktopDownloadDetail> {
    const { promise, resolve } = Promise.withResolvers<DesktopDownloadDetail>();
    let timer: number | undefined;
    const handler = (event: Event) => {
        const detail = (event as CustomEvent<DesktopDownloadDetail>).detail;
        if (!detail || detail.fileName !== fileName) return;
        clearTimeout(timer);
        timer = undefined;
        window.removeEventListener(DESKTOP_DOWNLOAD_EVENT, handler);
        resolve(detail);
    };
    window.addEventListener(DESKTOP_DOWNLOAD_EVENT, handler);
    timer = window.setTimeout(() => {
        window.removeEventListener(DESKTOP_DOWNLOAD_EVENT, handler);
        resolve({ fileName, state: 'completed' });
    }, DESKTOP_DOWNLOAD_TIMEOUT_MS);
    return promise;
}

/** 触发文件下载；返回 false 表示用户在安卓「另存为」或桌面保存对话框中取消 */
export async function downloadBlobFile(blob: Blob, fileName: string): Promise<boolean> {
    if (typeof window !== 'undefined') {
        // 安卓 App 注入的已知接口，类型见 WindowWithAndroidSave
        const windowWithAndroidSave = window as WindowWithAndroidSave;
        const androidSave = windowWithAndroidSave.__wrongNotebookSaveAndWait;
        if (androidSave) {
            const result = await androidSave(blob, fileName);
            if (!result.saved && !result.canceled) {
                throw new Error(result.message || 'Download failed');
            }
            return result.saved;
        }
    }

    // 桌面壳会在下载完成后回传真实结果；先挂监听再触发，避免结果先于监听到达
    const desktopResult = /Electron\//.test(navigator.userAgent) ? waitForDesktopDownload(fileName) : null;
    const objectUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(objectUrl);

    if (desktopResult) {
        const result = await desktopResult;
        if (result.state === 'completed') return true;
        if (result.state === 'cancelled') return false;
        throw new Error(result.error || 'Download failed');
    }
    return true;
}

/** 请求接口并以附件形式下载，文件名优先取响应头 Content-Disposition */
export async function downloadFile(url: string, fallbackName: string): Promise<boolean> {
    const res = await fetch(url);
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Download failed');
    }
    const blob = await res.blob();
    const filenameMatch = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/);
    return downloadBlobFile(blob, filenameMatch ? filenameMatch[1] : fallbackName);
}
