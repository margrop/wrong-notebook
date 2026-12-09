#!/usr/bin/env node
/**
 * Phase 2 layer assignment: applies semantic rules (informed by the structural
 * analysis in ua-arch-results.json) to every file node, validates full
 * coverage, and writes .ua/intermediate/layers.json.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook';
const nodes = JSON.parse(fs.readFileSync(path.join(ROOT, '.ua/tmp/arch-file-nodes.json'), 'utf8'));

const DOMAIN_LIB_DIRS = [
  'src/lib/import/', 'src/lib/tags/', 'src/lib/question/', 'src/lib/question-bank/',
  'src/lib/question-format/', 'src/lib/question-split/', 'src/lib/exam/', 'src/lib/stats/',
  'src/lib/backup/', 'src/lib/print/', 'src/lib/tts/', 'src/lib/mcp/', 'src/lib/telemetry/',
  'src/lib/eula/', 'src/lib/error-list/', 'src/lib/svg-narration/', 'src/lib/seq-no/',
  'src/lib/minimax-code/', 'src/lib/openclaw/',
];

function layerOf(n) {
  const fp = n.filePath || '';
  const t = n.type;
  // --- non-code node types first ---
  if (t === 'document') return 'config-docs';
  if (t === 'table' || t === 'schema') return 'data';
  if (t === 'service') return 'infrastructure';   // Dockerfile stages, compose services
  if (t === 'pipeline') return 'infrastructure';  // GitHub Actions workflows
  // --- request boundary ---
  if (fp.startsWith('src/app/api/')) return 'api';
  if (fp === 'src/proxy.ts') return 'api';        // Next.js 16 middleware (login guard)
  // --- frontend ---
  if (fp.startsWith('src/contexts/')) return 'state-hooks';
  if (fp.startsWith('src/lib/hooks/')) return 'state-hooks';
  if (fp.startsWith('src/app/')) return 'ui';
  if (fp.startsWith('src/components/')) return 'ui';
  if (fp.startsWith('public/')) return 'ui';
  // --- AI subsystem ---
  if (fp.startsWith('src/lib/ai/')) return 'ai';
  // --- domain services vs shared foundation ---
  if (DOMAIN_LIB_DIRS.some((d) => fp.startsWith(d))) return 'service';
  if (fp.startsWith('src/lib/')) return 'foundation'; // lib root files + config/constants/i18n/short-id/schemas
  if (fp.startsWith('src/types/')) return 'foundation';
  if (fp === 'src/instrumentation.ts') return 'foundation';
  if (fp.startsWith('src/')) return 'foundation'; // safety net for stray src files
  // --- data ---
  if (fp.startsWith('prisma/')) return 'data';
  // --- ops scripts ---
  if (fp.startsWith('scripts/')) return 'scripts';
  // --- infrastructure / packaging / CI-CD ---
  if (fp.startsWith('packaging/')) return 'infrastructure';
  if (fp.startsWith('.github/')) return 'infrastructure';
  if (fp.startsWith('.githooks/')) return 'infrastructure';
  if (fp === '.dockerignore') return 'infrastructure';
  if (fp === 'docker-entrypoint.sh') return 'infrastructure';
  if (fp === 'https-server.js') return 'infrastructure';
  // --- everything else: project config & docs (root configs, config/, .claude/) ---
  return 'config-docs';
}

const LAYERS = [
  {
    id: 'layer:api', key: 'api', name: 'API 路由层',
    description: 'Next.js App Router 的 src/app/api 路由处理器（106 个 route.ts），覆盖错题识别、知识点标签、导入导出、练习组卷、统计与后台管理等接口，统一经 withUser/withAdmin 鉴权与异常捕获，并包含 proxy.ts 页面级登录保护中间件。',
  },
  {
    id: 'layer:ui', key: 'ui', name: 'UI 层',
    description: 'App Router 页面与布局（登录、错题本、批改、练习、试卷、统计、设置等）以及 src/components 下的业务组件与 shadcn/ui 风格基础组件，移动优先适配 PC 与移动端，另含 PWA Service Worker 与离线回退页。',
  },
  {
    id: 'layer:state-hooks', key: 'state-hooks', name: '状态与 Hooks 层',
    description: 'React Context（LanguageContext 为全项目被导入最多的模块，另有主题等全局状态）与 src/lib/hooks 下的 use-* hooks，承担前端全局状态、数据请求与页面到 API 的桥接逻辑。',
  },
  {
    id: 'layer:ai', key: 'ai', name: 'AI 服务层',
    description: 'src/lib/ai 多提供商 AI 封装：BaseAIProvider 统一实现题目识别、解答、知识点标签、难度与掌握度评估等业务方法，Gemini/OpenAI/Azure/Anthropic 及国产渠道（vendor-presets）只负责传输，含 prompts 提示词、response-parser 解析、错误归类、输出上限适配与 AI 账户额度管理。',
  },
  {
    id: 'layer:service', key: 'service', name: '业务领域服务层',
    description: 'src/lib 按业务能力划分的服务器端领域逻辑：批量导入与文字/图片分题（import、question-split）、知识点标签识别与种子数据（tags）、题目格式化（question、question-format）、试卷与练习统计（exam、stats、print）、数据备份（backup）、TTS 语音、遥测、MCP 工具与 EULA 确认等，被 API 路由和运维脚本共同调用。',
  },
  {
    id: 'layer:foundation', key: 'foundation', name: '共享基础层',
    description: '扇入最高的横切基础设施：prisma 客户端、logger/frontend-logger 日志、api-handler/api-errors/api-client 请求处理、auth 认证、db-write-queue 写队列、translations 与 i18n 文案、config/constants 应用配置、zod 校验 schema 与 src/types 全局类型契约，以及 utils、date-time、error-message 等通用工具。',
  },
  {
    id: 'layer:data', key: 'data', name: '数据层',
    description: 'Prisma 数据模型定义（schema.prisma 中 User、ErrorItem、KnowledgeTag、ExamPaper、AiUsage、ImportBatch 等 20 张表）、SQLite 持久化 schema 与 prisma/seed.ts 种子脚本。',
  },
  {
    id: 'layer:scripts', key: 'scripts', name: '脚本与运维层',
    description: 'scripts/ 下的各学科知识点种子与数据迁移脚本、完整 CI（ci.sh）、镜像构建、发布说明生成、E2E 准备、密码重置与公开历史检查等运维脚本，以及 scripts/package 的跨平台安装包构建与 Android Prisma 引擎编译。',
  },
  {
    id: 'layer:infrastructure', key: 'infrastructure', name: '基础设施与 CI/CD 层',
    description: '多阶段 Dockerfile 与 docker-compose（含 HTTPS 反向代理变体）、容器入口脚本（自动迁移与降权）；packaging 下 npm、桌面版 Electron、飞牛OS、群晖、QNAP 安装包启动器与配置；.github/workflows 的 CI、Docker 构建、CodeQL、安装包与发布流水线及 git pre-push 钩子。',
  },
  {
    id: 'layer:config-docs', key: 'config-docs', name: '项目配置与文档层',
    description: '项目级配置（package.json、tsconfig、next.config.ts、eslint/vitest/playwright/postcss 配置、components.json、.env.example 及 .nvmrc、.gitattributes、.mailmap 等根级 dotfiles）与全部文档节点（README 中英双语、CHANGELOG、CONTRIBUTING、SECURITY、AGENTS.md、PR 模板及各平台 README 与字体许可证）。',
  },
];

// --- assign ---
const buckets = new Map(LAYERS.map((l) => [l.key, []]));
const unknown = [];
for (const n of nodes) {
  const key = layerOf(n);
  if (!buckets.has(key)) { unknown.push(n.id); continue; }
  buckets.get(key).push(n.id);
}

// --- validate ---
const errors = [];
if (unknown.length) errors.push('unmapped layer keys: ' + unknown.join(', '));
const assigned = [...buckets.values()].reduce((s, a) => s + a.length, 0);
if (assigned !== nodes.length) errors.push(`assigned ${assigned} != total ${nodes.length}`);
const allIds = new Set(nodes.map((n) => n.id));
const seen = new Set();
for (const ids of buckets.values()) for (const id of ids) {
  if (seen.has(id)) errors.push('duplicate: ' + id);
  if (!allIds.has(id)) errors.push('invented id: ' + id);
  seen.add(id);
}
for (const l of LAYERS) if (!buckets.get(l.key).length) errors.push('empty layer: ' + l.id);
if (LAYERS.length < 3 || LAYERS.length > 10) errors.push('layer count out of range: ' + LAYERS.length);
if (errors.length) { console.error('VALIDATION FAILED:\n' + errors.join('\n')); process.exit(1); }

const out = LAYERS.map((l) => ({
  id: l.id, name: l.name, description: l.description, nodeIds: buckets.get(l.key),
}));
const outDir = path.join(ROOT, '.ua/intermediate');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'layers.json'), JSON.stringify(out, null, 2));
console.log('layers.json written. Summary:');
for (const l of out) console.log(`  ${l.id.padEnd(24)} ${l.name.padEnd(12)} ${l.nodeIds.length}`);
console.log('  TOTAL:', out.reduce((s, l) => s + l.nodeIds.length, 0), '/ expected', nodes.length);
