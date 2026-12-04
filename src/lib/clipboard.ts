/**
 * 剪贴板读写：局域网 HTTP 访问时不是安全上下文，navigator.clipboard 不可用，
 * 写入时先回退到 document.execCommand("copy")，仍失败再提示手动复制；读取则提示手动粘贴。
 */

/** 在非安全上下文（如局域网 HTTP）中借助临时文本框执行传统复制命令 */
function copyWithExecCommand(text: string): boolean {
    if (typeof document === "undefined" || typeof document.execCommand !== "function" || !document.body) {
        return false;
    }
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "0";
    textarea.style.width = "1px";
    textarea.style.height = "1px";
    textarea.style.opacity = "0";
    // 16px 字号可避免 iOS Safari 聚焦隐藏输入框时自动放大页面
    textarea.style.fontSize = "16px";
    document.body.appendChild(textarea);

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        return document.execCommand("copy");
    } catch {
        return false;
    } finally {
        textarea.remove();
        active?.focus?.();
    }
}

/** 复制文本；返回是否成功写入剪贴板（无法写入时提示用户手动复制） */
export async function copyText(text: string, fallbackPrompt: (text: string) => void): Promise<boolean> {
    if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // 权限受限或用户激活失效时继续尝试传统复制命令
        }
    }
    if (copyWithExecCommand(text)) {
        return true;
    }
    fallbackPrompt(text);
    return false;
}

/** 读取剪贴板文本；不可用或被拒绝时返回 null */
export async function readClipboardText(): Promise<string | null> {
    try {
        return await navigator.clipboard.readText();
    } catch {
        return null;
    }
}