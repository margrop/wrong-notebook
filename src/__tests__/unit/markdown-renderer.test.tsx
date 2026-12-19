import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from '@/components/markdown-renderer';

describe('旧题缺少答案或解析时的详情渲染', () => {
    it.each([null, undefined, ''])('内容为 %s 时能正常显示空区域', (content) => {
        expect(() => renderToStaticMarkup(<MarkdownRenderer content={content} />)).not.toThrow();
    });
});

/** 渲染结果中 KaTeX 公式的个数 */
function countFormulas(content: string): number {
    return (renderToStaticMarkup(<MarkdownRenderer content={content} />).match(/class="katex"/g) || []).length;
}

/** 公式对应的 LaTeX 源码（KaTeX 保存在 annotation 中） */
function annotations(content: string): string[] {
    const html = renderToStaticMarkup(<MarkdownRenderer content={content} />);
    return [...html.matchAll(/<annotation encoding="application\/x-tex">([\s\S]*?)<\/annotation>/g)].map((m) => m[1]);
}

describe('LaTeX 公式渲染', () => {
    it('渲染 $…$ 和 $$…$$，公式紧贴中文时也能识别', () => {
        expect(countFormulas('求 $\\frac{1}{2}$ 的值')).toBe(1);
        expect(countFormulas('面积为$S=6$平方厘米')).toBe(1);
        expect(countFormulas('答案：\n\n$$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$$')).toBe(1);
    });

    it('渲染 \\(…\\) 和 \\[…\\] 定界符', () => {
        expect(annotations('求 \\(\\frac{1}{2}\\) 的值')).toEqual(['\\frac{1}{2}']);
        expect(annotations('解：\\[x = \\frac{1}{2}\\]')).toEqual(['x = \\frac{1}{2}']);
    });

    it('不把 \\neq、\\nabla 中的 \\n 当作换行，公式外字面的 \\n 仍转为换行', () => {
        expect(annotations('因为 $a \\neq b$，且 $\\nabla f$')).toEqual(['a \\neq b', '\\nabla f']);
        expect(renderToStaticMarkup(<MarkdownRenderer content={'第一步。\\n第二步'} />)).toMatch(/第一步。<\/p>\s*<p[^>]*>第二步/);
    });

    it('多行 $$ 块内的标点和换行不被拆成段落', () => {
        const content = '解方程组：\n$$\n\\begin{cases}\nx+y=1;\\\\\nx-y=3.\n\\end{cases}\n$$\n得解。';
        expect(countFormulas(content)).toBe(1);
        expect(annotations(content)[0]).toContain('x+y=1;\\\\\nx-y=3.');
    });

    it('多行 $$ 块的起止定界符未独占一行时仍正常渲染', () => {
        const content = [
            '图（1）中两个白色三角形的面积和为',
            '$$\\frac12\\cdot\\frac{x+y}{2}\\cdot x+\\frac12\\cdot\\frac{x+y}{2}\\cdot y',
            '=\\frac{(x+y)^2}{4}=16,$$',
            '所以图（1）阴影面积为 $x^2+y^2-16=19$。',
        ].join('\n');
        const html = renderToStaticMarkup(<MarkdownRenderer content={content} />);
        expect(countFormulas(content)).toBe(2);
        expect(html).not.toContain('katex-error');
        expect(html).not.toContain('$$');
    });

    it('多行 $$ 块与前后正文同行粘连时也能渲染为块级公式', () => {
        const content = '面积和为：$$\\frac{1}{2}x\n+\\frac{1}{2}y$$，所以结果为 $19$。';
        const html = renderToStaticMarkup(<MarkdownRenderer content={content} />);
        expect(countFormulas(content)).toBe(2);
        expect(html).not.toContain('katex-error');
        expect(html).not.toContain('$$');
    });

    it('多行 \\[…\\] 定界符未独占一行时也能正常渲染', () => {
        const content = '计算过程：\n\\[x^2+y^2\n=35.\\]\n结束。';
        const html = renderToStaticMarkup(<MarkdownRenderer content={content} />);
        expect(countFormulas(content)).toBe(1);
        expect(html).not.toContain('katex-error');
    });

    it('还原公式内被二次转义的命令，保留换行符 \\\\', () => {
        expect(annotations('$\\\\frac{1}{2}$')).toEqual(['\\frac{1}{2}']);
        expect(annotations('$\\begin{cases}a\\\\\\end{cases}$')).toEqual(['\\begin{cases}a\\\\\\end{cases}']);
    });

    it('AI 把定界符转义成 \\$ 时仍按公式渲染，价格等字面美元符号保持原样', () => {
        const inline = '所以共有 \\$4\\times10=40\\$ 种。';
        expect(countFormulas(inline)).toBe(1);
        expect(annotations(inline)).toEqual(['4\\times10=40']);
        expect(annotations('\\$x=1\\$')).toEqual(['x=1']);
        expect(annotations('\\$\\$x=1\\$\\$')).toEqual(['x=1']);

        const price = renderToStaticMarkup(<MarkdownRenderer content={'价格是 \\$5，公式 \\$\\frac{1}{2}\\$'} />);
        expect(price).toContain('价格是 $5');
        expect(price).toContain('\\frac{1}{2}');
        expect(price).not.toContain('katex-error');
    });

    it('整行只有公式符号且含裸 LaTeX 命令时自动包成行内公式', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'每列任取3点有\n4\\times3\\times2\\div(3\\times2\\times1)=4\n\n种'} />);
        expect(countFormulas('4\\times3\\times2\\div(3\\times2\\times1)=4')).toBe(1);
        expect(html).toContain('katex');
        expect(html).not.toContain('katex-error');
        expect(countFormulas('2\\times4+2\\times1=10')).toBe(1);
        // 含中文或 Markdown 标记的行不自动包裹，交给「修复 LaTeX」
        expect(countFormulas('角 \\angle A 等于 \\frac{1}{2}')).toBe(0);
        expect(countFormulas('- 4\\times3=12')).toBe(0);
        expect(countFormulas('```\n4\\times3=12\n```')).toBe(0);
    });

    it('关闭的 ** 紧跟中文时也能解析加粗，Unicode ∗∗ 与独立成行的 ** 同样识别', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'- **纵向：**共有5列'} />);
        expect(html).toContain('<strong class="font-bold">纵向：</strong> 共有5列');
        expect(html).not.toContain('**纵向');

        const unicode = renderToStaticMarkup(<MarkdownRenderer content={'∗∗\n计算三角形总数\n∗∗\n1140-84=1056'} />);
        expect(unicode).toContain('<strong class="font-bold">计算三角形总数</strong>');
        expect(unicode).not.toContain('∗∗');
    });

    it('列表和引用块内的多行 $$ 块级公式保持缩进，不提前退出容器导致后续正文被吞入公式', () => {
        const listAnalysis = [
            '1. **计算总方法数**',
            '',
            '$$',
            '20\\times19\\times18\\div(3\\times2\\times1)=1140',
            '$$',
            '',
            '2. **计算共线情况**',
            '',
            '- **横向：**共有4行，每行5个点。每行任取3点有',
            '  $$',
            '  5\\times4\\times3\\div(3\\times2\\times1)=10',
            '  $$',
            '  种，所以共有 $4\\times10=40$ 种。',
            '',
            '- **纵向：**共有5列，每列4个点。每列任取3点有',
            '  $$',
            '  4\\times3\\times2\\div(3\\times2\\times1)=4',
            '  $$',
            '  种，所以共有 $5\\times4=20$ 种。',
            '',
            '所以总共能作 $1056$ 个三角形。',
        ].join('\n');

        const html = renderToStaticMarkup(<MarkdownRenderer content={listAnalysis} />);
        expect(html).not.toContain('katex-error');
        expect(html).not.toContain('$$');
        expect(html).not.toContain('**横向');
        expect(countFormulas(listAnalysis)).toBe(6);
        expect(html).toContain('<strong class="font-bold">横向：</strong> 共有4行');
        expect(html).toContain('<strong class="font-bold">纵向：</strong> 共有5列');
        expect(html).toMatch(/<ul[^>]*>[\s\S]*<\/ul>/);

        const inlineInList = '- 计算：$$a\n+ b$$，得到 $c$。';
        const inlineListHtml = renderToStaticMarkup(<MarkdownRenderer content={inlineInList} />);
        expect(inlineListHtml).not.toContain('katex-error');
        expect(inlineListHtml).not.toContain('$$');
        expect(inlineListHtml).toMatch(/<ul[^>]*>[\s\S]*<li[^>]*>[\s\S]*katex-display[\s\S]*<\/li>[\s\S]*<\/ul>/);

        const blockquote = '> 推导：\n> $$\n> a + b\n> = c\n> $$\n> 完成。';
        const quoteHtml = renderToStaticMarkup(<MarkdownRenderer content={blockquote} />);
        expect(quoteHtml).not.toContain('katex-error');
        expect(quoteHtml).not.toContain('$$');
        expect(quoteHtml).toMatch(/<blockquote[^>]*>[\s\S]*katex-display[\s\S]*完成。[\s\S]*<\/blockquote>/);
    });
});

