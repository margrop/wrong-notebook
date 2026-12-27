<p align="center">
  <img src="public/icons/icon.png" width="128" height="128" alt="PonyNote app icon">
</p>

# PonyNote (小马错题本)

[简体中文](README.md) | **English**

Snap the questions your child got wrong, review and save them to a notebook; when it's time to review, print out the exact questions they need to practice. AI-powered self-hosted wrong-question notebook with recognition, explanations, knowledge tags, similar-question practice, printable exams, and mastery tracking.

**⬇️ [Download](https://www.ponynote.com/en/download/)** ([mirror](https://wrong-notebook.margrop.net/en/download/)) ｜ **🚀 [Open demo](https://wrong-notebook-demo.margrop.net)** ｜ **🐳 [Docker / NAS setup](#-quick-start)**

<sub>[🌐 Project website](https://www.ponynote.com/en/) ([mirror](https://wrong-notebook.margrop.net/en/)) · [☁️ Cloud Beta](https://cloud.ponynote.com/pricing) · [📖 Docs (Wiki)](https://github.com/margrop/wrong-notebook/wiki/Home-en)</sub>

> On first start, follow the setup wizard to create the admin account; AI features require an AI provider (works with a free MiniMax Code account). The demo uses a shared account (`demo@localhost` / `demo123456`) visible to all visitors—do not enter personal information.

[![GitHub downloads](https://img.shields.io/github/downloads/margrop/wrong-notebook/total?label=downloads&logo=github)](https://github.com/margrop/wrong-notebook/releases) [![npm downloads](https://img.shields.io/npm/d18m/wrong-notebook?label=npm%20downloads&logo=npm)](https://www.npmjs.com/package/wrong-notebook) [![GitHub stars](https://img.shields.io/github/stars/margrop/wrong-notebook?logo=github)](https://github.com/margrop/wrong-notebook/stargazers) [![GitHub forks](https://img.shields.io/github/forks/margrop/wrong-notebook?logo=github)](https://github.com/margrop/wrong-notebook/forks)

[![Desktop](https://img.shields.io/badge/Desktop-Windows%20%7C%20macOS%20%7C%20Linux-informational)](https://github.com/margrop/wrong-notebook/releases) [![Android](https://img.shields.io/badge/Android-34A853?logo=android&logoColor=white)](https://github.com/margrop/wrong-notebook/releases) [![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)](https://github.com/margrop/wrong-notebook/pkgs/container/wrong-notebook) [![npm](https://img.shields.io/badge/npm-CB3837?logo=npm&logoColor=white)](https://www.npmjs.com/package/wrong-notebook) [![fnOS](https://img.shields.io/badge/fnOS-fpk-0A84FF)](https://github.com/margrop/wrong-notebook/releases) [![Synology](https://img.shields.io/badge/Synology-spk-B5B5B6?logo=synology&logoColor=white)](https://github.com/margrop/wrong-notebook/releases) [![QNAP](https://img.shields.io/badge/QNAP-qpkg-1E73BE?logo=qnap&logoColor=white)](https://github.com/margrop/wrong-notebook/releases) [![Web](https://img.shields.io/badge/Web-PC%20%7C%20Mobile-orange)](https://wrong-notebook-demo.margrop.net)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Release](https://img.shields.io/github/v/release/margrop/wrong-notebook?include_prereleases)](https://github.com/margrop/wrong-notebook/releases) [![CI](https://github.com/margrop/wrong-notebook/actions/workflows/ci.yml/badge.svg)](https://github.com/margrop/wrong-notebook/actions/workflows/ci.yml) [![CodeQL](https://github.com/margrop/wrong-notebook/actions/workflows/codeql.yml/badge.svg)](https://github.com/margrop/wrong-notebook/actions/workflows/codeql.yml) [![npm](https://img.shields.io/npm/v/wrong-notebook)](https://www.npmjs.com/package/wrong-notebook)

Articles: [Stop Copying Mistakes. Start Learning from Them](https://blog.margrop.net/en/post/wrong-notebook-ai-family-learning/) · [Free MiniMax Accounts, fnOS, and Daily Review](https://blog.margrop.net/en/post/wrong-notebook-minimax-free-ai-review/)
## 🌟 Highlights

- **🤖 AI recognition and explanations**: snap a photo, take a screenshot or type the question; AI recognizes it, writes the answer and analysis, explains the mistake, tags knowledge points and rates difficulty from 1 to 5 stars.
- **🔊 SVG animated explanations that talk**: AI turns the solution into a step-by-step animation with voice narration, and the animation waits for each step to be read before moving on. Two kinds of voice are available:

  | Voice | Sound | Cost |
  | :--- | :--- | :--- |
  | Browser voice (Web Speech) | Read by the device's built-in voice; sounds stiff, and the voice varies by device | Free |
  | Cloud TTS (MiniMax, Qwen, Zhipu GLM-TTS, StepFun, Volcengine Doubao Speech, Volcengine Agent Plan, OpenAI) | Natural, just like a real person explaining the problem, and the same on every device | Paid; **a Token Plan or similar subscription is recommended** over pay-as-you-go. Volcengine offers a [free trial quota](https://docs.volcengine.com/docs/ark/free-inference-quota?lang=zh) you can turn on by following its docs |

- **🆓 Works with free accounts**: choose the "MiniMax Code OAuth" channel and sign in with a MiniMax Code account in the browser, with no API key to buy; the app checks in every day to collect credits (see [MiniMax Code OAuth](#minimax-code-oauth)). The SiliconFlow China site offers free text models after identity verification, and its international site gives new users a $1 credit (see [SiliconFlow](#siliconflow)). New Volcengine users also get a [free inference quota](#volcengine-free-trial).
- **📚 A complete review loop**: auto-graded similar questions, rule-based mastery tracking with one-tap mark-as-mastered, daily review at Ebbinghaus intervals, and printable exams (with compact layout) plus photo-graded results.
- **🗂️ Shared question banks**: the new Question Bank page downloads primary, junior-high and senior-high subject banks from [margrop/wrong-notebook-question-bank](https://github.com/margrop/wrong-notebook-question-bank). Imported questions stay in the bank by default and do not become mistakes; you can optionally add them to a notebook. Banks are shared site-wide and imported and managed by the administrator (renaming or deleting a bank or question affects all accounts); every account uses the same banks and can add bank questions to its own notebook. Practice can pick a bank question by knowledge point without spending AI quota, or choose **Variant from bank** to have AI generate a variant seeded by a selected bank question.
- **📦 Install anywhere**: Docker image (amd64 / arm64), npm, Windows, macOS, Linux, fnOS, Synology/QNAP packages, Android phones and tablets (standalone or client), or add it to your home screen as a PWA.

> This repository is a fork of [wttwins/wrong-notebook](https://github.com/wttwins/wrong-notebook); most of the features above and below were added here. The built-in knowledge-point library follows the Chinese K-12 curriculum (primary, junior high and senior high school). The interface is available in Simplified Chinese and English.

## ⭐ Star History

<a href="https://www.star-history.com/#margrop/wrong-notebook&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=margrop/wrong-notebook&amp;type=Date&amp;theme=dark">
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=margrop/wrong-notebook&amp;type=Date">
    <img src="https://api.star-history.com/svg?repos=margrop/wrong-notebook&amp;type=Date" alt="GitHub star history chart for margrop/wrong-notebook">
  </picture>
</a>

## 🖼️ Screenshots

The screenshots below were captured from the running app on 2026-10-22 using English demo questions, answers, explanations, knowledge points and exams. The Student account and practice records are sample data. Click an image to view it full size.

**Notebook**: see each question's summary, difficulty stars and knowledge points on one page. Filter by grade, term, mastery and A/B paper, open a question by its ID, compare similarity, or select questions to **Print Selected** directly (print preview supports showing answers and analysis either after each question or grouped at the end on a new page). The list loads card data only. Original images, answers and explanations load in question details or print preview, reducing data transfer when paging. The error list supports preset filters via URL parameters: `?mastery=new|reviewing|mastered` for mastery status and `?tag=<tag name>` for knowledge-point tags.

![English math questions with difficulty stars, English knowledge-point tags and filters](doc/screenshots/en/notebook.png)

<details>
<summary><strong>Input and preferences: photo upload, text input, review before import and configurable duplicate detection</strong></summary>

The home page offers photo upload, manual input, question file import and direct entry, with drag-and-drop and clipboard paste. On phones there are three separate entries: **Take photo** opens the camera directly, **Photo album** picks from your photos, and **Choose file** covers photos that do not show up in the album.

**Import question file** supports JSON (question exchange format v1), Word (.docx), Excel (.xlsx), CSV and PDF question bank files. After parsing, a summary shows the question count, parse errors, warnings and not-yet-imported fields; pick a target notebook and the questions are imported in batches, where they can be saved **as-is** without calling AI. Up to 2000 questions per import. Excel / CSV templates can be downloaded from the import page. TXT / Markdown files still load into the text box via **Import from file** under **Manual input**. PDF files must have a text layer; scanned PDFs let you pick a page range (up to 20 pages per import) to convert to images, and the whole PDF is imported as one recognition task (one AI split quota): questions spanning pages are merged into one, and answers on answer pages are matched to questions by number, so you can save **as-is** or use **AI tags & difficulty only** instead of having AI solve them again. Pages are rendered at the output limit (about 225 DPI for A4). For text-layer PDFs, every question is captured by default as a screenshot of its layout region and saved as the original image (can be limited to questions with graphics, or turned off), so formulas and figures survive even when the text layer is garbled. Screenshots are cropped by each question's layout region and merged into a single original image.

When saving direct entries or reviewed questions fails, the page keeps the specific reason and suggested next steps, distinguishing AI grade recognition, field-length or paper-group validation, sign-in status, database migrations and write permissions, and network or proxy errors. You can leave the group unset and let the app use difficulty and the active default groups. If a group you selected is no longer available, you can choose again on the same page and save the draft. If AI grade recognition fails, enter a grade manually or switch to a fixed grade before saving again. After a timeout or disconnection, check whether the question was saved before retrying to avoid duplicate submissions.

![Photo upload, manual input, direct entry, clipboard paste and screenshot on the home page](doc/screenshots/en/upload.png)

General settings cover review before importing (on by default, check the result before saving), the grade rule for new questions (fixed grade or AI recognition), SVG animated explanations, GeoGebra demos, the duplicate similarity threshold, the mastered threshold, and whether answers and analysis start collapsed for students (on by default; students expand manually, while admin views always show them). Paper groups (A / B / Other) can be renamed, extended (for example unit test, midterm, final), disabled or deleted.

![Review before import, animated explanations, GeoGebra and duplicate threshold in General settings](doc/screenshots/en/preferences.png)

</details>

<details>
<summary><strong>Question details: formulas, difficulty stars, knowledge points and paper info</strong></summary>

Each question shows its text, knowledge points, grade, term and paper level. Click **Edit grade/semester** to change the grade or term; the review page also provides a selector. You can check the original photo and start practicing similar questions from here. The review page opens the question, answer, explanation, student work and mistake analysis in preview mode. Select Source or double-click a preview to edit that field.

![An English linear-equation question with formulas, difficulty stars, knowledge points, grade and term](doc/screenshots/en/question-detail.png)

</details>

<details>
<summary><strong>SVG animated explanations: step-by-step animations of the solution, with voice narration</strong></summary>

An English animated explanation of a hexagon coloring problem, showing region relationships and the recursive counting. The player supports pause, seeking, replay and full screen. Click the speaker for voice narration: the browser voice is free but stiff, while cloud TTS sounds natural, just like a real person (paid; a Token Plan or similar subscription is recommended).

![English SVG explanation of a hexagon coloring problem with an English counting table and player controls](doc/screenshots/en/svg-animation.png)

</details>

<details>
<summary><strong>Review feedback: similar questions, answer history and AI mastery estimate</strong></summary>

Results from practice questions and exams are collected under the original question; expand a record to see the variant question and its answer. AI estimates your mastery from the actual answer history to help plan the next review.

![An English exam variant, sample wrong-then-right answer history and a mastery estimate](doc/screenshots/en/mastery-history.png)

</details>

<details>
<summary><strong>Exams and printing: generate exams from your mistakes and record results per question</strong></summary>

Generated exams keep each source question's ID and show every attempt, so you can trace the effect back to the original question.

![An English demo exam with source IDs and sample results from multiple attempts](doc/screenshots/en/exam.png)

The print preview leaves out the answer page by default; tick "Include answer key" to add one (the choice is remembered in this browser), and set the answer space below each question: automatic by question type (fill-in blanks grow with the answer width, less for choice and true/false questions, more for worked problems with extra room per sub-question), a fixed none, small, medium or large, or manual per-question adjustment (saved automatically and reused next time); choice options listed one per line are laid out across 4, 2 or 1 columns by length, and standalone answer lines get writing room above them; download it as HTML, print it, or save it as PDF from the browser.

![An English exam print preview with source IDs, answer page toggle and export options](doc/screenshots/en/exam-print.png)

</details>

<details>
<summary><strong>Knowledge library: browse by subject, grade and chapter</strong></summary>

The tag library organizes knowledge points by curriculum level. Knowledge points now live under the **Stats** section: the "Knowledge Points" tab shows a tag system switcher at the top (visible once another tag system is imported), a usage frequency Top 20 card below (counted separately per tag system and subject; identically named knowledge points in different systems or subjects are not merged), and the standard tag library with custom tag management at the bottom (all shown and added per the selected system). This demo uses English sample tags for algebra and geometry.

![English grade 4 tags expanded to show linear equations, adding fractions, angles, and area and perimeter](doc/screenshots/en/knowledge-tags.png)

</details>

<details>
<summary><strong>Statistics: mistake distribution, mastery rate, practice accuracy and trends</strong></summary>

Mistake statistics show total mistakes, to-review count, reviewing count, mastered count and mastery rate, with a three-segment review-status progress bar, subject distribution and a trend chart. Filter by time range (last 7 days / 30 days / 6 months / all time) and subject. When a subject is selected, clicking the To Review / Reviewing / Mastered cards jumps directly to the corresponding filtered error list of that notebook (the URL carries a `?mastery=` parameter to preset the filter). The trend chart shows daily or monthly data depending on the selected granularity, with two series: "Added" counts mistakes created within each bucket, and "Newly Mastered" counts mastered mistakes whose most recent mastery evaluation falls within each bucket (an approximation using the latest evaluation time as the mastery time; such mistakes may have been created before the range, so they are not restricted by the creation-time filter). Comparing the two series reveals whether your mistake notebook is shrinking or accumulating. When there is no data, a prompt guides you to record mistakes, and a retry button appears when loading fails.

Below the subject distribution and trend chart, the mistake statistics tab also shows a "Mistake Cause" card: the top half is a donut chart of attempt status (not attempted / wrong attempt / unknown) with counts and percentages, and the bottom half is a horizontal bar list of error types (name + count + progress bar). Error type is free text; only the top 7 by count are shown and the rest are merged into "Other". When no error types have been filled in yet, a hint is shown instead. The stats respect the current time-range and subject filters.

Next to the Mistake Cause card, the mistake statistics tab also shows a "Difficulty Distribution" card: for each difficulty level (1–5 stars), the total number of mistakes and the mastered count are displayed as a stacked horizontal bar, with unrated mistakes listed separately. When there are no rated mistakes at all, this card is hidden.

The mistake statistics tab also shows a "Weak Knowledge Points" ranking below the overview and progress bar: the top 10 knowledge points you most need to reinforce, sorted by unmastered mistake count and recent practice error rate. Each row shows the rank, the knowledge point name, its subject, unmastered/total count, recent accuracy (or "Not practiced recently" when there are no records), and a thin progress bar for the unmastered ratio. Clicking a row jumps to the corresponding notebook's error list filtered by that knowledge point (the URL carries a `?tag=` parameter). The ranking only counts mistakes within the selected time range and subject filter, and the recent accuracy uses the same criteria as practice statistics (records with result correct/wrong in the last 30 days, excluding duplicate-import records).

![Mistake count, mastery rate, subject distribution and monthly trend charts](doc/screenshots/en/error-stats.png)

Practice statistics show total practice, accuracy (correct / attempted) and active days, with distribution and trends by subject and difficulty; time-range and subject filters are also supported. When there is no data, a prompt guides you to practice, and a retry button appears when loading fails. The practice stats tab also includes a "Learning Calendar" heatmap at the top: a GitHub-style grid showing daily learning activity (recorded mistakes + practice count) for the last 26 weeks, with month and weekday labels along the top and left edges, along with current streak, longest streak and total active days. Recording mistakes counts as activity, so the heatmap is visible even when there are no practice records yet; clicking a square shows that day's recorded questions and practice count. At the bottom of the practice stats tab there is also a "Repeated Mistakes" ranking: the top 10 questions answered wrong 2 or more times within the selected range (including similar-question practice, exam answers, manual entry and duplicate-import wrong records). Each row shows a question preview, subject, wrong count, the most recent wrong date and the review status; clicking a row opens the question details, highlighting questions worth revisiting. When there are none, a short hint is shown instead.

![Practice count, accuracy, active months and practice trend charts](doc/screenshots/en/practice-stats.png)

</details>

## ✨ Features

### Input and recognition

- **📷 Many ways to add questions**: upload images, paste from the clipboard (Ctrl/⌘+V), take a screenshot, or type the question (Markdown and LaTeX supported). Crop images (zoom with the mouse wheel, a pinch or the zoom buttons for precise selection, and rotate 90° left or right before framing), or select several questions on one image to import them in a batch. Enter a **question source** (such as "midterm exam") on the upload area; it is saved with the recognition task and the imported question so you can trace where it came from.
- **🗂️ Select several photos at once**: the album, file picker and drag-and-drop accept up to 4 images; each is cropped and uploaded as its own recognition task, and the next crop opens automatically after the previous upload. The camera entry takes one photo at a time.
- **🤖 AI recognition and solving**: AI extracts the question text, answer, analysis, the student's wrong answer and the cause of the mistake, identifies the subject and picks tags from the knowledge library. **Review before importing** is on by default: check and edit AI results before saving. Turn it off in **Settings → General** to save directly. Questions with several numbered parts such as (1)(2) or ①② are split into separate sub-question records; the details page lists each stem and answer and lets you correct boundaries and content, while the full question text, original photo and source stay unchanged. Reviews, practice and exam result entry can mark each sub-question correct/wrong with its score and mistake reason; the whole question result and score are aggregated from the parts. Recognition and re-tagging pick core/auxiliary knowledge points for each part, and the weak-knowledge-point stats can switch to **By sub-question** to use each part's own answer evidence; these per-part results are preserved in backups from format version 28, and per-part knowledge points from version 29.
- **📷 Photo formats and compression**: the real format is detected from the file content (a wrong extension does not matter), with support for JPG, PNG, WebP and HEIC/HEIF. If the browser can decode HEIC (for example Safari) it is used directly; otherwise a decoder is loaded on demand, the photo is converted to JPEG and rotated upright before cropping, and a specific reason is shown if it still cannot be decoded. The crop preview uses a thumbnail while the final crop comes from the original. Output is limited by a 4096 px long edge, about 4.9 megapixels and 1.5 MB together and is saved as WebP when the browser supports encoding it (JPEG fallback); quality stays at 0.8 or above and the image is scaled down instead of compressed further, so small text and formulas stay sharp. Joined parts of one question use a wider 8192 px long edge, about 24 megapixels and 4 MB so two portrait pages are not shrunk until the text is unreadable. The actual time of reading, converting, cropping and compressing, uploading, AI recognition and saving is shown for each stage; the percentage is an estimate.
- **🧩 Multiple questions at once**: paste several questions into **AI solve** and they are split by their numbers (local rules, no AI call); options, sub-questions and reading passages stay with their question, while titles and name/date lines are left out. Numbers that look like sub-questions of one question are kept together by default, and unnumbered text can be split with **Split with AI**; when wrong numbers (such as OCR errors) make the local split go wrong, tap **Split wrong? Split with AI**. For a question printed on both sides or across pages, crop the first photo in single-question mode and tap **Take another** or **Add from gallery**. Tap a thumbnail to preview, re-crop or delete a saved part. **Join & recognize** combines up to four photos in order as one question. For photos, choose **Auto split** and a model with image input finds every question and its position on the photo. You confirm the split on a preview page first: select or clear, edit, split at the cursor, merge, reorder, delete and undo, and adjust photo areas on the original image. When a question continues on the next page, tap **Continues on next page** on it (shown for questions marked as possibly cut off and for the last question on each page): its part on this page is placed above the next page in one image, which is auto split as the next batch, and the question is moved out of this batch. For text questions, **AI fix text** removes scratch work and fixes OCR typos; every change is marked and only replaces the original after you accept it (results that change or add numbers are discarded). Only then is each question solved (photo questions are cropped by area and go through the same recognition as a single photo), then imported directly or reviewed one by one according to **Review before import**. When every selected question already has an answer, you can also choose **Import as-is**: no AI call and no quota used, and each question is saved straight from the draft's text, answer, analysis and other fields. On the preview page, enter a **shared source** and tap **Apply to all questions** to write it into every question immediately; starting the import also fills it into questions without a source. A source set per question takes priority. The batch appears as "Batch of N questions" under Recognition tasks and survives refreshing, locking the phone or closing the page; failed questions can be retried on their own without repeating finished AI calls or imports.
- **📮 Recognition tasks**: photos and box-selected questions are recognized on the server after upload. Tasks and results are stored in the database and do not depend on the page that started them, so once the upload finishes you can leave the page, lock your phone or keep using the app. The **Recognition** entry in the header shows how many are running and any unread results, refreshes as soon as the app returns to the foreground, and lets you continue reviewing, open the saved question, retry a failed task, or discard (delete) a recognizing, saving or review-ready task; deleting only removes that task record and leaves already imported questions untouched. **Review before importing** is on by default and keeps the result as a draft awaiting review; with it off, the server saves the question directly using the same duplicate, grade and paper-group rules as a manual save. Repeated uploads or confirmations never save twice. After a server restart, finished results still open, interrupted tasks show as failed and can be retried, and review/failed tasks stay until you deal with them. Saved tasks are kept for 7 days and are purged automatically shortly after server start and every 6 hours, without needing the page to be open; saved questions inside a multi-question batch expire on their own import time too.
- **🎓 Grade rule for new questions**: choose a fixed grade or AI recognition per account under **Settings → General**. Fixed mode uses the selected grade and semester, falling back to the account's current grade if unset. AI infers the grade from the question and leaves it unset when uncertain. Applies to images, text, batch selection and Openclaw; manual choices take priority. Direct entry without a grade uses one short AI request, counted toward your daily limit; duplicates do not trigger it. Existing questions and restored grades are preserved.
- **🔁 Duplicate detection**: on import, question text is compared by similarity. Above the threshold (90% by default, adjustable in settings) the question is not imported again; a new wrong attempt is recorded on the original instead.
- **🆔 Question numbers**: every question has both a 6-character ID and a serial number (numbered from #1000 for each user; existing questions are numbered automatically on upgrade). Admins choose which one is shown in **Settings → General → Question number display**; the 6-character ID is the default. Both can be copied, searched, or typed into the notebook to open the question directly. Printed questions and exams show the source number so you can find the original when entering results.

### Question content

- **∑ LaTeX formulas**: formulas in questions, answers and analyses are rendered with KaTeX, supporting `$…$`, `$$…$$`, `\(…\)` and `\[…\]`; switch between source and preview while editing. When a formula has syntax errors, a **Fix LaTeX** button appears and AI fixes only the formula syntax.
- **Visual formula editing**: choose **Edit formula** or click a formula in the editor preview to change it with a math keyboard. MathLive loads on demand from the app without an external service.
- **📝 Regenerate the solution**: **Regenerate full solution** on the details page asks AI to rewrite the answer and analysis (with confirmation before overwriting); knowledge points and the cause of the mistake stay unchanged.
- **🧭 Question-type-specific explanations**: when you regenerate a solution, the app loads a teaching pattern for the recognized subject and question type (covering math calculations, math solutions, English reading comprehension, etc., falling back to general rules when unmatched); administrators can customize and edit teaching rules per question type in settings.
- **🏷️ Custom question types**: Settings → General → Question types adds custom types (Chinese name, optional English name, AI instructions) with rename, deactivate, reactivate and delete. Active types appear in recognition, regeneration, re-tagging, question filters, exam creation, exam grouping and import drafts; AI classifies by name and instructions while built-in types stay unchanged. Deactivating or deleting only removes future options and old questions keep their key; backups preserve custom types from format version 24.
- **🖼️ Question figures**: during recognition AI first locates the figure, then crops that area and redraws it as SVG in a separate request (listing every line, arrow and label before drawing, and checking that the SVG is valid). For a saved mistake with a figure, set **Figure display scale** (10–200%, default 100%) and **Figure alignment** (left / center / right, default center) on its details page; exam papers with figures also support adjusting the scale and alignment per question or uniformly across the exam. Saved settings apply to display and printouts and are restored from backups. Regenerating a figure first opens the original photo for framing the figure area, so only that area goes to AI and a small figure in a full-page photo does not lose resolution; you can also rotate before framing.
- **🧩 Original figure**: recognition also saves the cropped original figure. For chemical structures and complex diagrams that AI may redraw inaccurately, switch **Figure source** to Original on the details page to show the exact cropped image; when the original is unclear, upload or paste a clearer screenshot from another tutoring app (source **Uploaded**), and switch between all three sources anytime; simple geometry stays clearer with AI redraw. Exam questions keep a copy of the source question's cropped and uploaded figures. You can switch between Original / AI redraw / Uploaded in exam details and print preview. Backups preserve original figures on notebook questions from format version 17, exam figure snapshots from version 19, the mobile navigation choice from version 20 and uploaded figures from version 21, and analysis figures from version 22, and sub-questions from version 26.
- **📐 Analysis figure**: When an analysis needs auxiliary lines, geometry constructions or diagrams, **Generate analysis figure** on the details page asks AI whether a figure is needed and draws it as SVG; it appears under the analysis and in question printouts. When no figure is needed, the button clears the existing analysis figure. An existing question figure is used as the drawing base, so only the auxiliary lines and labels added by the analysis are drawn.
- **⭐ Difficulty stars**: on import AI rates difficulty from 1 to 5 stars following the star scale of a well-known Chinese math competition textbook series (1–2 stars: textbook and school extension, 3–4: regular math olympiad, 5: hardest competition problems). You can change it manually; questions with 4 stars or more go to paper B by default.
- **🏷️ Knowledge-point tags**: each notebook is created for a school stage (primary / junior high / senior high / university) and a subject (cannot be changed later). Primary school supports math, English, Chinese and science; the built-in Chinese chapters and knowledge points cover grades 1–6, junior high and senior high, while science knowledge points come from the imported PEP curriculum tag system, or are named by AI when it is not imported. AI picks tags from all knowledge points of that stage and subject; university has no built-in knowledge points, so AI names them itself and saves them as tags on the question, reusing existing tags on later recognition. Custom tags are supported, and AI can re-tag the knowledge points and difficulty of one question or a whole notebook. Admins can import the PEP curriculum tag system (mainly math, also Chinese, English, science, physics, chemistry, biology, history, geography and morality & law; about 3,300 knowledge points) by uploading [topics.json](https://raw.githubusercontent.com/xiaoyang111222/cn-math-taxonomy/HEAD/data/topics.json) from [cn-math-taxonomy](https://github.com/xiaoyang111222/cn-math-taxonomy) in **Settings → User Management → PEP Curriculum Knowledge Points**. Once imported, a tag system can be chosen when creating a notebook. It coexists with the built-in system and cannot be changed after creation.

### Explanations and demos

- **🎬 SVG animated explanations**: AI generates step-by-step SVG animations of the solution that stay paused on the first frame when the page opens or the animation changes; click Play to start. The player supports play/pause, seeking, replay and full screen. Animation text follows the interface language; Chinese and English versions are kept separately, and switching the language shows the matching version automatically. On by default; turn it off in **Settings → General**.
- **🔊 Voice narration**: click the speaker icon in the player; the animation waits for each step to be read before moving on, and the speed is adjustable. Choose the browser voice or cloud TTS (see [Cloud voice narration](#-cloud-voice-narration)). Older animations without a narration script read the on-screen subtitles, or click **Add narration** to have AI write only the script while keeping the picture unchanged.
- **📐 GeoGebra demos**: for math and physics questions, AI can generate interactive GeoGebra figures. Off by default; turn it on in **Settings → General**.
- Generated animations and GeoGebra demos can be deleted (with confirmation).

### Review and practice

- **🔄 Practice similar questions**: generate variant questions (fill-in-the-blank or free response) on the same knowledge point, choose the difficulty and submit an answer; practice can also pick a bank question by knowledge point (admins can bulk-edit question bank items), or select one first and let AI generate a variant of it. Answers are checked automatically (local matching checks identical conclusions only when no reasoning is required; proofs and justification questions go to AI to check the reasoning, and other answers are compared by AI with the reference answer), and you can change the result before saving. Every generated variant is saved as an independent history question; the **Practice** tab inside each notebook workspace lists them, filters by notebook, knowledge point, difficulty and attempt status, and lets you repeat the same question without calling AI again. Each mistake still keeps its most recent variant and solution for reopening; click Regenerate for a new one. Your last chosen question source and difficulty are saved in this browser for other mistakes with no practice history, while each mistake still opens with its own most recently generated question first.
- **📈 Mastery probability**: calculated by rules from practice, daily review, exam and manual answer history by default (using no extra AI quota), with one-tap mark/unmark as mastered while keeping the original question. Questions fall into three states: **To Review** (no practice records yet), **Reviewing** (has records, probability below the mastered threshold) and **Mastered** (has records, probability at or above the threshold). The threshold is 50% by default and each user can adjust it in settings.
- **📅 Daily review**: each question is scheduled at Ebbinghaus intervals of 1, 2, 4, 7, 15 and 30 days. A correct answer moves it to the next interval; a wrong answer starts over. The **Review** tab inside each notebook workspace lists questions due today (earliest first) with paging at both the top and bottom, and **Review in order** lets you choose the round size first (default 10, up to 50) and walks through them one by one: figures render directly, the original photo expands/collapses inline below the button, and returning from **View original** lands back on the exact question in the review session. Compare your work with the answer, then mark it right (marked as mastered) or wrong (enter the mistake reason); you can also click **Print Review Paper** to generate an original-question exam paper in due order without using AI quota, print it with QR markers and an optional answer key, and advance the review schedule automatically once results are graded or recorded; the home page shows how many are due.
- **🧾 Mistake exams**: build an exam from a right-side drawer: choose the question source (Notebooks / Question bank), notebooks, knowledge points, question types and mastery; the question-bank source picks from the shared banks by the selected notebooks' stage, subject and grade (defaulting to the account grade, with manual filtering), works in both similar-question and original modes, and ignores mastery scope and last attempt because banks have no mastery or answer history; the question count defaults to 10 and can be set from 1 to 50, or enter a batch of sequence numbers or 6-character ids under **Specified question numbers** to build the exam in input order (other filters are ignored and the count follows the number of ids); filter by **Answered correctly / incorrectly last time** (only the latest attempt counts; never-attempted questions match neither), and turn on **Balance by knowledge point** to distribute the count across the selected tags. Build a printable exam from similar questions (AI-generated in the selected question types; single-choice, multiple-choice and true/false questions keep their options or judgement wording) or original questions (no AI quota used, ready to print immediately); before entering results, any question can also be switched bidirectionally between original and variant (with selectable difficulty, using AI quota only for variants) to form a mixed paper. Turn on "Generate A/B papers simultaneously" to create two parallel papers with non-overlapping questions in one go. Each question can have its own score and the paper total is summed automatically; a "Group by question type" switch groups questions into sections such as choice and fill-in-the-blank. After finishing, enter results per question; they are added to the original question's answer history.
- **📷 Answer photo registration**: on an exam detail page, upload full-page answer photos or a scanned PDF (photos support multiple pages, camera or album). Each question's QR marker on the printed sheet identifies the page and question; perspective correction then crops that question's answer area. When detection fails or questions are missing, select the area manually on the photo; photo pages and crops can be deleted individually. Crops are kept in the exam and can be clicked to enlarge; from the exam detail page you can grade all cropped answers at once or one question, and AI writes the verdict, score and comment to that question's attempt record. Failed questions can be retried individually without losing successful ones, and verdicts can be corrected or deleted manually. Photo pages, anchors and crops are exported and imported from backup format version 30.
- **🖨️ Print mistakes**: print filtered questions with your choice of question text or original image, answer, analysis and knowledge points. Text mode is now the default and prints the question's own figure instead of the full-page photo; older questions marked as having a figure but without a usable figure snapshot still fall back to the original photo, while other questions no longer add the photo. Adjust image scale, global/per-question blank space and compact layout mode to reduce PDF whitespace (per-question space is saved automatically; fill-in blanks grow with the answer width), with choice options laid out across columns by length, then print, save as PDF, or download HTML (KaTeX styles and fonts are embedded, so formulas match the web preview even offline).
- **📱 Navigation and card layout**: desktop and mobile navigation are streamlined and unified—students see **Add**, **Notebooks** and **Stats** (with a distraction-free simple mode enabled by default), while **Review**, **Practice** and **Exams** live inside each notebook workspace, and **Question Bank** is shown only to admin and parent accounts. On desktop, the **Recognition** pill sits before **Add**; on mobile, the entry screen includes camera, photo album and an inline file-import entry. Question cards share a uniform height with a "No figure" placeholder when a question has no figure.

### Management and statistics

- **Admin navigation and workspace home**: When using your own admin account, the main navigation on desktop and mobile shows only **Question Bank** by default, and the home page shows a streamlined admin workspace instead of personal mistake stats and question-entry controls, while the header still provides access to the admin dashboard, settings and the student account switcher. The **Question Bank** navigation entry is shown only for admin and parent accounts, not for student accounts. Turn on **Enable my notebook features** from the admin home page or in **Settings → General** to show full notebook entry and navigation. The setting is off by default (upgrading also resets existing admin accounts to off) and changes apply immediately.
- **👥 Notebook sharing**: a notebook owner can invite other accounts by email as members, choosing **Read-only** or **Can edit**. After a member accepts the invitation on the notebook home page, the notebook and its questions appear in that member's list, readable or editable by role; questions the member adds belong to the notebook and are visible to all members by role. The owner can change roles or remove members at any time, and members can leave sharing themselves. The owner can rename the notebook and manage members; notebooks and questions can only be deleted by the owner or an administrator, while edit members can modify but not delete shared questions. Read-only members can view, print and export questions but cannot modify them or run bulk operations. All members can create exam papers from the shared notebook, answer questions in the due-review queue and record their own practice; statistics filtered by a shared notebook cover only that notebook and label its owner, while practice and weak-tag evidence are counted for the current account. If two people edit the same question, a stale version gets a conflict response and can be saved after reloading. Sharing relationships are exported with the owner's backup from format version 27 and rebuilt by member email on import; members whose email is not present on the target instance are skipped.
- **🔍 Filters**: filter by mastery, date range, knowledge point, question type, grade and term, paper level and more; supports bulk actions and comparing the similarity of two questions. Selected questions can have their source, grade/term and knowledge tags edited in bulk, be moved to another notebook (tags stay unchanged), or exported as JSON, Excel or Word (the Excel columns match the question bank import template, so the file can be re-imported directly; Word embeds the question's own figures by default, with the original photo as a separate option); **Select all filtered results** selects up to 2,000 items across pages, and operations above 100 items submit in batches with progress and retry for failed items. The result count updates live, the page size can be switched, and a direct page jump appears when there are many pages. Saved filter views can be saved, applied in one tap and deleted (stored in this browser, shared by notebook, and holding only filters, not page numbers). Returning from a question's details restores the page, filters and scroll position automatically. On mobile, advanced filters sit in a drawer, and entering a `#sequence number` or 6-character ID in the search box and pressing Enter opens that question.
- **📊 Statistics**: mastery rate, trends and subject distribution for both mistakes and practice, with time-range and subject filters.
- **⏳ Background tasks**: the button at the bottom right shows the progress of long-running jobs such as recognition, AI generation, animation voice, bulk tagging and exam generation. Jobs keep running on the server after you leave the page. Photo recognition results are also kept in **Recognition**.
- **💾 Import and export**: export or import data backups in **Settings → Data & Backup**, including notebooks, questions, system and custom tags, practice and answer records, exams, personal preferences and synthesized cloud voice. Tags are restored by tag system and parent path, keeping identically named chapters and knowledge points under different grades separate and reconnecting questions to their specific tag nodes. A backup from another account can be merged into the current account after confirmation; all data belongs to the current account and the other account's preferences are not restored. Account credentials and AI settings are not included. Exports are gzip-compressed JSON (still named `.json`); imports decompress them automatically and still accept older plain JSON. A single backup may be up to 256MB after decompression (commonly tens of MB).
- **🌗 Dark mode**: the theme button in the top navigation bar switches between Auto (follow system), Light and Dark; Auto is the default. The choice is saved per account, so it carries over when you sign in on another device.
- **🕒 Application time zone**: Beijing time by default and changeable by administrators; dates and statistics follow the application time zone. See [TIME_ZONE.md](doc/TIME_ZONE.md) (Chinese).
- **🔑 One-time setup link**: fresh installs no longer ship an admin with a fixed password. On first start the server generates a setup link that works only once; open it to choose the admin email and password. The desktop and standalone Android apps open it automatically; on fnOS you enter the admin email and password in the install wizard instead; Docker, npm and source runs print it in the startup log (the token is also in `config/setup-token` in the data directory). Instances upgraded from earlier versions keep their accounts.
- **🛡️ AI data sharing consent**: before first use, each account sees a notice listing the data sent to the third-party AI provider and the current provider; nothing is sent until the user agrees. If the user declines, AI features are unavailable and everything else keeps working. Consent can be withdrawn any time under **Settings → Account**.
- **🧭 Setup wizard**: on first sign-in the admin goes through a wizard: change the default password (only for the default admin of earlier versions) → set up an AI provider (free MiniMax Code recommended) → create the first notebook. The last two steps can be skipped, and the wizard can be run again from **Settings → User Management**. Instances already in use are not interrupted after upgrading.
- **🔐 Multiple users and admin console**: sign-up and sign-in, with data isolated per user. New sign-ups are off by default (the sign-in page then hides the sign-up link and asks visitors to contact the administrator) and can be turned on under **Settings → User Management**, where admins can create child accounts, change roles, reset passwords, cap daily AI use per user and see today's AI calls and token usage. Administrators land in the dedicated admin console (`/admin`) right after signing in—with a child overview showing each child's 7-day additions, mastery rate and due reviews—while regular users still land on the study home page (with answers and analyses collapsed by default for students and expanded for admins). Switching into a child account from User Management, the user detail page or the header identity switcher opens that user's notebooks, question details, practice, review, answers and printing; a persistent session-level identity banner appears immediately and stays across navigation, all changes and AI usage are recorded under that account, and **Exit view** (or **Return to admin** in the header menu) returns to the administrator's own view. Administrators can delete their own account under **Settings → Danger** (with password and account confirmation), which permanently deletes the account and all of its data; student accounts cannot self-delete and are removed by an administrator in User Management. Sign-in and sign-up limit repeated failures to block password guessing.
- **📈 Anonymous telemetry and administrator agreement**: the administrator accepts the [agreement](doc/EULA.en.md) during initialization (on fnOS, in the installer wizard). The instance then sends a batch of anonymous usage statistics and error fingerprints to the Wrong Notebook collection service about every 6 hours, without user or instance identifiers, IP addresses, question content, AI conversations or error messages. Instances upgraded from older versions do not forward by default; administrators see a banner where they can review the agreement and turn it on. Under "Settings → User Management → Privacy & telemetry" an administrator can turn forwarding off, enable local recording (kept on this server for troubleshooting), point to a self-hosted collection service and see what the instance collected; `TELEMETRY_DISABLED=true` forces everything off. When the agreement changes, administrators must accept again and forwarding pauses meanwhile; ordinary users are not affected. See [Privacy](doc/PRIVACY.en.md) and the [design](doc/TELEMETRY_DESIGN.md).
- **🐞 Debug logs**: when something goes wrong, an admin turns on debug mode under "Settings → User Management", reproduces the problem, then exports the debug log (JSON) and sends it to the author. Debug mode records every server log, including `debug` level, plus frontend errors; API keys, passwords and tokens are removed on export. The log lives in memory only, debug mode turns off after 24 hours, and a restart clears it.
- **🔌 Openclaw integration**: an external Openclaw agent can upload question images in bulk via `POST /api/openclaw/batch-upload`; see [Environment variables](#-environment-variables).
- **🧩 MCP server**: external agents can list notebooks and questions, query knowledge tags and due reviews, create notebooks and questions with figures, create exam papers, record exam results and read mastery distributions and weak points through the MCP Streamable HTTP endpoint `POST /api/mcp`. AI work can also be delegated: question recognition, reanswering, retagging, figure redraw, LaTeX repair, SVG animations, GeoGebra analysis and multi-question splitting; long calls return a background task id and can be polled. Set `MCP_API_KEY` and `MCP_USER_EMAIL` to enable it; optional `MCP_ALLOWED_EMAILS` lets one key switch between whitelisted accounts per tool call. Tools and client setup are in [MCP Server](doc/wiki/en/MCP-Server-en.md).

## 🚀 Quick Start

Ordered from easiest to most hands-on. Fresh installs have no default account: the first start generates a one-time setup link where you choose the admin email and password, then the setup wizard helps you set up an AI provider and create your first notebook. The desktop and standalone Android apps open the link automatically; for Docker run `docker logs wrong-notebook 2>&1 | grep initialize`; npm and source runs print it in the terminal. If the link host is `localhost`, replace it with the server address when opening it from another device (or set `NEXTAUTH_URL`). Until an admin exists, the sign-in page shows these instructions too.

### Option 1: Installers (Windows / macOS / Linux / fnOS / Synology / QNAP / Android / npm)

Download the package for your platform from the [download page](https://www.ponynote.com/en/download/) ([mirror](https://wrong-notebook.margrop.net/en/download/), detects your OS and architecture) or from [Releases](https://github.com/margrop/wrong-notebook/releases), install it and open it:

| Platform | Package |
| :--- | :--- |
| Windows | `WrongNotebook-Win-Setup-<version>-x64.exe` (installer), `WrongNotebook-Win-Portable-<version>-x64.exe` (portable) |
| macOS | `WrongNotebook-Mac-<version>-arm64.dmg` (Apple silicon), `WrongNotebook-Mac-<version>-x64.dmg` (Intel) |
| Linux | `WrongNotebook-Linux-<version>-<arch>.AppImage`, `.deb` |
| fnOS | `WrongNotebook-FnOS-<version>-x86.fpk`, `WrongNotebook-FnOS-<version>-arm.fpk` |
| Synology DSM | `WrongNotebook-Synology-<version>-x86_64.spk` / `-arm64.spk` (manual install in Package Center; Docker package with the image bundled, requires Container Manager) |
| QNAP QTS | `WrongNotebook-QNAP-<version>-x86_64.qpkg` / `-arm64.qpkg` (manual install in App Center; Docker package with the image bundled, requires Container Station) |
| Android phone / tablet (standalone) | `WrongNotebook-Android-Phone-<version>.apk` (portrait), `WrongNotebook-Android-Tablet-<version>.apk` (rotates between portrait and landscape) |
| Android phone / tablet (client) | `WrongNotebook-Android-Client-Phone-<version>.apk`, `WrongNotebook-Android-Client-Tablet-<version>.apk` |

See the Windows [Code signing policy](doc/CODE_SIGNING.en.md) and [privacy policy](doc/PRIVACY.en.md). The project has been accepted by SignPath Foundation and is testing the integration with a test certificate; Windows installers released before the production certificate is enabled remain unsigned. The maintainer's [setup guide](doc/WINDOWS_SIGNING.md) describes the activation steps.

> **macOS blocks the first launch**: the package is only ad-hoc signed and not notarized by Apple. After dragging the app into Applications and double-clicking it, if macOS refuses to open it, go to System Settings → Privacy & Security and click **Open Anyway**. If macOS still says the app is damaged (common with older packages), run these commands in Terminal to remove the quarantine flag and re-sign it locally, then open it:
>
> ```bash
> xattr -cr /Applications/WrongNotebook.app
> codesign --force --deep --sign - /Applications/WrongNotebook.app
> ```

Or install via CLI (Homebrew on macOS, Scoop / WinGet on Windows, APT on Debian / Ubuntu, or npm with Node.js 22.15+):

```bash
# macOS (Homebrew desktop app)
brew install --cask --no-quarantine margrop/tap/wrong-notebook

# Windows (Scoop portable app)
scoop bucket add margrop https://github.com/margrop/scoop-bucket
scoop install margrop/wrong-notebook

# Windows (WinGet installer)
winget install margrop.WrongNotebook

# Debian / Ubuntu (APT repository)
curl -fsSL https://www.ponynote.com/apt/wrong-notebook.asc | sudo gpg --dearmor -o /usr/share/keyrings/wrong-notebook.gpg
echo "deb [signed-by=/usr/share/keyrings/wrong-notebook.gpg] https://www.ponynote.com/apt stable main" | sudo tee /etc/apt/sources.list.d/wrong-notebook.list
sudo apt update && sudo apt install wrong-notebook-desktop

# npm (cross-platform server)
npm install -g wrong-notebook
wrong-notebook --port 3000
```

The npm package needs Node.js 22.15 or later and stores data in `~/.wrong-notebook` by default. The desktop app listens on `127.0.0.1` by default and includes an optional LAN access toggle (File / context menu → **LAN Access…**) backed by a private-subnet-only HTTP gateway; the fnOS package needs Node.js v24 from the fnOS app center and is served on port 39300. The standalone Android app includes the server and works right after installation. Data stays on the device (uninstalling the app deletes it, and it is excluded from Android system backup because it contains API keys, so export a backup in Settings before uninstalling or switching phones); on first launch it opens the one-time setup page where you create the admin account. It needs a 64-bit ARM device with Android 8.0 or later and supports Android 15+ devices with 16 KB memory pages. Both Android editions render the interface with the system Android System WebView, which must be version 111 or later; when it is outdated a notice at the top of the page asks you to update it (on phones without Google Play, update it from the phone's own app store). The Android client does not include the server: on first launch, enter the address of a deployed server (for example `http://192.168.1.10:3000`); you can change the server under Settings → About. It needs Android 7.0 or later. Both apps support taking photos for upload, saving exported files and system printing, and can be installed side by side.

Data directories, default accounts and local builds are described in [INSTALL_PACKAGES.md](doc/INSTALL_PACKAGES.md) (Chinese).

### Option 2: Docker image (recommended for servers and NAS)

Every release publishes an image to GitHub Container Registry, `ghcr.io/margrop/wrong-notebook`, for `linux/amd64` and `linux/arm64`. Pull it directly; no source code needed.

| Image tag | Description |
| --- | --- |
| Exact versions such as `2026.12.18` | Recommended; upgrade when you choose |
| `2026.12` | Latest release of the month |
| `latest` | Latest stable release |

1. **Prepare directories and a secret**:

   ```bash
   mkdir -p wrong-notebook/data wrong-notebook/config
   cd wrong-notebook
   openssl rand -base64 32   # use the output as NEXTAUTH_SECRET
   ```

2. **Start the container** (either way):

   ```bash
   docker run -d --name wrong-notebook \
     --restart always \
     -e NEXTAUTH_SECRET="secret-from-previous-step" \
     -e NEXTAUTH_URL="http://your-ip-or-domain:3000" \
     -p 3000:3000 \
     -v "$(pwd)/data:/app/data" \
     -v "$(pwd)/config:/app/config" \
     ghcr.io/margrop/wrong-notebook:latest
   ```

   Or download [`docker-compose.yml`](docker-compose.yml) into the current directory, set `NEXTAUTH_URL` (leave `NEXTAUTH_SECRET` empty to auto-generate), then run `docker compose up -d`.

   When `NEXTAUTH_SECRET` is not set, the container generates a secret on first start and keeps it in `.nextauth_secret` under the data directory.

3. **Sign in**: open `http://your-ip-or-domain:3000`.

4. **Upgrade**: pull the new image and recreate the container. Data stays in the mounted directories; startup runs database migrations and fills in missing built-in Chinese tags while preserving existing tag IDs and question links. Back up the `data/` directory before upgrading.

   ```bash
   docker compose pull && docker compose up -d
   # With docker run: docker pull the new image, docker rm -f wrong-notebook, then run the docker run command above again
   ```

Data lives in the mounted `data/` (SQLite database) and `config/` (AI settings saved from the web UI, cloud voice cache, etc.) directories. **Settings → About** and `/api/health` show the running version. For HTTPS, see the [HTTPS setup guide](doc/HTTPS_SETUP.md) (Chinese) and `docker-compose.https.yml`.

#### Unraid (Docker UI, without docker-compose.yml)

Create the container from Unraid's **Docker** page; no Compose file is needed:

| Field | Value |
| --- | --- |
| Repository | `ghcr.io/margrop/wrong-notebook:<exact-version>` (e.g. `2026.12.18`, or `latest`) |
| Network / Port | bridge; container port `3000`, host port as you prefer (e.g. `3000`) |
| Path 1 (host → container) | `/mnt/user/appdata/wrong-notebook/data` → `/app/data` (database) |
| Path 2 (host → container) | `/mnt/user/appdata/wrong-notebook/config` → `/app/config` (AI settings, prompts, etc.) |
| Variable 1 | `NEXTAUTH_SECRET`: the output of `openssl rand -base64 32` |
| Variable 2 | `NEXTAUTH_URL=http://your-ip-or-domain:3000` |
| Variable 3 | `PRESERVE_EXISTING_DATA=true` |
| Restart policy | `unless-stopped` |

Unraid creates the host directories if they do not exist. After the first start, find the `initialize` link in the container log (or read `/mnt/user/appdata/wrong-notebook/config/setup-token`) and open it to set the admin email and password.

**Upgrade**: Docker page → click the container → **Force update**, which pulls the current Repository tag again and recreates the container. With an exact version, change the Repository tag to the new version before Force update; with `latest`, Force update directly. Startup applies database migrations automatically and keeps the data in `data/` and `config/`. Before upgrading, stop the container and archive the whole appdata directory following [Backup and Restore](doc/wiki/en/Backup-and-Restore-en.md), or use Unraid's Appdata Backup plugin.

**Rollback**: after a database migration the old image may not be compatible. Stop the container, restore the pre-upgrade `data/` and `config/`, change the Repository tag back to the old version, and start it.

#### Synology DSM (Container Manager)

DSM 7.2 or later uses **Container Manager** (older versions use the Docker package). The suggested data directory is `/volume1/docker/wrong-notebook/{data,config}`; create it first in File Station or over SSH, and replace the path if your storage volume differs.

**Package install (recommended)**: install Container Manager first, then choose `WrongNotebook-Synology-<version>-x86_64.spk` (Intel / AMD models) or `-arm64.spk` (64-bit ARM models) under Package Center → **Manual Install**. DSM 7.2.1 or later is required. The package creates the `wrong-notebook` project in Container Manager, loads the bundled image of the same version (no image download during installation), maps host port `39300` to container `3000`, and stores data in the package data directory `/volumeN/@appdata/wrongnotebook`; open the app from the **Wrong Notebook** icon in the DSM main menu or at `http://<NAS address>:39300`, and the first start shows the admin setup page. Upgrading the package recreates the container from the new image and keeps data; uninstalling keeps the data directory.

Manual container method:

1. **Pull the image**: Container Manager → **Image** → Add, search the registry for `margrop/wrong-notebook`, or add `ghcr.io/margrop/wrong-notebook:<exact-version>` by URL.
2. **Create the container**: **Container** → Add → Create from image. Name it `wrong-notebook`; map host port `3000` → container `3000`; mount `/volume1/docker/wrong-notebook/data` → `/app/data` and `.../config` → `/app/config` (read/write); set `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and `PRESERVE_EXISTING_DATA=true`; enable auto restart.
3. **Initialize**: after starting, find the `initialize` link in the container details log (the token is also in `/volume1/docker/wrong-notebook/config/setup-token`), then set the admin email and password.
4. **Upgrade**: stop the container and archive the whole directory following [Backup and Restore](doc/wiki/en/Backup-and-Restore-en.md), or add it to a Hyper Backup task. Pull the new image tag, stop the old container, and recreate it from the new image with the same volumes, port and environment variables. Startup migrates the database automatically and keeps the data. With `latest`, pull the latest image and recreate.
5. **Rollback**: after a database migration the old image may not be compatible. Stop the container, restore the pre-upgrade `data/` and `config/`, and recreate from the old image.

#### QNAP QTS (Container Station)

Use **Container Station**. The suggested data directory is `/share/Container/wrong-notebook/{data,config}`; Container Station's default shared folder is `Container`, so replace the path if you store data elsewhere.

**Package install (recommended)**: install Container Station first, then choose `WrongNotebook-QNAP-<version>-x86_64.qpkg` (Intel / AMD models) or `-arm64.qpkg` (64-bit ARM models) under App Center → **Manual Install**. The package loads the bundled image of the same version (no image download needed), generates `NEXTAUTH_SECRET`, maps host port `39300` to container `3000`, and stores data at `/share/Container/wrong-notebook/{data,config}` (falls back to `/share/Public/wrong-notebook` when the Container shared folder is absent); the App Center open link opens the app, and the first start shows the admin setup page. Upgrading the package recreates the container from the new image and keeps data; uninstalling keeps the data directory.

Manual container method:

1. **Pull the image**: pull `ghcr.io/margrop/wrong-notebook:<exact-version>` on the image page; you can also run `docker pull` over SSH or use an **Application** (Compose).
2. **Create the container**: Container → Create, select the pulled image. Name it `wrong-notebook`; map host port `3000` → container `3000`; mount `/share/Container/wrong-notebook/data` → `/app/data` and `.../config` → `/app/config`; set `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and `PRESERVE_EXISTING_DATA=true`; restart policy `unless-stopped`.
3. **Initialize**: after starting, find the `initialize` link in the container log (the token is in `/share/Container/wrong-notebook/config/setup-token`).
4. **Upgrade**: stop the container and archive the data directory, or add it to a Hybrid Backup Sync task. Pull the new image, then recreate the container with the same volumes, port and environment variables; with an **Application**, change the image tag in the YAML and re-apply. Startup migrates the database automatically.
5. **Rollback**: after a database migration the old image may not be compatible. Stop the container, restore the pre-upgrade `data/` and `config/`, and recreate from the old image.



> The upstream image `ghcr.io/wttwins/wrong-notebook` **does not include** the features added in this repository. Use `ghcr.io/margrop/wrong-notebook`.

### Option 3: Run from source

1. **Requirements**: Node.js 22 or later (24 recommended) and npm.
2. **Clone and install dependencies**:

   ```bash
   git clone https://github.com/margrop/wrong-notebook.git
   cd wrong-notebook
   npm ci
   cp .env.example .env   # fill it in as described in Environment variables
   ```

3. **Initialize the database**: create the schema and the admin account, then import the system knowledge points (same as the Docker build):

   ```bash
   npx prisma migrate dev
   npx prisma db seed
   npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/rebuild-system-tags.ts
   ```

4. **Start the server**: run `npm run dev` for development and open `http://localhost:3000`. For a local production build, `next.config.ts` enables `output: 'standalone'` (shared with Docker and installers), so after `npm run build` start it with `node .next/standalone/server.js` rather than `npm start`.

### Option 4: Build the image from source

Build it yourself if you change the code or need unreleased changes. The build runs all tests inside the image and produces a production build:

```bash
docker build -t wrong-notebook:local .

docker run -d --name wrong-notebook \
  -e NEXTAUTH_SECRET="your_secret_key" \
  -p 3000:3000 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/config:/app/config" \
  wrong-notebook:local
```

With `docker-compose.yml`, change `image` to `wrong-notebook:local`.

## ⚙️ AI and voice configuration

AI settings are changed in the web UI and take effect when saved, without restarting:

1. As an administrator, click the settings icon at the top right of the home page and open **AI Provider**.
2. Choose a provider and fill in the API key, base URL (or endpoint) and model (or deployment name). The provider links to its official API docs, and the API key and model fields link to how to get a key and the model list.
3. Click **Test connection** to check text and image recognition; on failure the provider's original error is shown. Settings are stored in `config/app-config.json` and take precedence over `.env`.
4. **Voice narration** further down the same page switches between the browser voice and a cloud voice. The **Prompts** tab lets you customize the prompt templates for recognition, solving and similar-question generation.
5. **Channel routing** lets image recognition and text analysis use different channels, plus one fallback channel that takes over automatically when the main channel runs out of credits or its login expires.

**Prompts are worth customizing.** The defaults target general cases. Rewriting the role, tone and analysis steps for your child's grade, weak points and habits usually improves results noticeably. On the **Prompts** tab, click **Copy** to take the default template, edit it, then click **Replace with clipboard** and save; **Reset Default** restores it at any time. Keep the `{{variables}}` — they are replaced with each question's data, and the editor lists any that are missing. The app still adds its output contract, language, grade, tag and question-type rules, even for older templates that omit variables.

**Channel routing saves money.** Photo recognition needs a vision model while solving, grading and similar questions work with a cheaper text model. Under **Channel routing**, pick an image recognition channel and a text analysis channel — each with its own API key — then a fallback channel. For example, a paid channel can back up free MiniMax Code credits: once the credits run out it takes over without any manual switching. Usage is recorded per channel actually used.

AI settings, prompts, connection tests and model lists are admin-only. Regular users can only change their own preferences in **Settings → General**.

Grading checks equivalent results for calculation questions and the required reasoning for proofs and justification questions. Local matching only marks answers correct when no reasoning is required; other cases go to AI grading.

GeoGebra text, inequalities and caption parameters are checked against a shared command list; regeneration includes actual execution errors as feedback.

The application always supplies the output contract, field languages, grade scope and candidate-tag rules, including for older custom templates with missing variables. Recognition preserves the original question and student work; explanations and mistake analysis follow the interface language, while stored subject, grade and tag names remain unchanged. AI tags are filtered against the candidate list and deduplicated; manually added tags are unaffected. Mastery evaluation includes its evaluation time and practice intervals.

### Supported AI providers

The official Chinese model channels call each vendor's OpenAI-compatible API, so only an API key is required; when the base URL and model are left empty, the defaults below are used. For the international site, change the base URL to its address. Local Ollama also connects through the OpenAI-compatible API; enter `ollama` as the API key (the local server requires a non-empty value but ignores it).

| Provider | Recommended setup | Default base URL | Default model |
| :--- | :--- | :--- | :--- |
| MiniMax | [MiniMax platform](https://platform.minimax.io) | `https://api.minimax.cn/v1` (international `https://api.minimax.io/v1`) | `DeepSeek-Flash` |
| MiniMax Code OAuth | **Free account**, browser sign-in; see [below](#minimax-code-oauth) | Fixed endpoint | `MiniMax-M3.1-Flash` |
| MiniMax Code OAuth (international) | **Free account**, overseas network required, separate browser sign-in; see [below](#minimax-code-oauth-international) | `https://agent.minimax.io/mavis/api/v1/llm` | `MiniMax-M3.1-Flash` |
| SiliconFlow (China site) | **Free text models** after identity verification; see [below](#siliconflow) | `https://api.siliconflow.cn/v1` | `THUDM/GLM-Z1-9B-0414` |
| SiliconFlow (international) | **$1 credit** for new users, then pay-as-you-go; see [below](#siliconflow) | `https://api.siliconflow.com/v1` | `Qwen/Qwen3-VL-8B-Instruct` |
| Zhipu GLM | [Z.ai platform](https://z.ai) | `https://open.bigmodel.cn/api/paas/v4` (international `https://api.z.ai/api/paas/v4`) | `glm-5.4` |
| DeepSeek | [DeepSeek platform](https://platform.deepseek.com) | `https://api.deepseek.com` | `deepseek-flash` |
| Kimi | [Kimi platform](https://platform.kimi.com) | `https://api.moonshot.cn/v1` (international `https://api.moonshot.ai/v1`) | `kimi-k3.1-pro` |
| Qwen | [Alibaba Cloud Model Studio](https://bailian.console.aliyun.com), Token Plan recommended | `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` (pay-as-you-go `https://dashscope.aliyuncs.com/compatible-mode/v1`) | `qwen4-max` |
| StepFun | [StepFun platform](https://platform.stepfun.com), Step Plan recommended | `https://api.stepfun.com/step_plan/v1` (pay-as-you-go `https://api.stepfun.com/v1`, international `https://api.stepfun.ai/v1`) | `step-5` |
| Xiaomi MiMo | [Xiaomi MiMo platform](https://platform.xiaomimimo.com) | `https://api.xiaomimimo.com/v1` (Token Plan uses the dashboard endpoint) | `mimo-v2.6-pro` |
| Tencent Hunyuan (TokenHub) | [Tencent Cloud TokenHub](https://console.cloud.tencent.com/tokenhub) | `https://tokenhub.tencentmaas.com/v1` (international `https://tokenhub-intl.tencentmaas.com/v1`) | `hy4` |
| Baidu Qianfan (ERNIE) | [Baidu Cloud Qianfan](https://console.bce.baidu.com/qianfan) | `https://qianfan.baidubce.com/v2` | `ernie-5.1` |
| Volcengine Doubao | [Volcengine Ark](https://console.volcengine.com/ark), pay-as-you-go | `https://ark.cn-beijing.volces.com/api/v3` (international `https://ark.ap-southeast.bytepluses.com/api/v3`) | `doubao-seed-evolving` |
| Volcengine Agent Plan | Dedicated [Agent Plan](https://ark.volcengine.com/region:cn-beijing/docs/82379/2160841?lang=zh) key; the plan includes Doubao speech synthesis | `https://ark.cn-beijing.volces.com/api/plan/v3` | `doubao-seed-evolving` |
| Volcengine Coding Plan | [Coding Plan](https://www.volcengine.com/docs/82379/1928261), Ark API key | `https://ark.cn-beijing.volces.com/api/coding/v3` (do not change it to `/api/v3`, which is not counted toward the plan) | `doubao-seed-evolving` |
| Volcengine (free trial) | **Free inference quota** for new users; see [below](#volcengine-free-trial) | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seed-evolving` |
| Ollama (local) | [Ollama](https://ollama.com) running on the local machine, with a vision-capable model | `http://localhost:11434/v1` (for Docker, the host address) | `qwen3-vl:8b` |
| xAI Grok | [xAI Console](https://console.x.ai) | `https://api.x.ai/v1` | `grok-4.7` |
| OpenRouter | [OpenRouter](https://openrouter.ai) unified model gateway | `https://openrouter.ai/api/v1` | `openrouter/auto` |
| TrustedRouter | [TrustedRouter](https://trustedrouter.com/?utm_source=wrong-notebook) encrypted model gateway | `https://api.trustedrouter.com/v1` | `trustedrouter/auto` |
| Anthropic and compatible APIs | [Claude Console](https://platform.claude.com/) | `https://api.anthropic.com` (without `/v1`) | `claude-sonnet-5-5` |
| Azure OpenAI | Azure portal → OpenAI resource → Keys and Endpoint | Your resource endpoint and deployment name | Deployment name |
| OpenAI and compatible APIs (Chat Completions) | [OpenAI Platform](https://platform.openai.com/api-keys); several configurations can be added and switched | `https://api.openai.com/v1` | `gpt-6.2-sol` |
| OpenAI Responses API (compatible) | API key from [OpenAI Platform](https://platform.openai.com/api-keys) or a compatible gateway | `https://api.openai.com/v1` | `gpt-6.2-sol` |
| Google Gemini | [Google AI Studio](https://aistudio.google.com/apikey) | Official URL | `gemini-4-hydrogen` |

> **Compatible APIs**: in Settings → AI Provider, select “OpenAI / Compatible” for Chat Completions, “OpenAI Responses API (compatible)” for Responses, or “Anthropic / Compatible” for Anthropic Messages. For a Responses gateway, enter its base URL (for example, `https://api.example.com/v1`); the app appends `/responses`. Enter the provider's full model ID and choose a model that accepts images if you need image recognition. Thinking output from reasoning models is ignored.

> **OpenCode Go**: in Settings → AI Provider, select “OpenAI / Compatible”, set Base URL to the OpenCode Go gateway (for example, `https://opencode.ai/zen/go/v1`), and enter a full model ID supported by the gateway. When the base URL contains `opencode.ai`, the app automatically sends a process-stable `x-opencode-session` header; the gateway returns 400 when the header is missing.

> **Local Ollama**: pull a vision-capable model first (for example `ollama pull qwen3-vl:8b`), then choose Ollama under **Settings → AI Provider**; leave the model empty to use the default. The app calls it from the server, so under Docker `localhost` points at the container: set the base URL to the host's LAN address (for example `http://192.168.1.10:11434/v1`) and set `OLLAMA_HOST=0.0.0.0` so Ollama listens beyond localhost. Smaller models recognize faster, but accuracy depends on the chosen model's vision ability.

#### MiniMax Code OAuth

**Free MiniMax accounts are supported**: sign in with a MiniMax Code account in the browser. No API key or paid plan is needed.

- **Automatic daily check-in**: once signed in, the app checks in every day and collects the MiniMax Code check-in credits (streaks earn more), so you don't need to open the client.
- **Uses free credits**: AI calls such as recognition, explanations, similar-question practice and grading use the account's free credits. The remaining credits are shown on the settings page.
- **Default model `MiniMax-M3.1-Flash`**: natively multimodal with image input; `DeepSeek-Flash`, `MiniMax-M4`, `MiniMax-M3`, `MiniMax-M2.7` and others are also available.

To set it up, choose MiniMax Code OAuth in "Settings → AI Provider", click "Sign in with browser" and finish authorizing on the MiniMax page that opens. The settings page shows the login status, the remaining credits and whether today's check-in was done automatically.

The credentials are stored in `minimax-code.json` in the server's config directory (next to `app-config.json`, not included in data backups), and the access token is renewed automatically before it expires. Once signed in, the server checks every hour and collects the MiniMax Code daily check-in credits if today's check-in (Beijing time) has not been done yet. You can turn auto check-in off or check in right away on the settings page. This channel uses the sign-in of the MiniMax Code desktop client (OAuth device authorization) rather than an official open API, so MiniMax may change or restrict it at any time. Follow MiniMax's terms of service.

#### MiniMax Code OAuth (international)

**Signed in separately from the China site**: the international site uses `account.minimax.io` and `agent.minimax.io`; its account, credits and credentials are separate from the China site (`account.minimax.cn` / `agent.minimax.cn`) and cannot be exchanged. Choose "MiniMax Code OAuth (international)" under **Settings → AI Provider** and sign in on its own page. The settings page shows the login status, remaining credits and today's check-in, and toggles daily auto check-in independently.

- **Overseas network required**: requests from mainland China to `account.minimax.io` are redirected to the China site, and the resulting credentials do not work on the international API. Use an overseas network or proxy, and make the server use the same route (for example via `HTTPS_PROXY`).
- **Fixed endpoint and default model**: the model endpoint is `https://agent.minimax.io/mavis/api/v1/llm`, and the default model is again `MiniMax-M3.1-Flash`; `DeepSeek-Flash`, `MiniMax-M4`, `MiniMax-M3` and other international models are available, as shown by the model hint on the settings page.
- **Separate configuration**: the international model and auto check-in use `MINIMAX_CODE_GLOBAL_MODEL` and `MINIMAX_CODE_GLOBAL_AUTO_CHECKIN`; the China site keeps `MINIMAX_CODE_MODEL` and `MINIMAX_CODE_AUTO_CHECKIN`. Both credentials live in separate sections of `minimax-code.json` and do not affect each other.

Login, check-in and credit rules are the same as on the China site. This channel also uses the MiniMax Code desktop client's OAuth device authorization rather than an official open API; MiniMax may change or restrict it at any time, so follow its terms of service.

#### SiliconFlow

SiliconFlow is split into China-site and international channels with separate accounts, API keys and endpoints, and different default models.

- **China site (`https://api.siliconflow.cn/v1`)**: after registration and identity verification, free text models are available, including `THUDM/GLM-Z1-9B-0414` (default), `THUDM/GLM-4-9B-0414`, `Qwen/Qwen2.5-7B-Instruct`, `Qwen/Qwen3-8B`, `Qwen/Qwen3.5-4B`, `deepseek-ai/DeepSeek-R1-0528-Qwen3-8B` and `XingChenAGI/Xing4.0-29B`. They accept text only and have fixed rate limits, which suits text-only work such as solving, grading and tagging.
- **Vision on the China site**: the free models cannot see images. For photo recognition and figure redrawing, switch to a paid vision model with the same key, or route image recognition to another channel under **Channel routing**.
- **International (`https://api.siliconflow.com/v1`)**: register separately; new users get a $1 trial credit, then pay as you go. There are no permanently free text models. The default `Qwen/Qwen3-VL-8B-Instruct` accepts images and is inexpensive, so the credit can cover an initial try at recognition and explanations.

Both channels take an API key on the settings page; leaving the base URL and model empty uses the defaults above. Get keys from the [China console](https://cloud.siliconflow.cn/account/ak) and the [international console](https://cloud.siliconflow.com/account/ak). Free-model availability, credit eligibility and rate limits are shown in your SiliconFlow account.

#### Volcengine (free trial)

Every Volcengine account gets a [free inference quota](https://www.volcengine.com/docs/82379/1399514) for each model (500,000 tokens per model, per the official docs). Turn on worry-free trial mode under Activation Management in the Ark console: calls only use the free quota and pause when it is nearly used up, so you are never charged. Choose the **Volcengine (free trial)** channel and enter your Ark API key. To keep going after the quota runs out, verify your identity and switch to the **Volcengine Doubao** channel or the matching plan channel.

#### Thinking level

Reasoning models let you pick a thinking level below the model field under **Settings → AI Provider**. Available options follow the levels reported by the provider's model list or supported by the model family (filtered from None / Minimal / Low / Medium / High / Extra high / Max — for example, Gemini 4 Hydrogen/Neon supports `xhigh`, GLM-5.4 and Kimi K3.1 support `low` / `high` / `max`, and Claude 4.6 / 5+ supports `xhigh` / `max`). Refreshing the list updates the options while keeping the saved level, and **Default (unset)** uses the provider's default behaviour.

Each channel sends the level in its own format: OpenAI / Compatible, Azure and Responses use `reasoning_effort` / `reasoning.effort` (newer OpenAI reasoning models and xAI Grok 4+ automatically send `max_completion_tokens`; Xiaomi MiMo and Meituan LongCat official endpoints send `thinking: { type: "enabled" | "disabled" }`; Tencent TokenHub maps off to `no_think`); Anthropic uses `output_config.effort` (with `thinking: { type: "adaptive" }` on Claude 4.6 / 5+ models); Gemini 2.5 uses `thinkingBudget`, and Gemini 3+ uses `thinkingLevel`. Connection tests and normal calls use the same level; thinking time and tokens count toward the provider's quota, and lower levels usually respond faster.

### 🔊 Cloud voice narration

Animation narration uses the browser's voice by default (free, but stiff). Admins can switch to cloud TTS (natural, just like a real person) under **Settings → AI → Voice narration**:

| Cloud voice | API key | Default model / voice |
| :--- | :--- | :--- |
| MiniMax (M Plan recommended) | Shared with the MiniMax channel | `speech-2.8-hd` / `male-qn-jingying` |
| Qwen (Token Plan recommended) | Shared with the Qwen channel | `qwen-audio-3.0-tts-plus` / `longanlufeng` |
| Zhipu GLM-TTS (GLM Coding Plan recommended) | Shared with the Zhipu GLM channel | `glm-tts` / `xiaochen` |
| StepFun (Step Plan recommended) | Shared with the StepFun channel | `stepaudio-2.5-tts` / `qingniandaxuesheng` |
| Volcengine Doubao Speech (free trial available; resource pack recommended) | Its own Doubao Speech API key | `seed-tts-2.0` / `zh_male_yangguangqingnian_uranus_bigtts` |
| Volcengine Agent Plan (counts toward the plan) | Shared with the Agent Plan channel | `seed-tts-2.0` / `zh_male_yangguangqingnian_uranus_bigtts` |
| OpenAI | Optional; leave empty to use the active OpenAI configuration | `gpt-4o-mini-tts` / `cedar` |

- The default voice is a young male voice that sounds natural, clear and slightly techy, without a broadcast tone. Model, voice and endpoint can be changed; each field links to the provider's docs or voice list, and **Save and preview** saves first and then reads a sample.
- The server normalizes speech to about -15 LUFS and caches it as MP3, so each segment is synthesized once. Turning on narration synthesizes the whole animation at once as a background task, animations with generated voice open with narration on, and existing animations can **Regenerate voice**.
- Synthesized voice is included in data export and import, and the player falls back to the browser's voice if cloud voice fails. Synthesis uses the speech provider's quota and does not count toward the per-user daily AI limit.

See [AI configuration · Cloud voice narration](doc/wiki/en/AI-Configuration-en.md#cloud-voice-narration) in the wiki for each provider's API details.

### Model requirements

The selected model must meet these requirements, or some features will fail or work poorly:

| Requirement | Used by | Notes |
| :--- | :--- | :--- |
| **Image input (multimodal)** | Recognizing photos and screenshots, auto-splitting multi-question photos, AI redrawing figures, regenerating solutions when an original image exists | Text-only models can only be used with text input; image recognition will fail |
| **Accurate SVG code** | Question figures, figures in similar questions and exams, SVG animated explanations | These "images" are SVG code written by the model. **No image-generation model is called** and the model does not need to output images; its geometry and SVG animation (SMIL) skills determine the quality of figures and animations |
| **Long single outputs** | SVG animated explanations, question recognition with figures, splitting multiple questions and more | Every call requests the model's maximum output directly (the official limit for known models, 262144 (256K) for unknown models; if the API rejects it, the limit is read from the error, retried and remembered). Reasoning models count their thinking as output too. With a maximum output below 16K, animated explanations often fail. Relay gateways that pre-charge by `max_tokens` (such as NewAPI) need enough balance to cover the pre-charge |
| **Strict output format** | All AI features | Results are parsed from tags such as `<answer_text>` and `<svg_animation>` or from JSON; a mismatch shows an error saying the AI response format is invalid and the model may be incompatible |
| **Valid LaTeX** | Questions, answers, analyses | Formulas must render in KaTeX; use **Fix LaTeX** on the details page if there are syntax errors |
| **Strong math reasoning** | Solutions, mistake analysis, difficulty stars, mastery estimates | Reasoning (thinking) models work; their thinking output is ignored. If thinking takes long, administrators can raise **AI Analysis Timeout** in **Settings → General** |

## 🔧 Environment variables

The most common variables are below; see the collapsed table and [`.env.example`](.env.example) for the full list. AI settings can also be entered in the web UI after signing in, and those take precedence.

| Variable | Description |
| :--- | :--- |
| `NEXTAUTH_SECRET` | Session encryption secret; required in production. Generate with `openssl rand -base64 32` |
| `NEXTAUTH_URL` | The URL users visit, e.g. `http://your-domain:3000` |
| `DATABASE_URL` | SQLite database path; `file:./dev.db` from source, `file:/app/data/dev.db` in Docker |
| `AI_PROVIDER` | AI provider, `minimax` by default; see the full list for values |
| `<PROVIDER>_API_KEY` | The provider's API key, e.g. `MINIMAX_API_KEY`, `QWEN_API_KEY`, `OPENAI_API_KEY` |
| `TTS_MODE` | How animation narration is voiced, `browser` (browser voice) by default |
| `ALLOW_REGISTRATION` | Whether sign-ups are open, `false` by default |
| `AI_DAILY_LIMIT` | Daily AI actions per regular user, `0` (unlimited) by default |
| `AI_CONCURRENCY_LIMIT` | Concurrent AI calls per model, `5` by default; further calls queue |
| `FIGURE_REVIEW` | AI figure self-check switch, `false` by default; adds one AI call after redrawing |

<details>
<summary><strong>Full list of environment variables</strong></summary>

**Basics**

| Variable | Description | Default | Notes |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Database URL | Source: `file:./dev.db`; Docker: `file:/app/data/dev.db` | SQLite database path |
| `NEXTAUTH_SECRET` | Auth secret | None | Encrypts sessions; required in production. Generate with `openssl rand -base64 32` |
| `NEXTAUTH_URL` | Public URL | None | The URL users visit, e.g. `http://your-domain:3000` |
| `AUTH_TRUST_HOST` | Trust host header | `true` in the Docker image | When `true`, the URL is inferred from the request; suits Docker and reverse proxies |
| `TRUSTED_PROXY_HEADERS` | Trusted proxy IP headers | `x-forwarded-for` | Comma-separated proxy headers, reading the rightmost address. Only `x-forwarded-for` is trusted by default; add `cf-connecting-ip` behind Cloudflare. Empty means all proxy headers are ignored (account limits still apply) |
| `LOG_LEVEL` | Log level | `debug` in development / `info` in production | `trace`, `debug`, `info`, `warn`, `error` or `fatal`; see [LOGGING_GUIDE.md](doc/LOGGING_GUIDE.md) (Chinese) |
| `DEBUG_DB` | SQL logs | `false` | When `true`, logs database queries |
| `HTTP_PROXY` / `HTTPS_PROXY` | Proxy | None | Proxy for requests to AI services |
| `NO_PROXY` / `no_proxy` | Additional proxy exclusions | Always bypass `localhost`, `127.0.0.1`, `[::1]` | Comma-separated hosts such as `ai.lan,example.org:11434`. Lowercase takes precedence. Use `*` to bypass all proxies. |
| `TELEMETRY_DISABLED` | Disable anonymous telemetry | `false` | When `true`, forces local recording, error reporting and forwarding off and makes the settings read-only; suitable for demo sites and restricted networks |
| `UPDATE_CHECK_DISABLED` | Disable update checks | `false` | Set to `true` to disable admin update notifications in the dashboard and About tab (useful for hosted, demo, or air-gapped deployments) |
| `ALLOW_REGISTRATION` | Allow sign-ups | `false` | When `true`, registration is open by default; the switch saved by an admin under **Settings → User Management** takes precedence |
| `AI_DAILY_LIMIT` | Daily AI limit per user | `0` (unlimited) | AI actions each regular user can start per day; admins are not limited. The value saved under **Settings → User Management** takes precedence |
| `AI_CONCURRENCY_LIMIT` | AI concurrency per model | `5` | How many AI calls the same provider, address and model may run at once (1–100). Further calls wait in a queue, avoiding 429 errors from the provider. The value saved under **Settings → User Management** takes precedence |
| `FIGURE_REVIEW` | AI figure self-check | `false` | When `true`, after redrawing a figure the original and result are sent side by side to AI for comparison and correction; adds one AI call with images per figure and takes longer. The switch saved by an admin under **Settings → General** takes precedence |
| `AI_COMPLETION_RETENTION_DAYS` | AI usage detail retention | `180` | Purges expired AiCompletion rows only; AiUsage/AiDailyUsage quota and totals are unaffected; accepts 1–3650 days |
| `TTS_MODE` | How animation narration is voiced | `browser` | `browser` uses the browser's voice; `minimax`, `qwen`, `glm`, `stepfun`, `volcengine`, `volcengine-agent` or `openai` uses a cloud voice with that channel's API key (Doubao Speech uses `VOLCENGINE_TTS_API_KEY`; OpenAI uses the active OpenAI configuration). The value saved under **Settings → AI → Voice narration** takes precedence |

**AI** (settings saved in the web UI take precedence over environment variables)

| Variable | Description | Default | Notes |
| :--- | :--- | :--- | :--- |
| `AI_PROVIDER` | AI provider | `minimax` | `minimax`, `minimax-code`, `minimax-code-global`, `glm`, `deepseek`, `kimi`, `qwen`, `stepfun`, `mimo`, `hunyuan`, `qianfan`, `volcengine`, `volcengine-agent`, `volcengine-coding`, `volcengine-free`, `siliconflow`, `siliconflow-global`, `ollama`, `xai`, `openrouter`, `trustedrouter`, `anthropic`, `azure`, `openai`, `openai-responses` or `gemini` |
| `MINIMAX_API_KEY` / `MINIMAX_BASE_URL` / `MINIMAX_MODEL` | MiniMax | URL `https://api.minimax.cn/v1`, model `DeepSeek-Flash` | URL and model are optional |
| `MINIMAX_CODE_MODEL` | MiniMax Code (China site) model | `MiniMax-M3.1-Flash` | The account signs in from the web settings; no API key needed |
| `MINIMAX_CODE_AUTO_CHECKIN` | MiniMax Code (China site) daily auto check-in | `true` | Set to `false` to turn it off |
| `MINIMAX_CODE_GLOBAL_MODEL` | MiniMax Code (international) model | `MiniMax-M3.1-Flash` | Separate browser sign-in; overseas network required |
| `MINIMAX_CODE_GLOBAL_AUTO_CHECKIN` | MiniMax Code (international) daily auto check-in | `true` | Set to `false` to turn it off |
| `GLM_API_KEY` / `GLM_BASE_URL` / `GLM_MODEL` | Zhipu GLM | URL `https://open.bigmodel.cn/api/paas/v4`, model `glm-5.4` | URL and model are optional |
| `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` | DeepSeek | URL `https://api.deepseek.com`, model `deepseek-flash` | URL and model are optional |
| `KIMI_API_KEY` / `KIMI_BASE_URL` / `KIMI_MODEL` | Kimi | URL `https://api.moonshot.cn/v1`, model `kimi-k3.1-pro` | URL and model are optional |
| `QWEN_API_KEY` / `QWEN_BASE_URL` / `QWEN_MODEL` | Qwen | URL `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` (Model Studio Token Plan), model `qwen4-max` | Pay-as-you-go keys use `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| `STEPFUN_API_KEY` / `STEPFUN_BASE_URL` / `STEPFUN_MODEL` | StepFun | URL `https://api.stepfun.com/step_plan/v1` (Step Plan), model `step-5` | Pay-as-you-go keys use `https://api.stepfun.com/v1`; international `https://api.stepfun.ai/v1` |
| `MIMO_API_KEY` / `MIMO_BASE_URL` / `MIMO_MODEL` | Xiaomi MiMo | URL `https://api.xiaomimimo.com/v1`, model `mimo-v2.6-pro` | Token Plan uses the dashboard endpoint |
| `HUNYUAN_API_KEY` / `HUNYUAN_BASE_URL` / `HUNYUAN_MODEL` | Tencent Hunyuan (TokenHub) | URL `https://tokenhub.tencentmaas.com/v1`, model `hy4` | International `https://tokenhub-intl.tencentmaas.com/v1` |
| `QIANFAN_API_KEY` / `QIANFAN_BASE_URL` / `QIANFAN_MODEL` | Baidu Qianfan (ERNIE) | URL `https://qianfan.baidubce.com/v2`, model `ernie-5.1` | URL and model are optional |
| `VOLCENGINE_API_KEY` / `VOLCENGINE_BASE_URL` / `VOLCENGINE_MODEL` | Volcengine Doubao | URL `https://ark.cn-beijing.volces.com/api/v3`, model `doubao-seed-evolving` | Pay-as-you-go; with an Agent Plan or similar subscription, choose the matching plan channel; international `https://ark.ap-southeast.bytepluses.com/api/v3` |
| `VOLCENGINE_AGENT_API_KEY` / `VOLCENGINE_AGENT_BASE_URL` / `VOLCENGINE_AGENT_MODEL` | Volcengine Agent Plan | URL `https://ark.cn-beijing.volces.com/api/plan/v3`, model `doubao-seed-evolving` | The plan's dedicated API key from the Agent Plan page; the plan includes Doubao speech synthesis |
| `VOLCENGINE_CODING_API_KEY` / `VOLCENGINE_CODING_BASE_URL` / `VOLCENGINE_CODING_MODEL` | Volcengine Coding Plan | URL `https://ark.cn-beijing.volces.com/api/coding/v3`, model `doubao-seed-evolving` | Ark API key; do not change it to `/api/v3` (not counted toward the plan); the plan does not include speech synthesis |
| `VOLCENGINE_FREE_API_KEY` / `VOLCENGINE_FREE_BASE_URL` / `VOLCENGINE_FREE_MODEL` | Volcengine (free trial) | URL `https://ark.cn-beijing.volces.com/api/v3`, model `doubao-seed-evolving` | Free inference quota for new users; with worry-free trial mode on, calls pause when it runs out |
| `SILICONFLOW_API_KEY` / `SILICONFLOW_BASE_URL` / `SILICONFLOW_MODEL` | SiliconFlow (China site) | URL `https://api.siliconflow.cn/v1`, model `THUDM/GLM-Z1-9B-0414` | Free text models after identity verification; vision needs a paid model or another channel |
| `SILICONFLOW_GLOBAL_API_KEY` / `SILICONFLOW_GLOBAL_BASE_URL` / `SILICONFLOW_GLOBAL_MODEL` | SiliconFlow (international) | URL `https://api.siliconflow.com/v1`, model `Qwen/Qwen3-VL-8B-Instruct` | Separate account; $1 credit for new users, then pay-as-you-go |
| `XAI_API_KEY` / `XAI_BASE_URL` / `XAI_MODEL` | xAI Grok | URL `https://api.x.ai/v1`, model `grok-4.7` | URL and model are optional |
| `OPENROUTER_API_KEY` / `OPENROUTER_BASE_URL` / `OPENROUTER_MODEL` | OpenRouter | URL `https://openrouter.ai/api/v1`, model `openrouter/auto` | Supports `openrouter/auto` or any `provider/model` |
| `TRUSTEDROUTER_API_KEY` / `TRUSTEDROUTER_BASE_URL` / `TRUSTEDROUTER_MODEL` | TrustedRouter | URL `https://api.trustedrouter.com/v1`, model `trustedrouter/auto` | Supports `trustedrouter/auto` or any `provider/model` |
| `VOLCENGINE_TTS_API_KEY` | Doubao Speech API key | None | Used when cloud voice is Volcengine Doubao Speech; different from the Volcengine Ark key |
| `ANTHROPIC_API_KEY` | Anthropic API key | None | From the [Claude Console](https://platform.claude.com/) |
| `ANTHROPIC_BASE_URL` | API URL | `https://api.anthropic.com` | For compatible services, use the URL without `/v1` |
| `ANTHROPIC_MODEL` | Model | `claude-sonnet-5-5` | e.g. `claude-opus-5-5`, `claude-haiku-5-5` |
| `AZURE_OPENAI_API_KEY` | Azure API key | None | From the Azure portal |
| `AZURE_OPENAI_ENDPOINT` | Azure endpoint | None | e.g. `https://xxx.openai.azure.com` |
| `AZURE_OPENAI_DEPLOYMENT` | Deployment name | None | The deployment name configured in Azure |
| `AZURE_OPENAI_API_VERSION` | API version | `2024-02-15-preview` | |
| `AZURE_OPENAI_MODEL` | Model name | `gpt-6.2-sol` | Display only |
| `OPENAI_API_KEY` | OpenAI API key | None | From [OpenAI Platform](https://platform.openai.com/api-keys) |
| `OPENAI_BASE_URL` | OpenAI API URL | `https://api.openai.com/v1` | Set to the provider's URL for compatible services |
| `OPENAI_MODEL` | OpenAI model | `gpt-6.2-sol` | For compatible services, use the platform's model ID |
| `OPENAI_RESPONSES_API_KEY` / `OPENAI_RESPONSES_BASE_URL` / `OPENAI_RESPONSES_MODEL` | OpenAI Responses API | URL `https://api.openai.com/v1`, model `gpt-6.2-sol` | Select `AI_PROVIDER=openai-responses`; URL and model are optional |
| `GOOGLE_API_KEY` | Gemini API key | None | From [Google AI Studio](https://aistudio.google.com/apikey) |
| `GEMINI_BASE_URL` | Gemini API URL | Official URL | Usually unchanged |
| `GEMINI_MODEL` | Gemini model | `gemini-4-hydrogen` | e.g. `gemini-4-neon`, `gemini-3.8-flash` |

**Openclaw integration** (optional)

| Variable | Description | Default | Notes |
| :--- | :--- | :--- | :--- |
| `OPENCLAW_API_URL` | Openclaw agent URL | None | URL of your local Openclaw agent |
| `OPENCLAW_API_KEY` | Openclaw API key | None | Used when calling the Openclaw agent |
| `OPENCLAW_TIMEOUT` | Timeout (ms) | `30000` | |
| `OPENCLAW_AUTH_MODE` | Auth mode | `credentials` | `credentials` (username and password) or `apikey` |
| `OPENCLAW_INTEGRATION_API_KEY` | This app's API key | None | Only for `apikey` mode, used by Openclaw to call this app. Generate with `openssl rand -hex 32` |

**MCP server** (optional)

| Variable | Description | Default | Notes |
| :--- | :--- | :--- | :--- |
| `MCP_API_KEY` | MCP integration key | None | External agents send it as `Authorization: Bearer` or `x-api-key`. Generate with `openssl rand -hex 32` |
| `MCP_USER_EMAIL` | MCP default target account | None | Fixes the default account's notebook data; use an email (a username also works), and the account must be enabled |
| `MCP_ALLOWED_EMAILS` | MCP optional account whitelist | None | Comma-separated emails; with it set, tools can pass `account` to switch accounts; empty means default only |

**Media storage (S3-compatible object storage, optional)**

| Variable | Description | Default | Notes |
| :--- | :--- | :--- | :--- |
| `MEDIA_STORAGE_DRIVER` | Media storage driver | `inline` | `inline` (store Base64 data URIs in DB) or `s3` (S3-compatible storage such as OSS, COS, R2, MinIO) |
| `MEDIA_S3_BUCKET` | S3 bucket name | None | Required when `MEDIA_STORAGE_DRIVER=s3` |
| `MEDIA_S3_REGION` | S3 region | None | Required when `MEDIA_STORAGE_DRIVER=s3` |
| `MEDIA_S3_ENDPOINT` | Server-side S3 endpoint | None | Optional internal endpoint for low-cost server uploads/downloads |
| `MEDIA_S3_PUBLIC_ENDPOINT` | Public presigned URL endpoint | Fallback to `MEDIA_S3_ENDPOINT` | Used when generating browser-accessible presigned GET URLs |
| `MEDIA_S3_ACCESS_KEY_ID` | S3 access key ID | None | Required when `MEDIA_STORAGE_DRIVER=s3` |
| `MEDIA_S3_SECRET_ACCESS_KEY` | S3 secret access key | None | Required when `MEDIA_STORAGE_DRIVER=s3` |
| `MEDIA_S3_KEY_PREFIX` | Object key prefix | None | Stored as `<prefix>/<sha256[:2]>/<sha256>.<ext>` |
| `MEDIA_S3_FORCE_PATH_STYLE` | Force path-style addressing | `false` | Set to `true` for MinIO or path-style S3 endpoints |
| `MEDIA_ARCHIVE_COMPRESS` | Archive re-compression | Enabled on `s3`, disabled on `inline` | Compresses archived images to WebP without degrading images sent to AI |
| `MEDIA_ARCHIVE_MAX_LONG_EDGE` | Archive max long edge (px) | `1280` | Never enlarges smaller images |
| `MEDIA_ARCHIVE_WEBP_QUALITY` | Archive WebP quality | `65` | Range `1`–`100`; applied only when smaller than the original |

When adding environment variables, update `.env.example` as well.

</details>

## 📚 More

### PWA (add to home screen)

Add the app to your phone's or tablet's home screen to run it full screen and open it with one tap. Tablets can use it in landscape.

- **iPhone / iPad (Safari)**: tap **Share** at the bottom → **Add to Home Screen**.
- **Android (Chrome)**: tap the **menu** at the top right → **Add to Home screen** or **Install app**. You can also install the [Android app](#option-1-installers-windows--macos--linux--fnos--synology--qnap--android--npm).

When served over HTTPS (or `localhost`), a service worker caches scripts, styles and icons so the app opens faster, and shows an offline page when the network is down. Questions, statistics and other data always come from the server and are not cached offline.

### Screen capture (HTTPS required)

Screen capture requires a secure browser context (HTTPS). When running in Docker or on a LAN, follow the **[HTTPS setup guide](doc/HTTPS_SETUP.md)** (Chinese) to enable the built-in HTTPS support.

### Browser requirements

The app is built on Next.js 16, whose browser engines must be Chrome / Edge 111, Firefox 111 or Safari 16.4 (iOS 16.4) and later. Every browser on iOS, including Chrome, uses the system WebKit engine, so what matters is the iOS version; an old device on iOS 15 or earlier (such as an iPad stuck on iOS 15) may show a blank page or a sign-in button that does nothing, and there is currently no compatibility fallback, so use another phone, tablet or computer to open the same address. `Promise.withResolvers`, used by photo import and scanned-PDF rendering, is polyfilled in the first inline script, so engines below Chrome 119 / Safari 17.4 / Firefox 121 (such as HarmonyOS 4.3 ArkWeb / Chromium 114) can also import normally. See the [FAQ](doc/wiki/en/FAQ-en.md).

### Tech stack

- **Framework**: [Next.js 16](https://nextjs.org/) (App Router) + [React 19](https://react.dev/) + TypeScript
- **Database**: [SQLite](https://www.sqlite.org/) (via [Prisma 5](https://www.prisma.io/))
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) + [Radix UI](https://www.radix-ui.com/) (shadcn/ui-style components)
- **Formulas**: [KaTeX](https://katex.org/) (react-markdown + remark-math)
- **AI**: MiniMax / MiniMax Code (browser sign-in, China and international sites) / Zhipu GLM / DeepSeek / Kimi / Qwen / StepFun / Xiaomi MiMo / Tencent Hunyuan (TokenHub) / Baidu Qianfan (ERNIE) / Volcengine Doubao (including Agent Plan, Coding Plan and a free trial) / SiliconFlow (China site and international) / Ollama / xAI Grok / OpenRouter / TrustedRouter / Anthropic (and compatible APIs) / Azure OpenAI / OpenAI (and compatible APIs) / Google Gemini
- **Auth**: [NextAuth.js v4](https://next-auth.js.org/)
- **Testing**: Vitest (unit, integration), Playwright (E2E)

### Development and testing

```bash
npm run lint                # ESLint (fails on any warning)
npm run test:unit           # Unit tests
npm run test:integration    # Integration tests
npm test                    # All Vitest tests
npm run test:coverage       # Test coverage (fails below the minimum thresholds)
npm run test:e2e            # Isolated app, migrated test database and local AI mock; no real API key
bash scripts/ci.sh          # Full CI (Node.js 22+, Python 3, includes production build)
```

GitHub CI for `main` and pull requests also uses the production Dockerfile to run tests and production builds on native amd64 and arm64 runners, without publishing images. `.dockerignore` keeps the `e2e/support` modules reused by unit tests while excluding browser test cases and test output from the build context.

The E2E launcher copies the app and dependencies into a system temporary directory, applies migrations, creates test accounts and builds the production app. Browser tests use fixed responses from a local AI service, with separate configuration and a temporary SQLite database. Reports are printed at the end. Filter cases with `npm run test:e2e -- --grep E2E-M01`. See the [E2E design and acceptance criteria](doc/E2E_MOCK_AI_TEST_DESIGN.md).

After changing `prisma/schema.prisma`, create a migration with `npx prisma migrate dev --name <name>` and commit it; migrations must be compatible with existing data. See [AGENTS.md](AGENTS.md) for more development conventions.

### Utility scripts

The `scripts/` directory contains maintenance and debugging scripts, for example:

- **Reset a password**: `node scripts/reset-password.js <email> <new-password>`
- **Restore the default admin role**: `node scripts/seed-admin.js` (only restores the admin role and re-enables an existing `admin@localhost`; when no admin exists, restarting the server prints a new setup link in the log)
- **Rebuild system knowledge points**: `npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/rebuild-system-tags.ts` (keeps custom tags and question links; back up before running in production)
- **Import PEP curriculum knowledge points**: the command-line equivalent of **Settings → User Management → PEP Curriculum Knowledge Points**. Download [topics.json](https://raw.githubusercontent.com/xiaoyang111222/cn-math-taxonomy/HEAD/data/topics.json) to `scripts/data/cn-math-taxonomy-topics.json`, then run `npx tsx scripts/seed-cnm-tags.ts` (or pass the file path as an argument; imported incrementally as a separate `cnm` tag system without touching the built-in system or existing questions; safe to repeat).
- **Inspect the database**: `node scripts/check-db-users.js`, `node scripts/check-db-data.js`

### Documentation

For usage, deployment and FAQ, see the [Wiki in English](https://github.com/margrop/wrong-notebook/wiki/Home-en) (also available in [Chinese](https://github.com/margrop/wrong-notebook/wiki)). The topic documents below are mostly written in Simplified Chinese.

| Document | Content |
| :--- | :--- |
| [INSTALL_PACKAGES.md](doc/INSTALL_PACKAGES.md) | npm, desktop, fnOS, Synology/QNAP packages and Android packages and builds |
| [HTTPS_SETUP.md](doc/HTTPS_SETUP.md) | HTTPS setup (needed for screen capture) |
| [TIME_ZONE.md](doc/TIME_ZONE.md) | Application time zone |
| [LOGGING_GUIDE.md](doc/LOGGING_GUIDE.md) | Logging |
| [MARKDOWN_GUIDE.md](doc/MARKDOWN_GUIDE.md) | Markdown and formulas |
| [TABLE_RECOGNITION.md](doc/TABLE_RECOGNITION.md) | Table recognition |
| [PROJECT_OVERVIEW.md](doc/PROJECT_OVERVIEW.md), [operational_flow.md](doc/operational_flow.md) | Project structure and workflows (partly predates features added in this repository) |
| [release-guide.md](doc/release-guide.md) | Releasing |
| [BRANCH_WORKFLOW.md](doc/BRANCH_WORKFLOW.md) | Public mainline and pre-push checks |
| [setup-wsl-network.md](doc/setup-wsl-network.md) | WSL networking |
| [FORK_EXTENSION_POINTS.md](doc/FORK_EXTENSION_POINTS.md) | Server extension points (`AI_ACCOUNT_EXTENSION`, `APP_SHELL_EXTENSION`, and header identity switcher reuse) |

## 💬 Community and contributing

To ask questions, share how you use the app or suggest ideas, join the QQ group **964325781** (conversations are mainly in Chinese), or scan the QR code below with QQ. Please still report bugs and feature requests in [Issues](https://github.com/margrop/wrong-notebook/issues) so they can be tracked. Before posting screenshots, hide your child's name, school, account details and server addresses.

<img src="doc/images/qq-group.webp" alt="QR code for the wrong-notebook QQ user group, group number 964325781" width="240">

You can also follow the author on X at [@MargropMe](https://x.com/MargropMe) for updates or to send a message.

Issues and pull requests are welcome. Please read the [contributing guide](CONTRIBUTING.md) (Chinese) and the [code of conduct](CODE_OF_CONDUCT.md). For questions and bug reports, see [getting help](SUPPORT.md). Report security vulnerabilities privately as described in the [security policy](SECURITY.md). See the [changelog](CHANGELOG.md) (Chinese) for changes in each stable release.

## 🙏 Acknowledgments

Thank you to everyone who has contributed pull requests, reported bugs, suggested features, or shared feedback!

<a href="https://github.com/margrop/wrong-notebook/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=margrop/wrong-notebook" alt="PonyNote code contributors">
</a>

See [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md) for the full list of code contributors and issue reporters.

## ☕ Support the project

If PonyNote saves you time organizing and reviewing mistakes, you can use Alipay to buy the author a coffee or help pay for the tokens used to test how different AI models recognize and solve questions. Thanks for your support!

<a href="doc/images/alipay-support.png"><img src="doc/images/alipay-support.png" alt="Alipay QR code for voluntary support of PonyNote" width="320"></a>

On a phone, open the full image and save it, then select it from your photo album in Alipay's scanner.

Anonymous support is welcome. If you'd like to be thanked by name, message me privately through the QQ group above with the name you'd like displayed. Starring the project or reporting a specific problem in [Issues](https://github.com/margrop/wrong-notebook/issues) helps too.

## 📄 License

[MIT License](LICENSE)

The [heic-to](https://github.com/hoppergee/heic-to) 1.6.6 converter, loaded on demand when the browser cannot decode HEIC/HEIF photos itself, and the libheif and libde265 libraries it contains are licensed under LGPL-3.0; the Emscripten runtime code is dual-licensed under MIT and NCSA. The third-party notice, full license texts and links to the corresponding source and build instructions are in [`public/third-party-licenses/heic-to/`](public/third-party-licenses/heic-to/NOTICE.txt). This directory ships with the Docker image and every install package, and signed-in users can also open `/third-party-licenses/heic-to/NOTICE.txt` in the app.

© 2026 margrop · Part of PonyToolbox (小马工具箱). This project extends [wttwins/wrong-notebook](https://github.com/wttwins/wrong-notebook); copyright in the original code remains with its author.
