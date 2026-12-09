import fs from "fs";

const UA = "D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua";
const input = JSON.parse(fs.readFileSync(`${UA}/tmp/ua-file-analyzer-input-20.json`, "utf8"));
const batchImportData = input.batchImportData;

// ---- File node specs (keyed by path) ----
const fileSpecs = {
  "src/app/import-batches/[id]/page.tsx": {
    summary: "导入批次详情页：加载批次数据并按阶段（草稿、识别中、完成、冲突）展示整页图预览、草稿编辑器与逐题入库进度，串联题目拆分草稿到批量入库的完整流程。",
    tags: ["页面", "批量导入", "错题录入", "客户端组件"],
    complexity: "complex",
  },
  "src/app/import-tasks/[id]/page.tsx": {
    summary: "单个导入任务详情页：轮询任务状态，提供识别结果的人工校正（题干、答案、配图编辑）与确认入库、重试、丢弃入口。",
    tags: ["页面", "导入任务", "人工校正", "客户端组件"],
    complexity: "moderate",
  },
  "src/app/import-tasks/page.tsx": {
    summary: "导入任务列表页：按时间排序展示全部导入任务卡片与批次卡片，支持进入审核、重试与丢弃。",
    tags: ["页面", "导入任务", "列表", "客户端组件"],
    complexity: "moderate",
  },
  "src/app/notebooks/[id]/add/page.tsx": {
    summary: "指定错题本的题目录入页：复用首页的图片裁剪、文字录入与批量导入流程，并将识别出的题目保存到当前错题本。",
    tags: ["页面", "错题录入", "错题本", "客户端组件"],
    complexity: "moderate",
  },
  "src/app/page.tsx": {
    summary: "应用首页（错题录入入口）：在图片、文字、文件多种输入模式间切换，编排上传、裁剪、AI 识别、人工校正、保存与批量导入的完整录入工作流。",
    tags: ["页面", "entry-point", "错题录入", "客户端组件"],
    complexity: "moderate",
    languageNotes: "默认导出用 Suspense 包裹内部 HomeContent，以便在客户端组件中安全使用 useSearchParams。",
  },
  "src/components/batch-import-panel.tsx": {
    summary: "批量导入面板：对裁剪好的多张图片按并发上限逐个创建导入任务、轮询识别状态并汇总成功/失败结果，离开页面后服务端任务仍会继续入库。",
    tags: ["组件", "批量导入", "并发控制", "任务轮询"],
    complexity: "complex",
  },
  "src/components/home-hero.tsx": {
    summary: "首页顶部横幅：展示错题本数、题目总数、今日待复习数等统计卡片，并基于会话与当前日期定时刷新。",
    tags: ["组件", "首页", "统计展示"],
    complexity: "moderate",
  },
  "src/components/image-cropper.tsx": {
    summary: "图片裁剪弹窗：支持单题、多题、自动分题三种裁剪模式，集成交互式选区框选、旋转、橡皮擦涂抹、缩放与跨页续题等能力，是录题流程的核心交互组件。",
    tags: ["组件", "图片裁剪", "弹窗", "canvas"],
    complexity: "complex",
    languageNotes: "基于 react-image-crop 与原生 canvas 组合实现旋转裁剪与涂抹擦除，选区状态以受控方式管理。",
  },
  "src/components/import-batch/batch-draft-editor.tsx": {
    summary: "批量导入草稿编辑器：渲染题目草稿卡片列表，编排选区调整、文本修正、续页、忽略恢复与开始识别等草稿编辑交互。",
    tags: ["组件", "批量导入", "草稿编辑", "错题拆分"],
    complexity: "moderate",
  },
  "src/components/import-batch/batch-phase-panel.tsx": {
    summary: "批次阶段面板：按批次的识别阶段（排队、进行中、失败等）展示状态提示，并提供重试与丢弃操作。",
    tags: ["组件", "批量导入", "状态展示"],
    complexity: "simple",
  },
  "src/components/import-batch/batch-progress.tsx": {
    summary: "批次进度面板：展示逐题识别任务的总体进度、状态行与区域缩略图，支持失败重试、单题重试与全部确认入库。",
    tags: ["组件", "批量导入", "进度展示"],
    complexity: "moderate",
  },
  "src/components/import-batch/continuation-controls.tsx": {
    summary: "续页控件：为跨页被截断的题目显示已创建的续页批次并提供续页输入入口。",
    tags: ["组件", "批量导入", "续页"],
    complexity: "simple",
  },
  "src/components/import-batch/draft-item-card.tsx": {
    summary: "草稿题目卡片：展示单个拆分草稿项的题干、答案与选区缩略图，提供展开编辑、拆分、合并、上移下移、复制、删除与文本修正接受/拒绝等完整操作集。",
    tags: ["组件", "草稿编辑", "错题拆分"],
    complexity: "complex",
  },
  "src/components/import-batch/draft-item-fields.tsx": {
    summary: "草稿项字段编辑表单：编辑题号、题型、知识点标签、答案与解析等字段，写回草稿时复用 draft-ops 的更新函数。",
    tags: ["组件", "表单", "草稿编辑"],
    complexity: "moderate",
  },
  "src/components/import-batch/draft-start-bar.tsx": {
    summary: "草稿开始栏：汇总就绪题目数与缺选区、待修正项，提供识别模式选择、导入前确认设置与开始识别/丢弃操作。",
    tags: ["组件", "批量导入", "操作栏"],
    complexity: "moderate",
  },
  "src/components/import-batch/ignored-content.tsx": {
    summary: "已忽略内容面板：折叠展示被忽略的草稿区域文本，支持逐项恢复到草稿。",
    tags: ["组件", "草稿编辑", "折叠面板"],
    complexity: "simple",
  },
  "src/components/import-batch/page-image-overview.tsx": {
    summary: "整页图概览：显示页面原图缩略图并按各草稿项选区高亮其在原图中的位置，点击可定位到对应题目卡片。",
    tags: ["组件", "图片预览", "选区高亮"],
    complexity: "moderate",
  },
  "src/components/import-batch/region-editor-dialog.tsx": {
    summary: "选区编辑弹窗：基于 react-image-crop 在整页图上逐个调整矩形选区，多页批次可切换页码，保存时将裁剪结果回写为草稿区域。",
    tags: ["组件", "弹窗", "选区编辑", "图片裁剪"],
    complexity: "moderate",
  },
  "src/components/import-batch/region-thumbnail.tsx": {
    summary: "区域缩略图：按草稿项选区的包围盒从整页图裁剪出小图，用于列表中的题目配图预览。",
    tags: ["组件", "缩略图", "图片裁剪"],
    complexity: "simple",
  },
  "src/components/import-batch/text-fix-panel.tsx": {
    summary: "文本修正确认面板：以 diff 形式展示 AI 对题号与文本的修正建议，供用户逐项接受或拒绝。",
    tags: ["组件", "文本修正", "diff视图"],
    complexity: "moderate",
  },
  "src/components/import-batch/text-fix-toolbar.tsx": {
    summary: "文本修正工具条：显示待修正题目的数量，提供发起批量修正与全部接受入口。",
    tags: ["组件", "文本修正", "工具条"],
    complexity: "simple",
  },
  "src/components/import-result-banner.tsx": {
    summary: "导入结果横幅：题目入库完成后提示新增题目数量与题目编号范围，可一键跳转查看。",
    tags: ["组件", "导入任务", "结果提示"],
    complexity: "simple",
  },
  "src/components/import-tasks/import-task-card.tsx": {
    summary: "导入任务卡片：展示单个导入任务的状态、进度、各阶段耗时明细与错误分类，提供审核、查看、重试与丢弃操作。",
    tags: ["组件", "导入任务", "进度展示"],
    complexity: "moderate",
  },
  "src/components/import-tasks/pending-import-task.tsx": {
    summary: "待处理导入任务提示条：当存在进行中的后台导入任务时在页面顶部显示其进度，复用导入任务卡片渲染并提供刷新与忽略入口。",
    tags: ["组件", "导入任务", "全局提示"],
    complexity: "simple",
  },
  "src/components/pinyin-toolbar.tsx": {
    summary: "拼音输入工具条：向题干编辑框按光标位置插入带调元音，并可将数字声调自动转换为带调字母，语文科目下默认展开。",
    tags: ["组件", "拼音输入", "编辑辅助"],
    complexity: "moderate",
  },
};

