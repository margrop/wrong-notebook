/**
 * 把安装的 KaTeX 样式与 WOFF2 字体打包成可内嵌的 TypeScript 模块，
 * 供试卷 HTML 离线导出使用；升级 katex 后重新运行本脚本。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const katexDir = path.join(root, 'node_modules', 'katex');
const distDir = path.join(katexDir, 'dist');
const fontDir = path.join(distDir, 'fonts');
const outputPath = path.join(root, 'src', 'lib', 'exam', 'katex-inline-css.ts');

const { version } = JSON.parse(fs.readFileSync(path.join(katexDir, 'package.json'), 'utf8'));
const css = fs.readFileSync(path.join(distDir, 'katex.min.css'), 'utf8');

// 每个 @font-face 只保留 WOFF2 字体并转成 data URI，避免离线打开时再请求 CDN
const inlinedCss = css.replace(/@font-face\{([^}]*)\}/g, (block, body) => {
    const match = body.match(/src:url\(fonts\/([^)]+\.woff2)\) format\("woff2"\)/);
    if (!match) return block;
    const base64 = fs.readFileSync(path.join(fontDir, match[1])).toString('base64');
    return `@font-face{${body.replace(/src:[\s\S]*$/, `src:url(data:font/woff2;base64,${base64}) format("woff2")`)}}`;
});

const moduleSource = `/** 由 scripts/generate-katex-inline-css.mjs 生成，勿手改；升级 katex 后重新生成。 */
export const KATEX_INLINE_VERSION = ${JSON.stringify(version)};
export const KATEX_INLINE_CSS = ${JSON.stringify(inlinedCss)};
`;

fs.writeFileSync(outputPath, moduleSource);
console.log(`Generated ${outputPath} with KaTeX ${version}, ${(moduleSource.length / 1024).toFixed(1)} KiB`);
