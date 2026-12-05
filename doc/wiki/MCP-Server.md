# MCP 服务

外部 agent（Claude Code、Cursor、Claude Desktop、Openclaw 等）可通过 [Model Context Protocol](https://modelcontextprotocol.io/) 的 Streamable HTTP 读写错题本与错题：查询知识点与待复习题、录入带配图的题目、生成变式并判题、组卷与回填作答结果，以及调用单题 AI 增强（识别、重解、重标注、重绘配图、修复 LaTeX、SVG 动画、GeoGebra、多题分题）。长任务返回后台任务编号，供 agent 轮询。

端点：`POST /api/mcp`。实现为无状态服务，每次请求返回 JSON 响应，不维护 `Mcp-Session-Id`；`GET` 返回 `405`（不提供独立 SSE 流）。工具默认访问 `MCP_USER_EMAIL` 账号；配置 `MCP_ALLOWED_EMAILS` 后，各工具可传 `account` 切换白名单内的账号。

## 数据流

```text
外部 agent → POST /api/mcp（Bearer 或 x-api-key）
           → MCP 工具（list_questions / add_question 等）
           → 本系统数据库（默认账号或 account 指定的白名单账号）
```

## 服务端配置

```dotenv
MCP_API_KEY=替换为随机生成的集成密钥
MCP_USER_EMAIL=student@example.com
MCP_ALLOWED_EMAILS=child1@example.com,child2@example.com
```

- `MCP_API_KEY`：调用方提交的集成密钥，可用 `openssl rand -hex 32` 生成。
- `MCP_USER_EMAIL`：默认目标账号，填邮箱（也可填用户名）；账号须存在且启用。
- `MCP_ALLOWED_EMAILS`：可选账号白名单，逗号分隔邮箱。配置后工具可传 `account`（邮箱或唯一用户名）切换账号；未列出的账号返回工具错误。留空时只允许 `MCP_USER_EMAIL`。

`MCP_API_KEY` 与 `MCP_USER_EMAIL` 都非空时端点才开放；缺失时返回 `503`。修改环境变量后需重启或重建服务。一个端点可用一套密钥覆盖多个白名单账号；`list_routable_accounts` 列出当前密钥可写入的账号。

## 认证

请求头任选其一：

- `Authorization: Bearer <MCP_API_KEY>`（推荐）
- `x-api-key: <MCP_API_KEY>`

密钥比较使用定长比较。密钥错误或账号不存在/停用时返回 `401`。密钥会出现在请求头中，跨网络访问应使用 HTTPS，避免写入日志。

## 限流

按客户端 IP（依次读取 `cf-connecting-ip`、`x-real-ip`、`x-forwarded-for` 的第一个地址）在进程内限流，计数保存在内存，重启后清零：

- 同一 IP 每分钟最多 120 个请求；超出返回 HTTP `429`，JSON-RPC 错误码 `-32000`，`Retry-After` 响应头给出等待秒数。该上限留足外部 agent 轮询后台任务的余量。
- 同一 IP 15 分钟内鉴权失败 20 次后锁定；锁定期间即使提交正确密钥也返回 `429`（错误码 `-32001`），直到窗口过期。鉴权成功后清零该 IP 的失败计数，偶发错误密钥不会累积到锁定。
- 取不到客户端 IP（未经反向代理的直接连接）时不按 IP 限流，避免所有调用方共用同一个计数。

## 客户端配置

Claude Code：

```bash
claude mcp add --transport http wrong-notebook http://localhost:3000/api/mcp \
  --header "Authorization: Bearer ${MCP_API_KEY}"
```

其他支持 Streamable HTTP 的客户端（Claude Desktop、Cursor 等）按各自格式填写 URL 与请求头，例如：

```json
{
  "mcpServers": {
    "wrong-notebook": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": { "Authorization": "Bearer 替换为MCP_API_KEY" }
    }
  }
}
```

各客户端的字段名可能不同（如 `streamable-http`），以 URL 与请求头为准。

## 手工验证

初始化：

```bash
curl --fail-with-body http://localhost:3000/api/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer ${MCP_API_KEY}" \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

列出工具：把 `method` 换成 `tools/list`。调用工具：

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "add_question",
    "arguments": {
      "notebookId": "错题本ID",
      "questionText": "解方程 x+1=2",
      "answerText": "x=1",
      "analysis": "移项",
      "knowledgePoints": ["一元一次方程"],
      "gradeSemester": "七年级上",
      "difficultyStars": 2
    }
  }
}
```

`Accept` 可省略，服务会补齐；`Content-Type` 必须为 `application/json`。请求体上限 24 MiB，供含 Base64 原图的 `add_question` 使用。

## 工具目录

当前代码共注册 34 个工具，按业务域分组如下。所有工具都接受可选 `account`（目标账号邮箱或唯一用户名；缺省为 `MCP_USER_EMAIL`，须在 `MCP_ALLOWED_EMAILS` 内）；`list_routable_accounts` 除外，它固定使用当前密钥的默认账号与白名单。工具结果均为 JSON 文本，客户端按 JSON 解析；调用失败返回 `isError: true`。

### 账号与错题本

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `list_routable_accounts` | 列出当前密钥可写入的默认账号与白名单账号 | 无 | `defaultAccount`、`routingEnabled`、`accounts` | 无 | 同步 |
| `list_notebooks` | 列出自有与已接受共享的错题本 | 无 | `notebooks`：`id`、名称、学段、学科、题数、`role`（`owner`/`edit`/`read`） | 无 | 同步 |
| `create_notebook` | 创建错题本 | `name`、`stage`、`subjectKey`、`tagSet` | `notebook` 摘要，`role=owner`；同名错题本返回错误 | 无 | 同步 |

### 题目查询与写入

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `list_questions` | 筛选、搜索与分页自有及共享错题 | `notebookId`、`query`、`tag`、`chapter`、`mastery`、`timeRange`、`gradeSemester`、`paperLevel`、`questionTypes`、`page`、`pageSize` | `items`（列表卡片字段与 `masteryStatus`）、`total`、`page`、`pageSize`、`totalPages`；不含解答、动画与大图 | 无 | 同步 |
| `get_question` | 读取单题正文、答案、解析、标签与掌握状态 | `id`（CUID 或 6 位短 ID）、`includeImage` | `question` 全字段、`practiceRecordCount`、`masteryStatus`；`includeImage` 时附原图 data URL/URL | 无 | 同步 |
| `add_question` | 在可写错题本新增错题；未知知识点按标签体系创建 | `notebookId` 或 `subjectName`、题干/图片、`knowledgePoints`、`gradeSemester`、难度与题型、`figureSvg`、`figureImage`、`figureSource` 等 | `status`（`created`/`duplicate`）与 `question`（`id`、`shortId`、标签）；重复题附 `similarity`、`mistakeRecorded`；失败返回 `QUESTION_SAVE_*` 错误 | 未填 `gradeSemester` 且账号用 AI 年级规则时计一次 `analyze`；重复题不计 | 同步 |
| `add_questions_batch` | 一次新增最多 100 题，逐条复用判重、标签与年级规则 | `notebookId` 或 `subjectName`、`questions`（每题字段同 `add_question`） | `total`/`created`/`duplicate`/`failed` 与逐条 `results`（`questionId`、`shortId` 或错误码） | 逐条可能计 `analyze`（AI 年级识别） | 同步 |
| `update_questions_batch` | 一次修改最多 100 道可写错题；逐题独立事务 | `ids`（CUID 或 6 位短 ID）、`source`、`gradeSemester`、`paperLevel`、`knowledgePoints`（`null` 清空）、`questionType`、`difficultyStars`、`mistakeStatus`、`masteryLevel` | `total`/`updated`/`failed` 与逐条 `results`（含标签） | 无 | 同步 |
| `delete_questions_batch` | 一次删除最多 100 道可写错题 | `ids` | `deleted`、`failed`（未找到或不可写） | 无 | 同步 |
| `move_questions_batch` | 把最多 100 道可写错题移动到可写错题本，标签保持不变 | `ids`、`subjectId` | `moved`、`failed` | 无 | 同步 |

### 标签

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `list_tags` | 列出知识点标签 | `subject`、`tagSet`、`query`、`flat`（默认叶子列表） | 叶子知识点名称（可直接用于 `knowledgePoints`）或标签树 | 无 | 同步 |

### 复习、练习与判题

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `list_due_reviews` | 今日待复习错题 | `notebookId`、`page`、`pageSize` | 到期题目与 `reviewStage`、`nextReviewAt` | 无 | 同步 |
| `list_review_candidates` | 按知识点、上次作答结果与题量选到期复习题 | `notebookId`、`tag`、`lastResult`、`page`、`pageSize` | 与 `list_due_reviews` 同口径；`pageSize` 即选题题量 | 无 | 同步 |
| `get_weak_tags` | 薄弱知识点排行 | `notebookId`、`range`（`7d`/`30d`/`6m`/`all`）、`limit` | 按未掌握数与近期错误率排序的知识点 | 无 | 同步 |
| `get_mastery_stats` | 按学科、年级与知识点返回掌握分布与薄弱点 | `notebookId`、`gradeSemester`、`tag`、`range`、`limit` | 待复习/复习中/已掌握数量与掌握率、学科与年级分布、薄弱知识点排行 | 无 | 同步 |
| `record_practice_result` | 记录一次作答结果，更新掌握概率与复习排期 | `errorItemId`（CUID 或 6 位短 ID）或 `practiceQuestionId`、`result`（`correct`/`wrong`/`not_attempted`）、`source`（`practice`/`manual`/`review`）、`takenAt`、题目字段 | 作答记录；`source=review` 且 `correct` 时直接标记已掌握，其他情况排入后台掌握评估 | 无 | 同步 |
| `generate_variant` | 为错题同步生成一道变式题并暂存为最近一次练习 | `errorItemId`（CUID 或 6 位短 ID）、`language`、`difficulty`、`source`（`ai`/`bank`/`bankVariant`）、`bankId` | 题目字段、`practiceQuestionId`、`saved`、`difficulty`、`source`、`generatedAt` | `practice`；`source=bank` 不计 | 仅同步 |
| `get_variant` | 读取错题最近一次生成的变式题 | `errorItemId`（CUID 或 6 位短 ID） | `{ practice: LastPractice \| null }`（题干、答案、解析、学科、难度、来源、生成时间） | 无 | 同步 |
| `grade_answer` | 用 AI 判定学生作答是否正确 | `practiceQuestionId` 或 `errorItemId`（CUID 或 6 位短 ID）、`userAnswer`、`language` | `{ correct, reason }` | `grade` | 仅同步 |

### 组卷与录分

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `create_exam` | 按条件组卷（原题直出或举一反三），可生成 A/B 平行卷 | `subjectIds`（自有错题本）、`scope`、`count`、`mode`、`difficulty`、`tagNames`、`paperLevelIds`、`questionTypes`、`itemSources`、`lastResult`、`pickRule`、`questionIds`（seqNo/6 位短 ID/CUID）、`parallel`、`title`、`source`、`language` | `papers`（`id`、`title`、`questionCount`）、`requestedCount`、`warning`/`error` | `mode=generate` 每卷一次 `exam`；`mode=original` 不计 | 同步返回；生成模式在后台生成题目 |
| `get_exam` | 读取试卷题目、来源快照与批改进度 | `id` | `paper`、`questions`（含 `sourceSeqNo`、`attempts`）、`gradedCount`/`totalCount`；生成中断时自动续上后台任务 | 无 | 同步轮询 |
| `record_exam_results` | 录入一次逐题试卷结果并触发掌握评估 | `paperId`、`results`（`questionId`、`result`）、`takenAt` | `affectedCount`、`affectedIds` | 无 | 同步 |

### 导入任务

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `create_import_task` | 创建文字或图片识别导入任务，后台 OCR/解析并入库或等待校对 | `questionText` 或 `imageBase64`、`clientRequestId`、`notebookId`、`referenceNotebookId`、`paperLevel`、`source`、`language`、`mode` | `created`、任务 `id`/`status`/`result`；`clientRequestId` 重复提交返回同一任务 | 图片 `analyze`；文字 `reanswer` | 异步任务（用 `get_import_task` 轮询） |
| `get_import_task` | 读取导入任务状态、识别结果、错误与已入库题目 | `id` | `status`（`analyzing`/`review`/`saving`/`saved`/`failed`）、识别结果、错误码、`attempts`、重复标记、已入库题目 id 与耗时；省略图片内容 | 无 | 同步轮询 |
| `retry_import_task` | 重试失败的导入任务；已有识别结果时只重试保存 | `id` | 更新后的任务；非失败或不可重试时返回 `IMPORT_TASK_NOT_RETRYABLE` | 有识别结果时不计；否则图片 `analyze`/文字 `reanswer` | 同步 |

### 单题 AI 增强

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `analyze_question` | 识别题目图片或文字，生成答案、解析、知识点、难度与题型 | `imageBase64` 或 `questionText`、`mimeType`、`notebookId`、`language`、`async` | `source`、`quotaKind`、`question`；`async=true` 返回 `taskId`/`status` | 图片 `analyze`；文字 `reanswer` | 同步或异步 |
| `reanswer_question` | 重新生成已存错题的答案与解析并保存 | `id`（CUID 或 6 位短 ID）、`language`、`save`、`async` | `errorItemId`、`shortId`、`answerText`、`analysis`、`saved`；异步返回 `taskId` | `reanswer` | 同步或异步 |
| `retag_question` | 重新选取知识点并评定难度与题型 | `id`（CUID 或 6 位短 ID）、`preview` | 标签、`difficultyStars`、`questionType`、`saved` | `retag` | 仅同步 |
| `redraw_figure` | 用原图或裁剪图重绘并保存 SVG 配图 | `id`（CUID 或 6 位短 ID）、`imageBase64`（可选裁剪图）、`async` | `hasFigure`、`figureSvg`、`figureImage`、`errorItemId`/`shortId`；异步返回 `taskId` | `figure` | 同步或异步 |
| `fix_latex` | 检查并让 AI 修复题目字段中的 LaTeX | `id`（CUID 或 6 位短 ID） | `issuesBefore`、`issuesAfter`、`fixedFields`、`updated` | `latex`；仅存在问题时计 | 仅同步 |
| `generate_svg_animation` | 生成并保存 SVG 动画讲解 | `id`（CUID 或 6 位短 ID）、`language`、`async` | `language`、`svgAnimation`；异步返回 `taskId` | `animation` | 同步或异步 |
| `analyze_geogebra` | 判断是否适合 GeoGebra 并生成演示命令；有 `id` 时写回错题 | `id` 或 `questionText`、`answerText`、`analysis`、`previousErrors` | `suitable`、`commands`、`description`（有 `id` 时附 `errorItemId`/`shortId`） | `geogebra`；仅数学/物理且实际调用时计 | 仅同步 |
| `split_questions` | 把多题文字或一张多题图片分成独立题目，返回区域与警告 | `text` 或 `imageBase64`、`mimeType`、`language`、`async` | `source`、`result`（区域坐标、素材与标记）；异步返回 `taskId` | `split` | 同步或异步 |

### 后台任务

| 工具 | 作用 | 关键参数 | 返回要点 | AI 额度 | 同步/异步 |
| --- | --- | --- | --- | --- | --- |
| `get_background_task` | 轮询异步 AI 任务的状态、错误与成功结果 | `id` | `status`（`running`/`succeeded`/`failed`）、`progress`、`error`、`target`、成功时的结构化 `result`；超过约 4MB 时 `resultOmitted: true` | 无 | 同步轮询 |

## 异步轮询对照

三套轮询各有独立状态与结果形态：

| 轮询工具 | 覆盖任务 | 状态 | 结果与注意点 |
| --- | --- | --- | --- |
| `get_background_task` | 传 `async: true` 的单题 AI 任务（`analyze_question`、`reanswer_question`、`redraw_figure`、`generate_svg_animation`、`split_questions`） | `running`/`succeeded`/`failed` | 返回 `progress`、`error`、`target` 与结构化 `result`；超大结果用 `resultOmitted` 提示改读题目详情 |
| `get_import_task` | `create_import_task` 创建的 OCR/识别导入任务 | `analyzing`/`review`/`saving`/`saved`/`failed` | 返回识别结果、错误码、`attempts`、重复标记、已入库题目 id；省略图片内容 |
| `get_exam` | `create_exam` 生成模式创建的试卷 | 试卷 `generating`/`ready`，题目各自状态 | 返回题目、来源编号快照、作答记录与 `gradedCount`/`totalCount`；进程中断后会续上后台生成 |

## 仅同步的 AI 工具

以下工具没有 `async` 参数，调用时同步等待 AI 结果（仍受额度与 `TASK_ALREADY_RUNNING` 防并发约束）：

- `generate_variant`：同步返回变式题与 `practiceQuestionId`，不返回任务 id。
- `grade_answer`：同步返回 `{ correct, reason }`。
- `retag_question`：同步返回标签建议或已保存结果。
- `fix_latex`：同步返回修复前后问题数与已修复字段。
- `analyze_geogebra`：同步返回是否适合与演示命令。

另外，`create_exam` 本身同步返回试卷摘要，但 `mode=generate` 的题目生成在后台进行，需用 `get_exam` 观察进度；`create_import_task` 创建的是异步导入任务，用 `get_import_task` 轮询。

## Agent 闭环工作流

### 1. 录题链路

1. `list_notebooks` 找到目标错题本；没有时用 `create_notebook` 创建。
2. `list_tags` 取叶子知识点名称，供 `knowledgePoints` 使用。
3. 直接写入：`add_question`（单题）或 `add_questions_batch`（最多 100 题）；图片识别导入：`create_import_task` → `get_import_task`，失败时 `retry_import_task`。
4. 检查返回的 `status`：`created` 表示入库；`duplicate` 表示命中判重并在原题下记录一次做错。
5. `get_question` 或 `list_questions` 复核题干、标签与掌握状态。

### 2. 复习与练习链路

1. `list_due_reviews` 或 `list_review_candidates` 取今日到期题，可按知识点标签与上次作答结果筛选。
2. `generate_variant` 生成变式题（或 `get_variant` 读取最近一次结果）；题库路径可用 `source=bank`（不计额度）或 `source=bankVariant`。
3. `grade_answer` 用 AI 判题，或由调用方自行判定；`practiceQuestionId` 优先读取已存题目与答案。
4. `record_practice_result` 写入作答结果：`practiceQuestionId` 优先补齐题目字段；`source=review` 且 `correct` 直接标记已掌握，其他情况排入后台掌握评估。
5. `get_mastery_stats`、`get_weak_tags` 复核掌握分布与薄弱点。

### 3. 组卷与回填链路

1. `list_questions` 选出源题，记下 `shortId`、`id` 或流水号（seqNo），供 `questionIds` 指定顺序。
2. `create_exam` 组卷：`subjectIds` 仅接受自有错题本；`mode=original` 复制原题快照（不计额度），`mode=generate` 按难度生成变式题（每卷一次 `exam` 额度）；`parallel=true` 生成互不重复的 A/B 卷。
3. `get_exam` 轮询试卷状态；仍为 `generating` 时继续轮询，`ready` 后读取题目 `questionId` 与 `sourceSeqNo`。
4. `record_exam_results` 按 `questionId` 录入逐题结果；`null` 跳过，每题可多次录入，写入原题的举一反三记录并触发掌握评估。
5. 再次 `get_exam` 核对 `gradedCount`/`totalCount`，或用 `get_mastery_stats` 观察掌握变化。

### 4. 单题 AI 增强链路

1. `get_question` 读取题干、答案、解析、配图与标签，决定增强动作。
2. 选择工具：`analyze_question`（识别新题）、`reanswer_question`（重解）、`retag_question`（重标注）、`redraw_figure`（重绘配图）、`fix_latex`（修复公式）、`generate_svg_animation`（动画讲解）、`analyze_geogebra`（动态演示命令）、`split_questions`（多题拆分）。
3. 支持异步的工具传 `async: true`，立即取回 `taskId`，再用 `get_background_task` 轮询；其余工具同步等待结果。
4. 结果写回：有 `id` 的工具按 `save`/`preview` 约定保存或仅返回建议；`retag_question` 的 `preview=true` 不保存，`reanswer_question` 的 `save=false` 只返回结果。
5. 额度不足或未授权时立即返回错误码，不调用 AI；同一题同一动作已有任务时返回 `TASK_ALREADY_RUNNING`。

## 错误码

以下为代码中实际返回给 MCP 客户端的错误码（工具文本以 `code: message` 形式给出；批量新增把单条错误放入 `results[].error.code`）：

| 错误码 | 触发场景 | 涉及工具 |
| --- | --- | --- |
| `NO_QUESTION_TEXT` | 题目缺少题干文本 | `reanswer_question`、`generate_svg_animation`、`analyze_geogebra` |
| `EMPTY_ANSWER` | AI 返回的答案与解析均为空 | `reanswer_question` |
| `NO_ORIGINAL_IMAGE` | 无原图且未传裁剪图 | `redraw_figure` |
| `NO_VALID_ANIMATION` | AI 未返回有效 SVG 动画 | `generate_svg_animation` |
| `TASK_ALREADY_RUNNING` | 同一 `error-item:<id>:<动作>` 已有任务（与 Web 端共用） | `generate_variant` 及所有 AI 工具 |
| `BANK_NO_MATCH` | 真题库没有匹配题目 | `generate_variant` |
| `NO_SOURCE_ITEMS` | 无自有错题本或无匹配源题 | `create_exam` |
| `INVALID_SOURCE` | 未知组卷来源键 | `create_exam` |
| `INVALID_PAPER_LEVEL` | 卷别分组不属于当前账号 | `create_exam` |
| `DIFFICULTY_REQUIRED` | `mode=generate` 未提供难度 | `create_exam` |
| `PARALLEL_B_QUOTA_EXCEEDED` | B 卷额度不足（保留 A 卷，写入返回的 `error` 字段） | `create_exam` |
| `EXAM_NOT_FOUND` | 试卷不存在或不属于当前账号 | `get_exam`、`record_exam_results` |
| `MCP_TOOL_ERROR` | 批量新增单条异常的兜底错误码 | `add_questions_batch` |
| `AI_CONSENT_REQUIRED` | 账号尚未同意 AI 数据授权 | 所有耗额度工具 |
| `AI_DAILY_LIMIT_EXCEEDED` | 每日 AI 次数已达上限 | 所有耗额度工具 |
| `AI_QUOTA_INSUFFICIENT` | AI 账户额度不足（如按量余额用完） | 所有耗额度工具 |
| `QUESTION_SAVE_INVALID_INPUT` | 题目字段不符合校验 | `add_question`、`add_questions_batch`、`create_import_task` 保存阶段 |
| `QUESTION_SAVE_INVALID_PAPER_LEVEL` | 卷别分组不可用 | 同上 |
| `QUESTION_SAVE_GRADE_FAILED` | AI 年级识别失败 | 同上 |
| `QUESTION_SAVE_INVALID_JSON` | 请求不是有效 JSON | 同上 |
| `QUESTION_SAVE_SCHEMA_MISMATCH` | 数据库结构与版本不一致 | 同上 |
| `QUESTION_SAVE_READ_ONLY` | 数据库只读 | 同上 |
| `QUESTION_SAVE_STORAGE_FULL` | 数据库磁盘已满 | 同上 |
| `QUESTION_SAVE_DATABASE_BUSY` | 数据库繁忙或锁定 | 同上 |
| `QUESTION_SAVE_DATABASE_UNAVAILABLE` | 数据库无法访问 | 同上 |
| `QUESTION_SAVE_REFERENCE_INVALID` | 错题本或关联数据已失效 | 同上 |
| `QUESTION_SAVE_CONFLICT` | 数据与已有记录冲突 | 同上 |
| `QUESTION_SAVE_FAILED` | 未分类的保存失败 | 同上 |
| `IMPORT_TASK_INVALID_INPUT` | 导入任务入参非法 | `create_import_task` |
| `IMPORT_TASK_INVALID_NOTEBOOK` | 目标或参考错题本不可用 | `create_import_task` |
| `IMPORT_TASK_NOT_FOUND` | 任务不存在或不属于当前账号 | `retry_import_task`；`get_import_task` 返回消息文本 |
| `IMPORT_TASK_NOT_RETRYABLE` | 任务非失败或没有可重试内容 | `retry_import_task` |
| `IMPORT_TASK_BUSY` / `IMPORT_TASK_NOT_REVIEWABLE` / `IMPORT_TASK_STATE_CHANGED` | 导入任务状态冲突 | `create_import_task`、`retry_import_task`（透传接口响应） |
| `AI_RESPONSE_ERROR` | 导入保存阶段 AI 响应无效，写入任务 `error` 字段 | `get_import_task`（任务 `error`） |

无错误码、仅返回消息文本的情况：账号路由失败（`Account not found or disabled`、`Account is not listed in MCP_ALLOWED_EMAILS`、`MCP_ALLOWED_EMAILS is not configured; only the default account can be used`、`Account matches multiple active usernames; use the account email`、`Account identifier is too long`）；题目/错题本/练习题/任务不存在（`Question "..." not found`、`Notebook "..." not found or not writable for this user`、`Practice question not found`、`Background task "..." not found`、`Import task "..." not found`）；不可写（`Question "..." is not writable for this user`）；参数校验（`Invalid ...`）；分题行数超限（`Too many text lines: at most 1000`）。

异步任务失败时，`get_background_task`/`get_import_task` 的 `error` 字段可能携带 AI 服务商原因码：`AI_AUTH_ERROR`、`AI_CONNECTION_FAILED`、`AI_TIMEOUT_ERROR`、`AI_QUOTA_EXCEEDED`、`AI_PERMISSION_DENIED`、`AI_NOT_FOUND`、`AI_SERVICE_UNAVAILABLE`、`AI_RESPONSE_ERROR`、`AI_OUTPUT_TRUNCATED`、`AI_UNKNOWN_ERROR`。这些是任务内部原因码，不是顶层工具错误码；`QUESTION_SAVE_GRADE_FAILED` 的 `details.reason` 同样使用这些原因码。

## AI 额度对照

额度类型来自 `AI_USAGE_KINDS`（`analyze`、`split`、`reanswer`、`practice`、`grade`、`figure`、`latex`、`geogebra`、`animation`、`exam`、`retag`）。每次实际调用 AI 前先检查授权与额度；不足或未授权时不调用 AI、不计次。

| 额度类型 | 计入工具与条件 | 不计额度的情况 |
| --- | --- | --- |
| `analyze` | `add_question`/`add_questions_batch` 缺 `gradeSemester` 且账号用 AI 年级规则（逐题）；`create_import_task`/`retry_import_task` 的图片任务；`analyze_question` 的图片 | 重复题不识别年级；`retry_import_task` 已有识别结果只重试保存 |
| `reanswer` | `create_import_task`/`retry_import_task` 的文字任务；`analyze_question` 的文字；`reanswer_question` | 重试已有结果只保存 |
| `split` | `split_questions` | 无 |
| `practice` | `generate_variant` 的 `source=ai`（默认）与 `source=bankVariant` | `source=bank` 真题库直接选题 |
| `grade` | `grade_answer` | 无 |
| `figure` | `redraw_figure` | 无 |
| `latex` | `fix_latex` | 题目无 LaTeX 问题时 |
| `geogebra` | `analyze_geogebra` 且学科为数学/物理 | 非数学/物理直接返回不适合 |
| `animation` | `generate_svg_animation` | 无 |
| `exam` | `create_exam` 的 `mode=generate`，每卷一次（A/B 各一次） | `mode=original` |
| `retag` | `retag_question` | 无 |

不耗 AI 额度的工具：`list_routable_accounts`、`list_notebooks`、`create_notebook`、`list_questions`、`get_question`、`list_tags`、`list_due_reviews`、`list_review_candidates`、`get_weak_tags`、`get_mastery_stats`、`record_practice_result`、`get_variant`、`get_exam`、`record_exam_results`、`get_import_task`、`get_background_task`，以及上述条件中的免额度分支。

## ID 兼容矩阵

| ID 形态 | 格式 | 接受工具 | 返回位置 |
| --- | --- | --- | --- |
| 6 位短 ID | 6 位 base58（去掉易混淆的 `0`、`O`、`I`、`l`） | `get_question`、`list_questions` 的 `query`（按短 ID 命中）、`record_practice_result`、`generate_variant`、`get_variant`、`grade_answer`、`update_questions_batch`、`delete_questions_batch`、`move_questions_batch`、`reanswer_question`、`retag_question`、`redraw_figure`、`fix_latex`、`generate_svg_animation`、`analyze_geogebra`、`create_exam` 的 `questionIds` | `shortId` 字段 |
| CUID | Prisma CUID | 所有 `id`/`ids`/`errorItemId` 字段，以及 `create_exam` 的 `questionIds` | `id` 字段 |
| seqNo（流水号） | 正整数，可带 `#`/`＃` 前缀 | 仅 `create_exam` 的 `questionIds` | `get_exam` 的 `sourceSeqNo` |
| 错题本 ID | 错题本 CUID | `notebookId`、`subjectIds`、`subjectId`、`referenceNotebookId` | `notebook.id`/`subject.id` |
| 试卷 ID | 试卷 CUID | `get_exam`、`record_exam_results` 的 `paperId` | `paper.id` |
| 练习题 ID | CUID | `practiceQuestionId` | `practiceQuestionId` |
| 导入任务 ID | 任务 UUID | `get_import_task`、`retry_import_task` | 任务 `id` |
| 后台任务 ID | 任务 UUID | `get_background_task` | `taskId` |
| 账号 | 邮箱或唯一用户名 | 所有工具的 `account` | `accounts[].email`/`name` |

`get_question` 只接受 CUID 与 6 位短 ID，不接受 seqNo；seqNo 目前仅在 `create_exam` 的 `questionIds` 与 `get_exam` 的 `sourceSeqNo` 中出现。

## 权限边界

- 目标账号：缺省为 `MCP_USER_EMAIL`，或 `account` 指定的默认账号/`MCP_ALLOWED_EMAILS` 白名单账号；未列出的账号返回工具错误。
- 错题本范围：自有错题本 + 已接受共享（共享关系 `status=active`）；`invited` 未生效，被移除成员失去访问。
- 共享角色：`owner` 与 `edit` 可写，`read` 只能读。可读集合 = 自有 + 全部已生效共享；可写集合 = 自有 + `edit` 共享。

| 操作 | 权限要求 |
| --- | --- |
| `list_notebooks`、`list_questions`、`get_question`、`list_tags`、`list_due_reviews`、`list_review_candidates`、`get_weak_tags`、`get_mastery_stats`、`get_variant` | 自有或 `owner`/`edit`/`read` 共享 |
| `add_question`、`add_questions_batch`、`update_questions_batch`、`delete_questions_batch`、`move_questions_batch` | 错题本与题目可写（`owner`/`edit`）；`move` 目标错题本也必须可写 |
| `reanswer_question`、`retag_question`、`redraw_figure`、`fix_latex`、`generate_svg_animation`、`analyze_geogebra`（有 `id`） | 题目可写（`owner`/`edit`） |
| `generate_variant` | 题目可访问（`owner`/`edit`/`read`）；生成结果写回原题的最近练习 |
| `record_practice_result` | 题目可访问（`owner`/`edit`/`read`）；仅 `owner`/`edit` 更新掌握度，`read` 只记作答 |
| `grade_answer` | `errorItemId` 可访问（`owner`/`edit`/`read`）；`practiceQuestionId` 须属于当前账号 |
| `create_exam` | `subjectIds` 仅自有错题本；共享错题本不参与组卷 |
| `get_exam`、`record_exam_results` | 试卷须属于当前账号；录分只对可写（`owner`/`edit`）的受影响原题更新掌握度 |
| `analyze_question`、`create_import_task` | `notebookId`/`referenceNotebookId` 须为当前账号自有错题本 |
| `get_import_task`、`get_background_task` | 任务须属于当前账号 |

## 补充约定

- `add_question` 沿用「添加错题」接口的判重、年级与卷别规则；重复题返回 `duplicate` 并记录一次做错。账号使用「AI 识别」年级规则且未填 `gradeSemester` 时补充一次 AI 识别并计入 `analyze` 额度；账号尚未同意 AI 数据授权时，需要 AI 的调用失败。
- `get_question` 默认不返回原图；`includeImage: true` 时可能返回很大的 Base64 data URL。
- `add_question` 的配图可用 `figureSvg`（AI 重绘）与 `figureImage`（裁剪原图，PNG data URI）分别传入，`figureSource` 选择界面显示来源（`svg` 默认，`image` 为原图）。`figureSvg` 支持内嵌位图，即 `<image href="data:image/png;base64,…">`（PNG/JPEG/GIF/WebP/AVIF），外部链接会被净化掉。
- `list_questions` 返回列表卡片字段（题干、标签、掌握状态等），不返回解答、动画和大图；`pageSize` 上限 1000。
- `list_tags` 默认返回叶子知识点名称，可直接用于 `add_question` 的 `knowledgePoints`。
- `generate_variant` 对同一错题按 `error-item:<id>:practice` 防并发；同一时刻已有生成任务时返回 `TASK_ALREADY_RUNNING`。题库没有匹配题目时返回 `BANK_NO_MATCH`。生成成功后返回 `practiceQuestionId` 与 `saved`；`saved: false` 表示题目已生成但历史题写入失败。
- `record_practice_result` 沿用「记录练习结果」接口：`practiceQuestionId` 优先补齐题目字段并校验归属；`source=review` 且 `result=correct` 时直接把错题标记为已掌握，其他情况排入后台掌握评估。作答时间可用带时区偏移的 `takenAt`。
- `grade_answer` 优先读取 `practiceQuestionId` 的已存题目与答案，否则读取 `errorItemId` 错题的最近一次变式题；客户端传入的答案不参与对照。
- `create_exam` 复用 Web 端选题来源与组卷规则：`mode=original` 直接复制原题快照，不消耗额度；`mode=generate`（默认）每卷消耗一次 `exam` 额度并在后台生成变式题。`parallel=true` 生成 A/B 两卷且题目互不重复；B 卷额度不足时保留 A 卷并返回 `PARALLEL_B_QUOTA_EXCEEDED`。源题不足、来源非法、卷别非法、缺少难度分别返回 `NO_SOURCE_ITEMS`、`INVALID_SOURCE`、`INVALID_PAPER_LEVEL`、`DIFFICULTY_REQUIRED`。
- `get_exam` 返回题目、来源编号快照、已录入作答与 `gradedCount`/`totalCount` 批改进度；试卷仍在生成且本进程已中断时会自动续上后台任务。
- `record_exam_results` 沿用「录入试卷结果」接口：每题可多次录入，`result` 为 `correct`/`wrong`/`not_attempted`/`null`（`null` 跳过），写入原题的举一反三记录并排入掌握评估；返回 `affectedCount` 与 `affectedIds`。
- `list_review_candidates` 与 `list_due_reviews` 同口径，可按知识点标签与上次作答结果（`correct`/`wrong`，未作答不算任一）筛选，`pageSize` 即选题题量。
- `get_mastery_stats` 按错题创建时间范围统计：返回待复习/复习中/已掌握数量与掌握率、学科与年级分布、薄弱知识点排行；筛选支持学科（`notebookId`）、年级学期与知识点标签。
- `add_questions_batch`、`update_questions_batch`、`delete_questions_batch` 与 `move_questions_batch` 的单次上限均为 100；`update`/`delete`/`move` 的 `ids` 同时接受 CUID 与 6 位短 ID，返回逐条状态与失败清单。批量新增逐题复用 `add_question` 的校验、判重、标签创建与年级/卷别规则；批量修改逐题独立事务，`knowledgePoints` 为 `null` 时清空标签，单条失败不影响其他条目。
- `create_import_task` 接受题目文字或图片 data URL（JPEG/PNG/WebP，上限约 15MB）：图片任务消耗一次 `analyze` 额度，文字任务消耗一次 `reanswer` 额度，按账号「导入前人工确认」设置自动入库或停在待校对。用 `get_import_task` 轮询状态与结果；`retry_import_task` 只接受失败任务，已有识别结果时只重试保存、不再调用 AI 或计额度。
- `analyze_question`、`reanswer_question`、`retag_question`、`redraw_figure`、`fix_latex`、`generate_svg_animation`、`analyze_geogebra` 与 `split_questions` 复用 Web 端 AI 方法，输出与页面一致（净化后的 SVG、Markdown 文本、结构化标签与题目）。
- 长 AI 调用传 `async: true` 时立即返回 `taskId` 与 `status: running`，用 `get_background_task` 轮询：成功时返回结构化 `result`，失败时返回错误码；结果超过约 4MB 时以 `resultOmitted: true` 提示从题目详情读取。异步任务与 Web 端共用 `error-item:<id>:<动作>` 防并发，同一时刻重复调用返回 `TASK_ALREADY_RUNNING`；额度不足或未授权时返回错误码，不调用 AI。
- `analyze_question` 的图片上限约 15MB（JPEG/PNG/WebP/GIF），文字上限 100,000 字符；`split_questions` 文字最多 1000 行。`redraw_figure` 的 `imageBase64` 可选，缺省时使用错题保存的原图，没有原图返回 `NO_ORIGINAL_IMAGE`。

实现依据：[工具注册](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/server.ts)、[工具实现](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/tools)、[数据访问](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/service.ts)。
