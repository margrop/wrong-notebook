#!/usr/bin/env node
/**
 * Architecture structural analyzer.
 * Usage: node ua-arch-analyze.js <input.json> <output.json>
 * Computes directory groups, node-type groups, import adjacency, cross-category
 * edges, inter/intra group import stats, pattern matches, deployment topology,
 * data pipeline, doc coverage, and dependency direction.
 */
'use strict';
const fs = require('fs');

const DIR_PATTERNS = {
  routes: 'api', api: 'api', controllers: 'api', endpoints: 'api', handlers: 'api',
  serializers: 'api', controller: 'api', routers: 'api', blueprints: 'api',
  services: 'service', core: 'service', lib: 'service', domain: 'service', logic: 'service',
  signals: 'service', internal: 'service', composables: 'service',
  mailers: 'service', jobs: 'service', channels: 'service',
  models: 'data', db: 'data', data: 'data', persistence: 'data', repository: 'data',
  entities: 'data', migrations: 'data', entity: 'data', sql: 'data', database: 'data', schema: 'data',
  components: 'ui', views: 'ui', pages: 'ui', ui: 'ui', layouts: 'ui', screens: 'ui',
  middleware: 'middleware', plugins: 'middleware', interceptors: 'middleware', guards: 'middleware',
  utils: 'utility', helpers: 'utility', common: 'utility', shared: 'utility', tools: 'utility',
  pkg: 'utility', templatetags: 'utility',
  config: 'config', constants: 'config', env: 'config', settings: 'config',
  management: 'config', commands: 'config',
  __tests__: 'test', test: 'test', tests: 'test', spec: 'test', specs: 'test',
  types: 'types', interfaces: 'types', schemas: 'types', contracts: 'types', dtos: 'types',
  dto: 'types', request: 'types', response: 'types',
  hooks: 'hooks',
  store: 'state', state: 'state', reducers: 'state', actions: 'state', slices: 'state',
  assets: 'assets', static: 'assets', public: 'assets',
  cmd: 'entry', bin: 'entry',
  docs: 'documentation', documentation: 'documentation', wiki: 'documentation', doc: 'documentation',
  deploy: 'infrastructure', deployment: 'infrastructure', infra: 'infrastructure',
  infrastructure: 'infrastructure', k8s: 'infrastructure', kubernetes: 'infrastructure',
  helm: 'infrastructure', charts: 'infrastructure', terraform: 'infrastructure',
  tf: 'infrastructure', docker: 'infrastructure',
  '.github': 'ci-cd', '.gitlab': 'ci-cd', '.circleci': 'ci-cd',
};

const PROJECT_CONFIG_NAMES = new Set([
  'cargo.toml', 'go.mod', 'gemfile', 'pom.xml', 'build.gradle', 'composer.json',
  'package.json', 'tsconfig.json',
]);

function commonPrefix(paths) {
  if (!paths.length) return '';
  const split = paths.map((p) => p.split('/'));
  const first = split[0];
  const prefix = [];
  for (let i = 0; i < first.length - 1; i++) {
    const seg = first[i];
    if (split.every((s) => s.length > i + 1 && s[i] === seg)) prefix.push(seg);
    else break;
  }
  return prefix.length ? prefix.join('/') + '/' : '';
}

function coarseKey(fp, prefix) {
  const rel = prefix && fp.startsWith(prefix) ? fp.slice(prefix.length) : fp;
  const parts = rel.split('/');
  if (parts.length === 1) return '(root)';
  return parts[0];
}

/** Detailed group key: up to 3 directory segments; src/app/api always merged. */
function detailedKey(fp) {
  const parts = fp.split('/');
  if (parts.length === 1) return '(root)';
  const dirs = parts.slice(0, -1);
  if (dirs[0] === 'src' && dirs[1] === 'app' && dirs[2] === 'api') return 'src/app/api';
  return dirs.slice(0, Math.min(3, dirs.length)).join('/');
}

function matchDirPattern(groupKey) {
  const segs = groupKey.split('/');
  for (let i = segs.length - 1; i >= 0; i--) {
    const seg = segs[i].toLowerCase();
    if (DIR_PATTERNS[seg]) return DIR_PATTERNS[seg];
  }
  return null;
}

