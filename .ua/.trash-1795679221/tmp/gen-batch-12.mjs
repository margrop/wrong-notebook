import fs from 'fs';

const UA = 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua';
const input = JSON.parse(fs.readFileSync(`${UA}/tmp/batch-input-12.json`, 'utf8'));
const batchImportData = input.batchImportData;
const batchFiles = input.files;
const batchPaths = new Set(batchFiles.map(f => f.path));

const importTargets = new Set();
for (const arr of Object.values(batchImportData)) for (const p of arr) importTargets.add(p);

const neighborPaths = new Set();
const neighborSymbols = new Set();
for (const arr of Object.values(input.neighborMap || {})) {
  for (const n of arr) {
    neighborPaths.add(n.path);
    for (const s of n.symbols || []) neighborSymbols.add(`${n.path}:${s}`);
  }
}

const nodes = [];
const edges = [];
const nodeIds = new Set();

function addNode(n) {
  if (nodeIds.has(n.id)) throw new Error('duplicate node id: ' + n.id);
  nodeIds.add(n.id);
  nodes.push(n);
}

function fileNode(path, summary, tags, complexity, languageNotes) {
  const id = `file:${path}`;
  const n = { id, type: 'file', name: path.split('/').pop(), filePath: path, summary, tags, complexity };
  if (languageNotes) n.languageNotes = languageNotes;
  addNode(n);
  return id;
}

function fnNode(path, name, lineRange, summary, tags, complexity, exported, languageNotes) {
  const id = `function:${path}:${name}`;
  const n = { id, type: 'function', name, filePath: path, lineRange, summary, tags, complexity };
  if (languageNotes) n.languageNotes = languageNotes;
  addNode(n);
  edges.push({ source: `file:${path}`, target: id, type: 'contains', direction: 'forward', weight: 1.0 });
  if (exported) edges.push({ source: `file:${path}`, target: id, type: 'exports', direction: 'forward', weight: 0.8 });
  return id;
}

// ============ 文件节点 + 函数节点 ============

let p;

// 1 admin/page.tsx
p = 'src/app/admin/page.tsx';
fileNode(p, '管理后台仪表盘页面：校验当前会话为管理员后拉取 /api/admin/dashboard 数据，渲染概览卡片、每日趋势图、学科分布与掌握度分布以及用户列表。', ['页面路由', '管理后台', '数据看板', '客户端组件'], 'moderate');
fnNode(p, 'AdminPage', [18, 104], '默认导出页面组件：守卫管理员角色（非管理员重定向首页），加载失败提供重试按钮，成功后组合图表组件与用户表格。', ['页面组件', '权限校验', '数据加载'], 'moderate', true);

// 2 admin/user/[id]/page.tsx
p = 'src/app/admin/user/[id]/page.tsx';
fileNode(p, '管理后台用户详情页：展示指定用户的错题本、掌握度统计、学科分布与最近错题记录，并提供 view-as 入口让管理员以该用户视角进入界面。', ['页面路由', '管理后台', '用户详情', '客户端组件'], 'complex');
fnNode(p, 'AdminUserDetailPage', [19, 293], '页面组件：加载 /api/admin/users/[id] 数据，渲染各统计区块；enterViewAs 调用 view-as API 后跳转并刷新会话。', ['页面组件', '数据加载', '管理员操作'], 'complex', true);

// 3 error-items/[id]/page.tsx
p = 'src/app/error-items/[id]/page.tsx';
fileNode(p, '错题详情页：加载单条错题记录，组合题干卡片、笔记、解析、错误答案、掌握度面板、GeoGebra 与 SVG 动画讲解等区块，支持难度即时调整与多字段保存。', ['页面路由', '错题详情', '内容编辑', '客户端组件'], 'complex', '按用户配置（educationStage、enableGeogebra、enableSvgAnimation）动态显示对应内容区块。');
fnNode(p, 'ErrorDetailPage', [34, 237], '页面组件：fetchItem 加载错题并处理 404 跳转；saveFields/handleDifficultyChange 通过 PUT 保存编辑字段；reload 触发各子卡片重新取值。', ['页面组件', '数据加载', '字段保存'], 'complex', true);