// 原 /latex-test 调试页中的典型答案格式
describe('常见答案格式的公式渲染', () => {
    it.each([
        ['行内公式', '(1) $a = -12$, $b = 8$, $c = 16$ (2) $t = 12$ (3) $M = \\frac{72}{11}$', 5],
        ['独立公式', '答案:\n\n$$M = \\frac{72}{11}$$', 1],
        ['行内与段落混合', '解:\n\n(1) $a = -12, b = 8, c = 16$\n\n(2) 当 $t = 12$ 时\n\n(3) $M = \\frac{72}{11}$', 3],
        ['行内与独立公式混合', '二次函数: $y = ax^2 + bx + c$\n\n求根公式: $$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$$', 2],
    ])('%s', (_name, content, count) => {
        expect(countFormulas(content)).toBe(count);
    });
});

describe('代码渲染', () => {
    it('行内代码保持在段落中，不使用代码块样式', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'行内 `x + 1` 代码'} />);
        expect(html).toMatch(/<p[^>]*>行内 <code class="bg-muted px-1.5[^"]*">x \+ 1<\/code> 代码<\/p>/);
        expect(html).not.toContain('<code class="block');
    });

    it('代码块由 pre 提供块级样式', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'```\nblock\n```'} />);
        expect(html).toMatch(/<pre class="bg-muted p-4[^"]*"><code[^>]*>block\n<\/code><\/pre>/);
    });

    it('加粗与行内代码继承外层文字颜色，不在深色系统下的白底打印区变成浅色字', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'**重点**与`代码`'} />);
        expect(html).toContain('<strong class="font-bold">重点</strong>');
        expect(html).not.toContain('text-foreground');
    });

    it('选择题选项自动另起一行，不紧接在题干后面', () => {
        const inlineHtml = renderToStaticMarkup(
            <MarkdownRenderer content={'计算 $2+3$ 的值（ ） A. 4  B. 5  C. 6  D. 7'} />,
        );
        expect(inlineHtml).toMatch(/的值（ ）<\/p>\s*<p[^>]*>A\. 4/);

        const noSpaceHtml = renderToStaticMarkup(
            <MarkdownRenderer content={'下列正确的是（ ）A．1 B．2 C．3 D．4'} />,
        );
        expect(noSpaceHtml).toMatch(/正确的是（ ）<\/p>\s*<p[^>]*>A．1/);

        const newlineHtml = renderToStaticMarkup(
            <MarkdownRenderer content={'下列哪个数是质数？（ ）\nA. 4\nB. 6\nC. 7\nD. 9'} />,
        );
        expect(newlineHtml).toMatch(/是质数？（ ）<\/p>\s*<p[^>]*>A\. 4<\/p>\s*<p[^>]*>B\. 6/);

        // 非选择题中的几何点名 A、B、C 不被错误断行
        const geometryHtml = renderToStaticMarkup(
            <MarkdownRenderer content={'已知 A、B、C 三点共线，求证：AB+BC=AC。'} />,
        );
        expect(geometryHtml).toMatch(/<p[^>]*>已知 A、B、C 三点共线，求证：AB\+BC=AC。<\/p>/);
    });
});