// ---- Function node specs: path -> array of [name, [start,end], complexity, summary, tags] ----
const fnSpecs = {
  "src/app/import-batches/[id]/page.tsx": [
    ["ImportBatchPage", [36, 213], "complex", "导入批次详情页组件：按批次阶段切换草稿编辑/进度视图，处理开始识别、重试、全部确认、丢弃与冲突恢复，并驱动整页图裁剪渲染。", ["页面", "批量导入", "状态机"]],
  ],
  "src/app/import-tasks/[id]/page.tsx": [
    ["ImportTaskPage", [28, 137], "moderate", "导入任务详情组件：加载并轮询任务，渲染待确认题目的校正编辑器，处理确认入库、重试、丢弃与跳转。", ["页面", "导入任务", "人工校正"]],
  ],
  "src/app/import-tasks/page.tsx": [
    ["ImportTasksPage", [18, 62], "moderate", "导入任务列表组件：合并排序任务与批次数据，渲染卡片列表与空状态。", ["页面", "列表", "导入任务"]],
  ],
  "src/app/notebooks/[id]/add/page.tsx": [
    ["AddErrorPage", [28, 153], "moderate", "指定错题本的录题页组件：复用首页录入流程（上传、裁剪、文字录入、批量导入）并把题目保存到当前错题本。", ["页面", "错题录入", "错题本"]],
  ],
  "src/app/page.tsx": [
    ["HomeContent", [45, 193], "complex", "首页主内容组件：管理输入模式与错题本列表状态，编排上传、裁剪、AI 识别、校正、保存与批量导入的交互流程。", ["页面", "错题录入", "流程编排"]],
    ["Home", [195, 201], "simple", "首页默认导出：用 Suspense 包裹 HomeContent 以支持 useSearchParams。", ["entry-point", "suspense", "页面"]],
  ],
  "src/components/batch-import-panel.tsx": [
    ["waitForTask", [42, 51], "simple", "轮询指定导入任务直到完成或失败，期间回调最新状态。", ["轮询", "导入任务", "utility"]],
    ["BatchImportPanel", [68, 216], "complex", "批量导入面板组件：将裁剪图片按并发上限逐个提交导入任务、跟踪状态并汇总结果，支持失败重试与完成后清理。", ["批量导入", "并发控制", "组件"]],
    ["StatusLine", [218, 233], "simple", "渲染单个批量导入条目的状态行（上传中/识别中/保存中/成功/失败）。", ["状态展示", "utility", "组件"]],
  ],
  "src/components/home-hero.tsx": [
    ["StatTile", [28, 38], "simple", "渲染首页横幅中的单个统计卡片（图标、标签、数值与链接）。", ["utility", "统计展示", "组件"]],
    ["HomeHero", [41, 81], "moderate", "首页横幅组件：按会话用户与当前日期展示错题本数、题目数、今日待复习数与目标错题本提示。", ["首页", "统计展示", "组件"]],
  ],
  "src/components/image-cropper.tsx": [
    ["ImageCropper", [64, 438], "complex", "图片裁剪弹窗组件：支持单题/多题/自动分题模式，处理旋转、涂抹擦除、缩放、选区框选与跨页续题，输出裁剪后的图片区域。", ["图片裁剪", "弹窗", "交互组件"]],
  ],
  "src/components/import-batch/batch-draft-editor.tsx": [
    ["BatchDraftEditor", [47, 199], "moderate", "草稿编辑器组件：渲染草稿项列表并编排选区编辑、文本修正、续页、忽略恢复、撤销与开始识别等操作。", ["草稿编辑", "批量导入", "组件"]],
  ],
  "src/components/import-batch/batch-phase-panel.tsx": [
    ["BatchPhasePanel", [16, 49], "simple", "批次阶段面板组件：按阶段文案展示批次状态并提供重试与丢弃按钮。", ["状态展示", "批量导入", "组件"]],
  ],
  "src/components/import-batch/batch-progress.tsx": [
    ["StatusLine", [28, 38], "simple", "渲染单个逐题识别任务的状态行（等待/识别中/成功/失败）。", ["状态展示", "utility", "组件"]],
    ["BatchProgress", [41, 126], "moderate", "批次进度组件：汇总识别进度与成功/失败计数，展示区域缩略图列表并提供重试与全部确认入口。", ["进度展示", "批量导入", "组件"]],
  ],
  "src/components/import-batch/continuation-controls.tsx": [
    ["ContinuationControls", [15, 34], "simple", "续页控件组件：展示已创建的续页批次并提供续页输入入口。", ["续页", "批量导入", "组件"]],
  ],
  "src/components/import-batch/draft-item-card.tsx": [
    ["ItemImageThumbnail", [46, 80], "moderate", "图片草稿项的缩略图：显示整页图裁片并支持移除该图片项。", ["缩略图", "utility", "组件"]],
    ["DraftItemCard", [83, 258], "complex", "草稿项卡片组件：展示单个题目草稿的题干、答案与选区裁片，提供拆分、合并、移动、复制、删除、拼音插入与文本修正处理。", ["草稿编辑", "错题拆分", "组件"]],
  ],
  "src/components/import-batch/draft-item-fields.tsx": [
    ["DraftItemFields", [25, 152], "moderate", "草稿字段表单组件：编辑题号、题型、知识点标签、答案与解析，经 draft-ops 写回草稿。", ["表单", "草稿编辑", "组件"]],
  ],
  "src/components/import-batch/draft-start-bar.tsx": [
    ["DraftStartBar", [33, 118], "moderate", "开始识别栏组件：汇总就绪数量与缺选区、待修正提示，选择识别模式并触发开始识别或丢弃。", ["操作栏", "批量导入", "组件"]],
  ],
  "src/components/import-batch/ignored-content.tsx": [
    ["IgnoredContent", [15, 42], "simple", "已忽略内容组件：折叠展示被忽略文本并支持逐项恢复。", ["折叠面板", "草稿编辑", "组件"]],
  ],
  "src/components/import-batch/page-image-overview.tsx": [
    ["PageImageOverview", [21, 63], "moderate", "整页图概览组件：按选区包围盒高亮各草稿项在原图上的位置，点击定位对应题目。", ["图片预览", "选区高亮", "组件"]],
  ],
  "src/components/import-batch/region-editor-dialog.tsx": [
    ["RegionEditorDialog", [45, 130], "moderate", "选区编辑弹窗组件：在整页（或多页）图上逐个调整矩形选区，保存时转换回草稿区域坐标。", ["弹窗", "选区编辑", "组件"]],
  ],
  "src/components/import-batch/region-thumbnail.tsx": [
    ["RegionThumbnail", [16, 40], "simple", "区域缩略图组件：按选区包围盒用背景图裁剪显示题目裁片小图。", ["缩略图", "图片裁剪", "组件"]],
  ],
  "src/components/import-batch/text-fix-panel.tsx": [
    ["TextFixPanel", [17, 54], "moderate", "文本修正面板组件：以 diff 高亮展示修正建议，支持接受或拒绝。", ["文本修正", "diff视图", "组件"]],
  ],
  "src/components/import-batch/text-fix-toolbar.tsx": [
    ["TextFixToolbar", [18, 36], "simple", "文本修正工具条组件：显示待修正数量并提供批量修正与全部接受按钮。", ["文本修正", "工具条", "组件"]],
  ],
  "src/components/import-result-banner.tsx": [
    ["ImportResultBanner", [16, 39], "simple", "导入结果横幅组件：提示成功入库的题目数量与编号并支持跳转查看。", ["结果提示", "导入任务", "组件"]],
  ],
  "src/components/import-tasks/import-task-card.tsx": [
    ["ImportTaskCard", [38, 114], "moderate", "导入任务卡片组件：展示任务状态、进度、耗时阶段与错误分类，提供审核/查看/重试/丢弃回调。", ["导入任务", "进度展示", "组件"]],
  ],
  "src/components/import-tasks/pending-import-task.tsx": [
    ["PendingImportTask", [19, 48], "simple", "待处理任务提示条组件：定时刷新进行中的后台导入任务并复用卡片渲染，支持忽略。", ["导入任务", "全局提示", "组件"]],
  ],
  "src/components/pinyin-toolbar.tsx": [
    ["PinyinToolbar", [33, 95], "moderate", "拼音工具条组件：按光标位置向题干 textarea 插入带调元音，并将数字声调串转换为带调字母。", ["拼音输入", "编辑辅助", "组件"]],
  ],
};

