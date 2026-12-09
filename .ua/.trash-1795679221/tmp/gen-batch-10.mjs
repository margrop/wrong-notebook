import fs from 'fs';

const ROOT = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook';
const input = JSON.parse(fs.readFileSync(ROOT + '/.ua/tmp/batch-input-10.json', 'utf8'));
const importData = input.batchImportData;

// [path, fileSummary, fileTags, fileComplexity, languageNotes?]
const fileDefs = [
['src/components/geogebra-demo.tsx','客户端动态加载 GeoGebra 小程序并执行 AI 生成的绘图命令，渲染可交互的几何演示图，支持重新生成、删除与全屏切换。',['component','geogebra','图形渲染','动态加载'],'complex','通过 innerHTML 注入 GeoGebra DOM 并让 React 的 diff 永不进入该节点，避免受控冲突；deployggb.js 用模块级 Promise 做单例加载。'],
['src/components/icons/github-icon.tsx','GitHub 品牌 SVG 图标组件，供关于设置等入口引用。',['icon','svg','component'],'simple'],
['src/components/import-file-button.tsx','封装隐藏 input 的文件选择按钮，按允许的导入文件类型过滤并向父组件回调所选文件。',['component','文件上传','按钮','导入'],'simple'],
['src/components/import-tasks/import-tasks-indicator.tsx','应用外壳中的导入任务进度指示器，轮询进行中的批量导入任务并在完成后提示。',['component','后台任务','进度指示','轮询'],'moderate'],
['src/components/import-tasks/review-figure-tools.tsx','导入任务校对页的配图工具栏：调用重新生成配图（可框选原图区域）与去掉配图（仅改草稿）。',['component','配图','校对','工具栏'],'simple'],
['src/components/notebook-card.tsx','错题本列表页的卡片组件，展示名称、学段学科范围标签与错题数量。',['component','卡片','错题本','列表项'],'simple'],
['src/components/notebook-scope-label.tsx','渲染错题本的学段/学科范围标签，并提供 useNotebookScopeLabels 供其他组件复用标签文案映射。',['component','hook','i18n','错题本'],'simple'],
['src/components/outdated-browser-notice.tsx','检测 Chromium 内核版本过旧时在页面顶部显示升级浏览器提示。',['component','浏览器兼容','提示','客户端'],'simple'],
['src/components/practice/practice-history.tsx','智能练习已生成变式题的浏览管理：按错题本、知识点、难度与作答状态筛选，分页加载并支持删除。',['component','练习','列表','筛选','分页'],'complex'],
['src/components/providers.tsx','应用根布局的全局 Provider 聚合：嵌套主题、语言、时区、题号、移动端导航等 Context，并渲染外壳与全局对话框、安装前端错误日志。',['entry-point','provider','全局配置','context'],'simple'],
['src/components/question-similarity-dialog.tsx','两题相似度对比对话框：调用判重接口展示对比结果，内嵌阈值调整并在保存后重新读取。',['component','对话框','相似度','判重'],'moderate'],
['src/components/regenerate-answer-button.tsx','重新生成错题 AI 解答的按钮，借助 useRunningTask 防止同一任务重复触发。',['component','按钮','ai','重新生成'],'moderate'],
['src/components/regenerate-figure-button.tsx','重新生成题目配图按钮：支持先框选/裁剪原图区域，再将图片提交给后台重绘任务。',['component','按钮','配图','裁剪','ai'],'moderate'],
['src/components/rename-notebook-dialog.tsx','重命名错题本的对话框，提交后回调父组件刷新。',['component','对话框','错题本','表单'],'moderate'],
['src/components/replace-question-image-button.tsx','替换题目原图的按钮：经图片处理管线裁剪后上传新图。',['component','按钮','图片替换','裁剪'],'moderate'],
['src/components/retag-item-button.tsx','对单道错题重新进行 AI 知识点标注的按钮，完成后回调建议结果。',['component','按钮','标签','ai'],'moderate'],
['src/components/retag-notebook-button.tsx','对整个错题本批量重新打知识点标签的按钮，以防重复后台任务方式执行。',['component','按钮','标签','后台任务'],'moderate'],
['src/components/service-worker-register.tsx','客户端注册 PWA service worker 的无渲染组件，供根布局挂载。',['component','service-worker','pwa','离线'],'simple'],
['src/components/settings-dialog.tsx','设置大对话框：以 tabs 组织常规、AI 配置、提示词、语音、数据备份、调试日志、危险操作、管理等各设置分区。',['component','对话框','设置','tabs'],'complex'],
['src/components/settings/about-settings.tsx','关于分区：展示项目 GitHub 仓库链接与安卓 App 连接状态入口。',['component','设置','关于','外部链接'],'moderate'],
['src/components/settings/ai-consent-setting.tsx','AI 服务使用授权（隐私同意）设置，控制是否允许向第三方 AI 提供商发送数据。',['component','设置','隐私','ai'],'moderate'],
['src/components/settings/android-app-setting.tsx','通过安卓 WebView 桥接对象显示原生 App 的连接状态与信息。',['component','设置','android','bridge'],'simple'],
['src/components/settings/cnm-tag-import-settings.tsx','管理员导入人教版课标知识点（cn-math-taxonomy）topics JSON，导入后创建错题本时可选用该标签体系。',['component','设置','知识点','管理员','导入'],'moderate'],
['src/components/settings/danger-zone-settings.tsx','危险操作区：清空练习记录与错题；管理员可迁移系统标签、重置系统。',['component','设置','危险操作','管理员'],'moderate'],
['src/components/settings/data-backup-settings.tsx','数据备份分区：导出 JSON 备份下载、导入备份文件还原数据并展示逐项统计。',['component','设置','备份','导入导出'],'complex'],
['src/components/settings/debug-log-settings.tsx','调试日志分区：开关调试模式、查看/下载/清空前端调试日志，时间按用户时区展示。',['component','设置','调试','日志'],'moderate'],
['src/components/settings/delete-account-settings.tsx','删除账户设置：密码确认对话框后调用接口注销账户并登出。',['component','设置','账户删除','安全'],'moderate'],
['src/components/settings/mobile-nav-preference-setting.tsx','移动端底部导航第四项的偏好设置，选择后写入 MobileNavContext。',['component','设置','移动端','导航'],'simple'],
['src/components/settings/paper-group-settings.tsx','卷别分组管理：分组的增删改查与停用启用，基于 usePaperGroups 缓存刷新。',['component','设置','试卷','分组','crud'],'moderate'],
['src/components/settings/question-grade-setting.tsx','题目年级偏好设置：选择年级识别模式（固定/自动）与固定年级学期，按账户保存。',['component','设置','年级','ai'],'moderate'],
];

