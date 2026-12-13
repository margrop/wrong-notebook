# Settings and Users

## Personal preferences

After signing in, open "Settings → General" to adjust your own preferences:

| Setting | Default |
| --- | --- |
| Review before import | On by default: check the recognition result before saving; when off, results are saved directly. Keep it on because AI may misread numbers, symbols and figures |
| Grade recognition for new questions | Fixed mode by default: use the chosen grade and semester, or the current account grade if unset; AI recognition is also available |
| SVG animated explanations | On |
| GeoGebra interactive demos | Off |
| Duplicate similarity threshold | 90%; a question is a duplicate when the similarity is strictly greater |
| Mastered threshold | 50%; a question counts as mastered once its mastery probability reaches it |
| 4th mobile bottom button | **Exams** by default; can be switched to **Review** |

The interface theme is not in Settings; switch it with the theme button in the top navigation bar: Auto (follow system, the default), Light or Dark. It is also saved per user and carries over when you sign in on another device.

Personal preferences are saved per user. The AI service configuration and the app time zone are global settings that require admin rights.

## Grade recognition for new questions

Choose a rule under **Settings → General** and click **Save grade rule**. Regular users and admins each manage their own rule.

- **Fixed grade**: use the selected grade and semester. If unset, calculate the current grade from the account's school stage, enrollment year and app time zone. An explicitly selected fixed value stays the same across school years.
- **AI recognition**: infer the grade and semester from the question, knowledge points and curriculum progress, without injecting the student's current grade. Leave them unset when uncertain.
- Applies to image recognition, text solving, batch selection, direct entry and Openclaw uploads. A grade entered manually or changed during review takes priority.
- Image recognition and text solving return the grade in the same AI request. Direct entry and external results missing a grade use one short additional request, counted toward the daily AI limit. Duplicates do not trigger it; an attempted but uncertain result is not requested again.
- Affects new questions only. Existing questions and grades restored from backups stay as they were. Your rule and fixed value are included in your JSON backup.

## Question number display

Every question has two numbers: the 6-character ID generated when it is created (such as `oYMCZa`), and a serial number that counts up from `#1000` for each user. When upgrading to a version with serial numbers, existing questions are numbered automatically in the order they were added; numbers of deleted questions are not reused, and new questions continue from the last number.

Admins choose which number is shown in lists, details, printouts and import results in "Settings → General → Question number display". The 6-character ID is the default, and the setting can be switched at any time without changing any data. It is stored in the `questionNumbering` field of `config/app-config.json` (`shortId` or `seqNo`). Whichever is shown, notebook search and locate-by-number accept both the 6-character ID and the serial number (with or without `#`); question links and the MCP interface keep using the 6-character ID; source records in exam papers follow the question number setting. Serial numbers are exported with JSON backups; on restore a number is kept if it is free, otherwise the next number is assigned.

## AI figure self-check

After AI redraws a question figure, an admin can enable a comparison pass under "Settings → General → AI figure self-check": the original and the redrawn result are sent side by side to AI, which finds differences in arrow directions, connections and labels and returns a corrected SVG. This adds one AI call with images per figure and takes longer, so it is off by default. Results depend on how well the model reads images: in testing, MiniMax caught missing arrows and obvious misplacements but still judged arrow directions unreliably and occasionally moved correct elements, so try it on a few questions first. The setting is stored in the `figureReview` field of `config/app-config.json`; the `FIGURE_REVIEW=true` environment variable can set the default for new instances, and the value saved in the web UI takes precedence. Regular users can only see the global setting and cannot change it.

## App time zone

The app uses Beijing time, `Asia/Shanghai`, by default. Admins enter a valid IANA time zone name in "Settings → General → App time zone" and save, for example `UTC`, `Europe/London` or `America/New_York`.

The time zone is stored in the `timeZone` field of `config/app-config.json`. Older configurations without this field fall back to `Asia/Shanghai`; regular users can see the current global time zone.

These features use the app time zone:

- Dates shown on questions, practice history, exam papers and admin pages.
- The time in default exam titles, export file names and exam date entry.
- Daily and monthly statistics, and grade and semester calculation.

ISO times ending in `Z` in the database and API still represent the same absolute instant and are converted for display. After saving, the current page uses the new time zone and other open pages pick it up after a refresh; saved exam titles are not rewritten.