// 4 eula/page.tsx
p = 'src/app/eula/page.tsx';
fileNode(p, 'EULA（最终用户许可协议）页面：按当前语言用 MarkdownRenderer 渲染 lib/eula/text 中的协议全文。', ['页面路由', '法律文本', '静态内容', '客户端组件'], 'simple');
fnNode(p, 'EulaPage', [9, 17], '默认导出页面组件：读取双语 EULA 文本并以 Markdown 渲染，设置页面标题。', ['页面组件', '静态文本'], 'simple', true);

// 5 exams/[id]/exam-detail-questions.tsx
p = 'src/app/exams/[id]/exam-detail-questions.tsx';
fileNode(p, '试卷详情的题目列表组件：支持按题型分组显示大题标题与计分统计，逐题渲染 ExamQuestionCard 并透传作答结果、分值与配图缩放等回调。', ['组件', '试卷', '题目列表', '客户端组件'], 'moderate');
fnNode(p, 'SectionHeader', [32, 50], '大题标题：显示分组标题、已计分/未计分题目数量摘要。', ['子组件', '分组标题'], 'simple', false);
fnNode(p, 'GroupedQuestions', [53, 96], '按大题分组渲染题目卡片列表，透传各保存回调。', ['子组件', '列表渲染'], 'moderate', false);
fnNode(p, 'ExamDetailQuestions', [99, 172], '命名导出的题目列表容器：调用 groupExamQuestions 分组，并在分组/不分组两种模式间切换渲染。', ['容器组件', '条件渲染'], 'moderate', true);

// 6 exams/[id]/page.tsx
p = 'src/app/exams/[id]/page.tsx';
fileNode(p, '试卷详情页：加载试卷与题目，支持开始练习（草稿作答）、保存作答结果、统一配图缩放、按题型分组，并通过 useRunningTask 跟踪 AI 判题后台任务。', ['页面路由', '试卷', '练习作答', '客户端组件'], 'complex');
fnNode(p, 'ExamDetailPage', [28, 293], '页面组件：load 拉取 /api/exams/[id]，startRecording/saveResults 管理作答草稿与 POST 提交；未就绪题目被过滤。', ['页面组件', '状态机', '表单提交'], 'complex', true);

// 7 exams/[id]/print/exam-print-sheet.tsx
p = 'src/app/exams/[id]/print/exam-print-sheet.tsx';
fileNode(p, '试卷打印正文组件：渲染试卷标题、满分行、按题型分组的大题与每题作答空白区及可选答案页，供打印页克隆根节点导出 HTML。', ['组件', '试卷打印', '布局渲染', '客户端组件'], 'complex', '使用 React forwardRef 暴露打印表格根节点；满分仅统计已设分值题目，与旧版打印行为一致。');
fnNode(p, 'ExamPrintQuestion', [44, 101], '单题打印块：显示题号、分值、去配图描述的题干与按模式计算高度的作答空白区，并挂出空白高度控件。', ['子组件', '打印布局'], 'moderate', false);
fnNode(p, 'ExamPrintSectionHeader', [104, 122], '打印大题标题：分组标题加计分摘要文本。', ['子组件', '打印布局'], 'simple', false);
fnNode(p, 'ExamPrintSheet', [125, 223], 'forwardRef 组件：过滤就绪题目，按 groupByType 决定是否分组，渲染正文与可选答案页。', ['打印布局', 'forward-ref'], 'moderate', true);

// 8 exams/[id]/print/page.tsx
p = 'src/app/exams/[id]/print/page.tsx';
fileNode(p, '试卷打印设置页：管理是否包含答案、作答空白模式（localStorage 持久化）与配图缩放批量保存，克隆打印表节点后下载为 HTML 文档。', ['页面路由', '试卷打印', '配置选项', '客户端组件'], 'moderate');
fnNode(p, 'ExamPrintPage', [31, 203], '页面组件：加载试卷、changeAnswerSpace 持久化空白模式、saveQuestionFigureScale 等 PATCH 同步配图变更，downloadHtml 用 buildExamHtmlDocument 生成文件。', ['页面组件', '批量保存', '文件下载'], 'complex', true);

