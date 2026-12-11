# quizlet-app

Express 4 + EJS app for JLPT study (flashcards, quiz, mock tests), deployed on Vercel (`api/server.js` exports the app, read-only filesystem). Supabase for auth/progress. UI strings go through `t()` / `T()` with keys in `api/i18n.js` (vi + en). The owner talks in Vietnamese — reply in Vietnamese.

## Mock tests (thi thử JLPT)

Code: `api/jlpt.js` (load, strip answers, grade), routes in `api/server.js` (`/thi-thu`, `/thi-thu/:level/:slug`, `POST /api/thi-thu/:level/:slug/check|submit`, `DELETE /api/thi-thu/:level/:slug/history`), score history `api/testHistory.js`, views `views/tests.ejs` + `views/test.ejs`, styles at the end of `public/style.css`.
Score history: logged-in users → Supabase table `user_test_results` (one row per submit, written only by the server from its own grading on `/submit`; RLS on, select-own policy, no client writes). Logged-out users → browser localStorage `jlptHistory` (not migrated on login). Shown on the test start screen, result screen (vs. last attempt) and list cards. "Redo missed questions" rounds are never saved. Answers never reach the browser before grading.

### Adding a test = 1 JSON file (+ images). No code change needed.

- Test file: `data/de-thi/<level>/<slug>.json` — it appears in `/thi-thu` automatically. Slug: `[a-z0-9-]`, e.g. `de-02`, `de-2025-12`.
- Images: `public/de-thi/<level>/<slug>/<name>.png`, referenced as `/de-thi/<level>/<slug>/<name>.png`. Never hotlink external URLs — download/crop into `public/`. Don't put answers in file names.
- Reference examples: `data/de-thi/n3/de-01.json` (self-written, with charts), `data/de-thi/n2/de-2025-12.json` (transcribed from a real PDF, with furigana + image).

### JSON shape

```jsonc
{
  "id": "n2-de-2025-12", "level": "n2",
  "title": { "vi": "...", "en": "..." }, "description": { "vi": "...", "en": "..." },
  "timeLimitMin": 105,
  "scoring": { "passScore": 60, "groups": [
    { "id": "gengo",  "title": {"ja":"言語知識（文字・語彙・文法）","vi":"Kiến thức ngôn ngữ","en":"Language knowledge"}, "scaledMax": 60, "minScore": 19, "sections": ["moji-goi","bunpou"] },
    { "id": "dokkai", "title": {"ja":"読解","vi":"Đọc hiểu","en":"Reading"}, "scaledMax": 60, "minScore": 19, "sections": ["dokkai"] } ] },
  "sections": [
    { "id": "moji-goi", "title": {"ja":"文字・語彙","vi":"...","en":"..."}, "mondai": [ ... ] },
    { "id": "bunpou", ... }, { "id": "dokkai", ... } ]
}
```
- passScore without listening = real pass mark scaled to 120 (N1 100/180→67, N2 90→60, N3 95→63, N4 90/180→60, N5 80/180→53; N4/N5 real tests merge vocab+grammar+reading into one 0–120 section — adjust groups accordingly).
- Real time limits (言語知識+読解): N1 110, N2 105, N3 30+70, N4 25+55, N5 20+40.
- Per-part timing (exam mode, opt-out checkbox on the start screen): N3/N4/N5 tests whose first section is `moji-goi` and whose `timeLimitMin` equals the real total are split automatically into 文字・語彙 then 文法・読解 (`timeParts()` in `api/jlpt.js`); an ended part is locked, leftover time doesn't carry over. Override with `"timeParts": [{"sections":["moji-goi"],"min":30},{"sections":["bunpou","dokkai"],"min":70}]` (every section in exactly one part, else ignored).

Mondai (normal): `{ "no": 1, "type": "kanji-reading", "instruction": "<exact text>", "questions": [...] }`
Mondai with a shared passage blanks (文章の文法): add `"passage": "...{{q48}}..."` (paragraphs separated by `\n`), each blank question has `"prompt": ""`.
Reading mondai: `"passages": [ { "content": [blocks], "questions": [...] } ]` (one passage per text; the app labels (1)(2)… when >1).
Blocks: `{"type":"text","text":"..."}` (paragraphs by `\n`), `{"type":"heading","text":"A"}`, `{"type":"note","text":"（注1） ...\n（注2） ..."}`, `{"type":"image","src":"/de-thi/...","alt":"..."}`, `{"type":"table","head":[...],"rows":[[...]]}`, `{"type":"chart","kind":"bar","title":"...","unit":"%","data":[{"label":"...","value":47}]}`.