// [funcName, lineRange, summary, tags, complexity, exported]
const funcDefs = {
'src/components/geogebra-demo.tsx':[
 ['loadGeoGebraScript',[47,65],'以模块级 Promise 单例方式动态注入 deployggb.js 脚本，失败时重置以便重试。',['utility','动态加载','单例'],'simple',false],
 ['GeogebraDemo',[86,300],'GeoGebra 演示组件：初始化 applet、执行绘图命令、处理尺寸变化，并提供重新生成/删除/全屏工具栏。',['component','geogebra','图形渲染','event-handler'],'complex',true],
],
'src/components/icons/github-icon.tsx':[
 ['GithubIcon',[4,23],'渲染 GitHub 标志路径的 SVG 图标组件。',['icon','svg','component'],'simple',true],
],
'src/components/import-file-button.tsx':[
 ['ImportFileButton',[26,70],'文件导入按钮：渲染隐藏 input，按类型过滤选择文件并回调 onFile，支持外部 ref 复用。',['component','文件上传','按钮','导入'],'simple',true],
],
'src/components/import-tasks/import-tasks-indicator.tsx':[
 ['ImportTasksIndicator',[19,68],'顶栏导入任务指示器：展示进行中任务数量与进度，点击进入任务详情。',['component','后台任务','进度指示','轮询'],'moderate',true],
],
'src/components/import-tasks/review-figure-tools.tsx':[
 ['ReviewFigureTools',[24,43],'校对页配图工具条：组合 RegenerateFigureButton 与去掉配图按钮，仅操作当前草稿。',['component','配图','校对','工具栏'],'simple',true],
],
'src/components/notebook-card.tsx':[
 ['NotebookCard',[34,65],'错题本卡片：显示名称、学段学科标签、错题计数并响应点击进入。',['component','卡片','错题本','列表项'],'simple',true],
],
'src/components/notebook-scope-label.tsx':[
 ['useNotebookScopeLabels',[7,17],'返回学段与学科显示名的映射 hook，按当前语言取文案。',['hook','i18n','utility'],'simple',true],
 ['NotebookScopeLabel',[25,33],'以徽章样式渲染单个错题本的学段/学科范围标签。',['component','徽章','错题本'],'simple',true],
],
'src/components/outdated-browser-notice.tsx':[
 ['OutdatedBrowserNotice',[12,28],'客户端检测浏览器内核版本，过旧时渲染升级提示横幅。',['component','浏览器兼容','提示'],'simple',true],
],
'src/components/practice/practice-history.tsx':[
 ['PracticeHistory',[24,207],'练习历史组件：加载变式题列表，支持多条件筛选、加载更多与删除。',['component','练习','列表','筛选','分页'],'complex',true],
],
'src/components/providers.tsx':[
 ['Providers',[19,43],'聚合全部全局 Context Provider 与外壳组件，为应用提供统一的客户端根组件。',['provider','入口点','context'],'simple',true],
],
'src/components/question-similarity-dialog.tsx':[
 ['QuestionSimilarityDialog',[20,91],'打开时调用 /api/error-items/similarity 对比两题相似度，渲染 Markdown 对比结果并支持阈值调整刷新。',['component','对话框','相似度','判重'],'moderate',true],
],
'src/components/regenerate-answer-button.tsx':[
 ['RegenerateAnswerButton',[24,82],'触发单题解答重新生成，二次确认后调用接口并借助运行中任务状态防止重复。',['component','按钮','ai','重新生成'],'moderate',true],
],
'src/components/regenerate-figure-button.tsx':[
 ['RegenerateFigureButton',[35,148],'打开裁剪框选原图区域，经 image-pipeline 处理后提交配图重绘后台任务，完成后回读结果。',['component','按钮','配图','裁剪'],'moderate',true],
],
'src/components/rename-notebook-dialog.tsx':[
 ['RenameNotebookDialog',[26,84],'受控重命名对话框：校验非空后提交新名称并回调 onRename。',['component','对话框','错题本','表单'],'moderate',true],
],
'src/components/replace-question-image-button.tsx':[
 ['ReplaceQuestionImageButton',[25,99],'选择并裁剪新图片替换题目原图，上传成功后触发 onDone。',['component','按钮','图片替换','裁剪'],'moderate',true],
],
'src/components/retag-item-button.tsx':[
 ['RetagItemButton',[24,86],'对单题重新打知识点标签，运行中任务状态防止重复提交。',['component','按钮','标签','ai'],'moderate',true],
],
'src/components/retag-notebook-button.tsx':[
 ['RetagNotebookButton',[28,109],'确认后对整个错题本发起批量重打标签后台任务，完成后回调刷新。',['component','按钮','标签','后台任务'],'moderate',true],
],
'src/components/service-worker-register.tsx':[
 ['ServiceWorkerRegister',[10,19],'挂载时注册 /sw.js service worker，失败仅记录日志。',['component','service-worker','pwa'],'simple',true],
],
'src/components/settings-dialog.tsx':[
 ['SettingsDialog',[61,229],'设置对话框主体：按 tabs 编排各设置分区组件，处理打开关闭与管理员可见性。',['component','对话框','设置','tabs'],'complex',true],
],
'src/components/settings/about-settings.tsx':[
 ['AboutSettings',[12,62],'关于分区组件：项目仓库链接与安卓 App 设置入口。',['component','设置','关于'],'simple',true],
],
'src/components/settings/ai-consent-setting.tsx':[
 ['AiConsentSetting',[17,75],'加载并保存 AI 使用授权偏好，跳转到隐私政策链接。',['component','设置','隐私','ai'],'moderate',true],
],
'src/components/settings/android-app-setting.tsx':[
 ['AndroidAppSetting',[13,37],'读取安卓桥接信息展示原生 App 状态，Web 环境下隐藏。',['component','设置','android'],'simple',true],
],
'src/components/settings/cnm-tag-import-settings.tsx':[
 ['CnmTagImportSettings',[18,109],'加载 cnm 标签体系导入状态，选择 topics JSON 文件后带长超时提交管理员导入接口。',['component','设置','知识点','导入'],'moderate',true],
],
'src/components/settings/danger-zone-settings.tsx':[
 ['ActionCard',[33,52],'危险操作卡片：按 info/danger/critical 三种色调渲染标题、说明与操作按钮。',['component','卡片','样式变体'],'simple',false],
 ['DangerZoneSettings',[55,154],'危险操作区：清空练习记录/错题、管理员迁移标签与初始化系统，均带二次确认。',['component','设置','危险操作','管理员'],'moderate',true],
],
'src/components/settings/data-backup-settings.tsx':[
 ['formatImportResult',[26,36],'把导入统计数字拼装成人类可读的结果文案。',['utility','格式化','备份'],'simple',false],
 ['DataBackupSettings',[39,238],'备份分区：管理员导出全量数据下载，选择文件导入还原并展示逐项统计与超限校验。',['component','设置','备份','导入导出'],'complex',true],
],
'src/components/settings/debug-log-settings.tsx':[
 ['DebugLogSettings',[22,126],'调试日志分区：切换调试模式、列出/下载/清空调试条目，时间按用户时区格式化。',['component','设置','调试','日志'],'moderate',true],
],
'src/components/settings/delete-account-settings.tsx':[
 ['DeleteAccountSettings',[21,103],'删除账户分区：密码确认对话框提交注销请求，成功后跳转登出。',['component','设置','账户删除','安全'],'moderate',true],
],
'src/components/settings/mobile-nav-preference-setting.tsx':[
 ['MobileNavPreferenceSetting',[13,53],'下拉选择移动端底部导航第四项并持久化到 MobileNavContext。',['component','设置','移动端','导航'],'simple',true],
],
'src/components/settings/paper-group-settings.tsx':[
 ['PaperGroupSettings',[16,187],'卷别分组管理界面：新建、重命名、删除与停用启用分组，操作后刷新缓存。',['component','设置','试卷','crud'],'moderate',true],
],
'src/components/settings/question-grade-setting.tsx':[
 ['QuestionGradeSetting',[21,104],'加载/保存账户级年级识别模式与固定年级学期，含请求竞态版本控制。',['component','设置','年级','ai'],'moderate',true],
],
};
// fix malformed entries written with a stray bracket (ImportFileButton/PracticeHistory)
funcDefs['src/components/import-file-button.tsx'][0] = ['ImportFileButton',[26,70],'文件导入按钮：渲染隐藏 input，按类型过滤选择文件并回调 onFile，支持外部 ref 复用。',['component','文件上传','按钮','导入'],'simple',true];
funcDefs['src/components/practice/practice-history.tsx'][0] = ['PracticeHistory',[24,207],'练习历史组件：加载变式题列表，支持多条件筛选、加载更多与删除。',['component','练习','列表','筛选','分页'],'complex',true];

