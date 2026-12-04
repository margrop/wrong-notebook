# MCP 服务

外部 agent（Claude Code、Cursor、Claude Desktop、Openclaw 等）可通过 [Model Context Protocol](https://modelcontextprotocol.io/) 的 Streamable HTTP 查询错题本、错题、知识点与今日待复习题，也可创建错题本与带配图的错题。

端点：`POST /api/mcp`。实现为无状态服务，每次请求返回 JSON 响应，不维护 `Mcp-Session-Id`；`GET` 返回 `405`（不提供独立 SSE 流）。工具默认访问 `MCP_USER_EMAIL` 账号；配置 `MCP_ALLOWED_EMAILS` 后，各工具可传 `account` 切换白名单内的账号。除查询与录入错题外，还可生成变式题、判题并记录作答结果；Web 端的 AI 能力（识别、重解、重新标注、重绘配图、修复 LaTeX、SVG 动画、GeoGebra 与多题分题）也通过工具开放，长任务可返回后台任务编号并轮询结果。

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

## 工具

所有工具都接受可选 `account`（目标账号邮箱或唯一用户名；缺省为 `MCP_USER_EMAIL`，须在 `MCP_ALLOWED_EMAILS` 内）。

| 工具 | 作用 | 主要参数 |
| --- | --- | --- |
| `list_routable_accounts` | 列出当前密钥可写入的默认账号与白名单账号 | 无 |
| `list_notebooks` | 列出自有与已接受共享的错题本、题目数与角色 | 无 |
| `create_notebook` | 创建错题本 | `name`、`stage`、`subjectKey`、`tagSet` |
| `list_questions` | 筛选、搜索与分页自有及共享错题 | `notebookId`、`query`、`tag`、`chapter`、`mastery`、`timeRange`、`gradeSemester`、`paperLevel`、`questionTypes`、`page`、`pageSize` |
| `get_question` | 读取自有及共享单题正文、答案、解析、标签与掌握状态 | `id`（CUID 或 6 位短 ID）、`includeImage` |
| `add_question` | 在可写错题本新增错题；未知知识点会按标签体系创建 | 题目文字/图片、`knowledgePoints`、`notebookId` 或 `subjectName`、`gradeSemester`、难度与题型、`figureSvg`、`figureImage`、`figureSource` 等 |
| `list_tags` | 列出知识点标签 | `subject`、`tagSet`、`query`、`flat`（默认叶子列表） |
| `list_due_reviews` | 今日待复习错题 | `notebookId`、`page`、`pageSize` |
| `get_weak_tags` | 薄弱知识点排行 | `notebookId`、`range`（`7d`/`30d`/`6m`/`all`）、`limit` |
| `record_practice_result` | 记录一次作答结果，更新掌握概率与复习排期 | `errorItemId`（CUID 或 6 位短 ID）或 `practiceQuestionId`、`result`（`correct`/`wrong`/`not_attempted`）、`source`（`practice`/`manual`/`review`）、`takenAt`、题目字段 |
| `generate_variant` | 为错题同步生成一道变式题并暂存为最近一次练习 | `errorItemId`（CUID 或 6 位短 ID）、`language`、`difficulty`、`source`（`ai`/`bank`/`bankVariant`）、`bankId` |
| `get_variant` | 读取错题最近一次生成的变式题 | `errorItemId`（CUID 或 6 位短 ID） |
| `grade_answer` | 用 AI 判定学生作答是否正确 | `practiceQuestionId` 或 `errorItemId`（CUID 或 6 位短 ID）、`userAnswer`、`language` |
| `create_exam` | 按条件组卷（原题直出或举一反三），可生成 A/B 平行卷 | `subjectIds`、`scope`、`count`、`mode`、`difficulty`、`tagNames`、`paperLevelIds`、`questionTypes`、`lastResult`、`pickRule`、`questionIds`、`parallel`、`title`、`source`、`language` |
| `get_exam` | 读取试卷题目、来源快照与批改进度 | `id` |
| `record_exam_results` | 录入一次逐题试卷结果并触发掌握评估 | `paperId`、`results`（`questionId`、`result`）、`takenAt` |
| `list_review_candidates` | 按知识点、上次作答结果与题量选到期复习题 | `notebookId`、`tag`、`lastResult`、`page`、`pageSize` |
| `get_mastery_stats` | 按学科、年级与知识点返回掌握分布与薄弱点 | `notebookId`、`gradeSemester`、`tag`、`range`、`limit` |
| `add_questions_batch` | 一次新增最多 100 题，逐条复用判重、标签与年级规则 | `notebookId` 或 `subjectName`、`questions`（每题字段同 `add_question`） |
| `update_questions_batch` | 一次修改最多 100 道可写错题；逐题独立事务并返回逐条结果 | `ids`（CUID 或 6 位短 ID）、`source`、`gradeSemester`、`paperLevel`、`knowledgePoints`（`null` 清空）、`questionType`、`difficultyStars`、`mistakeStatus`、`masteryLevel` |
| `delete_questions_batch` | 一次删除最多 100 道可写错题 | `ids` |
| `move_questions_batch` | 一次把最多 100 道可写错题移动到可写错题本，标签保持不变 | `ids`、`subjectId` |
| `create_import_task` | 创建文字或图片识别导入任务，后台 OCR/解析并入库或等待校对 | `questionText` 或 `imageBase64`、`clientRequestId`、`notebookId`、`referenceNotebookId`、`paperLevel`、`source`、`language`、`mode` |
| `get_import_task` | 读取导入任务状态、识别结果、错误与已入库题目 | `id` |
| `retry_import_task` | 重试失败的导入任务；已有识别结果时只重试保存 | `id` |
| `analyze_question` | 识别题目图片或文字，生成答案、解析、知识点、难度与题型 | `imageBase64` 或 `questionText`、`mimeType`、`notebookId`、`language`、`async` |
| `reanswer_question` | 重新生成已存错题的答案与解析并保存 | `id`（CUID 或 6 位短 ID）、`language`、`save`、`async` |
| `retag_question` | 重新选取知识点并评定难度与题型 | `id`、`preview` |
| `redraw_figure` | 用原图或裁剪图重绘并保存 SVG 配图 | `id`、`imageBase64`（可选裁剪图）、`async` |
| `fix_latex` | 检查并让 AI 修复题目字段中的 LaTeX | `id` |
| `generate_svg_animation` | 生成并保存 SVG 动画讲解 | `id`、`language`、`async` |
| `analyze_geogebra` | 判断是否适合 GeoGebra 并生成演示命令；有 `id` 时写回错题 | `id` 或 `questionText`、`answerText`、`analysis`、`previousErrors` |
| `split_questions` | 把多题文字或一张多题图片分成独立题目，返回区域与警告 | `text` 或 `imageBase64`、`mimeType`、`language`、`async` |
| `get_background_task` | 轮询异步 AI 任务的状态、错误与成功结果 | `id` |

补充约定：

- 工具结果均为 JSON 文本；客户端按 JSON 解析。调用失败返回 `isError: true`。
- 共享错题本：`list_notebooks`、`list_questions`、`get_question` 可读自有与已接受共享（`role` 为 `owner`/`edit`/`read`）；`add_question`、`add_questions_batch`、`update_questions_batch`、`delete_questions_batch`、`move_questions_batch` 要求错题本与题目可写（`owner` 或 `edit`），只读成员的写入按失败返回。
- `add_question` 沿用「添加错题」接口的判重、年级与卷别规则；重复题返回 `duplicate` 并记录一次做错。未填 `gradeSemester` 且账号使用「AI 识别」年级规则时，会补充一次 AI 识别并计入每日用量；账号尚未同意 AI 数据授权时，需要 AI 的调用失败。
- `get_question` 默认不返回原图；`includeImage: true` 时可能返回很大的 Base64 data URL。
- `add_question` 的配图可用 `figureSvg`（AI 重绘）与 `figureImage`（裁剪原图，PNG data URI）分别传入，`figureSource` 选择界面显示来源（`svg` 默认，`image` 为原图）。`figureSvg` 支持内嵌位图，即 `<image href="data:image/png;base64,…">`（PNG/JPEG/GIF/WebP/AVIF），外部链接会被净化掉。
- `list_questions` 返回列表卡片字段（题干、标签、掌握状态等），不返回解答、动画和大图；`pageSize` 上限 1000。
- `list_tags` 默认返回叶子知识点名称，可直接用于 `add_question` 的 `knowledgePoints`。
- `generate_variant` 与 `grade_answer` 同步等待 AI 结果，不返回后台任务 id；各消耗一次 AI 额度（分别为 `practice`、`grade`）。`generate_variant` 的 `source=bank`（真题库直接选题）不消耗额度，`source=bankVariant` 先选题库题目再生成变式题、仍消耗一次 `practice` 额度。额度不足或未授权时返回 `isError: true`，文本包含错误码（如 `AI_QUOTA_INSUFFICIENT`）。
- `generate_variant` 对同一错题按 `error-item:<id>:practice` 防并发；同一时刻已有生成任务时返回 `TASK_ALREADY_RUNNING`。题库没有匹配题目时返回 `BANK_NO_MATCH`。生成成功后返回 `practiceQuestionId` 与 `saved`；`saved: false` 表示题目已生成但历史题写入失败。
- `get_variant` 只读，返回 `{ practice: LastPractice | null }`；`practice` 含题干、答案、解析、学科、难度、来源与生成时间。
- `record_practice_result` 沿用「记录练习结果」接口：`practiceQuestionId` 优先补齐题目字段并校验归属；`source=review` 且 `result=correct` 时直接把错题标记为已掌握，其他情况排入后台掌握评估。作答时间可用带时区偏移的 `takenAt`。
- `grade_answer` 优先读取 `practiceQuestionId` 的已存题目与答案，否则读取 `errorItemId` 错题的最近一次变式题；客户端传入的答案不参与对照。
- `create_exam` 复用 Web 端选题来源与组卷规则：`mode=original` 直接复制原题快照，不消耗额度；`mode=generate`（默认）每卷消耗一次 `exam` 额度并在后台生成变式题。`parallel=true` 生成 A/B 两卷且题目互不重复；B 卷额度不足时保留 A 卷并返回 `PARALLEL_B_QUOTA_EXCEEDED`。源题不足、来源非法、卷别非法、缺少难度分别返回 `NO_SOURCE_ITEMS`、`INVALID_SOURCE`、`INVALID_PAPER_LEVEL`、`DIFFICULTY_REQUIRED`。
- `get_exam` 返回题目、来源编号快照、已录入作答与 `gradedCount`/`totalCount` 批改进度；试卷仍在生成且本进程已中断时会自动续上后台任务。
- `record_exam_results` 沿用「录入试卷结果」接口：每题可多次录入，`result` 为 `correct`/`wrong`/`not_attempted`/`null`（`null` 跳过），写入原题的举一反三记录并排入掌握评估；返回 `affectedCount` 与 `affectedIds`。
- `list_review_candidates` 与 `list_due_reviews` 同口径，可按知识点标签与上次作答结果（`correct`/`wrong`，未作答不算任一）筛选，`pageSize` 即选题题量。
- `get_mastery_stats` 按错题创建时间范围统计：返回待复习/复习中/已掌握数量与掌握率、学科与年级分布、薄弱知识点排行；筛选支持学科（`notebookId`）、年级学期与知识点标签。
- `add_questions_batch`、`update_questions_batch`、`delete_questions_batch` 与 `move_questions_batch` 的单次上限均为 100；`update`/`delete`/`move` 的 `ids` 同时接受 CUID 与 6 位短 ID，返回逐条状态与失败清单。批量新增逐题复用 `add_question` 的校验、判重、标签创建与年级/卷别规则；批量修改逐题独立事务，`knowledgePoints` 为 `null` 时清空标签，单条失败不影响其他条目。
- `create_import_task` 接受题目文字或图片 data URL（JPEG/PNG/WebP，上限约 15MB）：图片任务消耗一次 `analyze` 额度，文字任务消耗一次 `reanswer` 额度，按账号「导入前人工确认」设置自动入库或停在待校对。用 `get_import_task` 轮询状态与结果；`retry_import_task` 只接受失败任务，已有识别结果时只重试保存、不再调用 AI 或计额度。
- `analyze_question`、`reanswer_question`、`retag_question`、`redraw_figure`、`fix_latex`、`generate_svg_animation`、`analyze_geogebra` 与 `split_questions` 复用 Web 端 AI 方法，输出与页面一致（净化后的 SVG、Markdown 文本、结构化标签与题目）；额度分别计入 `analyze`/`reanswer`、`reanswer`、`retag`、`figure`、`latex`、`animation`、`geogebra`、`split`。
- 长 AI 调用传 `async: true` 时立即返回 `taskId` 与 `status: running`，用 `get_background_task` 轮询：成功时返回结构化 `result`，失败时返回错误码；结果超过约 4MB 时以 `resultOmitted: true` 提示从题目详情读取。异步任务与 Web 端共用 `error-item:<id>:<动作>` 防并发，同一时刻重复调用返回 `TASK_ALREADY_RUNNING`；额度不足或未授权时返回错误码，不调用 AI。
- `analyze_question` 的图片上限约 15MB（JPEG/PNG/WebP/GIF），文字上限 100,000 字符；`split_questions` 文字最多 1000 行。`redraw_figure` 的 `imageBase64` 可选，缺省时使用错题保存的原图，没有原图返回 `NO_ORIGINAL_IMAGE`。

实现依据：[MCP 路由](https://github.com/margrop/wrong-notebook/blob/main/src/app/api/mcp/route.ts)、[工具注册](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/server.ts)、[数据访问](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/service.ts)。