// ---- calls edges: source function node id -> target node ids ----
const callsEdges = {
  "function:src/app/import-batches/[id]/page.tsx:ImportBatchPage": [
    "function:src/components/import-batch/batch-draft-editor.tsx:BatchDraftEditor",
    "function:src/components/import-batch/batch-phase-panel.tsx:BatchPhasePanel",
    "function:src/components/import-batch/batch-progress.tsx:BatchProgress",
    "function:src/lib/hooks/use-import-batch.ts:useImportBatch",
    "function:src/lib/import/import-batch-client.ts:startImportBatch",
    "function:src/lib/import/import-batch-client.ts:confirmAllImportBatch",
    "function:src/lib/import/batch-crop.ts:renderQuestionImageFromPages",
    "function:src/lib/question-split/draft.ts:readyItems",
  ],
  "function:src/app/import-tasks/[id]/page.tsx:ImportTaskPage": [
    "function:src/components/import-tasks/import-task-card.tsx:ImportTaskCard",
    "function:src/lib/hooks/use-import-tasks.ts:useImportTask",
    "function:src/lib/hooks/use-import-task-actions.ts:useImportTaskActions",
    "function:src/lib/hooks/use-question-saver.ts:useQuestionSaver",
    "function:src/lib/import/import-task-client.ts:confirmImportTask",
  ],
  "function:src/app/import-tasks/page.tsx:ImportTasksPage": [
    "function:src/components/import-tasks/import-task-card.tsx:ImportTaskCard",
    "function:src/components/import-batch/import-batch-card.tsx:ImportBatchCard",
    "function:src/lib/hooks/use-import-tasks.ts:useImportTaskList",
    "function:src/lib/hooks/use-import-task-actions.ts:useImportTaskActions",
  ],
  "function:src/app/notebooks/[id]/add/page.tsx:AddErrorPage": [
    "function:src/components/batch-import-panel.tsx:BatchImportPanel",
    "function:src/components/image-cropper.tsx:ImageCropper",
    "function:src/components/import-tasks/pending-import-task.tsx:PendingImportTask",
    "function:src/components/import-result-banner.tsx:ImportResultBanner",
    "function:src/lib/hooks/use-question-import.ts:useQuestionImport",
    "function:src/components/correction-editor.tsx:CorrectionEditor",
  ],
  "function:src/app/page.tsx:HomeContent": [
    "function:src/components/home-hero.tsx:HomeHero",
    "function:src/components/batch-import-panel.tsx:BatchImportPanel",
    "function:src/components/image-cropper.tsx:ImageCropper",
    "function:src/components/import-tasks/pending-import-task.tsx:PendingImportTask",
    "function:src/components/import-result-banner.tsx:ImportResultBanner",
    "function:src/components/file-import/file-import-panel.tsx:FileImportPanel",
    "function:src/components/direct-text-editor.tsx:DirectTextEditor",
    "function:src/components/correction-editor.tsx:CorrectionEditor",
    "function:src/lib/hooks/use-question-import.ts:useQuestionImport",
  ],
  "function:src/components/batch-import-panel.tsx:BatchImportPanel": [
    "function:src/lib/import/import-task-client.ts:createImportTask",
    "function:src/lib/import/import-task-client.ts:fetchImportTask",
    "function:src/lib/import/question-import.ts:importQuestionImage",
  ],
  "function:src/components/image-cropper.tsx:ImageCropper": [
    "function:src/lib/image-crop.ts:cropImageRegions",
    "function:src/lib/image-crop.ts:applyEraseStrokes",
    "function:src/lib/image-crop.ts:drawRotatedCrop",
    "function:src/components/region-selector.tsx:RegionSelector",
    "function:src/components/zoom-controls.tsx:ZoomControls",
    "function:src/lib/hooks/use-image-zoom.ts:useImageZoom",
  ],
  "function:src/components/import-batch/batch-draft-editor.tsx:BatchDraftEditor": [
    "function:src/components/import-batch/continuation-controls.tsx:ContinuationControls",
    "function:src/components/import-batch/draft-item-card.tsx:DraftItemCard",
    "function:src/components/import-batch/draft-start-bar.tsx:DraftStartBar",
    "function:src/components/import-batch/ignored-content.tsx:IgnoredContent",
    "function:src/components/import-batch/page-image-overview.tsx:PageImageOverview",
    "function:src/components/import-batch/region-editor-dialog.tsx:RegionEditorDialog",
    "function:src/components/import-batch/text-fix-toolbar.tsx:TextFixToolbar",
    "function:src/lib/hooks/use-draft-text-fix.ts:useDraftTextFix",
    "function:src/lib/hooks/use-batch-continuation.ts:useBatchContinuation",
  ],
  "function:src/components/import-batch/batch-progress.tsx:BatchProgress": [
    "function:src/components/import-batch/region-thumbnail.tsx:RegionThumbnail",
  ],
  "function:src/components/import-batch/draft-item-card.tsx:DraftItemCard": [
    "function:src/components/import-batch/draft-item-fields.tsx:DraftItemFields",
    "function:src/components/import-batch/region-thumbnail.tsx:RegionThumbnail",
    "function:src/components/import-batch/text-fix-panel.tsx:TextFixPanel",
    "function:src/components/pinyin-toolbar.tsx:PinyinToolbar",
    "function:src/lib/question-split/draft-ops.ts:splitItemAt",
    "function:src/lib/question-split/draft-ops.ts:mergeWithPrevious",
  ],
  "function:src/components/import-batch/draft-item-fields.tsx:DraftItemFields": [
    "function:src/lib/question/question-type.ts:normalizeQuestionType",
    "function:src/lib/question-split/draft-ops.ts:updateItem",
  ],
  "function:src/components/import-batch/region-thumbnail.tsx:RegionThumbnail": [
    "function:src/lib/question-split/draft.ts:boundingRegion",
  ],
  "function:src/components/import-batch/text-fix-panel.tsx:TextFixPanel": [
    "function:src/lib/question-split/text-fix.ts:diffText",
  ],
  "function:src/components/import-tasks/import-task-card.tsx:ImportTaskCard": [
    "function:src/lib/import/import-task-format.ts:formatDuration",
    "function:src/lib/import/import-task-format.ts:listTimingStages",
    "function:src/lib/date-time.ts:formatDateTime",
    "function:src/lib/ai/error-classification.ts:parseErrorCode",
  ],
  "function:src/components/import-tasks/pending-import-task.tsx:PendingImportTask": [
    "function:src/components/import-tasks/import-task-card.tsx:ImportTaskCard",
    "function:src/lib/hooks/use-import-task-actions.ts:useImportTaskActions",
    "function:src/lib/hooks/use-now.ts:useNow",
  ],
  "function:src/components/pinyin-toolbar.tsx:PinyinToolbar": [
    "function:src/lib/pinyin-tone.ts:convertToneNumbers",
    "function:src/lib/tags/knowledge-tags.ts:inferSubjectFromName",
  ],
};