// 9 exams/page.tsx
p = 'src/app/exams/page.tsx';
fileNode(p, '试卷列表页：拉取 /api/exams 展示试卷摘要卡片，无试卷时自动展开新建抽屉 ExamCreateDrawer。', ['页面路由', '试卷', '列表', '客户端组件'], 'moderate');
fnNode(p, 'ExamsPage', [21, 95], '页面组件：加载试卷摘要列表并按创建时间倒序渲染，空列表时默认打开新建表单。', ['页面组件', '列表渲染'], 'moderate', true);

// 10 initialize/page.tsx
p = 'src/app/initialize/page.tsx';
fileNode(p, '系统初始化页面：查询 /api/register/status 判断是否已初始化，未完成时渲染 SetupGuide 与 InitializeForm 以创建首个管理员账户。', ['页面路由', '初始化', '认证', '客户端组件'], 'moderate');
fnNode(p, 'InitializeContent', [16, 46], '内容组件：检测初始化状态，已初始化则提示并引导跳转登录，否则渲染初始化表单。', ['子组件', '状态检测'], 'moderate', false);
fnNode(p, 'InitializePage', [48, 66], '默认导出页面：AuthShell 包裹 + Suspense 包裹 InitializeContent（供 useSearchParams 使用）。', ['页面组件', 'suspense'], 'simple', true);

// 11 login/page.tsx
p = 'src/app/login/page.tsx';
fileNode(p, '登录页：用户名密码表单调用 next-auth signIn，检查注册开放状态，按错误类型（如 TOO_MANY_ATTEMPTS）提示并支持跳转注册或初始化。', ['页面路由', '认证', '登录表单', '客户端组件'], 'moderate');
fnNode(p, 'LoginPage', [17, 124], '页面组件：handleSubmit 执行 signIn("credentials")，成功后跳转来源页并 router.refresh；失败分类显示错误文案。', ['页面组件', '表单提交', '错误处理'], 'moderate', true);

// 12 practice/page.tsx
p = 'src/app/practice/page.tsx';
fileNode(p, '举一反三练习页：经 usePracticeSession 管理变式题生成、作答提交与批改反馈，组织难度选择、题目来源、历史与快捷入口等子组件。', ['页面路由', '练习', '客户端组件'], 'moderate', '导出 force-dynamic 路由段配置；用 Suspense 包裹依赖 useSearchParams 的内容组件。');
fnNode(p, 'PracticeContent', [27, 168], '练习主体：读取 ?id= 错题来源，渲染生成按钮、题目详情、作答输入与批改结果。', ['子组件', '会话状态'], 'moderate', false);
fnNode(p, 'PracticeRoot', [170, 195], '根内容：按参数决定展示练习界面或历史记录/题目详情视图，提供返回导航。', ['子组件', '视图切换'], 'moderate', false);
fnNode(p, 'PracticePage', [197, 209], '默认导出页面：Suspense 包裹 PracticeRoot。', ['页面组件', 'suspense'], 'simple', true);

// 13 print-preview/page.tsx
p = 'src/app/print-preview/page.tsx';
fileNode(p, '打印预览页：分页拉取错题数据（fetchAllPages），管理打印选项本地存储、批量保存作答空白高度，预加载图片后触发 window.print。', ['页面路由', '打印预览', '分页加载', '客户端组件'], 'moderate');
fnNode(p, 'PrintPreviewContent', [37, 199], '内容组件：读取存储的打印选项、拉取全部页面条目、管理选择状态，handlePrint 加载图片并调用浏览器打印。', ['子组件', '打印流程'], 'complex', false);
fnNode(p, 'PrintPreviewPage', [201, 208], '默认导出页面：Suspense 包裹 PrintPreviewContent。', ['页面组件', 'suspense'], 'simple', true);

