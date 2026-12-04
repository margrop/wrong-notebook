/**
 * 题目配图（AI 生成的 SVG）的净化与显示。前后端共用，不要引入服务端模块。
 *
 * 显示时始终通过 <img src="data:image/svg+xml,..."> 渲染，浏览器不会执行其中的脚本；
 * 保存前仍做净化，防止导出的 HTML 或其他用途中出现脚本和外部资源。
 */

/** 单个配图的最大长度（字符）；内嵌位图的 SVG 与 figureImage 上限一致 */
export const MAX_FIGURE_SVG_LENGTH = 2_000_000;

const SVG_NS = 'http://www.w3.org/2000/svg';

// 可执行或可嵌入外部内容的元素名；<image> 保留，但只允许内嵌位图 data URI
const DANGEROUS_TAG_NAMES = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video']);
const ANY_TAG_TOKEN = /<(\/?)([a-zA-Z][\w:.-]*)(?:[\s/][^>]*)?>/g;

// <image href> 允许的位图 data URI（不执行脚本，渲染时通过 <img> 加载整张 SVG）
const IMAGE_DATA_URI = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i;

const MAX_SANITIZE_PASSES = 10;

// 改写链接属性的动画（<animate attributeName="href" …>、<set attributeName="xlink:href" …>）
const HREF_ANIMATIONS = /<(animate|set)\b[^>]*attributeName\s*=\s*["']?(?:xlink:)?href["']?[^>]*?(\/>|>[\s\S]*?<\/\1\s*>)/gi;

// href 属性边界可为空白或斜杠（如 <a/href="…">）；属性值可能是实体编码或含控制字符
const HREF_ATTRIBUTE = /([\s/])(?:xlink:)?href\s*=\s*("[^"]*"|'[^']*'|[^\s>"']+)/gi;
const XML_ENTITY = /&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi;
const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** 解码 href 值中的常见实体并去掉空白/控制字符，避免 jav&#x09;ascript: 一类绕过 */
function normalizedHref(raw: string): string {
    return raw
        .replace(/^["']|["']$/g, '')
        .replace(XML_ENTITY, (_entity, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
            if (hex) return String.fromCodePoint(parseInt(hex, 16));
            if (decimal) return String.fromCodePoint(Number(decimal));
            return XML_ENTITIES[name?.toLowerCase() ?? ''] ?? '';
        })
        .replace(/[\u0000-\u0020]/g, '')
        .trim();
}

// 属性值都带引号的开始标签；不带引号的写法不处理，原样保留
const START_TAG = /<([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/"']+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=>/"']+)\s*=\s*("[^"]*"|'[^']*')/g;

// 带属性的开始标签（含以 / 分隔的写法如 <svg/onload=...>）与单个属性片段
const TAG_WITH_ATTRS = /<([a-zA-Z][\w:.-]*)((?:\s|\/(?!>))[^>]*)>/g;
const TAG_ATTR_TOKEN = /(\s*\/?\s*)([^\s=>/"']+)\s*=\s*("[^"]*"|'[^']*'|[^\s/>]+)/g;

/** 逐标签扫描并移除危险元素及其子树，避免全局多字符替换产生残留或嵌套绕过 */
function stripDangerousElements(svg: string): string {
    const lower = svg.toLowerCase();
    let out = '';
    let lastIndex = 0;
    const skipStack: string[] = [];

    for (const match of svg.matchAll(ANY_TAG_TOKEN)) {
        const index = match.index ?? 0;
        const full = match[0];
        const isClosing = match[1] === '/';
        const name = match[2].toLowerCase();
        const isSelfClosing = !isClosing && full.endsWith('/>');

        if (skipStack.length === 0) {
            out += svg.slice(lastIndex, index);
        }

        if (DANGEROUS_TAG_NAMES.has(name)) {
            if (isClosing) {
                const top = skipStack.lastIndexOf(name);
                if (top !== -1) skipStack.length = top;
            } else if (!isSelfClosing && lower.includes(`</${name}`, index + full.length)) {
                skipStack.push(name);
            }
        } else if (skipStack.length === 0) {
            out += full;
        }

        lastIndex = index + full.length;
    }

    if (skipStack.length === 0) {
        out += svg.slice(lastIndex);
    }
    return out;
}

function hasDangerousElement(svg: string): boolean {
    for (const match of svg.matchAll(ANY_TAG_TOKEN)) {
        if (DANGEROUS_TAG_NAMES.has(match[2].toLowerCase())) return true;
    }
    return false;
}

/** 逐标签剥离事件处理器属性（onload、onclick 等），覆盖空白、斜杠和紧贴引号的写法 */
function stripEventHandlerAttributes(svg: string): string {
    return svg.replace(TAG_WITH_ATTRS, (_tag, name: string, attrPart: string) => {
        const selfClosing = attrPart.endsWith('/');
        const body = selfClosing ? attrPart.slice(0, -1) : attrPart;
        const cleaned = body.replace(TAG_ATTR_TOKEN, (match, _sep: string, attrName: string) => (
            /^on[a-z]/i.test(attrName) ? '' : match
        ));
        return `<${name}${cleaned}${selfClosing ? '/' : ''}>`;
    });
}

function hasEventHandlerAttribute(svg: string): boolean {
    for (const [, , attrPart] of svg.matchAll(TAG_WITH_ATTRS)) {
        const body = attrPart.endsWith('/') ? attrPart.slice(0, -1) : attrPart;
        for (const [, , attrName] of body.matchAll(TAG_ATTR_TOKEN)) {
            if (/^on[a-z]/i.test(attrName)) return true;
        }
    }
    return false;
}

/**
 * 修复同一元素中重复出现的属性。XML 不允许重复属性，<img> 加载这样的 SVG 时整张图都不显示。
 * 模型画折线时常把 <line> 写成 x1 y1 x2 y2 x2 y2…，此时按原意改成 <polyline>；其他重复属性只保留第一个。
 */
export function repairDuplicateSvgAttributes(svg: string): string {
    return svg.replace(START_TAG, (tag: string, name: string, attrText: string, selfClosing: string) => {
        const attributes = [...attrText.matchAll(ATTRIBUTE)].map(([, key, value]) => ({ key, value }));
        const counts = new Map<string, number>();
        for (const { key } of attributes) counts.set(key, (counts.get(key) ?? 0) + 1);
        if (![...counts.values()].some((count) => count > 1)) return tag;

        const close = selfClosing ? '/>' : '>';
        const kept = new Map<string, string>();
        for (const { key, value } of attributes) {
            if (!kept.has(key)) kept.set(key, value);
        }
        const unquote = (value: string) => value.slice(1, -1).trim();
        const xs = attributes.filter((attr) => attr.key === 'x2').map((attr) => unquote(attr.value));
        const ys = attributes.filter((attr) => attr.key === 'y2').map((attr) => unquote(attr.value));
        if (name.toLowerCase() === 'line' && xs.length > 1 && xs.length === ys.length && kept.has('x1') && kept.has('y1')) {
            const points = [`${unquote(kept.get('x1')!)},${unquote(kept.get('y1')!)}`, ...xs.map((x, i) => `${x},${ys[i]}`)];
            const rest = [...kept].filter(([key]) => !['x1', 'y1', 'x2', 'y2', 'fill'].includes(key));
            // line 本身没有填充，改成折线后要显式不填充，否则默认填成黑色
            const attrs = [`points="${points.join(' ')}"`, 'fill="none"', ...rest.map(([key, value]) => `${key}=${value}`)];
            return `<polyline ${attrs.join(' ')}${close}`;
        }
        return `<${name} ${[...kept].map(([key, value]) => `${key}=${value}`).join(' ')}${close}`;
    });
}

/**
 * 从 AI 回复中取出 <svg>…</svg> 并净化；没有有效 SVG、超长或净化后为空时返回 null
 */
export function sanitizeFigureSvg(raw: unknown, maxLength: number = MAX_FIGURE_SVG_LENGTH): string | null {
    if (typeof raw !== 'string') return null;
    const start = raw.search(/<svg[\s>]/i);
    const end = raw.toLowerCase().lastIndexOf('</svg>');
    if (start === -1 || end === -1 || end < start) return null;

    let svg = raw.slice(start, end + '</svg>'.length);
    if (svg.length > maxLength) return null;

    // 删除一处可能拼出新的危险片段（如 <scr<script>ipt>），反复净化直到结果不再变化
    let previous: string;
    let pass = 0;
    do {
        if (pass++ > MAX_SANITIZE_PASSES) return null;
        previous = svg;
        svg = svg.replace(/<!--[\s\S]*?-->/g, '');
        svg = svg.replace(/<!DOCTYPE[^>]*>/gi, '');
        svg = svg.replace(/<\?[\s\S]*?\?>/g, '');
        svg = stripDangerousElements(svg);
        // 事件属性（onload 等）：按标签逐个属性解析剥离，避免全局多字符替换残留绕过
        svg = stripEventHandlerAttributes(svg);
        // 只允许指向本文档内部的链接（#id）和内嵌位图的 data URI，去掉外部与 javascript: 链接
        svg = svg.replace(HREF_ATTRIBUTE, (attribute, separator, raw: string) => {
            const value = normalizedHref(raw);
            return value.startsWith('#') || IMAGE_DATA_URI.test(value) ? attribute : separator;
        });
        // 静态配图同样去掉会改写 href 的 <animate>/<set>，避免导出或单独打开 SVG 时被改写
        svg = svg.replace(HREF_ANIMATIONS, '');
        // 样式中的外部资源与脚本
        svg = svg.replace(/@import[^;]*;?/gi, '');
        svg = svg.replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');
        svg = svg.replace(/(?:javascript|vbscript)\s*:/gi, '');
        // 保留 <image href> 的 data:image URI，其他 data: 内容去掉
        svg = svg.replace(/\bdata\s*:(?!image\/)/gi, '');
    } while (svg !== previous);

    if (hasDangerousElement(svg) || hasEventHandlerAttribute(svg)) return null;
    // 没有内嵌位图 href 的 <image> 显示不出来，去掉
    svg = svg.replace(/<image\b[^>]*>/gi, (tag) => /\s(?:xlink:)?href\s*=\s*["']?data:image\//i.test(tag) ? tag : '');
    svg = repairDuplicateSvgAttributes(svg);
    if (!/<svg[^>]*\sxmlns\s*=/i.test(svg)) {
        svg = svg.replace(/<svg/i, `<svg xmlns="${SVG_NS}"`);
    }
    // 至少要有一个可见的图形元素（含内嵌位图的 <image>）
    if (!/<(line|polyline|polygon|rect|circle|ellipse|path|text|image)\b/i.test(svg)) return null;
    return svg;
}

/** 用于 <img src> 的 data URI；同时修复已保存配图中的重复属性，旧数据不必重新生成 */
export function figureSvgToDataUri(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(repairDuplicateSvgAttributes(svg))}`;
}
