/** 推理模型输出的  thinking / <thinking> 思考块，解析前先剥离 */
export function stripThinkingTags(text: string): string {
    return text.replace(/<(think|thinking)\b[^>]*>[\s\S]*?<\/\1>/gi, '').trim();
}

/**
 * 模型常在 JSON 字符串里写单反斜杠 LaTeX（\frac、\theta、\sqrt），
 * JSON.parse 会把 \f、\t、\b、\n、\r 当作控制字符吞掉，其他 \字母 则直接报非法转义。
 * 修复只处理字符串内的单反斜杠：常见 LaTeX 命令改为双反斜杠，非法转义同样转义，
 * 合法 JSON 转义（\"、\\、\/、\b、\f、\n、\r、\t、\uXXXX）保持原样。
 */
const LATEX_COMMANDS = [
    'varepsilon', 'vartheta', 'varphi', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Sigma', 'Upsilon', 'Omega',
    'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu',
    'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
    'dfrac', 'tfrac', 'frac', 'sqrt', 'root', 'sum', 'prod', 'int', 'iint', 'oint', 'lim', 'infty', 'partial',
    'nabla', 'neq', 'leq', 'geq', 'times', 'cdot', 'div', 'pm', 'mp', 'left', 'right', 'begin', 'end',
    'overline', 'underline', 'widehat', 'hat', 'vec', 'bar', 'mathrm', 'mathbf', 'mathit', 'mathcal', 'mathbb',
    'mathfrak', 'mathsf', 'mathtt', 'text', 'textrm', 'textbf', 'textit', 'operatorname', 'log', 'ln', 'lg', 'sin',
    'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'exp', 'det', 'dim',
    'ker', 'deg', 'gcd', 'max', 'min', 'sup', 'inf', 'arg', 'mod', 'bmod', 'pmod', 'approx', 'sim', 'simeq', 'cong',
    'equiv', 'propto', 'ell', 'hbar', 'prime', 'circ', 'angle', 'boxed', 'fbox', 'color', 'textcolor', 'colorbox',
    'binom', 'choose', 'brace', 'brack', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'array', 'cases', 'align',
    'aligned', 'gather', 'split', 'stackrel', 'underset', 'overset', 'underbrace', 'overbrace', 'overrightarrow',
    'overleftarrow', 'newline', 'cr', 'hline', 'multicolumn', 'multirow', 'rule', 'label', 'ref', 'eqref', 'tag',
    'space', 'quad', 'qquad', 'dots', 'ldots', 'cdots', 'vdots', 'ddots', 'ast', 'star', 'bullet', 'oplus',
    'otimes', 'cup', 'cap', 'subset', 'supset', 'in', 'notin', 'forall', 'exists', 'neg', 'land', 'lor', 'implies',
    'iff', 'mapsto', 'to', 'gets',
] as const;

const LATEX_ESCAPE = new RegExp(`(?<!\\\\)\\\\(${LATEX_COMMANDS.join('|')})\\b`, 'g');
const INVALID_LETTER_ESCAPE = /(?<!\\)\\([a-zA-Z])/g;
const INVALID_UNICODE_ESCAPE = /(?<!\\)\\u(?![0-9a-fA-F]{4})/g;

export function repairJsonEscapes(text: string): string {
    return text
        .replace(LATEX_ESCAPE, '\\\\$1')
        .replace(INVALID_UNICODE_ESCAPE, '\\\\u')
        .replace(INVALID_LETTER_ESCAPE, (match, letter: string) => ('bfnrt'.includes(letter) ? match : `\\\\${letter}`));
}

function parseCandidate(candidate: string): unknown {
    // 先修复单反斜杠 LaTeX：\f、\t、\b、\r、\n 是合法 JSON 转义，直接 parse 会被静默吞成控制字符
    const repaired = repairJsonEscapes(candidate);
    try {
        return JSON.parse(repaired);
    } catch (error) {
        if (repaired === candidate) throw error;
        return JSON.parse(candidate);
    }
}

/** 按 JSON 对象或数组的外层括号截取，再回退到代码块内容；截取失败时逐个尝试 */
function outermostCandidates(text: string, start: '{' | '[', end: '}' | ']'): string[] {
    const candidates: string[] = [];
    const open = text.indexOf(start);
    const close = text.lastIndexOf(end);
    if (open !== -1 && close > open) candidates.push(text.slice(open, close + 1));
    const block = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (block) candidates.push(block[1].trim());
    return candidates;
}

/**
 * 从 AI 文本回复中提取 JSON 对象：兼容 markdown 代码块、前后多余文字、字段内嵌代码块与推理思考块。
 * 优先取最外层 {...}（字段内的 ``` 不会提前截断），解析失败时修复单反斜杠 LaTeX 后重试。
 */
export function extractJsonObject(text: string): unknown {
    const cleaned = stripThinkingTags(text);
    const candidates = outermostCandidates(cleaned, '{', '}');
    if (candidates.length === 0) throw new SyntaxError('AI_RESPONSE_ERROR: no JSON object in reply');
    for (const candidate of candidates) {
        try {
            return parseCandidate(candidate);
        } catch {
            // 继续尝试下一个候选
        }
    }
    throw new SyntaxError('AI_RESPONSE_ERROR: invalid JSON object in reply');
}

/**
 * 从 AI 文本回复或已存字段中提取 JSON 值（对象或数组）。
 * 按最外层括号的起点选择对象/数组，兼容小问数组与含小问数组的对象。
 */
export function parseJsonValue(text: string): unknown {
    const cleaned = stripThinkingTags(text);
    const objectOpen = cleaned.indexOf('{');
    const arrayOpen = cleaned.indexOf('[');
    const objectClose = cleaned.lastIndexOf('}');
    const arrayClose = cleaned.lastIndexOf(']');
    const outer: Array<{ start: number; candidate: string }> = [];
    if (objectOpen !== -1 && objectClose > objectOpen) {
        outer.push({ start: objectOpen, candidate: cleaned.slice(objectOpen, objectClose + 1) });
    }
    if (arrayOpen !== -1 && arrayClose > arrayOpen) {
        outer.push({ start: arrayOpen, candidate: cleaned.slice(arrayOpen, arrayClose + 1) });
    }
    outer.sort((left, right) => left.start - right.start);
    const candidates = outer.map((entry) => entry.candidate);
    const block = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (block) candidates.push(block[1].trim());
    for (const candidate of candidates) {
        try {
            return parseCandidate(candidate);
        } catch {
            // 继续尝试下一个候选
        }
    }
    throw new SyntaxError('AI_RESPONSE_ERROR: invalid JSON value in reply');
}