// 14 register/page.tsx
p = 'src/app/register/page.tsx';
fileNode(p, '注册页：提交昵称、邮箱、密码、时区等表单到 /api/register，校验注册开放状态与两次密码一致，成功后提示并跳转登录。', ['页面路由', '认证', '注册表单', '客户端组件'], 'complex');
fnNode(p, 'RegisterPage', [21, 281], '页面组件：checkRegistrationStatus 查询注册开关，handleSubmit 完成字段校验与注册请求，错误经 getApiErrorMessage 展示。', ['页面组件', '表单校验', '错误处理'], 'complex', true);

// 15 review/page.tsx
p = 'src/app/review/page.tsx';
fileNode(p, '复习页：按艾宾浩斯式复习间隔（review-schedule）拉取到期错题，分页展示逾期/到期文案，支持进入复习会话并在结束后刷新列表。', ['页面路由', '复习计划', '分页', '客户端组件'], 'moderate');
fnNode(p, 'ReviewContent', [29, 166], '内容组件：解析 ?page= 参数，fetchDue 加载到期复习项，changePage 以 router.replace 同步 URL，closeSession 结束后重新拉取。', ['子组件', '分页', '数据加载'], 'moderate', false);
fnNode(p, 'ReviewPage', [168, 180], '默认导出页面：Suspense 包裹 ReviewContent。', ['页面组件', 'suspense'], 'simple', true);

// 16 setup/page.tsx
p = 'src/app/setup/page.tsx';
fileNode(p, '系统设置向导页：校验登录后读取 /api/setup 状态，渲染 SetupWizard 完成强制改密与初始配置，支持退出登录。', ['页面路由', '初始化', '设置向导', '客户端组件'], 'moderate');
fnNode(p, 'SetupPage', [19, 65], '页面组件：未登录重定向，拉取 setup 状态后传入向导，mustChangePassword 时提示修改。', ['页面组件', '状态检测'], 'moderate', true);

// 17 stats/page.tsx
p = 'src/app/stats/page.tsx';
fileNode(p, '统计页：以 Tabs 组织练习统计、错答统计、活动热力图、重复错题与标签管理五个视图，活动标签与筛选范围通过 URL 搜索参数持久化。', ['页面路由', '统计', '标签页', '客户端组件'], 'moderate');
fnNode(p, 'StatsTabs', [26, 93], '标签容器：从 ?tab= 读取活动标签，handleTabChange 与 buildUrl 同步标签及时间范围参数，渲染对应统计组件。', ['子组件', 'url-状态同步'], 'moderate', false);
fnNode(p, 'StatsPage', [95, 110], '默认导出页面：PageHeader 加 Suspense 包裹的 StatsTabs。', ['页面组件', 'suspense'], 'simple', true);

// 18 components/admin/admin-user-table.tsx
p = 'src/components/admin/admin-user-table.tsx';
fileNode(p, '管理后台用户表格组件：按注册时间排序展示用户行（角色、错题数、AI 用量等），支持展开查看用量明细并跳转用户详情。', ['组件', '管理后台', '数据表格', '客户端组件'], 'moderate');
fnNode(p, 'UserTable', [14, 141], '命名导出组件：渲染用户行与可展开的 AI 用量子表，时间经用户时区格式化。', ['表格组件', '展开行'], 'moderate', true);

// 19 components/admin/dashboard-charts.tsx
p = 'src/components/admin/dashboard-charts.tsx';
fileNode(p, '管理后台图表组件集：概览数字卡片、每日趋势条形图、学科分布条与掌握度分布卡片，全部由 div + Tailwind 手绘实现。', ['组件', '数据可视化', '管理后台', '纯css图表'], 'moderate', '未引入第三方图表库，趋势图用百分比宽度的 div 条形实现。');
fnNode(p, 'OverviewCards', [9, 58], '总览卡片行：用户、题目、今日新增、AI 调用等指标网格。', ['图表组件'], 'simple', true);
fnNode(p, 'DailyTrendChart', [60, 93], '每日趋势条形图：按最大值归一化渲染近 7 天新增题量。', ['图表组件', '条形图'], 'simple', true);
fnNode(p, 'SubjectDistributionChart', [95, 139], '学科分布：横向堆叠条显示各学科占比。', ['图表组件', '占比统计'], 'simple', true);
fnNode(p, 'MasteryDistributionCard', [141, 189], '掌握度分布卡片：各掌握状态数量与百分比列表。', ['图表组件', '占比统计'], 'simple', true);

