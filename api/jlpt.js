// Thi thử JLPT: đề + đáp án nằm trong data/de-thi/<level>/<slug>.json (chỉ đọc).
// Đáp án KHÔNG bao giờ gửi xuống trình duyệt trước khi nộp; server tự chấm.
const fs = require('fs');
const path = require('path');

const TEST_ROOT = path.join(__dirname, '../data/de-thi');
const LEVELS = ['n5', 'n4', 'n3', 'n2', 'n1'];
const SLUG_RE = /^[a-z0-9-]{1,40}$/;

const cache = {};

function pick(obj, lang) {
    if (!obj || typeof obj !== 'object') return obj || '';
    return obj[lang] || obj.vi || obj.en || obj.ja || '';
}

function loadTest(level, slug) {
    if (!LEVELS.includes(level) || !SLUG_RE.test(slug)) return null;
    const key = level + '/' + slug;
    if (cache[key] === undefined) {
        try {
            const raw = fs.readFileSync(path.join(TEST_ROOT, level, slug + '.json'), 'utf-8');
            const test = JSON.parse(raw);
            // Đánh số câu liên tục toàn đề (1, 2, 3...) như đề thật
            let n = 0;
            test._index = {};
            (test.sections || []).forEach(sec => (sec.mondai || []).forEach(m => (m.questions || []).forEach(q => {
                q.no = ++n;
                test._index[q.id] = { q, mondai: m, section: sec };
            })));
            test._total = n;
            test.level = level;
            test.slug = slug;
            cache[key] = test;
        } catch (e) {
            cache[key] = null;
        }
    }
    return cache[key];
}

// Danh sách đề theo từng cấp (cho trang /thi-thu)
function listTests(lang) {
    const out = {};
    LEVELS.forEach(level => {
        let files = [];
        try { files = fs.readdirSync(path.join(TEST_ROOT, level)); } catch (e) { files = []; }
        out[level] = files
            .filter(f => /\.json$/.test(f))
            .map(f => f.replace(/\.json$/, ''))
            .filter(slug => SLUG_RE.test(slug))
            .sort()
            .map(slug => loadTest(level, slug))
            .filter(Boolean)
            .map(t => ({
                level, slug: t.slug,
                title: pick(t.title, lang),
                description: pick(t.description, lang),
                timeLimitMin: t.timeLimitMin || 0,
                questionCount: t._total,
                sections: (t.sections || []).map(s => pick(s.title, lang))
            }));
    });
    return out;
}

// Bản đề gửi xuống trình duyệt: bỏ answer / explanation / cardRef
function publicTest(test, lang) {
    return {
        level: test.level,
        slug: test.slug,
        title: pick(test.title, lang),
        timeLimitMin: test.timeLimitMin || 0,
        total: test._total,
        sections: (test.sections || []).map(sec => ({
            id: sec.id,
            title: pick(sec.title, lang),
            titleJa: (sec.title && sec.title.ja) || '',
            mondai: (sec.mondai || []).map(m => ({
                no: m.no,
                type: m.type,
                instruction: m.instruction || '',
                passage: m.passage || '',
                questions: (m.questions || []).map(q => ({
                    id: q.id, no: q.no, prompt: q.prompt || '', options: q.options || []
                }))
            }))
        }))
    };
}

function cleanChoice(v) {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : null;
}

// Chấm 1 câu (chế độ luyện tập: xem đáp án ngay sau khi chọn)
function checkOne(test, qid, choice, lang) {
    const hit = test._index[qid];
    if (!hit) return null;
    const c = cleanChoice(choice);
    return {
        id: qid,
        chosen: c,
        answer: hit.q.answer,
        correct: c === hit.q.answer,
        explanation: pick(hit.q.explanation, lang)
    };
}

// Chấm cả bài
function grade(test, answers, lang) {
    answers = (answers && typeof answers === 'object') ? answers : {};
    const scoring = test.scoring || {};
    const scaledMax = scoring.scaledMax || 100;
    let correct = 0, answered = 0;
    const review = [];
    const sections = (test.sections || []).map(sec => {
        let sCorrect = 0, sTotal = 0;
        const mondai = (sec.mondai || []).map(m => {
            let mCorrect = 0;
            (m.questions || []).forEach(q => {
                const c = cleanChoice(answers[q.id]);
                const ok = c === q.answer;
                if (c !== null) answered++;
                if (ok) { mCorrect++; correct++; }
                review.push({ id: q.id, chosen: c, answer: q.answer, correct: ok, explanation: pick(q.explanation, lang) });
            });
            sCorrect += mCorrect;
            sTotal += (m.questions || []).length;
            return { no: m.no, type: m.type, correct: mCorrect, total: (m.questions || []).length };
        });
        return { id: sec.id, title: pick(sec.title, lang), correct: sCorrect, total: sTotal, mondai };
    });
    const total = test._total || 1;
    const score = Math.round(correct / total * scaledMax);
    return {
        correct, total, answered,
        score, scaledMax,
        minScore: scoring.minScore || 0,
        passScore: scoring.passScore || 0,
        passed: score >= (scoring.passScore || 0) && score >= (scoring.minScore || 0),
        sections,
        review
    };
}

module.exports = { LEVELS, loadTest, listTests, publicTest, checkOne, grade };