Question: `{ "id": "q12", "prompt": "...", "options": ["...","...","...","..."], "answer": 0-3, "explanation": {"vi":"...","en":"..."} }`
- `answer` is 0-based (answer key "3" → 2). Use ids `q<real question number>`; the app numbers questions consecutively across the test, so include every question in order and numbers match the paper.
- N3/N4/N5 papers restart numbering at 文法 (読解 continues it): put `"numberFrom": 1` on the `bunpou` section; ids `q<n>` for moji-goi and `g<n>` for bunpou + dokkai (e.g. `data/de-thi/n3/de-2025-12.json`).
- Markup in any text: `[[underlined]]`, `{漢字|かんじ}` furigana (adjacent per-kanji groups are merged automatically), `（　　）` blank, sentence-order blanks `___` and `_★_` (exactly 4 per ★ question).
- 問題 usage type: prompt = only the target word; options = 4 sentences.

Types (labels in `api/i18n.js` as `test.type.<type>`, add vi+en if you introduce a new one): kanji-reading, orthography, word-formation, context, paraphrase, usage, grammar-form, sentence-order, text-grammar, reading-short, reading-mid, reading-long, integrated (A/B), info-search.

### Workflow when the owner gives a PDF + answer key image

1. Owner's rule: **content must be exactly as in the PDF** — don't fix typos or rephrase (mention typos found, keep them). Skip listening (聴解) unless asked. Only explanations (vi + en) are written by us.
2. Read the PDF with PyMuPDF installed into the scratchpad (`python -m pip install --target <scratchpad>/pylib pymupdf`, then `PYTHONPATH=<scratchpad>/pylib`): dump text per page to a UTF-8 file and render pages to PNG (dpi ~110) to check underlines/furigana/paragraphs (extracted text has stray furigana lines and extra spaces after half-width chars — remove those spaces).
3. Reading pages that need a picture (tables, flyers, notices): crop from the PDF with `page.get_pixmap(dpi=170, clip=pymupdf.Rect(...), colorspace=pymupdf.csGRAY)` into `public/de-thi/<level>/<slug>/`, then shrink it (Pillow, also installed into the scratchpad `pylib`): `Image.open(f).convert('L').quantize(16).save(f, optimize=True)` — keeps `.png`, looks identical for black-on-white scans, ~1/3 the size (≈100 KB per page). View it to confirm.
4. Splitting work: one agent for 文字・語彙・文法, one for 読解, each writing JSON to the scratchpad with the answer key given explicitly; then merge with a node script.
5. Verify: load with `require('./api/jlpt').loadTest(level, slug)`, grade the full answer key → must be N/N and `q.id === 'q' + q.no` for all; run the app locally (dummy SUPABASE_* env vars, `app.listen`) and screenshot with headless Edge (desktop 1100–1280px, tablet 768px, phone 360–390px, light + dark).
6. Warn once that real JLPT tests are copyrighted and the site is public. Commit/push only when the owner says ok.

## Posts (bài viết, `/bai-viet`)

Code: `api/posts.js` (reads Supabase table `public.posts` with the service role, 1-min cache, cleans `body_html` with sanitize-html), routes `/bai-viet` + `/bai-viet/:slug` in `api/server.js`, views `views/posts.ejs` + `views/post.ejs`, styles `.post-*` / `.post-body` at the end of `public/style.css`. Posts live only in the database: no code change and no commit is needed to add one.

Table columns: `slug` (unique, `^[a-z0-9-]+$`), `title`, `title_en`, `excerpt`, `excerpt_en`, `body_html`, `body_html_en` (null → vi body is shown in EN mode), `cover_image`, `tags text[]`, `published bool`, `published_at`, `created_at`, `updated_at` (trigger). RLS: select only where `published = true`; nobody writes from the browser.

Comments: table `public.post_comments` (`post_id`→posts, `user_id`→auth.users, both on delete cascade; `parent_id` = one level of replies — a reply to a reply is attached to the top comment; `author_name` set by the server from Google name or the email part before `@`, never the full email; `body` plain text ≤ 2000, rendered with `textContent`; `is_hidden` = owner hides spam in Table Editor). Code `api/comments.js`; `POST /api/bai-viet/:slug/comments` and `DELETE /api/post-comments/:id` (own comments only) behind `requireAuth`; max 3 comments/minute/user (counted in the DB). The list is rendered client-side in `views/post.ejs` from JSON embedded with `<` escaped.