// 20 components/auth-shell.tsx
p = 'src/components/auth-shell.tsx';
fileNode(p, '认证页面外壳布局：居中卡片式布局承载登录、注册等认证页内容，支持宽版模式与多语言页脚。', ['组件', '布局', '认证'], 'simple');
fnNode(p, 'AuthShell', [13, 33], '命名导出布局组件：渲染居中标题与 children 卡片容器。', ['布局组件', '复用'], 'simple', true);

// 21 components/correction-editor/preview-panel.tsx
p = 'src/components/correction-editor/preview-panel.tsx';
fileNode(p, '订正编辑器预览面板：以卡片分组实时渲染题干、答案、配图与批注预览，供左侧编辑内容所见即所得查看。', ['组件', '预览', '订正编辑器'], 'moderate');
fnNode(p, 'PreviewCard', [18, 27], '预览小卡片：标题加内容的通用容器。', ['子组件', '复用'], 'simple', false);
fnNode(p, 'PreviewPanel', [30, 75], '命名导出面板：组合 MarkdownRenderer 与 QuestionFigure 渲染各字段预览。', ['面板组件', 'markdown'], 'moderate', true);

// 22 components/difficulty-stars.tsx
p = 'src/components/difficulty-stars.tsx';
fileNode(p, '难度星级组件：以 1-5 星（含未评级）展示与选择题目难度，可只读展示或交互设置，无障碍标签完整。', ['组件', '评分控件', '复用', '无障碍'], 'moderate');
fnNode(p, 'DifficultyStars', [21, 58], '命名导出组件：STAR_VALUES 渲染星标按钮，点击回调 onChange，只读时渲染静态星形。', ['控件组件', '交互'], 'moderate', true);

// 23 components/error-detail/edit-controls.tsx
p = 'src/components/error-detail/edit-controls.tsx';
fileNode(p, '错题详情各区块共用的编辑控件：编辑按钮、保存/取消按钮组与区块头三个小组件。', ['组件', '表单控件', '复用', '客户端组件'], 'simple');
fnNode(p, 'EditButton', [14, 21], '编辑入口按钮（笔图标）。', ['控件组件'], 'simple', true);
fnNode(p, 'SaveCancelButtons', [30, 39], '保存/取消按钮组，可附加自定义操作。', ['控件组件'], 'simple', true);
fnNode(p, 'SectionHeader', [48, 50], '区块头：标题加右侧操作区。', ['布局组件'], 'simple', true);

// 24 components/error-detail/figure-scale-editor.tsx
p = 'src/components/error-detail/figure-scale-editor.tsx';
fileNode(p, '配图缩放编辑器：调整题目配图的缩放比例与对齐方式并保存，支持直接编辑配图 SVG 源码，含校验、toast 反馈与错误日志。', ['组件', '配图编辑', '表单', '客户端组件'], 'moderate');
fnNode(p, 'FigureScaleEditor', [40, 189], '命名导出组件：维护缩放/对齐草稿状态，save 校验后回调 onSave，saveSource 提交 SVG 源码变更。', ['编辑组件', '表单校验'], 'moderate', true);

// 25 components/error-detail/image-viewer.tsx
p = 'src/components/error-detail/image-viewer.tsx';
fileNode(p, '图片查看器：全屏遮罩展示原题图片，点击关闭按钮或遮罩退出。', ['组件', '图片查看', '模态'], 'simple');
fnNode(p, 'ImageViewer', [11, 36], '命名导出组件：fixed 遮罩 + 居中大图 + 关闭按钮。', ['模态组件'], 'simple', true);

