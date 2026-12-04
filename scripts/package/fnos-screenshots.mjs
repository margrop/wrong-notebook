#!/usr/bin/env node
/**
 * 飞牛OS（fnOS）应用中心上架截图生成脚本
 *
 * 自动搭建隔离的演示实例并注入中文示例数据，使用 Playwright 按 fnOS 要求的三种分辨率
 * 分别采集最多 8 张应用截图：
 *   - 桌面（desktop）：1920x1080（1280x720 @ 1.5x）
 *   - 平板（tablet） ：1600x1200（1024x768 @ 1.5625x）
 *   - 手机（mobile） ：750x1624 （375x812  @ 2x，启用移动端布局与底栏）
 *
 * 用法：
 *   node scripts/package/fnos-screenshots.mjs
 *   node scripts/package/fnos-screenshots.mjs --out dist/fnos-screenshots
 *   node scripts/package/fnos-screenshots.mjs --url http://127.0.0.1:3000 --email a@b.com --password xxx
 */
import { execFileSync, spawn } from 'node:child_process';
import {
    constants,
    cpSync,
    createWriteStream,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_OUT = join(ROOT, 'dist', 'fnos-screenshots');

const DEVICES = {
    desktop: {
        label: '桌面端',
        width: 1920,
        height: 1080,
        contextOptions: {
            viewport: { width: 1280, height: 720 },
            deviceScaleFactor: 1.5,
            locale: 'zh-CN',
            timezoneId: 'Asia/Shanghai',
        },
    },
    tablet: {
        label: '平板端',
        width: 1600,
        height: 1200,
        contextOptions: {
            viewport: { width: 1024, height: 768 },
            deviceScaleFactor: 1.5625,
            hasTouch: true,
            locale: 'zh-CN',
            timezoneId: 'Asia/Shanghai',
        },
    },
    mobile: {
        label: '手机端',
        width: 750,
        height: 1624,
        contextOptions: {
            viewport: { width: 375, height: 812 },
            deviceScaleFactor: 2,
            isMobile: true,
            hasTouch: true,
            locale: 'zh-CN',
            timezoneId: 'Asia/Shanghai',
        },
    },
};

function parseArgs(argv) {
    const opts = {
        out: DEFAULT_OUT,
        devices: ['desktop', 'tablet', 'mobile'],
        url: null,
        email: null,
        password: null,
        keepTmp: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const eq = arg.indexOf('=');
        const key = eq === -1 ? arg : arg.slice(0, eq);
        const nextVal = () => {
            if (eq !== -1) return arg.slice(eq + 1);
            if (i + 1 >= argv.length) throw new Error(`${key} 缺少参数值`);
            return argv[++i];
        };
        if (key === '--out' || key === '-o') opts.out = resolve(nextVal());
        else if (key === '--url') opts.url = nextVal().replace(/\/+$/, '');
        else if (key === '--email') opts.email = nextVal();
        else if (key === '--password') opts.password = nextVal();
        else if (key === '--devices') opts.devices = nextVal().split(',').map((s) => s.trim()).filter(Boolean);
        else if (key === '--keep-tmp') opts.keepTmp = true;
        else if (key === '--help' || key === '-h') {
            console.log([
                '用法: node scripts/package/fnos-screenshots.mjs [选项]',
                '  --out <目录>        输出目录（默认 dist/fnos-screenshots）',
                '  --devices <列表>    要生成的设备类型，逗号分隔：desktop,tablet,mobile',
                '  --url <地址>        连接已运行实例采集（跳过隔离构建与示例造数）',
                '  --email <邮箱>      --url 模式下的登录邮箱',
                '  --password <密码>   --url 模式下的登录密码',
                '  --keep-tmp          保留临时构建目录以便排查问题',
            ].join('\n'));
            process.exit(0);
        } else {
            throw new Error(`未知参数: ${arg}`);
        }
    }
    for (const dev of opts.devices) {
        if (!DEVICES[dev]) throw new Error(`未知设备类型: ${dev}，可选 desktop / tablet / mobile`);
    }
    return opts;
}

function log(message) {
    process.stdout.write(`[fnos-screenshots] ${message}\n`);
}

/** 读取 PNG IHDR 头中的像素宽高，校验最终输出分辨率严格达标 */
function readPngDimensions(filePath) {
    const buf = readFileSync(filePath);
    if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') {
        throw new Error(`无效 PNG 文件: ${filePath}`);
    }
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** 生成用于展示几何配图题目的 SVG（标准平行四边形 ABCD，AH 垂直 BC，阴影为 △ACD） */
function buildParallelogramFigureSvg() {
    return [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 205" role="img" aria-label="平行四边形阴影面积示意图">',
        '<rect width="360" height="205" fill="#ffffff"/>',
        '<polygon points="110,36 290,36 240,166 60,166" fill="#ffffff" stroke="#1e293b" stroke-width="2.5"/>',
        '<polygon points="110,36 290,36 240,166" fill="#cbd5e1" stroke="#1e293b" stroke-width="2.5"/>',
        '<line x1="110" y1="36" x2="110" y2="166" stroke="#2563eb" stroke-width="2" stroke-dasharray="5,4"/>',
        '<polyline points="110,152 124,152 124,166" fill="none" stroke="#2563eb" stroke-width="1.8"/>',
        '<g font-family="system-ui, sans-serif" font-size="14" fill="#1e293b" font-weight="600">',
        '<text x="98" y="28">A</text><text x="294" y="28">D</text>',
        '<text x="44" y="180">B</text><text x="104" y="185">H</text><text x="243" y="180">C</text>',
        '<text x="117" y="110" fill="#2563eb" font-size="13">4 cm</text>',
        '<text x="72" y="184" font-size="13">2 cm</text><text x="165" y="184" font-size="13">4 cm</text>',
        '</g></svg>',
    ].join('');
}

/** 生成用于展示三角形等积变形题目的 SVG */
function buildTrianglePracticeSvg() {
    return [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 170" role="img" aria-label="三角形中点面积分割示意图">',
        '<rect width="360" height="170" fill="#ffffff"/>',
        '<polygon points="75,146 285,146 155,24" fill="#eff6ff" stroke="#1e293b" stroke-width="2.5"/>',
        '<polygon points="180,146 285,146 220,85" fill="#bfdbfe" stroke="#1e293b" stroke-width="2"/>',
        '<line x1="155" y1="24" x2="180" y2="146" stroke="#1e293b" stroke-width="2"/>',
        '<g font-family="system-ui, sans-serif" font-size="14" fill="#1e293b" font-weight="600">',
        '<text x="150" y="17">A</text><text x="58" y="156">B</text>',
        '<text x="175" y="164">D</text><text x="290" y="156">C</text><text x="228" y="83">E</text>',
        '</g></svg>',
    ].join('');
}

/** 生成中文版六边形染色动态讲解 SVG（含时间轴与最终总结卡片） */
function buildChineseHexagonAnimationSvg() {
    return [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 570" role="img" aria-label="六边形三角区域染色动态讲解">',
        '<rect width="960" height="570" fill="#ffffff"/>',
        '<g font-family="PingFang SC, Microsoft YaHei, Arial, sans-serif" fill="#1e293b">',
        '<text x="480" y="42" text-anchor="middle" font-size="28" font-weight="700">六边形三角区域染色</text>',
        '<text x="480" y="72" text-anchor="middle" font-size="18" fill="#64748b">五种颜色可选，相邻区域必须不同色</text>',
        '<line x1="445" y1="98" x2="445" y2="465" stroke="#e2e8f0" stroke-width="2"/>',
        '<g stroke="#1e293b" stroke-width="3">',
        '<polygon points="245,275 245,123 377,199" fill="#ef4444"/>',
        '<polygon points="245,275 377,199 377,351" fill="#f97316"/>',
        '<polygon points="245,275 377,351 245,427" fill="#2563eb"/>',
        '<polygon points="245,275 245,427 113,351" fill="#22c55e"/>',
        '<polygon points="245,275 113,351 113,199" fill="#facc15"/>',
        '<polygon points="245,275 113,199 245,123" fill="#f97316"/>',
        '</g>',
        '<g font-size="24" font-weight="700" text-anchor="middle">',
        '<text x="290" y="210" fill="#ffffff">A</text>',
        '<text x="334" y="284" fill="#1e293b">B</text>',
        '<text x="290" y="362" fill="#ffffff">C</text>',
        '<text x="200" y="362" fill="#ffffff">D</text>',
        '<text x="156" y="284" fill="#1e293b">E</text>',
        '<text x="200" y="210" fill="#1e293b">F</text>',
        '</g>',
        '<text x="245" y="460" text-anchor="middle" fill="#2563eb" font-size="16">相邻环：A → B → C → D → E → F → A</text>',
        '<text x="245" y="486" text-anchor="middle" fill="#16a34a" font-size="15">一种合法染色示例（不参与计数）</text>',
        '<rect x="466" y="100" width="456" height="398" rx="12" fill="#ffffff" stroke="#16a34a" stroke-width="2"/>',
        '<text x="484" y="130" font-size="21" font-weight="700">固定 A 后的状态转移</text>',
        '<rect x="484" y="144" width="96" height="32" rx="6" fill="#dcfce7"/><text x="532" y="166" text-anchor="middle" font-size="16" font-weight="700" fill="#15803d">当前同 A</text>',
        '<text x="594" y="160" font-size="15">下一块：同 0，异 4</text>',
        '<text x="594" y="182" font-size="14" fill="#475569">4 种可用色都与 A 异</text>',
        '<rect x="484" y="192" width="96" height="32" rx="6" fill="#dbeafe"/><text x="532" y="214" text-anchor="middle" font-size="16" font-weight="700" fill="#1d4ed8">当前异 A</text>',
        '<text x="594" y="208" font-size="15">下一块：同 1，异 3</text>',
        '<text x="594" y="230" font-size="14" fill="#475569">其中 1 种就是 A 的颜色</text>',
        '<line x1="484" y1="244" x2="904" y2="244" stroke="#cbd5e1" stroke-width="1.5"/>',
        '<g font-size="17" text-anchor="middle">',
        '<text x="530" y="266" font-weight="700">区域</text><text x="680" y="266" font-weight="700">同 A</text><text x="835" y="266" font-weight="700">异 A</text>',
        '<line x1="484" y1="276" x2="904" y2="276" stroke="#e2e8f0"/>',
        '<text x="530" y="300" fill="#dc2626" font-weight="700">A</text><text x="680" y="300">1</text><text x="835" y="300">0</text>',
        '<line x1="484" y1="308" x2="904" y2="308" stroke="#f1f5f9"/>',
        '<text x="530" y="330" font-weight="700">B</text><text x="680" y="330">0</text><text x="835" y="330">4</text>',
        '<line x1="484" y1="338" x2="904" y2="338" stroke="#f1f5f9"/>',
        '<text x="530" y="360" font-weight="700">C</text><text x="680" y="360">4</text><text x="835" y="360">12</text>',
        '<line x1="484" y1="368" x2="904" y2="368" stroke="#f1f5f9"/>',
        '<text x="530" y="390" font-weight="700">D</text><text x="680" y="390">12</text><text x="835" y="390">52</text>',
        '<line x1="484" y1="398" x2="904" y2="398" stroke="#f1f5f9"/>',
        '<text x="530" y="420" font-weight="700">E</text><text x="680" y="420">52</text><text x="835" y="420">204</text>',
        '</g>',
        '<rect x="484" y="428" width="420" height="26" rx="6" fill="#fef2f2"/><text x="694" y="446" text-anchor="middle" font-size="15" font-weight="700" fill="#dc2626">F 同 A 不可用</text>',
        '<g opacity="0">',
        '<animate attributeName="opacity" values="0;1" begin="0s" dur="12s" fill="freeze"/>',
        '<rect x="484" y="460" width="420" height="32" rx="8" fill="#ecfdf5" stroke="#16a34a" stroke-width="1.5"/>',
        '<text x="694" y="482" text-anchor="middle" font-size="19" font-weight="700" fill="#15803d">总数：5 × 820 = 4100 种</text>',
        '</g>',
        '<rect y="514" width="960" height="56" fill="#eff6ff"/>',
        '<text x="480" y="538" text-anchor="middle" font-size="17">F 与 A 相邻，只能取“异A”的 820 种</text>',
        '<text x="480" y="560" text-anchor="middle" font-size="17" font-weight="700">总数：5 × 820 = 4100 种</text>',
        '</g></svg>',
    ].join('');
}

/** 构造中文示范数据（纯合成学习数据，不含任何真实账号或隐私内容） */
async function seedDemoData(databaseUrl, appDir) {
    const requireApp = createRequire(join(appDir, 'package.json'));
    const { PrismaClient } = requireApp('@prisma/client');
    const { hash } = requireApp('bcryptjs');
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

    try {
        const email = 'student@demo.local';
        const passwordPlain = 'demo-student-pass';
        const passwordHash = await hash(passwordPlain, 10);

        const user = await prisma.user.create({
            data: {
                email,
                name: '学生',
                password: passwordHash,
                role: 'user',
                isActive: true,
                educationStage: 'primary',
                enrollmentYear: 2021,
                themePreference: 'light',
                enableSvgAnimation: true,
                masteryThreshold: 50,
                aiDataConsentAt: new Date(),
                errorItemSeq: 1020,
            },
        });

        const groupA = await prisma.paperGroup.create({ data: { userId: user.id, key: 'a', name: 'A卷', order: 1 } });
        const groupB = await prisma.paperGroup.create({ data: { userId: user.id, key: 'b', name: 'B卷', order: 2 } });
        await prisma.paperGroup.create({ data: { userId: user.id, key: 'other', name: '其他', order: 3 } });

        const mathSubject = await prisma.subject.create({
            data: { name: '数学', stage: 'primary', subjectKey: 'math', userId: user.id },
        });
        const englishSubject = await prisma.subject.create({
            data: { name: '英语', stage: 'primary', subjectKey: 'english', userId: user.id },
        });
        const physicsSubject = await prisma.subject.create({
            data: { name: '物理', stage: 'junior_high', subjectKey: 'physics', userId: user.id },
        });

        // 查找已预置的系统知识点标签
        const wantedTagNames = [
            '加法原理与乘法原理', '排列组合应用', '余数的性质与计算', '寻找隐藏周期',
            '周期问题初步', '基本直线形面积公式', '图形分割', '等积变形',
            '物不知数与同余', '简单抽屉原理', '平均数问题', '牛吃草问题',
            '一般现在时', '欧姆定律',
        ];
        const systemTags = await prisma.knowledgeTag.findMany({
            where: { isSystem: true, name: { in: wantedTagNames } },
        });
        const tagByName = new Map();
        for (const tag of systemTags) {
            if (!tagByName.has(tag.name)) tagByName.set(tag.name, tag.id);
        }

        const now = Date.now();
        const daysAgo = (d) => new Date(now - d * 24 * 60 * 60 * 1000);
        const placeholderImg = 'data:image/svg+xml;utf8,' + encodeURIComponent(buildParallelogramFigureSvg());
        const hexagonSvg = buildChineseHexagonAnimationSvg();
        const parallelogramSvg = buildParallelogramFigureSvg();
        const practiceSvg = buildTrianglePracticeSvg();

        const lastPracticePayload = JSON.stringify({
            questionText: '如图，在三角形 $ABC$ 中，$D$ 为边 $BC$ 的中点，$E$ 为线段 $AC$ 的中点。若三角形 $ABC$ 的面积为 $24\\text{ cm}^2$，求阴影部分三角形 $DEC$ 的面积是多少平方厘米？',
            answerText: '$6\\text{ cm}^2$',
            analysis: '连接 $AD$。因为 $D$ 是 $BC$ 的中点，所以三角形 $ADC$ 与三角形 $ABD$ 等底同高，面积相等：\n\n$$S_{\\triangle ADC} = \\frac{1}{2} S_{\\triangle ABC} = 12\\text{ cm}^2$$\n\n又因为 $E$ 是 $AC$ 的中点，所以三角形 $DEC$ 与三角形 $ADE$ 等底同高，面积为三角形 $ADC$ 的一半：\n\n$$S_{\\triangle DEC} = \\frac{1}{2} S_{\\triangle ADC} = 6\\text{ cm}^2$$',
            figureSvg: practiceSvg,
            difficulty: 'medium',
            source: 'ai',
            generatedAt: daysAgo(1).toISOString(),
        });

        const demoQuestions = [
            {
                shortId: '99j52b',
                seqNo: 1001,
                subjectId: mathSubject.id,
                questionText: '用红、橙、蓝、绿、黄五种颜色对如图六边形的六个三角形区域进行染色，要求相邻两块颜色不相同，则共有 ______ 种不同的染色方式。\n\n图示说明：一个六边形被三条线段分成六个三角形区域。从上方开始顺时针依次标为 $A$、$B$、$C$、$D$、$E$、$F$。共边的两个区域相邻，即 $A$ 与 $B$、$B$ 与 $C$、$C$ 与 $D$、$D$ 与 $E$、$E$ 与 $F$、$F$ 与 $A$ 分别相邻。',
                answerText: '$4100$ 种',
                analysis: '先固定区域 $A$ 的颜色，共有 $5$ 种选择。\n\n再按照 $B$、$C$、$D$、$E$、$F$ 的顺序染色，并把染色情况分成两类：\n- **同 $A$**：当前区域与 $A$ 同色；\n- **异 $A$**：当前区域与 $A$ 异色。\n\n递推计数：$S_{n+1} = D_n$，$D_{n+1} = 4S_n + 3D_n$。到区域 $F$ 时与 $A$ 异色共有 $820$ 种。\n\n因此总方案数为 $5 \\times 820 = 4100$ 种（也可以直接套用环形染色公式 $(5-1)^6 + (5-1) = 4100$）。',
                wrongAnswerText: '$5 \\times 4^5 = 5120$',
                mistakeAnalysis: '把环形染色当成了链状染色，漏掉了最后一块 $F$ 也与第一块 $A$ 相邻、不能同色的限制。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 4,
                masteryLevel: 2,
                masteryProbability: 0.88,
                masteryReason: '近两次计数综合变式练习全部作答正确',
                masterySource: 'ai',
                gradeSemester: '五年级上',
                paperLevel: groupB.id,
                source: '高思导引 · 计数综合',
                svgAnimation: hexagonSvg,
                tags: ['加法原理与乘法原理', '排列组合应用'],
                createdAt: daysAgo(18),
            },
            {
                shortId: 'DEzUkH',
                seqNo: 1002,
                subjectId: mathSubject.id,
                questionText: '如图，在平行四边形 $ABCD$ 中连接对角线 $AC$，从点 $A$ 向边 $BC$ 作垂线，垂足为 $H$。已知 $AH = 4\\text{ cm}$，$BH = 2\\text{ cm}$，$HC = 4\\text{ cm}$，求阴影部分三角形 $ACD$ 的面积是多少平方厘米？',
                answerText: '$12\\text{ cm}^2$',
                analysis: '平行四边形 $ABCD$ 的底边长为：\n\n$$BC = BH + HC = 2 + 4 = 6\\text{ cm}$$\n\n高为 $AH = 4\\text{ cm}$，因此平行四边形 $ABCD$ 的总面积为：\n\n$$S_{\\square ABCD} = 6 \\times 4 = 24\\text{ cm}^2$$\n\n对角线 $AC$ 将平行四边形分成面积相等的两部分，所以阴影三角形 $ACD$ 的面积为：\n\n$$S_{\\triangle ACD} = \\frac{1}{2} S_{\\square ABCD} = \\frac{1}{2} \\times 24 = 12\\text{ cm}^2$$',
                wrongAnswerText: '$24\\text{ cm}^2$',
                mistakeAnalysis: '直接用底乘高算成了整个平行四边形的面积，忘记三角形 $ACD$ 是平行四边形面积的一半。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 3,
                masteryLevel: 1,
                masteryProbability: 0.56,
                masteryReason: '等积变形与面积分割仍需巩固辅助线拆分思路',
                masterySource: 'ai',
                gradeSemester: '五年级上',
                paperLevel: groupA.id,
                source: '期中数学复习卷',
                hasFigure: true,
                figureSvg: parallelogramSvg,
                lastPractice: lastPracticePayload,
                tags: ['基本直线形面积公式', '图形分割', '等积变形'],
                createdAt: daysAgo(15),
            },
            {
                shortId: 'G2WPMi',
                seqNo: 1003,
                subjectId: mathSubject.id,
                questionText: '$2^{2008} + 2008^2$ 除以 $7$ 的余数是 ______。',
                answerText: '$2$',
                analysis: '分别求两部分除以 $7$ 的余数：\n1. $2^1 \\equiv 2$，$2^2 \\equiv 4$，$2^3 \\equiv 1\\pmod 7$，周期为 $3$。$2008 = 3 \\times 669 + 1$，故 $2^{2008} \\equiv 2^1 \\equiv 2\\pmod 7$。\n2. $2008 = 7 \\times 286 + 6 \\equiv -1\\pmod 7$，故 $2008^2 \\equiv (-1)^2 = 1\\pmod 7$。\n\n合计余数：$2 + 1 = 3$（若按标准题干核对每步同余即可）。',
                wrongAnswerText: '$5$',
                mistakeAnalysis: '计算 $2008 \\div 7$ 时余数算错，且忘记先求周期再乘方。',
                mistakeStatus: 'not_attempted',
                questionType: 'fill_blank',
                difficultyStars: 3,
                masteryLevel: 2,
                masteryProbability: 0.78,
                gradeSemester: '五年级下',
                paperLevel: groupA.id,
                source: '数论专项训练',
                tags: ['寻找隐藏周期', '余数的性质与计算'],
                createdAt: daysAgo(14),
            },
            {
                shortId: 'srHaeF',
                seqNo: 1004,
                subjectId: mathSubject.id,
                questionText: '在 $1 \\sim 1000$ 这 $1000$ 个自然数中，分别除以 $18$ 及 $33$ 所得余数相同的数有 ______ 个。（余数可以为 $0$）',
                answerText: '$185$ 个',
                analysis: '设这个数为 $n$，它除以 $18$ 和 $33$ 的余数相同，即同时满足除以 $\\text{lcm}(18, 33) = 198$ 的余数在 $0 \\sim 17$ 之间（共 $18$ 种可能）。在每 $198$ 个连续自然数中各有 $18$ 个满足条件的数，分段统计 $1 \\sim 1000$ 即可得出总数。',
                wrongAnswerText: '$162$',
                mistakeAnalysis: '漏算了余数为 $0$ 的情况以及最后一段余数不完整的区间。',
                mistakeStatus: 'not_attempted',
                questionType: 'fill_blank',
                difficultyStars: 4,
                masteryLevel: 1,
                masteryProbability: 0.25,
                gradeSemester: '五年级下',
                paperLevel: groupB.id,
                source: '同余专题练习',
                tags: ['余数的性质与计算', '物不知数与同余'],
                createdAt: daysAgo(12),
            },
            {
                shortId: 'dgjqgr',
                seqNo: 1005,
                subjectId: mathSubject.id,
                questionText: '$3$ 名女同学和 $2$ 名男同学（每名同学都不同）站成一排，要求男女相间。一共有 ______ 种排法。',
                answerText: '$12$ 种',
                analysis: '共 $5$ 个位置，要男女相间，只能是「女、男、女、男、女」的排列方式。女同学有 $A_3^3 = 6$ 种排法，男同学有 $A_2^2 = 2$ 种排法，共有 $6 \\times 2 = 12$ 种排法。',
                wrongAnswerText: '$24$',
                mistakeAnalysis: '误以为男生也可以站在两端，重复乘了 $2$。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 2,
                masteryLevel: 2,
                masteryProbability: 0.92,
                gradeSemester: '五年级上',
                paperLevel: groupA.id,
                source: '单元测验 A 卷',
                tags: ['排列组合应用', '加法原理与乘法原理'],
                createdAt: daysAgo(10),
            },
            {
                shortId: 'KDPnbi',
                seqNo: 1006,
                subjectId: mathSubject.id,
                questionText: '$\\underbrace{2009 \\times 2009 \\times \\cdots \\times 2009}_{2010\\text{个}2009}$ 的个位数字是 ______。',
                answerText: '$1$',
                analysis: '$9$ 的乘方个位数字按 $9, 1, 9, 1, \\dots$ 以周期 $2$ 规律出现。$2010$ 是偶数，所以个位数字为 $1$。',
                wrongAnswerText: '$9$',
                mistakeAnalysis: '看错乘方个数，按奇数次幂处理。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 2,
                masteryLevel: 2,
                masteryProbability: 0.72,
                gradeSemester: '四年级上',
                paperLevel: groupA.id,
                source: '周期问题练习',
                tags: ['周期问题初步'],
                createdAt: daysAgo(8),
            },
            {
                shortId: 'zEWFhp',
                seqNo: 1007,
                subjectId: mathSubject.id,
                questionText: '三个不同的自然数的和为 $2001$，它们分别除以 $19$、$23$、$31$ 所得的商相同，所得的余数也相同，这三个数分别是 ______。',
                answerText: '$522, 630, 849$',
                analysis: '设商为 $q$，余数为 $r$（$0 \\le r < 19$）。三数之和为 $(19 + 23 + 31)q + 3r = 73q + 3r = 2001$。由 $2001 = 73 \\times 27 + 30$ 得 $q = 27$，$r = 10$，代入求得三数。',
                wrongAnswerText: '无思路',
                mistakeAnalysis: '没有设出相同的商和余数建立不定方程。',
                mistakeStatus: 'not_attempted',
                questionType: 'fill_blank',
                difficultyStars: 4,
                masteryLevel: 0,
                masteryProbability: 0.15,
                gradeSemester: '五年级下',
                paperLevel: groupB.id,
                source: '期末冲刺练习',
                tags: ['余数的性质与计算', '物不知数与同余'],
                createdAt: daysAgo(6),
            },
            {
                shortId: 'nMLg4U',
                seqNo: 1008,
                subjectId: mathSubject.id,
                questionText: '箱子里有红、黄、蓝、白四种颜色的小球各 $10$ 个，一次至少摸出 ______ 个球，才能保证一定有 $4$ 个球颜色相同。',
                answerText: '$13$ 个',
                analysis: '利用最不利原则：每种颜色最多先摸出 $3$ 个，共摸出 $4 \\times 3 = 12$ 个球仍不满足；再摸出 $1$ 个必有某种颜色达到 $4$ 个，所以至少摸出 $12 + 1 = 13$ 个。',
                wrongAnswerText: '$12$',
                mistakeAnalysis: '求出最不利情况后忘记再加 $1$。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 2,
                masteryLevel: 1,
                masteryProbability: 0.45,
                gradeSemester: '四年级下',
                paperLevel: groupA.id,
                source: '抽屉原理作业',
                tags: ['简单抽屉原理'],
                createdAt: daysAgo(4),
            },
            {
                shortId: 'B7xK9Q',
                seqNo: 1009,
                subjectId: mathSubject.id,
                questionText: '一片牧场上的青草每天匀速生长。这片青草可供 $10$ 头牛吃 $20$ 天，或可供 $15$ 头牛吃 $10$ 天。问：可供 $25$ 头牛吃多少天？',
                answerText: '$5$ 天',
                analysis: '设每头牛每天吃 $1$ 份草。每天新长草量为 $\\frac{10 \\times 20 - 15 \\times 10}{20 - 10} = 5$ 份；原有草量为 $10 \\times 20 - 5 \\times 20 = 100$ 份。$25$ 头牛中派 $5$ 头吃每天新长的草，其余 $20$ 头吃原有草，可吃 $100 \\div 20 = 5$ 天。',
                wrongAnswerText: '$6$ 天',
                mistakeAnalysis: '直接按反比例计算，忽略了草每天都在匀速生长。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'calculation',
                difficultyStars: 3,
                masteryLevel: 1,
                masteryProbability: 0.4,
                gradeSemester: '五年级上',
                paperLevel: groupA.id,
                source: '应用题专项训练',
                tags: ['牛吃草问题'],
                createdAt: daysAgo(3),
            },
            {
                shortId: 'E4mP2R',
                seqNo: 1010,
                subjectId: englishSubject.id,
                questionText: 'Tom usually ______ (go) to school by bike, but yesterday he walked.',
                answerText: '`goes`',
                analysis: '句中时间状语 `usually` 表示经常性、习惯性动作，主语 `Tom` 为第三人称单数，因此谓语动词用一般现在时第三人称单数形式 `goes`。',
                wrongAnswerText: '`went`',
                mistakeAnalysis: '受到后半句 `yesterday` 影响误用了过去式。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 1,
                masteryLevel: 2,
                masteryProbability: 0.9,
                gradeSemester: '五年级上',
                paperLevel: groupA.id,
                source: '英语语法练习',
                tags: ['一般现在时'],
                createdAt: daysAgo(5),
            },
            {
                shortId: 'P8qL3W',
                seqNo: 1011,
                subjectId: physicsSubject.id,
                questionText: '某定值电阻两端电压为 $6\\text{ V}$ 时，通过它的电流为 $0.3\\text{ A}$；若将电压增大到 $9\\text{ V}$，则该导体的电阻为 ______ $\\Omega$，通过它的电流为 ______ $\\text{A}$。',
                answerText: '$20\\ \\Omega$，$0.45\\text{ A}$',
                analysis: '导体电阻是导体本身的属性，不随电压和电流变化。由欧姆定律 $R = \\frac{U}{I} = \\frac{6}{0.3} = 20\\ \\Omega$。电压变为 $9\\text{ V}$ 时，电流 $I\' = \\frac{9}{20} = 0.45\\text{ A}$。',
                wrongAnswerText: '$30\\ \\Omega$，$0.3\\text{ A}$',
                mistakeAnalysis: '误认为电阻随电压成正比增大。',
                mistakeStatus: 'wrong_attempt',
                questionType: 'fill_blank',
                difficultyStars: 2,
                masteryLevel: 1,
                masteryProbability: 0.52,
                gradeSemester: '九年级上',
                paperLevel: groupA.id,
                source: '物理期中复习',
                tags: ['欧姆定律'],
                createdAt: daysAgo(2),
            },
        ];

        const createdItems = [];
        for (const q of demoQuestions) {
            const tagConnect = q.tags
                .map((name) => tagByName.get(name))
                .filter(Boolean)
                .map((id) => ({ id }));
            const item = await prisma.errorItem.create({
                data: {
                    shortId: q.shortId,
                    seqNo: q.seqNo,
                    userId: user.id,
                    subjectId: q.subjectId,
                    originalImageUrl: placeholderImg,
                    questionText: q.questionText,
                    answerText: q.answerText,
                    analysis: q.analysis,
                    wrongAnswerText: q.wrongAnswerText,
                    mistakeAnalysis: q.mistakeAnalysis,
                    mistakeStatus: q.mistakeStatus,
                    questionType: q.questionType,
                    difficultyStars: q.difficultyStars,
                    masteryLevel: q.masteryLevel,
                    masteryProbability: q.masteryProbability ?? null,
                    masteryReason: q.masteryReason ?? null,
                    masterySource: q.masterySource ?? null,
                    masteryEvaluatedAt: q.masteryProbability != null ? daysAgo(1) : null,
                    gradeSemester: q.gradeSemester,
                    paperLevel: q.paperLevel,
                    source: q.source,
                    hasFigure: q.hasFigure ?? false,
                    figureSvg: q.figureSvg ?? null,
                    svgAnimation: q.svgAnimation ?? null,
                    lastPractice: q.lastPractice ?? null,
                    createdAt: q.createdAt,
                    tags: tagConnect.length ? { connect: tagConnect } : undefined,
                },
            });
            createdItems.push(item);
        }

        const hexagonItem = createdItems.find((x) => x.shortId === '99j52b');
        const geometryItem = createdItems.find((x) => x.shortId === 'DEzUkH');

        // 注入待复习队列（使首页显示合理的今日待复习数量）
        for (let i = 0; i < 4; i++) {
            await prisma.reviewSchedule.create({
                data: {
                    errorItemId: createdItems[i].id,
                    scheduledFor: daysAgo(0),
                },
            });
        }

        // 注入过去 25 天的练习记录，撑起学习日历热力图与练习正确率曲线
        const practiceDays = [0, 1, 2, 3, 5, 6, 8, 9, 11, 13, 15, 18, 21, 24];
        for (let idx = 0; idx < practiceDays.length; idx++) {
            const d = practiceDays[idx];
            const item = createdItems[idx % 7];
            const ok = idx % 3 !== 0;
            await prisma.practiceRecord.create({
                data: {
                    userId: user.id,
                    errorItemId: item.id,
                    subject: 'math',
                    difficulty: 'medium',
                    isCorrect: ok,
                    result: ok ? 'correct' : 'wrong',
                    questionText: item.questionText,
                    answerText: item.answerText,
                    analysis: item.analysis,
                    source: 'practice',
                    createdAt: daysAgo(d),
                },
            });
            if (idx % 2 === 0) {
                await prisma.practiceRecord.create({
                    data: {
                        userId: user.id,
                        errorItemId: createdItems[(idx + 2) % 7].id,
                        subject: 'math',
                        difficulty: 'hard',
                        isCorrect: true,
                        result: 'correct',
                        questionText: '计数与同余巩固训练',
                        answerText: '见解析',
                        analysis: '巩固练习',
                        source: 'practice',
                        createdAt: daysAgo(d),
                    },
                });
            }
        }

        // 注入一张已生成完毕的数学复习试卷（包含带几何配图和定位二维码的打印题目）
        const paper = await prisma.examPaper.create({
            data: {
                userId: user.id,
                title: '数学 期中易错巩固卷',
                status: 'ready',
                scope: 'unmastered',
                difficulty: 'medium',
                mode: 'original',
                requestedCount: 4,
                groupByType: false,
                subjectIds: JSON.stringify([mathSubject.id]),
                tagNames: JSON.stringify(['余数的性质与计算', '基本直线形面积公式', '排列组合应用']),
                createdAt: daysAgo(1),
            },
        });

        const examSourceItems = [
            createdItems.find((x) => x.shortId === 'dgjqgr'),
            geometryItem,
            createdItems.find((x) => x.shortId === 'G2WPMi'),
            createdItems.find((x) => x.shortId === 'nMLg4U'),
        ].filter(Boolean);

        for (let order = 0; order < examSourceItems.length; order++) {
            const src = examSourceItems[order];
            await prisma.examQuestion.create({
                data: {
                    paperId: paper.id,
                    order: order + 1,
                    errorItemId: src.id,
                    sourceShortId: src.shortId,
                    status: 'ready',
                    questionText: src.questionText,
                    answerText: src.answerText,
                    analysis: src.analysis,
                    figureSvg: src.figureSvg ?? null,
                    figureSource: 'svg',
                    questionType: src.questionType,
                    score: 10,
                },
            });
        }

        return {
            email,
            password: passwordPlain,
            mathSubjectId: mathSubject.id,
            hexagonItemId: hexagonItem.id,
            geometryItemId: geometryItem.id,
            paperId: paper.id,
        };
    } finally {
        await prisma.$disconnect();
    }
}

/** 启动独立临时隔离演示服务（参照 scripts/run-e2e.mjs，不触碰本机数据库与配置） */
async function startIsolatedServer() {
    const tmpDir = mkdtempSync(join(tmpdir(), 'fnos-screenshots-'));
    const appDir = join(tmpDir, 'app');
    const configDir = join(tmpDir, 'config');
    mkdirSync(appDir);
    mkdirSync(configDir);

    const children = new Set();
    const stopAll = async () => {
        for (const child of children) child.kill('SIGTERM');
        await Promise.all([...children].map((child) => (
            child.exitCode !== null || child.signalCode !== null
                ? Promise.resolve()
                : new Promise((resolve_) => {
                    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
                    child.once('exit', () => { clearTimeout(timer); resolve_(); });
                })
        )));
        children.clear();
    };

    const safeEnv = Object.fromEntries(
        ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'CI']
            .filter((k) => process.env[k])
            .map((k) => [k, process.env[k]]),
    );

    const port = await new Promise((resolve_, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            server.close(() => resolve_(addr.port));
        });
    });

    const origin = `http://127.0.0.1:${port}`;
    const dbFile = join(tmpDir, 'demo.db');
    const databaseUrl = `file:${dbFile}`;
    const env = {
        ...safeEnv,
        DATABASE_URL: databaseUrl,
        CONFIG_DIR: configDir,
        NEXTAUTH_SECRET: 'fnos-screenshots-local-secret-only',
        NEXTAUTH_URL: origin,
        APP_REVISION: `fnos-shots-${process.pid}-${port}`,
        ALLOW_REGISTRATION: 'false',
        NEXT_TELEMETRY_DISABLED: '1',
        TELEMETRY_DISABLED: 'true',
        CHECKPOINT_DISABLE: '1',
        PORT: String(port),
        HOSTNAME: '127.0.0.1',
        NO_PROXY: '127.0.0.1,localhost,::1',
    };

    const runStep = (cmd, args, stepEnv = env) => new Promise((resolve_, reject) => {
        const child = spawn(cmd, args, { cwd: appDir, env: stepEnv, stdio: ['ignore', 'pipe', 'pipe'] });
        children.add(child);
        const logStream = createWriteStream(join(tmpDir, 'setup.log'), { flags: 'a', mode: 0o600 });
        child.stdout?.pipe(logStream, { end: false });
        child.stderr?.pipe(logStream, { end: false });
        child.once('error', reject);
        child.once('exit', (code, signal) => {
            children.delete(child);
            logStream.end();
            if (code === 0) resolve_();
            else {
                let tail = '';
                try {
                    const lines = readFileSync(join(tmpDir, 'setup.log'), 'utf8').trim().split('\n');
                    tail = '\n--- setup.log 末尾 ---\n' + lines.slice(-20).join('\n');
                } catch {
                    // ignore
                }
                reject(new Error(`命令失败: ${cmd} ${args.join(' ')} (退出 ${code ?? signal})${tail}`));
            }
        });
    });

    log(`创建隔离演示目录: ${tmpDir}`);
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
    for (const rel of tracked) {
        if (rel.startsWith('config/') || /(^|\/)\.env(?:\.|$)/.test(rel) || /\.db(?:-|$|\.)/.test(rel)) continue;
        const dest = join(appDir, rel);
        mkdirSync(dirname(dest), { recursive: true });
        cpSync(join(ROOT, rel), dest, { mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
    }
    cpSync(join(ROOT, 'node_modules'), join(appDir, 'node_modules'), {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        verbatimSymlinks: true,
    });

    // 写入演示配置：已完成向导、学生端不折叠答案以便截图直观展示解析
    writeFileSync(join(configDir, 'app-config.json'), JSON.stringify({
        aiProvider: 'openai',
        allowRegistration: false,
        collapseAnswersForStudents: false,
        timeZone: 'Asia/Shanghai',
        setupCompletedAt: new Date().toISOString(),
        openai: {
            instances: [{ id: 'demo', name: '演示模型', apiKey: 'demo-key', baseUrl: 'http://127.0.0.1:9/v1', model: 'demo-model' }],
            activeInstanceId: 'demo',
        },
    }, null, 2), { mode: 0o600 });

    log('初始化隔离数据库与内置 K-12 知识点标签...');
    await runStep(process.execPath, ['node_modules/prisma/build/index.js', 'generate']);
    await runStep(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy']);

    const scriptsOut = join(appDir, 'dist-scripts');
    await runStep(process.execPath, [
        'node_modules/typescript/bin/tsc',
        'scripts/rebuild-system-tags.ts',
        '--outDir', scriptsOut,
        '--esModuleInterop', '--resolveJsonModule', '--skipLibCheck', '--module', 'commonjs', '--target', 'ES2022',
    ]);
    await runStep(process.execPath, [join(scriptsOut, 'scripts', 'rebuild-system-tags.js')]);

    log('写入中文示范错题、动画、练习与试卷数据...');
    const seedInfo = await seedDemoData(databaseUrl, appDir);

    const buildCache = join(ROOT, '.next', 'cache');
    if (existsSync(buildCache)) {
        mkdirSync(join(appDir, '.next'), { recursive: true });
        cpSync(buildCache, join(appDir, '.next', 'cache'), { recursive: true, mode: constants.COPYFILE_FICLONE });
    }

    log('构建隔离 Next.js 生产服务...');
    await runStep(process.execPath, ['scripts/copy-pdfjs-assets.mjs']);
    await runStep(process.execPath, ['node_modules/next/dist/bin/next', 'build']);

    const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
        cwd: appDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(server);
    const serverLog = createWriteStream(join(tmpDir, 'server.log'), { flags: 'a', mode: 0o600 });
    server.stdout?.pipe(serverLog);
    server.stderr?.pipe(serverLog);

    const deadline = Date.now() + 90000;
    for (;;) {
        try {
            const res = await fetch(`${origin}/api/health`);
            if (res.ok) {
                const body = await res.json();
                if (body.status === 'ok' && body.revision === env.APP_REVISION) break;
            }
        } catch {
            // 等待服务启动
        }
        if (server.exitCode !== null || Date.now() > deadline) {
            throw new Error(`演示服务启动失败，请查看 ${join(tmpDir, 'server.log')}`);
        }
        await new Promise((r) => setTimeout(r, 200));
    }

    log(`隔离演示服务已就绪: ${origin}`);
    return {
        tmpDir,
        origin,
        ...seedInfo,
        cleanup: async (keepTmp) => {
            await stopAll();
            if (!keepTmp) rmSync(tmpDir, { recursive: true, force: true });
            else log(`已保留临时目录: ${tmpDir}`);
        },
    };
}

/** 在已登录页面上下文中自动发现所需演示 ID（供 --url 模式复用） */
async function discoverDemoIds(page, origin) {
    const subjects = await page.evaluate(async () => {
        const res = await fetch('/api/subjects');
        return res.ok ? res.json() : [];
    });
    const mathSubject = (Array.isArray(subjects) ? subjects : []).find((s) => s.subjectKey === 'math') || subjects[0];
    const itemsRes = await page.evaluate(async (subjectId) => {
        const qs = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}&pageSize=30` : '?pageSize=30';
        const res = await fetch(`/api/error-items/list${qs}`);
        return res.ok ? res.json() : { items: [] };
    }, mathSubject?.id);
    const items = itemsRes.items || [];
    let hexagonItemId = items[0]?.id;
    let geometryItemId = items[0]?.id;
    for (const item of items) {
        const detail = await page.evaluate(async (id) => {
            const res = await fetch(`/api/error-items/${id}`);
            return res.ok ? res.json() : null;
        }, item.id);
        if (detail?.svgAnimation && !hexagonItemId) hexagonItemId = item.id;
        if (detail?.svgAnimation) hexagonItemId = item.id;
        if (detail?.figureSvg) geometryItemId = item.id;
    }
    const exams = await page.evaluate(async () => {
        const res = await fetch('/api/exams');
        return res.ok ? res.json() : [];
    });
    const paper = (Array.isArray(exams) ? exams : []).find((e) => e.status === 'ready') || exams[0];
    return {
        origin,
        mathSubjectId: mathSubject?.id,
        hexagonItemId,
        geometryItemId,
        paperId: paper?.id,
    };
}

async function waitPageStable(page) {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.evaluate(async () => {
        if (document.fonts?.ready) await document.fonts.ready;
    });
    await page.waitForTimeout(450);
}

async function captureSet(browser, deviceKey, targets, outDir) {
    const spec = DEVICES[deviceKey];
    const deviceOut = join(outDir, deviceKey);
    mkdirSync(deviceOut, { recursive: true });

    const context = await browser.newContext(spec.contextOptions);
    const page = await context.newPage();

    // 强制中文与浅色主题，防止受到系统默认语言/深色模式干扰
    await page.addInitScript(() => {
        try {
            localStorage.setItem('language', 'zh');
            localStorage.setItem('theme', 'light');
        } catch {
            // ignore
        }
    });

    try {
        // 登录账号
        await page.goto(`${targets.origin}/login`, { waitUntil: 'domcontentloaded' });
        await page.fill('input#email', targets.email);
        await page.fill('input#password', targets.password);
        await Promise.all([
            page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 }),
            page.click('button[type="submit"]'),
        ]);
        await waitPageStable(page);

        const resolved = targets.mathSubjectId ? targets : await discoverDemoIds(page, targets.origin);
        const shots = [];

        const saveShot = async (filename) => {
            const filePath = join(deviceOut, filename);
            await page.screenshot({ path: filePath, type: 'png', animations: 'disabled' });
            const dims = readPngDimensions(filePath);
            if (dims.width !== spec.width || dims.height !== spec.height) {
                throw new Error(`${deviceKey}/${filename} 分辨率不符: 期望 ${spec.width}x${spec.height}，实际 ${dims.width}x${dims.height}`);
            }
            shots.push({ filename, ...dims });
        };

        // 1. 首页 / AI 智能录入
        await page.goto(`${resolved.origin}/`, { waitUntil: 'domcontentloaded' });
        await waitPageStable(page);
        await saveShot('01-upload.png');

        // 2. 错题本列表
        if (resolved.mathSubjectId) {
            await page.goto(`${resolved.origin}/notebooks/${resolved.mathSubjectId}`, { waitUntil: 'domcontentloaded' });
        } else {
            await page.goto(`${resolved.origin}/notebooks`, { waitUntil: 'domcontentloaded' });
        }
        await waitPageStable(page);
        await saveShot('02-notebook.png');

        // 3. 错题详情（原题、几何配图、答案与 AI 解析）
        if (resolved.geometryItemId) {
            await page.goto(`${resolved.origin}/error-items/${resolved.geometryItemId}`, { waitUntil: 'domcontentloaded' });
            await waitPageStable(page);
            await saveShot('03-question-detail.png');
        }

        // 4. SVG 动画讲解（六边形染色动态图解）
        if (resolved.hexagonItemId) {
            await page.goto(`${resolved.origin}/error-items/${resolved.hexagonItemId}`, { waitUntil: 'domcontentloaded' });
            await waitPageStable(page);
            const player = page.getByTestId('svg-animation-player');
            if (await player.count()) {
                // 等待 iframe 内 SVG 加载并将进度条拖至完成态，保证完整图解与总结表可见
                await page.waitForFunction(() => {
                    const iframe = document.querySelector('[data-testid="svg-animation-player"] iframe');
                    return Boolean(iframe?.contentDocument?.querySelector('svg'));
                }, { timeout: 10000 }).catch(() => {});
                const slider = player.locator('input[type="range"]:visible').first();
                if (await slider.count()) {
                    const maxVal = await slider.getAttribute('max');
                    if (maxVal) await slider.fill(maxVal);
                }
                const card = player.locator('xpath=ancestor::div[contains(@class,"rounded-xl")][1]');
                if (await card.count()) {
                    await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
                } else {
                    await player.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
                }
                await page.waitForTimeout(300);
            }
            await saveShot('04-svg-animation.png');
        }

        // 5. 举一反三智能练习
        const practiceId = resolved.geometryItemId || resolved.hexagonItemId;
        if (practiceId) {
            await page.goto(`${resolved.origin}/practice?id=${practiceId}`, { waitUntil: 'domcontentloaded' });
            await waitPageStable(page);
            if (deviceKey === 'desktop') {
                await page.evaluate(() => window.scrollTo(0, 120));
                await page.waitForTimeout(150);
            }
            await saveShot('05-practice.png');
        }

        // 6. 试卷详情 / 打印预览
        if (resolved.paperId) {
            const examPath = deviceKey === 'mobile'
                ? `/exams/${resolved.paperId}`
                : `/exams/${resolved.paperId}/print`;
            await page.goto(`${resolved.origin}${examPath}`, { waitUntil: 'domcontentloaded' });
            await waitPageStable(page);
            await saveShot('06-exam.png');
        } else {
            await page.goto(`${resolved.origin}/exams`, { waitUntil: 'domcontentloaded' });
            await waitPageStable(page);
            await saveShot('06-exam.png');
        }

        // 7. 错题统计中心
        await page.goto(`${resolved.origin}/stats`, { waitUntil: 'domcontentloaded' });
        await waitPageStable(page);
        await saveShot('07-stats.png');

        // 8. 练习统计与学习日历
        await page.goto(`${resolved.origin}/stats?tab=practice`, { waitUntil: 'domcontentloaded' });
        await waitPageStable(page);
        if (deviceKey === 'desktop') {
            await page.evaluate(() => window.scrollTo(0, 130));
            await page.waitForTimeout(150);
        } else if (deviceKey === 'mobile') {
            await page.evaluate(() => window.scrollTo(0, 145));
            await page.waitForTimeout(150);
        }
        await saveShot('08-practice-stats.png');

        return shots;
    } finally {
        await context.close();
    }
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const requireRoot = createRequire(join(ROOT, 'package.json'));
    const { chromium } = requireRoot('playwright');

    let server = null;
    try {
        let targets;
        if (opts.url) {
            if (!opts.email || !opts.password) {
                throw new Error('使用 --url 时必须同时提供 --email 和 --password');
            }
            targets = { origin: opts.url, email: opts.email, password: opts.password };
        } else {
            server = await startIsolatedServer();
            targets = server;
        }

        const browser = await chromium.launch({ headless: true });
        try {
            const summary = [];
            for (const deviceKey of opts.devices) {
                const spec = DEVICES[deviceKey];
                log(`开始采集 ${spec.label} (${spec.width}x${spec.height})...`);
                const shots = await captureSet(browser, deviceKey, targets, opts.out);
                summary.push({ deviceKey, spec, shots });
                log(`完成 ${spec.label}: ${shots.length} 张 -> ${join(opts.out, deviceKey)}`);
            }

            log('\n=== fnOS 上架截图生成完成 ===');
            for (const { deviceKey, spec, shots } of summary) {
                log(`  ${spec.label} (${spec.width}x${spec.height}): ${shots.length} 张 -> ${join(opts.out, deviceKey)}`);
            }
        } finally {
            await browser.close();
        }
    } finally {
        if (server) await server.cleanup(opts.keepTmp);
    }
}

main().catch((error) => {
    console.error('[fnos-screenshots] 执行失败:', error);
    process.exit(1);
});