// ---- Build all nodes & edges ----
const nodes = [];
const edges = [];
const nodeIds = new Set();

for (const f of input.batchFiles) {
  const path = f.path;
  const spec = fileSpecs[path];
  if (!spec) throw new Error("missing file spec: " + path);
  const id = `file:${path}`;
  nodes.push({
    id,
    type: "file",
    name: path.split("/").pop(),
    filePath: path,
    summary: spec.summary,
    tags: spec.tags,
    complexity: spec.complexity,
    ...(spec.languageNotes ? { languageNotes: spec.languageNotes } : {}),
  });
  nodeIds.add(id);

  const exportsList = [];
  const fns = fnSpecs[path] || [];
  for (const [name, range, complexity, summary, tags] of fns) {
    const fid = `function:${path}:${name}`;
    if (nodeIds.has(fid)) throw new Error("dup node: " + fid);
    nodes.push({
      id: fid,
      type: "function",
      name,
      filePath: path,
      lineRange: range,
      summary,
      tags,
      complexity,
    });
    nodeIds.add(fid);
    edges.push({ source: id, target: fid, type: "contains", direction: "forward", weight: 1.0 });
    exportsList.push(name);
  }

  // imports edges 1:1 from batchImportData
  const imps = batchImportData[path] || [];
  for (const t of imps) {
    edges.push({ source: id, target: `file:${t}`, type: "imports", direction: "forward", weight: 0.7 });
  }
}