// 26 components/error-detail/markdown-field-card.tsx
p = 'src/components/error-detail/markdown-field-card.tsx';
fileNode(p, '可编辑 Markdown 字段卡片：封装 useEditableField，在 MarkdownRenderer 只读视图与 MarkdownEditor 编辑态间切换的通用卡片。', ['组件', '内容编辑', 'markdown', '复用'], 'moderate');
fnNode(p, 'MarkdownFieldCard', [32, 58], '命名导出组件：编辑态显示编辑器与保存/取消，只读态渲染 Markdown 并附编辑按钮。', ['编辑组件'], 'moderate', true);

// 27 components/error-detail/notes-card.tsx
p = 'src/components/error-detail/notes-card.tsx';
fileNode(p, '错题笔记卡片：textarea 编辑笔记内容，保存时 PATCH /api/error-items/[id] 并回调 onUpdate，复用可编辑字段 hook。', ['组件', '内容编辑', '笔记'], 'simple');
fnNode(p, 'NotesCard', [17, 44], '命名导出组件：useEditableField 管理草稿，保存成功同步本地 item。', ['编辑组件'], 'simple', true);

// 28 components/error-detail/question-card.tsx
p = 'src/components/error-detail/question-card.tsx';
fileNode(p, '错题题干卡片：组合图片显隐切换、配图缩放、标签、拼音工具栏与重新生成配图/替换图片等控件，支持题干 Markdown 编辑。', ['组件', '错题详情', '内容编辑', '组合控件'], 'moderate');
fnNode(p, 'QuestionCard', [32, 99], '命名导出组件：useEditableField 编辑题干，保存经 saveFields 走 PUT，图片放大触发 ImageViewer。', ['编辑组件', '组合布局'], 'moderate', true);

// 29 components/error-detail/question-metadata.tsx
p = 'src/components/error-detail/question-metadata.tsx';
fileNode(p, '错题元信息卡片：编辑题目来源、题型、年级学期、所属错题本与试卷分组等字段，变更即 PUT 保存并刷新分组缓存。', ['组件', '元数据', '表单', '客户端组件'], 'moderate');
fnNode(p, 'QuestionMetadata', [31, 109], '命名导出组件：各字段独立编辑状态，update 统一提交 /api/error-items/[id] 并回调 onChanged。', ['表单组件'], 'moderate', true);

// ============ imports 边（1:1，全量） ============
let importCount = 0;
for (const f of batchFiles) {
  const list = batchImportData[f.path] || [];
  for (const target of list) {
    edges.push({ source: `file:${f.path}`, target: `file:${target}`, type: 'imports', direction: 'forward', weight: 0.7 });
    importCount++;
  }
}

// ============ calls / depends_on 边 ============
const C = (source, target) => edges.push({ source, target, type: 'calls', direction: 'forward', weight: 0.8 });
const D = (source, target) => edges.push({ source, target, type: 'depends_on', direction: 'forward', weight: 0.6 });

