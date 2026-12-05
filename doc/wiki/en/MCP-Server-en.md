# MCP Server

External agents (Claude Code, Cursor, Claude Desktop, Openclaw and others) can read and write notebooks and questions through [Model Context Protocol](https://modelcontextprotocol.io/) over Streamable HTTP: query knowledge tags and due reviews, add questions with figures, generate variants and grade answers, create exam papers and record results, and call single-question AI enhancements (recognition, reanswering, retagging, figure redraw, LaTeX repair, SVG animations, GeoGebra and multi-question splitting). Long tasks return a background task id for the agent to poll.

Endpoint: `POST /api/mcp`. It is stateless: every request returns a JSON response and no `Mcp-Session-Id` is kept; `GET` returns `405` because there is no standalone SSE stream. Tools default to the `MCP_USER_EMAIL` account; with `MCP_ALLOWED_EMAILS` configured, each tool can pass `account` to switch to a whitelisted account.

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

## Tool catalog

The current code registers 34 tools, grouped by business domain below. Every tool accepts an optional `account` (target account email or unique username; defaults to `MCP_USER_EMAIL`; must be in `MCP_ALLOWED_EMAILS`), except `list_routable_accounts`, which always uses the key's default account and whitelist. Tool results are JSON text; clients parse the JSON. Failures return `isError: true`.

### Accounts and notebooks

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `list_routable_accounts` | List the default account and whitelisted accounts this key can write to | none | `defaultAccount`, `routingEnabled`, `accounts` | none | sync |
| `list_notebooks` | List owned and accepted shared notebooks | none | `notebooks`: `id`, name, stage, subject, question count, `role` (`owner`/`edit`/`read`) | none | sync |
| `create_notebook` | Create a notebook | `name`, `stage`, `subjectKey`, `tagSet` | `notebook` summary with `role=owner`; a duplicate name returns an error | none | sync |

### Question query and writes

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `list_questions` | Filter, search and paginate questions in owned and shared notebooks | `notebookId`, `query`, `tag`, `chapter`, `mastery`, `timeRange`, `gradeSemester`, `paperLevel`, `questionTypes`, `page`, `pageSize` | `items` (compact card fields plus `masteryStatus`), `total`, `page`, `pageSize`, `totalPages`; no answers, animations or large images | none | sync |
| `get_question` | Read one question's text, answer, analysis, tags and mastery status | `id` (CUID or 6-character short ID), `includeImage` | `question` fields, `practiceRecordCount`, `masteryStatus`; with `includeImage` the original image data URL/URL | none | sync |
| `add_question` | Add a question to a writable notebook; unknown knowledge points are created in the tag set | `notebookId` or `subjectName`, question text/image, `knowledgePoints`, `gradeSemester`, difficulty and type, `figureSvg`, `figureImage`, `figureSource`, etc. | `status` (`created`/`duplicate`) and `question` (`id`, `shortId`, tags); duplicates add `similarity`, `mistakeRecorded`; failures return `QUESTION_SAVE_*` codes | one `analyze` when `gradeSemester` is omitted and the account uses AI grade recognition; duplicates do not | sync |
| `add_questions_batch` | Add up to 100 questions in one call, reusing duplicate, tag and grade rules per item | `notebookId` or `subjectName`, `questions` (same fields as `add_question`) | `total`/`created`/`duplicate`/`failed` and per-item `results` (`questionId`, `shortId` or error code) | each item may use one `analyze` (AI grade recognition) | sync |
| `update_questions_batch` | Update up to 100 writable questions; each item in its own transaction | `ids` (CUID or 6-character short ID), `source`, `gradeSemester`, `paperLevel`, `knowledgePoints` (`null` clears), `questionType`, `difficultyStars`, `mistakeStatus`, `masteryLevel` | `total`/`updated`/`failed` and per-item `results` including tags | none | sync |
| `delete_questions_batch` | Delete up to 100 writable questions in one call | `ids` | `deleted`, `failed` (not found or not writable) | none | sync |
| `move_questions_batch` | Move up to 100 writable questions to a writable notebook, keeping tags | `ids`, `subjectId` | `moved`, `failed` | none | sync |

### Tags

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `list_tags` | List knowledge tags | `subject`, `tagSet`, `query`, `flat` (leaf list by default) | leaf knowledge-point names (ready for `knowledgePoints`) or the tag tree | none | sync |

### Review, practice and grading

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `list_due_reviews` | Questions due for review today | `notebookId`, `page`, `pageSize` | due questions plus `reviewStage`, `nextReviewAt` | none | sync |
| `list_review_candidates` | Select due reviews by tag, last result and question count | `notebookId`, `tag`, `lastResult`, `page`, `pageSize` | same criteria as `list_due_reviews`; `pageSize` is the number of questions to pick | none | sync |
| `get_weak_tags` | Rank weak knowledge points | `notebookId`, `range` (`7d`/`30d`/`6m`/`all`), `limit` | knowledge points ranked by unmastered count and recent error rate | none | sync |
| `get_mastery_stats` | Mastery distribution and weak points by subject, grade and tag | `notebookId`, `gradeSemester`, `tag`, `range`, `limit` | new/reviewing/mastered counts and mastery rate, subject and grade distributions, ranked weak tags | none | sync |
| `record_practice_result` | Record one answer attempt and update mastery probability and review schedule | `errorItemId` (CUID or 6-character short ID) or `practiceQuestionId`, `result` (`correct`/`wrong`/`not_attempted`), `source` (`practice`/`manual`/`review`), `takenAt`, question fields | practice record; `source=review` with `correct` marks the item mastered immediately, otherwise a background mastery evaluation is scheduled | none | sync |
| `generate_variant` | Generate one variant synchronously and store it as the latest practice | `errorItemId` (CUID or 6-character short ID), `language`, `difficulty`, `source` (`ai`/`bank`/`bankVariant`), `bankId` | question fields, `practiceQuestionId`, `saved`, `difficulty`, `source`, `generatedAt` | `practice`; `source=bank` consumes none | sync only |
| `get_variant` | Read the latest generated variant of an error question | `errorItemId` (CUID or 6-character short ID) | `{ practice: LastPractice \| null }` (text, answer, analysis, subject, difficulty, source, generation time) | none | sync |
| `grade_answer` | Grade a student answer with AI | `practiceQuestionId` or `errorItemId` (CUID or 6-character short ID), `userAnswer`, `language` | `{ correct, reason }` | `grade` | sync only |

### Exam papers and results

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `create_exam` | Create an exam paper from source snapshots or AI variants, optionally A/B parallel | `subjectIds` (owned notebooks), `scope`, `count`, `mode`, `difficulty`, `tagNames`, `paperLevelIds`, `questionTypes`, `itemSources`, `lastResult`, `pickRule`, `questionIds` (seqNo/6-character short ID/CUID), `parallel`, `title`, `source`, `language` | `papers` (`id`, `title`, `questionCount`), `requestedCount`, `warning`/`error` | `mode=generate` uses one `exam` per paper; `mode=original` consumes none | sync response; generate mode builds questions in the background |
| `get_exam` | Read paper questions, source snapshots and grading progress | `id` | `paper`, `questions` (with `sourceSeqNo`, `attempts`), `gradedCount`/`totalCount`; resumes interrupted generation | none | sync polling |
| `record_exam_results` | Record one set of per-question exam results and schedule mastery evaluation | `paperId`, `results` (`questionId`, `result`), `takenAt` | `affectedCount`, `affectedIds` | none | sync |

### Import tasks

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `create_import_task` | Create a text or image OCR/analysis import task that saves or waits for review | `questionText` or `imageBase64`, `clientRequestId`, `notebookId`, `referenceNotebookId`, `paperLevel`, `source`, `language`, `mode` | `created`, task `id`/`status`/`result`; repeated `clientRequestId` returns the same task | images `analyze`; text `reanswer` | async task (poll with `get_import_task`) |
| `get_import_task` | Read import task status, recognized result, error and saved question | `id` | `status` (`analyzing`/`review`/`saving`/`saved`/`failed`), recognized result, error code, `attempts`, duplicate flag, saved question ids and timings; image content omitted | none | sync polling |
| `retry_import_task` | Retry a failed import task; only saving is retried when a result exists | `id` | updated task; a non-failed or non-retryable task returns `IMPORT_TASK_NOT_RETRYABLE` | none when a result exists; otherwise image `analyze`/text `reanswer` | sync |

### Single-question AI enhancements

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `analyze_question` | Recognize a question image or text and produce answer, analysis, tags, difficulty and type | `imageBase64` or `questionText`, `mimeType`, `notebookId`, `language`, `async` | `source`, `quotaKind`, `question`; `async=true` returns `taskId`/`status` | image `analyze`; text `reanswer` | sync or async |
| `reanswer_question` | Regenerate and save a stored question's answer and analysis | `id` (CUID or 6-character short ID), `language`, `save`, `async` | `errorItemId`, `shortId`, `answerText`, `analysis`, `saved`; async returns `taskId` | `reanswer` | sync or async |
| `retag_question` | Reselect knowledge points and rate difficulty and question type | `id` (CUID or 6-character short ID), `preview` | tags, `difficultyStars`, `questionType`, `saved` | `retag` | sync only |
| `redraw_figure` | Redraw and save a sanitized SVG figure from the original or a cropped image | `id` (CUID or 6-character short ID), `imageBase64` (optional crop), `async` | `hasFigure`, `figureSvg`, `figureImage`, `errorItemId`/`shortId`; async returns `taskId` | `figure` | sync or async |
| `fix_latex` | Check question fields and let AI repair LaTeX issues | `id` (CUID or 6-character short ID) | `issuesBefore`, `issuesAfter`, `fixedFields`, `updated` | `latex`; only when issues exist | sync only |
| `generate_svg_animation` | Generate and save an SVG animation explanation | `id` (CUID or 6-character short ID), `language`, `async` | `language`, `svgAnimation`; async returns `taskId` | `animation` | sync or async |
| `analyze_geogebra` | Check GeoGebra suitability and generate commands; writes back when `id` is given | `id` or `questionText`, `answerText`, `analysis`, `previousErrors` | `suitable`, `commands`, `description` (plus `errorItemId`/`shortId` when `id` is given) | `geogebra`; only for math/physics when AI is actually called | sync only |
| `split_questions` | Split multi-question text or one multi-question image into independent questions with regions and warnings | `text` or `imageBase64`, `mimeType`, `language`, `async` | `source`, `result` (regions, material and flags); async returns `taskId` | `split` | sync or async |

### Background tasks

| Tool | Purpose | Key arguments | Return highlights | AI quota | Sync/async |
| --- | --- | --- | --- | --- | --- |
| `get_background_task` | Poll an async AI task's status, error and successful result | `id` | `status` (`running`/`succeeded`/`failed`), `progress`, `error`, `target`, structured `result` on success; `resultOmitted: true` above about 4MB | none | sync polling |

## Async polling comparison

The three polling tools have separate states and result shapes:

| Polling tool | Covers | States | Results and caveats |
| --- | --- | --- | --- |
| `get_background_task` | Single-question AI tasks started with `async: true` (`analyze_question`, `reanswer_question`, `redraw_figure`, `generate_svg_animation`, `split_questions`) | `running`/`succeeded`/`failed` | `progress`, `error`, `target` and structured `result`; oversized results use `resultOmitted` so the client reads the question detail |
| `get_import_task` | OCR/recognition import tasks created by `create_import_task` | `analyzing`/`review`/`saving`/`saved`/`failed` | recognized result, error code, `attempts`, duplicate flag, saved question ids; image content omitted |
| `get_exam` | Exam papers created by `create_exam` in generate mode | paper `generating`/`ready`, per-question status | questions, source-number snapshots, recorded attempts and `gradedCount`/`totalCount`; resumes background generation after a process restart |

## Synchronous-only AI tools

These tools have no `async` argument and wait synchronously for AI results (still subject to quota and `TASK_ALREADY_RUNNING` de-duplication):

- `generate_variant`: returns the variant and `practiceQuestionId` synchronously, no task id.
- `grade_answer`: returns `{ correct, reason }` synchronously.
- `retag_question`: returns tag suggestions or the saved result synchronously.
- `fix_latex`: returns issue counts before/after and fixed fields synchronously.
- `analyze_geogebra`: returns suitability and commands synchronously.

In addition, `create_exam` itself returns a paper summary synchronously, but `mode=generate` builds questions in the background, so progress needs `get_exam`; `create_import_task` creates an async import task polled with `get_import_task`.

## Agent closed-loop workflows

### 1. Question entry chain

1. Find the target notebook with `list_notebooks`; create it with `create_notebook` when missing.
2. Get leaf knowledge-point names from `list_tags` for `knowledgePoints`.
3. Direct write: `add_question` (one question) or `add_questions_batch` (up to 100); image-recognition import: `create_import_task` → `get_import_task`, retry failures with `retry_import_task`.
4. Check the returned `status`: `created` means saved; `duplicate` means duplicate detection hit and another wrong attempt was recorded on the original question.
5. Verify text, tags and mastery with `get_question` or `list_questions`.

### 2. Review and practice chain

1. Get today's due questions with `list_due_reviews` or `list_review_candidates`, optionally filtered by knowledge tag and last attempt result.
2. Generate a variant with `generate_variant` (or read the latest with `get_variant`); bank paths use `source=bank` (no quota) or `source=bankVariant`.
3. Grade with `grade_answer`, or decide locally; `practiceQuestionId` takes precedence for the stored question and answer.
4. Write the attempt with `record_practice_result`: `practiceQuestionId` fills question fields first; `source=review` with `correct` marks the item mastered immediately, otherwise a background mastery evaluation is scheduled.
5. Review mastery distribution and weak points with `get_mastery_stats` and `get_weak_tags`.

### 3. Exam creation and result chain

1. Pick source questions with `list_questions` and note their `shortId`, `id` or seqNo for an ordered `questionIds` list.
2. Create the paper with `create_exam`: `subjectIds` accepts owned notebooks only; `mode=original` copies source snapshots (no quota), `mode=generate` builds variants by difficulty (one `exam` per paper); `parallel=true` creates disjoint A/B papers.
3. Poll paper status with `get_exam`; keep polling while `generating`, then read question `questionId` and `sourceSeqNo` when `ready`.
4. Record per-question results with `record_exam_results` by `questionId`; `null` skips, a question may be recorded multiple times, and each result is written to the source question's practice history and schedules mastery evaluation.
5. Check `gradedCount`/`totalCount` with `get_exam` again, or observe mastery changes with `get_mastery_stats`.

### 4. Single-question AI enhancement chain

1. Read text, answer, analysis, figure and tags with `get_question` to choose an enhancement.
2. Pick a tool: `analyze_question` (recognize a new question), `reanswer_question` (regenerate), `retag_question` (retag), `redraw_figure` (redraw figure), `fix_latex` (repair formulas), `generate_svg_animation` (animated explanation), `analyze_geogebra` (interactive demo commands), `split_questions` (split multiple questions).
3. For tools supporting async, pass `async: true`, take the `taskId` immediately, then poll with `get_background_task`; the rest wait synchronously.
4. Write-back: tools taking an `id` save or only return suggestions per `save`/`preview`; `retag_question` with `preview=true` does not save, `reanswer_question` with `save=false` only returns results.
5. Insufficient quota or missing consent returns an error code without calling AI; a running task for the same question and action returns `TASK_ALREADY_RUNNING`.

## Error codes

These are the error codes actually returned to MCP clients in the code (tool text uses `code: message`; batch add puts per-item errors in `results[].error.code`):

| Error code | Trigger | Tools |
| --- | --- | --- |
| `NO_QUESTION_TEXT` | The question lacks question text | `reanswer_question`, `generate_svg_animation`, `analyze_geogebra` |
| `EMPTY_ANSWER` | AI returns empty answer and analysis | `reanswer_question` |
| `NO_ORIGINAL_IMAGE` | No original image and no cropped image supplied | `redraw_figure` |
| `NO_VALID_ANIMATION` | AI returns no valid SVG animation | `generate_svg_animation` |
| `TASK_ALREADY_RUNNING` | A task already runs for the same `error-item:<id>:<action>` (shared with the web app) | `generate_variant` and all AI tools |
| `BANK_NO_MATCH` | No matching question bank question | `generate_variant` |
| `NO_SOURCE_ITEMS` | No owned notebook or no matching source questions | `create_exam` |
| `INVALID_SOURCE` | Unknown exam source key | `create_exam` |
| `INVALID_PAPER_LEVEL` | Paper level group does not belong to the account | `create_exam` |
| `DIFFICULTY_REQUIRED` | `mode=generate` without difficulty | `create_exam` |
| `PARALLEL_B_QUOTA_EXCEEDED` | B-paper quota exhausted (A paper kept, reported in the returned `error` field) | `create_exam` |
| `EXAM_NOT_FOUND` | Paper missing or not owned by the account | `get_exam`, `record_exam_results` |
| `MCP_TOOL_ERROR` | Catch-all for a failed batch-add item | `add_questions_batch` |
| `AI_CONSENT_REQUIRED` | Account has not accepted AI data consent | all quota-consuming tools |
| `AI_DAILY_LIMIT_EXCEEDED` | Daily AI allowance exhausted | all quota-consuming tools |
| `AI_QUOTA_INSUFFICIENT` | AI account credit exhausted (for example pay-as-you-go balance) | all quota-consuming tools |
| `QUESTION_SAVE_INVALID_INPUT` | Question fields fail validation | `add_question`, `add_questions_batch`, `create_import_task` save stage |
| `QUESTION_SAVE_INVALID_PAPER_LEVEL` | Paper level group unavailable | same |
| `QUESTION_SAVE_GRADE_FAILED` | AI grade recognition failed | same |
| `QUESTION_SAVE_INVALID_JSON` | Request is not valid JSON | same |
| `QUESTION_SAVE_SCHEMA_MISMATCH` | Database schema does not match the version | same |
| `QUESTION_SAVE_READ_ONLY` | Database is read-only | same |
| `QUESTION_SAVE_STORAGE_FULL` | Database disk is full | same |
| `QUESTION_SAVE_DATABASE_BUSY` | Database is busy or locked | same |
| `QUESTION_SAVE_DATABASE_UNAVAILABLE` | Database is unreachable | same |
| `QUESTION_SAVE_REFERENCE_INVALID` | Notebook or related data no longer exists | same |
| `QUESTION_SAVE_CONFLICT` | Data conflicts with an existing record | same |
| `QUESTION_SAVE_FAILED` | Unclassified save failure | same |
| `IMPORT_TASK_INVALID_INPUT` | Import task arguments are invalid | `create_import_task` |
| `IMPORT_TASK_INVALID_NOTEBOOK` | Target or reference notebook unavailable | `create_import_task` |
| `IMPORT_TASK_NOT_FOUND` | Task missing or not owned by the account | `retry_import_task`; `get_import_task` returns a message |
| `IMPORT_TASK_NOT_RETRYABLE` | Task is not failed or has nothing to retry | `retry_import_task` |
| `IMPORT_TASK_BUSY` / `IMPORT_TASK_NOT_REVIEWABLE` / `IMPORT_TASK_STATE_CHANGED` | Import task state conflict | `create_import_task`, `retry_import_task` (pass through API responses) |
| `AI_RESPONSE_ERROR` | Import save stage received an invalid AI response, stored in the task `error` field | `get_import_task` (task `error`) |

Cases without an error code return a message only: account routing failures (`Account not found or disabled`, `Account is not listed in MCP_ALLOWED_EMAILS`, `MCP_ALLOWED_EMAILS is not configured; only the default account can be used`, `Account matches multiple active usernames; use the account email`, `Account identifier is too long`); missing question/notebook/practice question/task (`Question "..." not found`, `Notebook "..." not found or not writable for this user`, `Practice question not found`, `Background task "..." not found`, `Import task "..." not found`); not writable (`Question "..." is not writable for this user`); argument validation (`Invalid ...`); too many split lines (`Too many text lines: at most 1000`).

When an async task fails, the `error` field of `get_background_task`/`get_import_task` may carry AI provider reason codes: `AI_AUTH_ERROR`, `AI_CONNECTION_FAILED`, `AI_TIMEOUT_ERROR`, `AI_QUOTA_EXCEEDED`, `AI_PERMISSION_DENIED`, `AI_NOT_FOUND`, `AI_SERVICE_UNAVAILABLE`, `AI_RESPONSE_ERROR`, `AI_OUTPUT_TRUNCATED`, `AI_UNKNOWN_ERROR`. These are internal task reasons, not top-level tool error codes; `QUESTION_SAVE_GRADE_FAILED` `details.reason` uses the same reason codes.

## AI quota comparison

Quota kinds come from `AI_USAGE_KINDS` (`analyze`, `split`, `reanswer`, `practice`, `grade`, `figure`, `latex`, `geogebra`, `animation`, `exam`, `retag`). Every actual AI call first checks consent and quota; when exhausted or missing consent, AI is not called and usage is not recorded.

| Quota kind | Tools and conditions | Cases consuming no quota |
| --- | --- | --- |
| `analyze` | `add_question`/`add_questions_batch` when `gradeSemester` is omitted and the account uses AI grade recognition (per item); `create_import_task`/`retry_import_task` image tasks; `analyze_question` images | duplicates skip grade recognition; `retry_import_task` with a result only retries saving |
| `reanswer` | `create_import_task`/`retry_import_task` text tasks; `analyze_question` text; `reanswer_question` | retry with an existing result only saves |
| `split` | `split_questions` | none |
| `practice` | `generate_variant` with `source=ai` (default) and `source=bankVariant` | `source=bank` picks directly from the question bank |
| `grade` | `grade_answer` | none |
| `figure` | `redraw_figure` | none |
| `latex` | `fix_latex` | question has no LaTeX issues |
| `geogebra` | `analyze_geogebra` when the subject is math/physics | non-math/physics returns unsuitable directly |
| `animation` | `generate_svg_animation` | none |
| `exam` | `create_exam` `mode=generate`, one per paper (A/B each once) | `mode=original` |
| `retag` | `retag_question` | none |

Tools consuming no AI quota: `list_routable_accounts`, `list_notebooks`, `create_notebook`, `list_questions`, `get_question`, `list_tags`, `list_due_reviews`, `list_review_candidates`, `get_weak_tags`, `get_mastery_stats`, `record_practice_result`, `get_variant`, `get_exam`, `record_exam_results`, `get_import_task`, `get_background_task`, plus the no-quota branches above.

## ID compatibility matrix

| ID form | Format | Tools accepting it | Returned in |
| --- | --- | --- | --- |
| 6-character short ID | 6 base58 characters (excluding confusing `0`, `O`, `I`, `l`) | `get_question`, `list_questions` `query` (matches short IDs), `record_practice_result`, `generate_variant`, `get_variant`, `grade_answer`, `update_questions_batch`, `delete_questions_batch`, `move_questions_batch`, `reanswer_question`, `retag_question`, `redraw_figure`, `fix_latex`, `generate_svg_animation`, `analyze_geogebra`, `create_exam` `questionIds` | `shortId` |
| CUID | Prisma CUID | all `id`/`ids`/`errorItemId` fields and `create_exam` `questionIds` | `id` |
| seqNo (serial number) | positive integer, optional `#`/`＃` prefix | only `create_exam` `questionIds` | `get_exam` `sourceSeqNo` |
| Notebook ID | notebook CUID | `notebookId`, `subjectIds`, `subjectId`, `referenceNotebookId` | `notebook.id`/`subject.id` |
| Paper ID | paper CUID | `get_exam`, `record_exam_results` `paperId` | `paper.id` |
| Practice question ID | CUID | `practiceQuestionId` | `practiceQuestionId` |
| Import task ID | task UUID | `get_import_task`, `retry_import_task` | task `id` |
| Background task ID | task UUID | `get_background_task` | `taskId` |
| Account | email or unique username | every tool's `account` | `accounts[].email`/`name` |

`get_question` accepts only CUIDs and 6-character short IDs, not seqNo; seqNo currently appears only in `create_exam` `questionIds` and `get_exam` `sourceSeqNo`.

## Permission boundaries

- Target account: defaults to `MCP_USER_EMAIL`, or the default/whitelisted account named by `account` from `MCP_ALLOWED_EMAILS`; unlisted accounts return a tool error.
- Notebook scope: owned notebooks plus accepted shares (`status=active`); `invited` shares are not effective, and removed members lose access.
- Share roles: `owner` and `edit` can write, `read` can only read. Readable set = owned + all effective shares; writable set = owned + `edit` shares.

| Operation | Permission requirement |
| --- | --- |
| `list_notebooks`, `list_questions`, `get_question`, `list_tags`, `list_due_reviews`, `list_review_candidates`, `get_weak_tags`, `get_mastery_stats`, `get_variant` | owned or `owner`/`edit`/`read` share |
| `add_question`, `add_questions_batch`, `update_questions_batch`, `delete_questions_batch`, `move_questions_batch` | notebook and question writable (`owner`/`edit`); the `move` target notebook must also be writable |
| `reanswer_question`, `retag_question`, `redraw_figure`, `fix_latex`, `generate_svg_animation`, `analyze_geogebra` (with `id`) | question writable (`owner`/`edit`) |
| `generate_variant` | question accessible (`owner`/`edit`/`read`); the result writes back to the source question's latest practice |
| `record_practice_result` | question accessible (`owner`/`edit`/`read`); only `owner`/`edit` updates mastery, `read` only records the attempt |
| `grade_answer` | `errorItemId` accessible (`owner`/`edit`/`read`); `practiceQuestionId` must belong to the account |
| `create_exam` | `subjectIds` accepts owned notebooks only; shared notebooks do not participate |
| `get_exam`, `record_exam_results` | paper must belong to the account; recording updates mastery only for writable (`owner`/`edit`) affected source questions |
| `analyze_question`, `create_import_task` | `notebookId`/`referenceNotebookId` must be an owned notebook of the account |
| `get_import_task`, `get_background_task` | task must belong to the account |

## Additional conventions

- `add_question` follows the Add Question API's duplicate, grade and paper-group rules; a duplicate returns `duplicate` and records another wrong attempt. When the account uses the "AI recognition" grade rule and `gradeSemester` is omitted, one extra AI recognition counts against the `analyze` quota; AI-dependent calls fail when the account has not accepted AI data consent.
- `get_question` omits the original image by default; `includeImage: true` may return a large Base64 data URL.
- `add_question` accepts figures separately: `figureSvg` (AI redraw) and `figureImage` (the cropped original figure as a PNG data URI), with `figureSource` selecting the displayed source (`svg` by default; `image` for the original crop). `figureSvg` may embed a bitmap via `<image href="data:image/png;base64,…">` (PNG/JPEG/GIF/WebP/AVIF); external links are stripped by sanitization.
- `list_questions` returns compact card fields (question text, tags, mastery status) without answers, animations or large images; `pageSize` is capped at 1000.
- `list_tags` returns leaf knowledge-point names by default, ready for `add_question` `knowledgePoints`.
- `generate_variant` de-duplicates concurrent runs per item via `error-item:<id>:practice`; a running generation returns `TASK_ALREADY_RUNNING`. No matching bank question returns `BANK_NO_MATCH`. On success it returns `practiceQuestionId` and `saved`; `saved: false` means the question was generated but the history row failed to persist.
- `record_practice_result` follows the Record Practice Result API: `practiceQuestionId` fills question fields first and is ownership-checked; `source=review` with `result=correct` marks the item mastered immediately, otherwise a background mastery evaluation is scheduled. An attempt time can be set with an offset-bearing `takenAt`.
- `grade_answer` prefers the stored question and answer of `practiceQuestionId`; otherwise it reads the latest variant of the `errorItemId` question. The client-sent answer is graded, not trusted as the standard answer.
- `create_exam` reuses the web exam selection and creation rules: `mode=original` copies source snapshots without quota; `mode=generate` (default) consumes one `exam` quota per paper and generates variants in the background. `parallel=true` creates disjoint A/B papers; when the B-paper quota runs out, the A paper is kept and `PARALLEL_B_QUOTA_EXCEEDED` is returned. Source shortage, unknown source, invalid paper level and missing difficulty return `NO_SOURCE_ITEMS`, `INVALID_SOURCE`, `INVALID_PAPER_LEVEL` and `DIFFICULTY_REQUIRED`.
- `get_exam` returns questions, source-number snapshots, recorded attempts and `gradedCount`/`totalCount` progress; a paper still generating after a server restart resumes its background task on read.
- `record_exam_results` follows the exam results API: a question may be recorded multiple times, `result` is `correct`/`wrong`/`not_attempted`/`null` (`null` skips), each result is written to the source question's practice history and schedules mastery evaluation; it returns `affectedCount` and `affectedIds`.
- `list_review_candidates` shares the `list_due_reviews` criteria and filters by knowledge tag and last attempt result (`correct`/`wrong`; unattempted questions match neither), while `pageSize` is the number of questions to pick.
- `get_mastery_stats` uses the question creation time range: it returns new/reviewing/mastered counts and mastery rate, subject and grade distributions, and ranked weak tags, filtered by notebook, grade semester and knowledge tag.
- `add_questions_batch`, `update_questions_batch`, `delete_questions_batch` and `move_questions_batch` each cap at 100 items; `update`/`delete`/`move` accept CUIDs and 6-character short IDs and return per-item status and failure lists. Batch add reuses `add_question` validation, duplicate detection, tag creation and grade/paper-group rules per item; batch update runs each item in its own transaction, `knowledgePoints: null` clears tags, and one failure does not stop the others.
- `create_import_task` accepts question text or an image data URL (JPEG/PNG/WebP, up to about 15MB): an image task consumes one `analyze` quota and a text task one `reanswer` quota; it saves directly or waits for review according to the account's confirm-before-import setting. Poll with `get_import_task`; `retry_import_task` only accepts failed tasks and retries saving without another AI call when a recognized result exists.
- `analyze_question`, `reanswer_question`, `retag_question`, `redraw_figure`, `fix_latex`, `generate_svg_animation`, `analyze_geogebra` and `split_questions` reuse the web AI methods, so outputs match the page (sanitized SVG, Markdown text, structured tags and questions).
- Long AI calls with `async: true` return `taskId` and `status: running` immediately; poll with `get_background_task`: success returns the structured `result`, failure returns the error code. Results above about 4MB set `resultOmitted: true` so the client reads them from the question detail. Async tasks share the web app's `error-item:<id>:<action>` de-duplication and return `TASK_ALREADY_RUNNING` for a concurrent call; insufficient quota or missing consent returns an error code without calling AI.
- `analyze_question` accepts images up to about 15MB (JPEG/PNG/WebP/GIF) and text up to 100,000 characters; `split_questions` accepts at most 1000 text lines. `redraw_figure` `imageBase64` is optional and defaults to the stored original image; without one it returns `NO_ORIGINAL_IMAGE`.

Implementation: [tool registration](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/server.ts), [tool implementations](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/tools), [data access](https://github.com/margrop/wrong-notebook/blob/main/src/lib/mcp/service.ts).