// exports edges: file -> exported function node (per extraction results)
const exportedSymbols = {};
for (const path of Object.keys(fnSpecs)) {
  exportedSymbols[path] = new Set((fnSpecs[path] || []).map((s) => s[0]));
}
// default exports (pages) + named exports from extraction results
const exportsMap = {
  "src/app/import-batches/[id]/page.tsx": ["ImportBatchPage"],
  "src/app/import-tasks/[id]/page.tsx": ["ImportTaskPage"],
  "src/app/import-tasks/page.tsx": ["ImportTasksPage"],
  "src/app/notebooks/[id]/add/page.tsx": ["AddErrorPage"],
  "src/app/page.tsx": ["Home"],
  "src/components/batch-import-panel.tsx": ["BatchImportPanel"],
  "src/components/home-hero.tsx": ["HomeHero"],
  "src/components/image-cropper.tsx": ["ImageCropper"],
  "src/components/import-batch/batch-draft-editor.tsx": ["BatchDraftEditor"],
  "src/components/import-batch/batch-phase-panel.tsx": ["BatchPhasePanel"],
  "src/components/import-batch/batch-progress.tsx": ["BatchProgress"],
  "src/components/import-batch/continuation-controls.tsx": ["ContinuationControls"],
  "src/components/import-batch/draft-item-card.tsx": ["DraftItemCard"],
  "src/components/import-batch/draft-item-fields.tsx": ["DraftItemFields"],
  "src/components/import-batch/draft-start-bar.tsx": ["DraftStartBar"],
  "src/components/import-batch/ignored-content.tsx": ["IgnoredContent"],
  "src/components/import-batch/page-image-overview.tsx": ["PageImageOverview"],
  "src/components/import-batch/region-editor-dialog.tsx": ["RegionEditorDialog"],
  "src/components/import-batch/region-thumbnail.tsx": ["RegionThumbnail"],
  "src/components/import-batch/text-fix-panel.tsx": ["TextFixPanel"],
  "src/components/import-batch/text-fix-toolbar.tsx": ["TextFixToolbar"],
  "src/components/import-result-banner.tsx": ["ImportResultBanner"],
  "src/components/import-tasks/import-task-card.tsx": ["ImportTaskCard"],
  "src/components/import-tasks/pending-import-task.tsx": ["PendingImportTask"],
  "src/components/pinyin-toolbar.tsx": ["PinyinToolbar"],
};
for (const [path, names] of Object.entries(exportsMap)) {
  for (const name of names) {
    const fid = `function:${path}:${name}`;
    if (!nodeIds.has(fid)) throw new Error("export target missing: " + fid);
    edges.push({ source: `file:${path}`, target: fid, type: "exports", direction: "forward", weight: 0.8 });
  }
}