function filePattern(fp) {
  const base = fp.split('/').pop();
  const lowerFp = fp.toLowerCase();
  const lowerBase = base.toLowerCase();
  if (/\.(test|spec)\.[^.]+$/.test(lowerBase) || /^test_.*\.py$/.test(lowerBase) ||
      /_test\.go$/.test(lowerBase) || /test\.java$/.test(lowerBase) ||
      /_spec\.rb$/.test(lowerBase) || /test\.php$/.test(lowerBase) || /tests\.cs$/.test(lowerBase)) return 'test';
  if (lowerBase.endsWith('.d.ts')) return 'types';
  if (/^\.github\/workflows\//.test(fp) || lowerBase === '.gitlab-ci.yml' || lowerBase === 'jenkinsfile') return 'ci-cd';
  if (lowerBase === 'dockerfile' || /^dockerfile[.:/]/.test(lowerBase) || /^docker-compose/.test(lowerBase) || lowerBase === 'compose.yaml') return 'infrastructure';
  if (/\.(tf|tfvars)$/.test(lowerBase)) return 'infrastructure';
  if (lowerBase === 'makefile') return 'infrastructure';
  if (/\.sql$/.test(lowerBase)) return 'data';
  if (/\.(graphql|gql|proto|prisma)$/.test(lowerBase)) return 'types';
  if (/\.(md|rst)$/.test(lowerBase) || lowerBase === 'readme.txt') return 'documentation';
  if (lowerBase === 'manage.py') return 'entry';
  if (lowerBase === 'wsgi.py' || lowerBase === 'asgi.py') return 'config';
  if (lowerBase === 'main.go' && /^cmd\//.test(fp)) return 'entry';
  if ((lowerBase === 'main.rs' || lowerBase === 'lib.rs') && /^src\//.test(fp)) return 'entry';
  if (lowerBase === 'application.java' || lowerBase === 'program.cs') return 'entry';
  if (lowerBase === 'config.ru') return 'entry';
  if (PROJECT_CONFIG_NAMES.has(lowerBase) || /\.config\.(js|mjs|cjs|ts|mts)$/.test(lowerBase) ||
      lowerBase === '.dockerignore' || lowerBase === '.env.example' || /\.(cfg|toml|ya?ml)$/.test(lowerBase)) return 'config';
  if (lowerBase === 'index.ts' || lowerBase === 'index.js' || lowerBase === '__init__.py') return 'entry';
  if (lowerFp.includes('/migrations/')) return 'data';
  return null;
}

function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];
  if (!inputPath || !outputPath) {
    console.error('usage: node ua-arch-analyze.js <input.json> <output.json>');
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const fileNodes = data.fileNodes || [];
  const importEdges = data.importEdges || [];
  const allEdges = data.allEdges || [];

  const nodeById = new Map();
  for (const n of fileNodes) nodeById.set(n.id, n);
  const fpOf = (id) => (nodeById.get(id) || {}).filePath || id;

  // Only keep edges between known file-level nodes (drop sub-file targets like functions).
  const vImports = importEdges.filter((e) => nodeById.has(e.source) && nodeById.has(e.target));
  const vAll = allEdges.filter((e) => nodeById.has(e.source) && nodeById.has(e.target));

  // ---- A. Directory grouping (coarse + detailed) ----
  const paths = fileNodes.map((n) => n.filePath || '');
  const prefix = commonPrefix(paths.filter(Boolean));
  const directoryGroups = {};
  const detailedGroups = {};
  const groupOfNode = new Map();      // nodeId -> coarse group
  const detailedGroupOfNode = new Map(); // nodeId -> detailed group
  for (const n of fileNodes) {
    const fp = n.filePath || '';
    const g = coarseKey(fp, prefix);
    const d = detailedKey(fp);
    (directoryGroups[g] = directoryGroups[g] || []).push(n.id);
    (detailedGroups[d] = detailedGroups[d] || []).push(n.id);
    groupOfNode.set(n.id, g);
    detailedGroupOfNode.set(n.id, d);
  }

  // ---- B. Node type grouping ----
  const nodeTypeGroups = {};
  for (const n of fileNodes) (nodeTypeGroups[n.type] = nodeTypeGroups[n.type] || []).push(n.id);

  // ---- C. Import adjacency: fan-in / fan-out ----
  const fanOut = {};
  const fanIn = {};
  for (const e of vImports) {
    fanOut[e.source] = (fanOut[e.source] || 0) + 1;
    fanIn[e.target] = (fanIn[e.target] || 0) + 1;
  }

  // ---- D. Cross-category edges ----
  const ccMap = new Map();
  for (const e of vAll) {
    const st = (nodeById.get(e.source) || {}).type || '?';
    const tt = (nodeById.get(e.target) || {}).type || '?';
    if (st === 'file' && tt === 'file') continue; // focus on non-code relationships
    const key = st + '|' + tt + '|' + (e.type || 'edge');
    ccMap.set(key, (ccMap.get(key) || 0) + 1);
  }
  const crossCategoryEdges = [...ccMap.entries()].map(([k, count]) => {
    const [fromType, toType, edgeType] = k.split('|');
    return { fromType, toType, edgeType, count };
  }).sort((a, b) => b.count - a.count);

  // ---- E. Inter-group import frequency (coarse + detailed) ----
  function interGroup(keyMap) {
    const m = new Map();
    for (const e of vImports) {
      const a = keyMap.get(e.source);
      const b = keyMap.get(e.target);
      if (!a || !b || a === b) continue;
      const key = a + '->' + b;
      m.set(key, (m.get(key) || 0) + 1);
    }
    return [...m.entries()].map(([k, count]) => {
      const [from, to] = k.split('->');
      return { from, to, count };
    }).sort((a, b) => b.count - a.count);
  }
  const interGroupImports = interGroup(groupOfNode);
  const interDetailedGroupImports = interGroup(detailedGroupOfNode);

  // ---- F. Intra-group density (coarse + detailed) ----
  function density(keyMap) {
    const internal = {};
    const total = {};
    const bump = (g, n, both) => {
      total[g] = (total[g] || 0) + n;
      if (both) internal[g] = (internal[g] || 0) + n;
    };
    for (const e of vImports) {
      const a = keyMap.get(e.source);
      const b = keyMap.get(e.target);
      if (!a || !b) continue;
      if (a === b) { bump(a, 1, true); }
      else { bump(a, 1, false); bump(b, 1, false); }
    }
    const out = {};
    const groups = new Set([...Object.keys(total), ...Object.values(keyMap)]);
    for (const g of groups) {
      const t = total[g] || 0;
      const i = internal[g] || 0;
      out[g] = { internalEdges: i, totalEdges: t, density: t ? +(i / t).toFixed(3) : 0 };
    }
    return out;
  }
  const intraGroupDensity = density(groupOfNode);
  const intraDetailedGroupDensity = density(detailedGroupOfNode);

  // ---- G. Pattern matching ----
  const patternMatches = {};
  for (const g of Object.keys(directoryGroups)) {
    const p = matchDirPattern(g);
    if (p) patternMatches[g] = p;
  }
  const detailedPatternMatches = {};
  for (const g of Object.keys(detailedGroups)) {
    const p = matchDirPattern(g);
    if (p) detailedPatternMatches[g] = p;
  }
  const filePatternCounts = {};
  const filePatterns = {};
  for (const n of fileNodes) {
    const p = filePattern(n.filePath || '');
    if (p) {
      filePatterns[n.id] = p;
      filePatternCounts[p] = (filePatternCounts[p] || 0) + 1;
    }
  }

  // ---- H. Deployment topology ----
  const infraFiles = [];
  let hasDockerfile = false, hasCompose = false, hasK8s = false, hasTerraform = false, hasCI = false;
  const seenFp = new Set();
  for (const n of fileNodes) {
    const fp = n.filePath || '';
    const base = fp.split('/').pop().toLowerCase();
    const isInfra =
      base.startsWith('dockerfile') || base.startsWith('docker-compose') || base === 'compose.yaml' ||
      /^\.github\/workflows\//.test(fp) || base === '.gitlab-ci.yml' || base === 'jenkinsfile' ||
      /\.(tf|tfvars)$/.test(base) || /k8s|kubernetes|helm/.test(fp.toLowerCase()) || base === 'makefile';
    if (isInfra && !seenFp.has(fp)) { seenFp.add(fp); infraFiles.push(fp); }
    if (base.startsWith('dockerfile')) hasDockerfile = true;
    if (base.startsWith('docker-compose') || base === 'compose.yaml') hasCompose = true;
    if (/k8s|kubernetes|helm/.test(fp.toLowerCase())) hasK8s = true;
    if (/\.(tf|tfvars)$/.test(base)) hasTerraform = true;
    if (/^\.github\/workflows\//.test(fp) || base === '.gitlab-ci.yml' || base === 'jenkinsfile') hasCI = true;
  }
  const deploymentTopology = { hasDockerfile, hasCompose, hasK8s, hasTerraform, hasCI, infraFiles };

  // ---- I. Data pipeline detection ----
  const schemaFiles = [], migrationFiles = [], dataModelFiles = [], apiHandlerFiles = [];
  const seen2 = new Set();
  for (const n of fileNodes) {
    const fp = n.filePath || '';
    if (seen2.has(fp)) continue;
    const base = fp.split('/').pop().toLowerCase();
    if (/\.(prisma|graphql|gql|proto)$/.test(base) || (base.endsWith('.sql') && !fp.includes('migrations'))) { seen2.add(fp); schemaFiles.push(fp); }
    if (fp.toLowerCase().includes('migration') || fp.toLowerCase().includes('migrate')) { seen2.add(fp); migrationFiles.push(fp); }
    if (n.type === 'table' || n.type === 'schema') { seen2.add(fp); dataModelFiles.push(fp); }
    if (/^src\/app\/api\/.*route\.ts$/.test(fp) || /\/route\.ts$/.test(fp)) { seen2.add(fp); apiHandlerFiles.push(fp); }
  }
  const dataPipeline = {
    schemaFiles: [...new Set(schemaFiles)],
    migrationFiles: [...new Set(migrationFiles)],
    dataModelFiles: [...new Set(dataModelFiles)],
    apiHandlerFiles: [...new Set(apiHandlerFiles)],
  };

  // ---- J. Documentation coverage ----
  const docGroups = new Set();
  for (const n of fileNodes) {
    const fp = n.filePath || '';
    const base = fp.split('/').pop().toLowerCase();
    if (n.type === 'document' || /\.(md|rst)$/.test(base) || base === 'readme.txt') {
      docGroups.add(coarseKey(fp, prefix));
      docGroups.add(detailedKey(fp));
    }
  }
  const totalDetailed = Object.keys(detailedGroups).length;
  const detailedWithDocs = Object.keys(detailedGroups).filter((g) => docGroups.has(g));
  const docCoverage = {
    groupsWithDocs: Object.keys(directoryGroups).filter((g) => docGroups.has(g)).length,
    totalGroups: Object.keys(directoryGroups).length,
    coverageRatio: +(Object.keys(directoryGroups).filter((g) => docGroups.has(g)).length / Math.max(1, Object.keys(directoryGroups).length)).toFixed(2),
    undocumentedGroups: Object.keys(directoryGroups).filter((g) => !docGroups.has(g)),
    detailedGroupsWithDocs: detailedWithDocs.length,
    detailedTotalGroups: totalDetailed,
    detailedCoverageRatio: +(detailedWithDocs.length / Math.max(1, totalDetailed)).toFixed(2),
    undocumentedDetailedGroups: Object.keys(detailedGroups).filter((g) => !docGroups.has(g)),
  };

  // ---- K. Dependency direction (detailed groups) ----
  function depDirection(list) {
    const pair = new Map();
    for (const { from, to, count } of list) {
      const key = [from, to].sort().join('|');
      const rec = pair.get(key) || { a: from < to ? from : to, b: from < to ? to : from, ab: 0, ba: 0 };
      if (from === rec.a) rec.ab += count; else rec.ba += count;
      pair.set(key, rec);
    }
    const out = [];
    for (const rec of pair.values()) {
      if (rec.ab === rec.ba) { out.push({ dependent: rec.a, dependsOn: rec.b, note: 'bidirectional' }); continue; }
      if (rec.ab > rec.ba) out.push({ dependent: rec.a, dependsOn: rec.b, strength: rec.ab, reverse: rec.ba });
      else out.push({ dependent: rec.b, dependsOn: rec.a, strength: rec.ba, reverse: rec.ab });
    }
    return out.sort((x, y) => (y.strength || 0) - (x.strength || 0));
  }
  const dependencyDirection = depDirection(interDetailedGroupImports);
  const coarseDependencyDirection = depDirection(interGroupImports);

  // ---- File stats ----
  const filesPerGroup = {};
  for (const [g, ids] of Object.entries(directoryGroups)) filesPerGroup[g] = ids.length;
  const filesPerDetailedGroup = {};
  for (const [g, ids] of Object.entries(detailedGroups)) filesPerDetailedGroup[g] = ids.length;
  const nodeTypeCounts = {};
  for (const [t, ids] of Object.entries(nodeTypeGroups)) nodeTypeCounts[t] = ids.length;

  // Top fan-in files (most depended upon)
  const topFanIn = Object.entries(fanIn).sort((a, b) => b[1] - a[1]).slice(0, 40)
    .reduce((o, [k, v]) => (o[k] = v, o), {});
  const topFanOut = Object.entries(fanOut).sort((a, b) => b[1] - a[1]).slice(0, 40)
    .reduce((o, [k, v]) => (o[k] = v, o), {});

  const result = {
    scriptCompleted: true,
    commonPrefix: prefix,
    directoryGroups,
    detailedGroups,
    nodeTypeGroups,
    crossCategoryEdges,
    interGroupImports,
    interDetailedGroupImports: interDetailedGroupImports.slice(0, 120),
    intraGroupDensity,
    intraDetailedGroupDensity,
    patternMatches,
    detailedPatternMatches,
    filePatternCounts,
    filePatterns,
    deploymentTopology,
    dataPipeline,
    docCoverage,
    dependencyDirection,
    coarseDependencyDirection,
    fileStats: {
      totalFileNodes: fileNodes.length,
      filesPerGroup,
      filesPerDetailedGroup,
      nodeTypeCounts,
      validImportEdges: vImports.length,
      droppedImportEdges: importEdges.length - vImports.length,
      validAllEdges: vAll.length,
    },
    fileFanIn: topFanIn,
    fileFanOut: topFanOut,
  };

  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2));
  console.error('OK: wrote ' + outputPath);
}

try { main(); } catch (err) { console.error(err && err.stack || String(err)); process.exit(1); }