describe('作答横线', () => {
    it('单独成行的下划线渲染为留出书写高度的作答横线，--- 仍是普通分隔线', () => {
        const html = renderToStaticMarkup(<MarkdownRenderer content={'1. 我每天七点起床。\n____\n\n---'} />);
        const lines = [...html.matchAll(/<hr class="([^"]*)"/g)].map((m) => m[1]);
        expect(lines).toHaveLength(2);
        expect(lines[0]).toContain('writing-line');
        expect(lines[1]).not.toContain('writing-line');
    });
});

describe('填空下划线渲染', () => {
    it('带括号与不带括号的多处连续下划线均原样保留，不触发加粗', () => {
        const withParens = '一个平行四边形沿（____）剪开，可以得到两个（____）的三角形。所以两个（____）的三角形可以拼成一个平行四边形。';
        const html1 = renderToStaticMarkup(<MarkdownRenderer content={withParens} />);
        expect(html1).not.toContain('<strong');
        expect(html1.match(/（____）/g)).toHaveLength(3);

        const withoutParens = '____的四边形叫做平行四边形。平行四边形的特征有____、____、____和____。伸缩门利用的就是平行四边形____的特点。';
        const html2 = renderToStaticMarkup(<MarkdownRenderer content={withoutParens} />);
        expect(html2).not.toContain('<strong');
        expect(html2.match(/____/g)).toHaveLength(6);
    });

    it('保留代码块内下划线、数学公式下标与常规双下划线加粗', () => {
        const codeAndMath = '变量名 `foo____bar` 和公式 $a_{1}$ 与 __重点__';
        const html = renderToStaticMarkup(<MarkdownRenderer content={codeAndMath} />);
        expect(html).toContain('foo____bar');
        expect(html).not.toContain('\\_');
        expect(countFormulas(codeAndMath)).toBe(1);
        expect(html).toContain('<strong class="font-bold">重点</strong>');
    });
});