// calls edges
for (const [src, targets] of Object.entries(callsEdges)) {
  if (!nodeIds.has(src)) throw new Error("calls source missing: " + src);
  for (const t of targets) {
    edges.push({ source: src, target: t, type: "calls", direction: "forward", weight: 0.8 });
  }
}

// ---- Sanity checks ----
const byType = {};
for (const e of edges) byType[e.type] = (byType[e.type] || 0) + 1;
const importSum = Object.values(batchImportData).reduce((a, v) => a + v.length, 0);
console.log("nodes:", nodes.length, "edges:", edges.length, JSON.stringify(byType), "importSum:", importSum);
if (byType.imports !== importSum) throw new Error("imports mismatch");
for (const e of edges) if (e.source === e.target) throw new Error("self edge: " + e.source);

// ---- Partition ----
const sortedPaths = input.batchFiles.map((f) => f.path).slice().sort();
const parts = 3;
const chunk = Math.ceil(sortedPaths.length / parts);
for (let k = 0; k < parts; k++) {
  const partFiles = new Set(sortedPaths.slice(k * chunk, (k + 1) * chunk));
  if (!partFiles.size) continue;
  const partNodes = nodes.filter((n) => partFiles.has(n.filePath));
  const partNodeIds = new Set(partNodes.map((n) => n.id));
  const partEdges = edges.filter((e) => partNodeIds.has(e.source));
  const out = { nodes: partNodes, edges: partEdges };
  const file = `${UA}/intermediate/batch-20-part-${k + 1}.json`;
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`part ${k + 1}: files=${partFiles.size} nodes=${partNodes.length} edges=${partEdges.length} -> ${file}`);
}