// custom cross-file calls edges: [sourceFile, sourceFunc, targetNodeId]
const callsEdges = [
['src/components/geogebra-demo.tsx','GeogebraDemo','function:src/lib/geogebra-commands.ts:parseCommands'],
['src/components/geogebra-demo.tsx','GeogebraDemo','function:src/lib/geogebra-commands.ts:runCommands'],
['src/components/import-tasks/import-tasks-indicator.tsx','ImportTasksIndicator','function:src/lib/hooks/use-import-tasks.ts:useImportTaskList'],
['src/components/providers.tsx','Providers','function:src/lib/frontend-logger.ts:installGlobalErrorLogging'],
['src/components/providers.tsx','Providers','function:src/components/service-worker-register.tsx:ServiceWorkerRegister'],
['src/components/import-tasks/review-figure-tools.tsx','ReviewFigureTools','function:src/components/regenerate-figure-button.tsx:RegenerateFigureButton'],
['src/components/notebook-card.tsx','NotebookCard','function:src/components/notebook-scope-label.tsx:NotebookScopeLabel'],
['src/components/outdated-browser-notice.tsx','OutdatedBrowserNotice','function:src/lib/browser-support.ts:detectOutdatedEngine'],
['src/components/regenerate-answer-button.tsx','RegenerateAnswerButton','function:src/lib/hooks/use-running-task.ts:useRunningTask'],
['src/components/regenerate-figure-button.tsx','RegenerateFigureButton','function:src/lib/hooks/use-running-task.ts:useRunningTask'],
['src/components/retag-item-button.tsx','RetagItemButton','function:src/lib/hooks/use-running-task.ts:useRunningTask'],
['src/components/retag-notebook-button.tsx','RetagNotebookButton','function:src/lib/hooks/use-running-task.ts:useRunningTask'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/about-settings.tsx:AboutSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/ai-consent-setting.tsx:AiConsentSetting'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/cnm-tag-import-settings.tsx:CnmTagImportSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/danger-zone-settings.tsx:DangerZoneSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/data-backup-settings.tsx:DataBackupSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/debug-log-settings.tsx:DebugLogSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/delete-account-settings.tsx:DeleteAccountSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/paper-group-settings.tsx:PaperGroupSettings'],
['src/components/settings-dialog.tsx','SettingsDialog','function:src/components/settings/question-grade-setting.tsx:QuestionGradeSetting'],
['src/components/settings/data-backup-settings.tsx','DataBackupSettings','function:src/lib/hooks/use-running-task.ts:useRunningTask'],
['src/components/settings/paper-group-settings.tsx','PaperGroupSettings','function:src/lib/hooks/use-paper-groups.ts:usePaperGroups'],
['src/components/settings/mobile-nav-preference-setting.tsx','MobileNavPreferenceSetting','function:src/contexts/MobileNavContext.tsx:useMobileNav'],
['src/components/settings/debug-log-settings.tsx','DebugLogSettings','function:src/lib/debug-log.ts:getDebugLogEntries'],
['src/components/settings/debug-log-settings.tsx','DebugLogSettings','function:src/lib/debug-log.ts:clearDebugLogs'],
];