// 同批次组件调用
C('function:src/app/admin/page.tsx:AdminPage', 'function:src/components/admin/admin-user-table.tsx:UserTable');
C('function:src/app/admin/page.tsx:AdminPage', 'function:src/components/admin/dashboard-charts.tsx:OverviewCards');
C('function:src/app/admin/page.tsx:AdminPage', 'function:src/components/admin/dashboard-charts.tsx:DailyTrendChart');
C('function:src/app/admin/page.tsx:AdminPage', 'function:src/components/admin/dashboard-charts.tsx:SubjectDistributionChart');
C('function:src/app/admin/page.tsx:AdminPage', 'function:src/components/admin/dashboard-charts.tsx:MasteryDistributionCard');
C('function:src/app/error-items/[id]/page.tsx:ErrorDetailPage', 'function:src/components/error-detail/question-card.tsx:QuestionCard');
C('function:src/app/error-items/[id]/page.tsx:ErrorDetailPage', 'function:src/components/error-detail/notes-card.tsx:NotesCard');
C('function:src/app/error-items/[id]/page.tsx:ErrorDetailPage', 'function:src/components/error-detail/markdown-field-card.tsx:MarkdownFieldCard');
C('function:src/app/error-items/[id]/page.tsx:ErrorDetailPage', 'function:src/components/difficulty-stars.tsx:DifficultyStars');
C('function:src/app/error-items/[id]/page.tsx:ErrorDetailPage', 'function:src/components/error-detail/image-viewer.tsx:ImageViewer');
C('function:src/app/exams/[id]/page.tsx:ExamDetailPage', 'function:src/app/exams/[id]/exam-detail-questions.tsx:ExamDetailQuestions');
C('function:src/app/exams/[id]/print/page.tsx:ExamPrintPage', 'function:src/app/exams/[id]/print/exam-print-sheet.tsx:ExamPrintSheet');
C('function:src/components/error-detail/question-card.tsx:QuestionCard', 'function:src/components/error-detail/figure-scale-editor.tsx:FigureScaleEditor');
C('function:src/app/login/page.tsx:LoginPage', 'function:src/components/auth-shell.tsx:AuthShell');
C('function:src/app/register/page.tsx:RegisterPage', 'function:src/components/auth-shell.tsx:AuthShell');
C('function:src/app/setup/page.tsx:SetupPage', 'function:src/components/auth-shell.tsx:AuthShell');
C('function:src/app/initialize/page.tsx:InitializePage', 'function:src/components/auth-shell.tsx:AuthShell');

// 跨批次函数调用（符号已在 neighborMap 中确认）
C('function:src/app/admin/user/[id]/page.tsx:AdminUserDetailPage', 'function:src/lib/date-time.ts:formatDateTime');
C('function:src/app/exams/[id]/page.tsx:ExamDetailPage', 'function:src/lib/date-time.ts:formatDateTime');
C('function:src/app/exams/page.tsx:ExamsPage', 'function:src/lib/date-time.ts:formatDateTime');
C('function:src/components/admin/admin-user-table.tsx:UserTable', 'function:src/lib/date-time.ts:formatDateTime');
C('function:src/app/review/page.tsx:ReviewContent', 'function:src/lib/date-time.ts:formatDateTime');
C('function:src/app/exams/[id]/exam-detail-questions.tsx:ExamDetailQuestions', 'function:src/lib/exam/exam-sections.ts:groupExamQuestions');
C('function:src/app/exams/[id]/print/exam-print-sheet.tsx:ExamPrintSheet', 'function:src/lib/exam/exam-sections.ts:groupExamQuestions');
C('function:src/app/exams/[id]/print/exam-print-sheet.tsx:ExamPrintQuestion', 'function:src/lib/exam/exam-score.ts:formatExamScore');
C('function:src/app/exams/[id]/print/exam-print-sheet.tsx:ExamPrintQuestion', 'function:src/lib/question/question-similarity.ts:stripFigureDescriptions');
C('function:src/app/exams/[id]/print/exam-print-sheet.tsx:ExamPrintQuestion', 'function:src/lib/exam/exam-answer-space.ts:resolveQuestionAnswerSpacePx');
C('function:src/app/stats/page.tsx:StatsTabs', 'function:src/lib/stats/stats-range-core.ts:parseStatsRange');
C('function:src/components/difficulty-stars.tsx:DifficultyStars', 'function:src/lib/utils.ts:cn');
C('function:src/components/error-detail/figure-scale-editor.tsx:FigureScaleEditor', 'function:src/lib/figure-scale.ts:normalizeFigureScale');
C('function:src/components/error-detail/figure-scale-editor.tsx:FigureScaleEditor', 'function:src/lib/figure-scale.ts:normalizeFigureAlign');
C('function:src/components/error-detail/figure-scale-editor.tsx:FigureScaleEditor', 'function:src/lib/figure-scale.ts:isValidFigureScale');