Comment attachments (max 1 per comment, body may then be empty): `attachment_type` gif|image, `attachment_url`, `attachment_path` (images only), `attachment_width/height`. **GIF**: `api/gifs.js` proxies GIPHY (env `GIPHY_API_KEY`; without it the GIF button is hidden), `GET /api/gif-search?q=&offset=` (logged-in only, rating pg-13); on save the server re-fetches the GIF by id and only accepts https `media*.giphy.com` URLs — never trust a URL from the browser. GIFs are hotlinked from GIPHY (required by GIPHY; the "no hotlinking" rule is for test images) and the picker must show "Powered by GIPHY". **Images**: Storage bucket `comment-images` (public read, 5 MB, jpeg/png/webp/gif); the browser shrinks to ≤1600px WebP/JPEG (GIF kept as-is), gets a one-time signed upload URL from `POST /api/comment-uploads` (path `<user_id>/<random>.<ext>`, max 10 tickets/10 min/user in memory), PUTs the file straight to Storage (avoids Vercel's ~4.5 MB body limit), and the server verifies folder/size/type before saving. Deleting a comment removes its file and its replies' files. Local testing: puppeteer-core (installed in the scratchpad, never in the project) driving Edge; stub `supabaseAdmin`/`supabaseClient` via `require.cache`, the test user id must be a UUID.

### When the owner says "tạo post về …" (write a post about …)

1. Write the post in **Vietnamese** (natural, friendly, for Vietnamese JLPT learners); also fill `title_en` + `excerpt_en`; leave `body_html_en` out unless asked. Slug = Vietnamese title without accents, `a-z0-9-`. Tags: lowercase slugs, reuse existing ones (`ngu-phap`, `tu-vung`, `giao-tiep`, `tieng-long`, `kanji`, `n1`…`n5`).
2. Output = one `insert into public.posts (slug, title, title_en, excerpt, excerpt_en, tags, published, published_at, body_html) values (..., true, now(), $html$ … $html$);`. Wrap the body in `$html$…$html$` (dollar quoting: no `'` escaping inside); in the other string values escape `'` as `''`.
3. Body = HTML **fragment** only (no `<html>/<head>/<style>`, no `style=`/`on*=`/`data-*` attributes — they're stripped; the page CSS styles plain tags, light + dark). Usable: `h2` (sections), `h3`, `p`, `ul/ol/li`, `table/thead/tbody/tr/th/td` (`colspan`), `blockquote` (notes/warnings), `strong/em/mark/del` (`<del>` for wrong forms), `code`, `br`, `sub/sup`, `ruby/rt`, `img` (local `/posts/<slug>/…` or Supabase Storage, never hotlinked), `figure/figcaption`, `details/summary` (quiz answers), YouTube `iframe`.
4. Style used so far (keep consistent): short intro `<p>` → summary table → one `h2` per point (form table, `<ul>` examples with `<span lang="ja">日本語</span><br>Vietnamese translation`, `<blockquote>` with **Lưu ý**) → common mistakes (`<del>` → correct) → `h2` Luyện tập with 4–5 `<details><summary>question</summary><p>answer + why</p></details>`. Wrap every Japanese phrase in `<span lang="ja">` (gets the JP font). Tables: ≤ 3 columns where possible (4 is cramped on phones). Japanese must be natural and correct; for slang, mark dated words (*hơi cũ*) and warn it's casual-only.
5. Save to the scratchpad as `post-<slug>.sql`, run `node scripts/check-post.js <file>` (must print OK: one `$html$` pair, sanitizer drops nothing), then give the owner the full SQL in a ```sql block + the URL `/bai-viet/<slug>`. Changes appear on the site within ~1 min (cache).
6. Edit later: `update public.posts set body_html = $html$ … $html$ where slug = '<slug>';` Unpublish: `set published = false`.

## PWA / offline

`public/manifest.webmanifest`, icons in `public/icons/`, service worker `public/sw.js` (registered by `views/_pwa.ejs`, included in every page's `<head>`; `index.ejs` includes it only when `isHome`, since it is also the navbar partial). Pages: network-first, cached only for `/`, `/quizlet/`, `/quiz/`, `/thi-thu`, `/bai-viet`, `/dashboard`, fallback `public/offline.html`; never caches `/api`, auth or non-GET; `POST /logout` clears the pages cache. Bump `VERSION` in `sw.js` to drop all caches. Logged-in flashcard progress goes through a localStorage outbox (`progressOutbox:<user id>` in `views/quizlet.ejs`, last action per card) and syncs on `online` / next load. New page view → add `<%- include('_pwa.ejs') %>` after the stylesheet link.

Own CSS/JS links are versioned by content hash: write `<%= asset('style.css') %>` (never a bare `/style.css`), so new HTML never runs with a stale cached file; the service worker serves `?v=` assets cache-first and drops older versions of the same path. A new own CSS/JS file in `public/` → add its name to the `ASSET_V` list in `api/server.js` and link it with `asset()`.

## Profile (`/ho-so`)

Code `api/account.js` (routes in `api/server.js`: `GET /ho-so`, `POST /api/profile` {display_name, target_level}, `POST|DELETE /api/profile/avatar`, `POST /api/profile/password` {current, password}), view `views/profile.ejs`, styles `.pf-*`. Fields live in Supabase auth `user_metadata` under OWN keys (`display_name`, `target_level`, `profile_avatar_url`, `profile_avatar_path`) because Google sign-in overwrites `full_name` / `avatar_url` / `picture`. `displayName(user)` / `avatarUrl(user)` (also `app.locals`) are the single source for the navbar, comments' `author_name`, `window.USER_NAME` (certificate). Avatar: the browser crops a 256px square WebP/JPEG and posts a data URL; the server sniffs the bytes, caps 200 KB, uploads to the public Storage bucket `avatars` (schema.sql section 8) as `<user id>/<random>.<ext>` and deletes the previous file. Password change only for `email` provider accounts and only after the current password checks out (`signInWithPassword`); Google-only accounts see a note instead. After each change the auth user cache entry is dropped (`forgetUser`). The Dashboard target-level buttons also save `target_level`.

## Daily goal / study calendar

`window.StudyLog` (script near the top of `views/index.ejs`, so every page has it) counts cards studied per local day: only flashcards marked Learned (`countStudied`/`knownDelta` in `views/quizlet.ejs`; changing a card back to Not learned in the same session or undo subtracts) and correct quiz answers (`views/quiz.ejs`). localStorage `studyLog:<user id|guest>` = `{ 'YYYY-MM-DD': n }`, goal in `dailyGoal` (10/20/30/50/100, default 20). Logged in: unsent counts in `studyLogPending:<id>`, sent batched to `POST /api/study-log {day, add}` → Supabase RPC `add_study_log` on table `user_study_log` (schema.sql section 7, service role only); server counts are merged back with max (`GET /api/study-log`, and embedded in `/dashboard`). UI: goal ring + menu in the navbar (`.nav-goal`), ring around the floating ☰ on phones, toast + confetti on `studylog:goal`, 53-week heatmap `#study-cal` on the Dashboard; the streak there uses the same log (old `studyDates` key is read as history only).

Completion certificate: `public/certificate.js` (`Certificate.offer({type, level, count, celebrate})`). Shown after the level-complete confetti in `views/quizlet.ejs` (all cards of a deck learned) and from the "📄 Get certificate" button on finished vocab/grammar badges on the Dashboard. Draws the certificate on a canvas with the site fonts (Vietnamese + Japanese) and wraps the JPEG in a hand-written one-page A4 PDF; no library, nothing sent to the server. Name defaults to `window.USER_NAME` (set in `index.ejs`) or the last name typed (`certName`).

## Dependencies / deploy

Vercel turns **every file in `api/` into its own function** and serves it at `/api/<file name>` before the rewrite to `api/server.js`. A route whose path equals a module name (e.g. `/api/gifs` with `api/gifs.js`) crashes with 500 FUNCTION_INVOCATION_FAILED on Vercel but works locally. Never name a route `/api/<existing module>`; check with `ls api/`.


`package-lock.json` is gitignored, so Vercel installs the newest versions matching `package.json`, and the Vercel Node runtime can't `require()` ESM-only packages (local Node 22 can, which hides the bug). Pin new deps to an exact CommonJS-compatible version and check with `node --no-experimental-require-module -e "require('./api/server')"` (dummy `SUPABASE_*` env vars) before pushing.