const nodes = [];
const edges = [];
const fileToPart = {};

// alphabetical order by path, chunk into 3 parts of 10
const paths = fileDefs.map(f => f[0]).sort();
paths.forEach((p, i) => { fileToPart[p] = Math.floor(i / 10); });

for (const def of fileDefs) {
  const [path, summary, tags, complexity, notes] = def;
  nodes.push({ id: 'file:' + path, type: 'file', name: path.split('/').pop(), filePath: path, summary, tags, complexity, ...(notes ? { languageNotes: notes } : {}) });
  for (const imp of (importData[path] || [])) {
    edges.push({ source: 'file:' + path, target: 'file:' + imp, type: 'imports', direction: 'forward', weight: 0.7 });
  }
  for (const [name, lineRange, s, t, c, exported] of funcDefs[path]) {
    const id = 'function:' + path + ':' + name;
    nodes.push({ id, type: 'function', name, filePath: path, lineRange, summary: s, tags: t, complexity: c });
    edges.push({ source: 'file:' + path, target: id, type: 'contains', direction: 'forward', weight: 1.0 });
    if (exported) edges.push({ source: 'file:' + path, target: id, type: 'exports', direction: 'forward', weight: 0.8 });
  }
}
for (const [srcFile, srcFn, target] of callsEdges) {
  edges.push({ source: 'function:' + srcFile + ':' + srcFn, target, type: 'calls', direction: 'forward', weight: 0.8 });
}

