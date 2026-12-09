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

Mondai (normal): `{ "no": 1, "type": "kanji-reading", "instruction": "<exact text>", "questions": [...] }`
Mondai with a shared passage blanks (文章の文法): add `"passage": "...{{q48}}..."` (paragraphs separated by `\n`), each blank question has `"prompt": ""`.
Reading mondai: `"passages": [ { "content": [blocks], "questions": [...] } ]` (one passage per text; the app labels (1)(2)… when >1).
Blocks: `{"type":"text","text":"..."}` (paragraphs by `\n`), `{"type":"heading","text":"A"}`, `{"type":"note","text":"（注1） ...\n（注2） ..."}`, `{"type":"image","src":"/de-thi/...","alt":"..."}`, `{"type":"table","head":[...],"rows":[[...]]}`, `{"type":"chart","kind":"bar","title":"...","unit":"%","data":[{"label":"...","value":47}]}`.

Question: `{ "id": "q12", "prompt": "...", "options": ["...","...","...","..."], "answer": 0-3, "explanation": {"vi":"...","en":"..."} }`
- `answer` is 0-based (answer key "3" → 2). Use ids `q<real question number>`; the app numbers questions consecutively across the test, so include every question in order and numbers match the paper.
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