See the [time zone notes](https://github.com/margrop/wrong-notebook/blob/main/doc/TIME_ZONE.md) for details.

## AI data sharing

AI features send the question text, images, answers, reference answers and explanations needed for the task to the third-party AI provider set by the administrator. After signing in for the first time, every account (admins included) sees an "AI data sharing" dialog listing the data sent, the current provider and the [privacy policy](https://wrong-notebook.margrop.net/en/privacy/). AI features work only after the user agrees:

- "Not now" stops the dialog from opening by itself for the rest of the browsing session. Using any AI feature opens it again; after agreeing, repeat the action once.
- Without consent the server rejects AI requests (error code `AI_CONSENT_REQUIRED`) and sends nothing to the provider; mastery is estimated by rules, and everything else keeps working.
- Under **Settings → Account → AI data sharing** you can see when you agreed, and allow or withdraw. Withdrawing does not affect data already sent to the provider.
- Consent is stored with the account and is not included in backup exports or imports. Accounts created before this version must agree once as well; an account used only through [Openclaw](Openclaw-Integration-en) must sign in on the web and agree first.

## Permissions and user management

| Role | Main permissions |
| --- | --- |
| Regular user | Manage their own questions, practice, exam papers and preferences; import and export their own data, and merge another account's backup into the current account; use shared banks to pick questions and add them to their own notebook |
| Admin | Global AI and prompt settings, time zone, registration switch, user management and site-wide data import/export; import, rename and delete shared banks and their questions |

Administrators land in the dedicated admin console (`/admin`) after signing in—with a child overview summarizing each child's 7-day additions, mastery rate and due reviews—and can also open it from "Settings → User Management" to create child accounts, change roles, reset passwords, view usage statistics and enable, disable or delete users (answers and analyses on question detail pages are collapsed by default for students and expanded for admins). Confirm the target and [back up your data](Backup-and-Restore-en) before deleting.

Switching into a child account from User Management, the user detail page or the header identity switcher opens that user's notebooks, question details, practice, review, answers and printing. A persistent session-level identity banner appears immediately and stays across navigation and back transitions; during this mode every write, answer record and AI usage is recorded under that account. **Exit view** (or **Return to admin** in the header menu) returns to the administrator's own view. The mode only applies to an administrator session, so a regular user with the same cookie does not switch identity. While viewing, the administrator cannot change the target account's password or email, or delete the target account; other preferences of the target account can still be updated.

Changing the password under **Settings → Account** requires the current password; an admin still using the installation default password may skip it on the first change. If a new email is already used by another account, the page reports that the email exists instead of a server error.

Administrators can delete their own account under "Settings → Danger → Delete Account" by entering their current password. The account and all of its data (questions, notebooks, tags, practice records, exam papers, etc.) are permanently deleted and the user is signed out; this cannot be undone, so export anything you want to keep first. Question banks are shared site-wide and are not deleted with the account. Student accounts cannot self-delete and are removed by an administrator in User Management; to clear all site data, use System Initialization on the same page.

New sign-ups are off by default, so strangers cannot register and use up your AI quota when the service is reachable from the internet. To create accounts for family members, an admin turns on "Allow New Registrations" under "Settings → User Management" and turns it off again once the accounts exist. The environment variable `ALLOW_REGISTRATION=true` changes the default; a switch saved on the web page takes precedence. Instances that saved settings on the web page before upgrading keep their existing switch. While sign-ups are off, the sign-in page hides "Register now" and asks visitors to contact the administrator.

### Admin navigation

Admins can toggle **Enable my notebook features** in **Settings → General** (or directly from the streamlined admin home page). The setting is off by default (upgrading also runs a migration that resets existing admin accounts to off) and is saved per admin account. When off, the main navigation shows only **Home** and **Question Bank** on desktop and mobile, and the home page hides personal mistake stats and question-entry controls in favor of quick links to the admin dashboard, question banks and student switching, while the header still provides access to settings, the admin dashboard and the account switcher. Turning it on immediately shows the full notebook entry and management navigation and home page. Switching to a student account always shows the full student navigation. In addition, the **Question Bank** navigation entry is shown only for admin and parent accounts, not for student accounts.

### Daily AI limit

To keep children from using up your API quota by regenerating explanations and questions, admins can set "Daily AI Limit per User" under "Settings → User Management". The user list also shows how many AI actions each person has used today and the tokens consumed (input / output).

- Counted actions are the AI features a user starts: recognizing questions, re-solving, generating and grading practice questions, figures, LaTeX fixes, GeoGebra, animated explanations (including narration scripts), re-tagging and exam papers. Each action counts once; a whole exam paper or re-tagging a whole notebook also counts once. An answer that matches the reference exactly is marked without the AI and does not count; cloud voice synthesis uses the speech provider's quota and does not count either.
- Mastery evaluation that runs automatically in the background does not count toward the limit, but its tokens are included in the day's token usage.
- Token usage comes from the counts the AI provider returns and is recorded per request (including failed requests); requests for which the provider returns no counts add no tokens.
- 0 means unlimited (the default); admins are not limited. The environment variable `AI_DAILY_LIMIT` sets the default; a value saved on the web page takes precedence.
- Counts reset at midnight in the application time zone. Once the limit is reached, AI features show "You have used up today's AI allowance".

### AI concurrency per model

When several people recognize questions or generate explanations at once, a burst of requests is easily rejected by the provider with a 429 rate-limit error. Admins can set "AI Concurrency per Model" under "Settings → User Management":

- AI calls to the same provider, API address and model never exceed the limit at the same time. Further calls wait in a queue and start in order as earlier ones finish; different models are counted separately.
- Values range from 1 to 100, default 5. Lower it when the provider limits strictly (free quotas, trial plans); raise it when calls queue for long without any 429 errors.
- A saved value applies to later calls immediately. The environment variable `AI_CONCURRENCY_LIMIT` sets the default; a value saved on the web page takes precedence.
- Time spent in the queue counts toward the AI timeout on the page, so a task that waits too long may show a timeout.

Fresh installs create the first admin with a one-time setup link (see the [FAQ](FAQ-en)) instead of shipping a default admin with a fixed password. Upgrades keep existing accounts; `scripts/seed-admin.js` only restores the admin role of an existing `admin@localhost` and never creates an account.

## Background tasks and progress

The task entry at the bottom right of the page shows the status of long operations such as recognition, animations, narration scripts, animation voice (cloud voice), re-solving, batch tagging, data import and exam generation. Some batch tasks show processed and failed counts.

The percentage on the entry screen is an estimate by stage (compress, upload, analyze, process, save), not the AI's real progress; the elapsed time shows how long you have been waiting.

The task list lives in the server process's memory. Navigating away usually does not stop processing that has already started on the server, but a restart clears the list and running tasks are not resumed from it. Completed business data is whatever was saved to the database.

## Check the running version

"About" in the settings and `GET /api/health` both show the running version. When troubleshooting, note the version, the steps to reproduce and the redacted error message; do not send real API keys or full configuration files.

## PEP curriculum knowledge points

Admins can import the PEP curriculum tag system as a second tag library alongside the built-in one:

1. Download the required JSON file: [topics.json](https://raw.githubusercontent.com/xiaoyang111222/cn-math-taxonomy/HEAD/data/topics.json) (about 2.6 MB, from [cn-math-taxonomy](https://github.com/xiaoyang111222/cn-math-taxonomy)).
2. Open "Settings → User Management → PEP Curriculum Knowledge Points" and click "Select topics.json and Import".

The data is mainly math and also covers Chinese, English, science, physics, chemistry, biology, history, geography and morality & law (filed under politics). The import is incremental and safe to repeat, and does not change the built-in tag system or existing questions. Afterwards, "PEP Curriculum Standard" can be chosen under "Tag System" when creating a notebook; it cannot be changed later, and a primary science notebook can draw its knowledge points from it. The command-line equivalent is `npx tsx scripts/seed-cnm-tags.ts <file path>`.

## Privacy and telemetry

The agreement applies only to administrators: on a fresh install, the person who creates the administrator must accept the [administrator agreement](https://github.com/margrop/wrong-notebook/blob/main/doc/EULA.en.md) on the initialization page (on fnOS, in the installer wizard), after which anonymous telemetry forwarding is on by default. Ordinary users' registration, sign-in and usage do not involve the agreement.

Under "Settings → User Management → Privacy & telemetry" you can:

- **Forward to the collection service**: about every 6 hours, send a batch of anonymous usage statistics and error fingerprints, without user or instance identifiers, question content, AI conversations or error messages. Instances upgraded from older versions have it off; administrators see a banner after signing in and must accept the agreement in a dialog before turning it on.
- **Local recording** (off by default): usage statistics and sanitized error details stay in this server's database for troubleshooting and are deleted after the retention period (1–365 days, 30 by default).
- **Error reporting**: effective only when forwarding or local recording is on.
- **Collection service URL**: the official service by default; you can point it to a [self-hosted collection service](https://github.com/margrop/wrong-notebook-telemetry) (HTTPS only; LAN addresses may use HTTP).
- See the number of pending items, the last forwarding time and "What this instance collected" (the latest 20 events and errors), and clear them immediately.

The environment variable `TELEMETRY_DISABLED=true` forces all telemetry off and makes the panel read-only. After the agreement changes, administrators see an agreement update dialog that cannot be dismissed; forwarding and admin write actions are paused until they accept, while ordinary users are not affected. Telemetry data is not included in backups. See [Privacy](https://github.com/margrop/wrong-notebook/blob/main/doc/PRIVACY.en.md).

## Debug logs

When a problem is hard to describe, an admin can export a debug log and send it to the author:

1. Open "Settings → User Management" and turn on "Debug mode" under "Debug Logs" (turning it on clears the previous recording).
2. Reproduce the problem; the panel shows how many entries have been recorded.
3. Click "Export Debug Log" to download `wrong-notebook-debug-<time>.json` and attach it to your issue. You can then turn debug mode off.

Debug mode records every server log, including the `debug` and `trace` levels that `LOG_LEVEL` normally hides (such as AI requests and responses), plus uncaught browser errors from all users. The export also contains the running version, system environment and redacted configuration.

- API keys, passwords, tokens, cookies and similar fields are replaced with `[REDACTED]` on export, and images keep only their type and size. The log may still contain question text and usernames, so review it before sending if you like.
- The log lives only in the server process's memory and keeps at most 5000 entries (the oldest are discarded first). Debug mode turns off 24 hours after it is enabled, and a restart clears the log.