// partition: edges whose source node belongs to the part
const nodePart = {};
for (const n of nodes) nodePart[n.id] = fileToPart[n.filePath];
const parts = [{ nodes: [], edges: [] }, { nodes: [], edges: [] }, { nodes: [], edges: [] }];
for (const n of nodes) parts[nodePart[n.id]].nodes.push(n);
for (const e of edges) parts[nodePart[e.source]].edges.push(e);

// validation
const expectedImports = Object.values(importData).reduce((a, v) => a + v.length, 0);
const actualImports = edges.filter(e => e.type === 'imports').length;
if (expectedImports !== actualImports) throw new Error('import edge mismatch ' + expectedImports + ' vs ' + actualImports);
const ids = new Set(nodes.map(n => n.id));
if (ids.size !== nodes.length) throw new Error('duplicate node ids');
for (const e of edges) {
  if (!ids.has(e.source)) throw new Error('edge source not a node: ' + e.source);
  if (e.source === e.target) throw new Error('self edge: ' + e.source);
}
for (let k = 0; k < 3; k++) {
  const frag = { nodes: parts[k].nodes, edges: parts[k].edges };
  fs.writeFileSync(ROOT + '/.ua/intermediate/batch-10-part-' + (k + 1) + '.json', JSON.stringify(frag, null, 2));
  console.log('part', k + 1, 'nodes', frag.nodes.length, 'edges', frag.edges.length);
}
console.log('TOTAL nodes', nodes.length, 'edges', edges.length, 'imports', actualImports);
