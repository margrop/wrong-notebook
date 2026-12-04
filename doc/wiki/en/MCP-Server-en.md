# MCP Server

External agents (Claude Code, Cursor, Claude Desktop, Openclaw and others) can query notebooks, questions, knowledge tags and due reviews, and create notebooks and questions with figures through [Model Context Protocol](https://modelcontextprotocol.io/) over Streamable HTTP.

Endpoint: `POST /api/mcp`. It is stateless: every request returns a JSON response and no `Mcp-Session-Id` is kept; `GET` returns `405` because there is no standalone SSE stream. Tools default to the `MCP_USER_EMAIL` account; with `MCP_ALLOWED_EMAILS` configured, each tool can pass `account` to switch to a whitelisted account. Besides querying and adding questions, tools can generate variant questions, grade answers and record answer results; the web app's AI capabilities (recognition, reanswering, retagging, figure redraw, LaTeX repair, SVG animations, GeoGebra and multi-question splitting) are also exposed, with long calls returning a background task id to poll.

## Data flow

```text
External agent → POST /api/mcp (Bearer or x-api-key)
               → MCP tools (list_questions / add_question, etc.)
               → this system's database (default account or a whitelisted account named by account)
```

## Server configuration

```dotenv
MCP_API_KEY=replace-with-a-random-integration-key
MCP_USER_EMAIL=student@example.com
MCP_ALLOWED_EMAILS=child1@example.com,child2@example.com
```

- `MCP_API_KEY`: the integration key callers send. Generate it with `openssl rand -hex 32`.
- `MCP_USER_EMAIL`: the default target account as an email (a username also works); the account must exist and be enabled.
- `MCP_ALLOWED_EMAILS`: optional comma-separated email whitelist. With it configured, tools can pass `account` (an email or unique username) to switch accounts; unlisted accounts return a tool error. When empty, only `MCP_USER_EMAIL` is allowed.

The endpoint is only available when `MCP_API_KEY` and `MCP_USER_EMAIL` are non-empty; otherwise it returns `503`. Restart or recreate the service after changing environment variables. One endpoint can cover multiple whitelisted accounts with a single key; `list_routable_accounts` lists the accounts that key can write to.

## Authentication

Either request header works:

- `Authorization: Bearer <MCP_API_KEY>` (recommended)
- `x-api-key: <MCP_API_KEY>`

The key is compared in constant time. A wrong key or a missing/disabled account returns `401`. The key travels in request headers, so use HTTPS across networks and keep it out of logs.

## Rate limiting

Limits are kept in process memory per client IP (the first address in `cf-connecting-ip`, `x-real-ip` or `x-forwarded-for`) and reset on restart:

- At most 120 requests per minute per IP; beyond that the endpoint returns HTTP `429` with JSON-RPC error code `-32000` and a `Retry-After` header in seconds. The limit leaves room for an external agent polling background tasks.
- After 20 failed authentication attempts from one IP within 15 minutes, that IP is locked; during the lock even a correct key returns `429` (code `-32001`) until the window expires. A successful authentication clears the failure count for that IP, so occasional wrong keys do not accumulate into a lock.
- When no client IP can be read (a direct connection without a reverse proxy), IP limits are skipped so callers do not share one counter.

## Client setup

Claude Code:

```bash
claude mcp add --transport http wrong-notebook http://localhost:3000/api/mcp \
  --header "Authorization: Bearer ${MCP_API_KEY}"
```

For other Streamable HTTP clients (Claude Desktop, Cursor and similar), fill in the URL and headers in their own format, for example:

```json
{
  "mcpServers": {
    "wrong-notebook": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": { "Authorization": "Bearer replace-with-MCP_API_KEY" }
    }
  }
}
```

Field names vary by client (for example `streamable-http`); the URL and headers are what matter.

## Manual check

Initialize:

```bash
curl --fail-with-body http://localhost:3000/api/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer ${MCP_API_KEY}" \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

Change `method` to `tools/list` to list tools. Call a tool:

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "add_question",
    "arguments": {
      "notebookId": "notebook-id",
      "questionText": "Solve x+1=2",
      "answerText": "x=1",
      "analysis": "Move the constant term",
      "knowledgePoints": ["Linear equation in one variable"],
      "gradeSemester": "七年级上",
      "difficultyStars": 2
    }
  }
}
```

`Accept` may be omitted; the server fills it in. `Content-Type` must be `application/json`. The request body limit is 24 MiB, enough for `add_question` with a Base64 image.

## Tools

Every tool accepts an optional `account` (target account email or unique username; defaults to `MCP_USER_EMAIL`; must be in `MCP_ALLOWED_EMAILS`).

| Tool | Purpose | Main arguments |
| --- | --- | --- |
| `list_routable_accounts` | List the default account and whitelisted accounts this key can write to | none |
| `list_notebooks` | List owned and accepted shared notebooks with question counts and role | none |
| `create_notebook` | Create a notebook | `name`, `stage`, `subjectKey`, `tagSet` |
| `list_questions` | Filter, search and paginate questions in owned and shared notebooks | `notebookId`, `query`, `tag`, `chapter`, `mastery`, `timeRange`, `gradeSemester`, `paperLevel`, `questionTypes`, `page`, `pageSize` |
| `get_question` | Read one question from an owned or shared notebook with text, answer, analysis, tags and mastery status | `id` (CUID or 6-character short ID), `includeImage` |
| `add_question` | Add a question to a writable notebook; unknown knowledge points are created in the tag set | question text/image, `knowledgePoints`, `notebookId` or `subjectName`, `gradeSemester`, difficulty and type, `figureSvg`, `figureImage`, `figureSource`, etc. |
| `list_tags` | List knowledge tags | `subject`, `tagSet`, `query`, `flat` (leaf list by default) |
| `list_due_reviews` | Questions due for review today | `notebookId`, `page`, `pageSize` |
| `get_weak_tags` | Rank weak knowledge points | `notebookId`, `range` (`7d`/`30d`/`6m`/`all`), `limit` |
| `record_practice_result` | Record one answer attempt and update mastery probability and review schedule | `errorItemId` (CUID or 6-character short ID) or `practiceQuestionId`, `result` (`correct`/`wrong`/`not_attempted`), `source` (`practice`/`manual`/`review`), `takenAt`, question fields |
| `generate_variant` | Generate one variant question synchronously and store it as the latest practice | `errorItemId` (CUID or 6-character short ID), `language`, `difficulty`, `source` (`ai`/`bank`/`bankVariant`), `bankId` |
| `get_variant` | Read the latest generated variant of an error question | `errorItemId` (CUID or 6-character short ID) |
| `grade_answer` | Grade a student answer with AI | `practiceQuestionId` or `errorItemId` (CUID or 6-character short ID), `userAnswer`, `language` |
| `create_exam` | Create an exam paper from source snapshots or AI variants, optionally A/B parallel | `subjectIds`, `scope`, `count`, `mode`, `difficulty`, `tagNames`, `paperLevelIds`, `questionTypes`, `lastResult`, `pickRule`, `questionIds`, `parallel`, `title`, `source`, `language` |
| `get_exam` | Read paper questions, source snapshots and grading progress | `id` |
| `record_exam_results` | Record one set of per-question exam results and schedule mastery evaluation | `paperId`, `results` (`questionId`, `result`), `takenAt` |
| `list_review_candidates` | Select due reviews by tag, last result and question count | `notebookId`, `tag`, `lastResult`, `page`, `pageSize` |
| `get_mastery_stats` | Mastery distribution and weak points by subject, grade and tag | `notebookId`, `gradeSemester`, `tag`, `range`, `limit` |
| `add_questions_batch` | Add up to 100 questions in one call, reusing duplicate, tag and grade rules per item | `notebookId` or `subjectName`, `questions` (same fields as `add_question`) |
| `update_questions_batch` | Update up to 100 writable questions; each item in its own transaction with per-item results | `ids` (CUID or 6-character short ID), `source`, `gradeSemester`, `paperLevel`, `knowledgePoints` (`null` clears), `questionType`, `difficultyStars`, `mistakeStatus`, `masteryLevel` |
| `delete_questions_batch` | Delete up to 100 writable questions in one call | `ids` |
| `move_questions_batch` | Move up to 100 writable questions to a writable target notebook, keeping tags | `ids`, `subjectId` |
| `create_import_task` | Create a text or image OCR/analysis import task that saves or waits for review | `questionText` or `imageBase64`, `clientRequestId`, `notebookId`, `referenceNotebookId`, `paperLevel`, `source`, `language`, `mode` |
| `get_import_task` | Read import task status, recognized result, error and saved question | `id` |
| `retry_import_task` | Retry a failed import task; only saving is retried when a result exists | `id` |
| `analyze_question` | Recognize a question image or text and produce answer, analysis, tags, difficulty and type | `imageBase64` or `questionText`, `mimeType`, `notebookId`, `language`, `async` |
| `reanswer_question` | Regenerate and save a stored question's answer and analysis | `id` (CUID or 6-character short ID), `language`, `save`, `async` |
| `retag_question` | Reselect knowledge points and rate difficulty and question type | `id`, `preview` |
| `redraw_figure` | Redraw and save a sanitized SVG figure from the original or a cropped image | `id`, `imageBase64` (optional crop), `async` |
| `fix_latex` | Check question fields and let AI repair LaTeX issues | `id` |
| `generate_svg_animation` | Generate and save an SVG animation explanation | `id`, `language`, `async` |
| `analyze_geogebra` | Check GeoGebra suitability and generate commands; writes back when `id` is given | `id` or `questionText`, `answerText`, `analysis`, `previousErrors` |
| `split_questions` | Split multi-question text or one multi-question image into independent questions with regions and warnings | `text` or `imageBase64`, `mimeType`, `language`, `async` |
| `get_background_task` | Poll an async AI task's status, error and successful result | `id` |

Notes:

- Tool results are JSON text; clients parse the JSON. Failures return `isError: true`.
- Shared notebooks: `list_notebooks`, `list_questions` and `get_question` can read owned and accepted shared notebooks (`role` is `owner`/`edit`/`read`); `add_question`, `add_questions_batch`, `update_questions_batch`, `delete_questions_batch` and `move_questions_batch` require a writable notebook and question (`owner` or `edit`), so read-only member writes are returned as failures.
- `add_question` follows the same duplicate detection, grade and paper-group rules as the Add Question API. A duplicate returns `duplicate` and records another wrong attempt. When `gradeSemester` is omitted and the account uses AI grade recognition, one extra AI call counts against the daily quota; if the account has not accepted AI data consent, AI-dependent calls fail.
- `get_question` omits the original image by default; `includeImage: true` may return a large Base64 data URL.
- `add_question` accepts figures separately: `figureSvg` (AI redraw) and `figureImage` (the cropped original figure as a PNG data URI), with `figureSource` selecting the displayed source (`svg` by default; `image` for the original crop). `figureSvg` may embed a bitmap via `<image href="data:image/png;base64,…">` (PNG/JPEG/GIF/WebP/AVIF); external links are stripped by sanitization.
- `list_questions` returns compact card fields (question text, tags, mastery status) without answers, animations or large images; `pageSize` is capped at 1000.
- `list_tags` returns leaf knowledge-point names by default, ready for `add_question` `knowledgePoints`.
- `generate_variant` and `grade_answer` wait synchronously for AI results (no background task id is returned) and each consumes one AI quota (`practice` and `grade` respectively). `generate_variant` with `source=bank` (pick directly from the question bank) consumes no quota; `source=bankVariant` picks from the bank first and still consumes one `practice` quota. When quota is exhausted or consent is missing, the tool returns `isError: true` with the error code in the text (for example `AI_QUOTA_INSUFFICIENT`).
- `generate_variant` de-duplicates concurrent runs per item via `error-item:<id>:practice`; a running generation returns `TASK_ALREADY_RUNNING`. No matching bank question returns `BANK_NO_MATCH`. On success it returns `practiceQuestionId` and `saved`; `saved: false` means the question was generated but the history row failed to persist.
- `get_variant` is read-only and returns `{ practice: LastPractice | null }` with question text, answer, analysis, subject, difficulty, source and generation time.
- `record_practice_result` follows the Record Practice Result API: `practiceQuestionId` fills question fields first and is ownership-checked; `source=review` with `result=correct` marks the item mastered immediately, otherwise a background mastery evaluation is scheduled. An attempt time can be set with an offset-bearing `takenAt`.
- `grade_answer` prefers the stored question and answer of `practiceQuestionId`; otherwise it reads the latest variant of the `errorItemId` question. The client-sent answer is graded, not trusted as the standard answer.
- `create_exam` reuses the web exam selection and creation rules: `mode=original` copies source snapshots without quota; `mode=generate` (default) consumes one `exam` quota per paper and generates variants in the background. `parallel=true` creates disjoint A/B papers; when the B-paper quota runs out, the A paper is kept and `PARALLEL_B_QUOTA_EXCEEDED` is returned. Source shortage, unknown source, invalid paper level and missing difficulty return `NO_SOURCE_ITEMS`, `INVALID_SOURCE`, `INVALID_PAPER_LEVEL` and `DIFFICULTY_REQUIRED`.
- `get_exam` returns questions, source-number snapshots, recorded attempts and `gradedCount`/`totalCount` progress; a paper still generating after a server restart resumes its background task on read.
- `record_exam_results` follows the exam results API: a question may be recorded multiple times, `result` is `correct`/`wrong`/`not_attempted`/`null` (`null` skips), each result is written to the source question's practice history and schedules mastery evaluation; it returns `affectedCount` and `affectedIds`.
- `list_review_candidates` shares the `list_due_reviews` criteria and filters by knowledge tag and last attempt result (`correct`/`wrong`; unattempted questions match neither), while `pageSize` is the number of questions to pick.
- `get_mastery_stats` uses the question creation time range: it returns new/reviewing/mastered counts and mastery rate, subject and grade distributions, and ranked weak tags, filtered by notebook, grade semester and knowledge tag.
- `add_questions_batch`, `update_questions_batch`, `delete_questions_batch` and `move_questions_batch` each cap at 100 items; `update`/`delete`/`move` accept CUIDs and 6-character short IDs and return per-item status and failure lists. Batch add reuses `add_question` validation, duplicate detection, tag creation and grade/paper-group rules per item; batch update runs each item in its own transaction, `knowledgePoints: null` clears tags, and one failure does not stop the others.
- `create_import_task` accepts question text or an image data URL (JPEG/PNG/WebP, up to about 15MB): an image task consumes one `analyze` quota and a text task one `reanswer` quota; it saves directly or waits for review according to the account's confirm-before-import setting. Poll with `get_import_task`; `retry_import_task` only accepts failed tasks and retries saving without another AI call when a recognized result exists.
- `analyze_question`, `reanswer_question`, `retag_question`, `redraw_figure`, `fix_latex`, `generate_svg_animation`, `analyze_geogebra` and `split_questions` reuse the web AI methods, so outputs match the page (sanitized SVG, Markdown text, structured tags and questions); quotas count as `analyze`/`reanswer`, `reanswer`, `retag`, `figure`, `latex`, `animation`, `geogebra` and `split` respectively.
- Long AI calls with `async: true` return `taskId` and `status: running` immediately; poll with `get_background_task`: success returns the structured `result`, failure returns the error code. Results above about 4MB set `resultOmitted: true` so the client reads them from the question detail. Async tasks share the web app's `error-item:<id>:<action>` de-duplication and return `TASK_ALREADY_RUNNING` for a concurrent call; insufficient quota or missing consent returns an error code without calling AI.
- `analyze_question` accepts images up to about 15MB (JPEG/PNG/WebP/GIF) and text up to 100,000 characters; `split_questions` accepts at most 1000 text lines. `redraw_figure` `imageBase64` is optional and defaults to the stored original image; without one it returns `NO_ORIGINAL_IMAGE`.

Implementation: [MCP route](https://github.com/margrop/wrong-notebook/blob/main/src/app/api/mcp/route.ts), [tool registration](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/server.ts), [data access](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/service.ts).