// hook 依赖（消费者文件 → hook 文件）
D('file:src/app/exams/[id]/page.tsx', 'file:src/lib/hooks/use-running-task.ts');
D('file:src/app/exams/[id]/print/page.tsx', 'file:src/lib/hooks/use-saved-answer-spaces.ts');
D('file:src/app/exams/[id]/print/page.tsx', 'file:src/lib/hooks/use-stored-choice.ts');
D('file:src/app/print-preview/page.tsx', 'file:src/lib/hooks/use-paper-groups.ts');
D('file:src/app/print-preview/page.tsx', 'file:src/lib/hooks/use-saved-answer-spaces.ts');
D('file:src/components/error-detail/question-metadata.tsx', 'file:src/lib/hooks/use-paper-groups.ts');
D('file:src/components/error-detail/markdown-field-card.tsx', 'file:src/components/error-detail/use-editable-field.ts');
D('file:src/components/error-detail/notes-card.tsx', 'file:src/components/error-detail/use-editable-field.ts');
D('file:src/components/error-detail/question-card.tsx', 'file:src/components/error-detail/use-editable-field.ts');
D('file:src/components/error-detail/question-metadata.tsx', 'file:src/components/error-detail/use-editable-field.ts');
D('file:src/app/error-items/[id]/page.tsx', 'file:src/contexts/QuestionNumberingContext.tsx');
D('file:src/app/exams/[id]/print/exam-print-sheet.tsx', 'file:src/contexts/QuestionNumberingContext.tsx');
D('file:src/app/practice/page.tsx', 'file:src/lib/hooks/use-practice-session.ts');

// ============ 校验 ============
const expectedImports = Object.values(batchImportData).reduce((s, a) => s + a.length, 0);
const actualImports = edges.filter(e => e.type === 'imports').length;
if (actualImports !== expectedImports) throw new Error(`imports mismatch: ${actualImports} != ${expectedImports}`);

for (const e of edges) {
  if (e.source === e.target) throw new Error('self edge: ' + e.source);
  if (!nodeIds.has(e.source)) throw new Error('edge source not a node: ' + e.source);
  if (!nodeIds.has(e.target)) {
    if (e.target.startsWith('file:')) {
      const path = e.target.slice(5);
      if (!batchPaths.has(path) && !importTargets.has(path) && !neighborPaths.has(path)) {
        throw new Error('unknown file target: ' + e.target);
      }
    } else {
      const m = e.target.match(/^(function|class):([^:]+):(.+)$/);
      if (!m) throw new Error('bad target id: ' + e.target);
      if (!neighborSymbols.has(`${m[2]}:${m[3]}`) && !importTargets.has(m[2])) {
        throw new Error('unknown cross-batch symbol target: ' + e.target);
      }
    }
  }
}

// ============ 分片写出 ============
const sortedFiles = [...batchPaths].sort();
const nodeCount = nodes.length, edgeCount = edges.length;
const parts = Math.max(1, Math.ceil(Math.max(nodeCount / 60, edgeCount / 120)));
const chunkSize = Math.ceil(sortedFiles.length / parts);
const fileToPart = new Map();
sortedFiles.forEach((f, i) => fileToPart.set(f, Math.floor(i / chunkSize)));

const partNodes = Array.from({ length: parts }, () => []);
const partEdges = Array.from({ length: parts }, () => []);
const nodePartById = new Map();
for (const n of nodes) {
  const part = fileToPart.get(n.filePath);
  partNodes[part].push(n);
  nodePartById.set(n.id, part);
}
for (const e of edges) partEdges[nodePartById.get(e.source)].push(e);

for (let k = 0; k < parts; k++) {
  const out = { nodes: partNodes[k], edges: partEdges[k] };
  const name = parts === 1 ? 'batch-12.json' : `batch-12-part-${k + 1}.json`;
  fs.writeFileSync(`${UA}/intermediate/${name}`, JSON.stringify(out, null, 2));
  console.log(name, 'nodes:', out.nodes.length, 'edges:', out.edges.length);
}
console.log('TOTAL nodes:', nodeCount, 'edges:', edgeCount, 'imports:', actualImports, '(expected', expectedImports, ')');
