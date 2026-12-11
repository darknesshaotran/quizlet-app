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
            // Bài đọc: mondai có "passages" (mỗi đoạn có câu hỏi riêng) -> gộp thành m.questions, ghi nhớ q._p
            (test.sections || []).forEach(sec => (sec.mondai || []).forEach(m => {
                if (Array.isArray(m.passages)) {
                    m.questions = [];
                    m.passages.forEach((ps, pi) => (ps.questions || []).forEach(q => { q._p = pi; m.questions.push(q); }));
                }
            }));
            // section.numberFrom: đánh số lại như đề thật (N3–N5: phần 文法 bắt đầu lại từ 1)
            let n = 0, total = 0;
            test._index = {};
            (test.sections || []).forEach(sec => {
                if (Number.isInteger(sec.numberFrom)) n = sec.numberFrom - 1;
                (sec.mondai || []).forEach(m => (m.questions || []).forEach(q => {
                    q.no = ++n;
                    total++;
                    test._index[q.id] = { q, mondai: m, section: sec };
                }));
            });
            test._total = total;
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
            .sort().reverse() // đề mới nhất lên đầu
            .map(slug => loadTest(level, slug))
            .filter(Boolean)
            .map(t => ({
                level, slug: t.slug,
                title: pick(t.title, lang),
                description: pick(t.description, lang),
                timeLimitMin: t.timeLimitMin || 0,
                questionCount: t._total,
                passScore: (t.scoring && t.scoring.passScore) || 0,
                sections: (t.sections || []).map(s => pick(s.title, lang))
            }));
    });
    return out;
}

// Khối nội dung bài đọc: chỉ giữ các trường cần để vẽ (đoạn văn, tiêu đề, ghi chú, ảnh, bảng, biểu đồ)
const BLOCK_TYPES = ['heading', 'text', 'note', 'image', 'table', 'chart'];
function publicBlocks(blocks) {
    if (typeof blocks === 'string') blocks = [{ type: 'text', text: blocks }];
    return (Array.isArray(blocks) ? blocks : []).filter(b => b && BLOCK_TYPES.includes(b.type)).map(b => ({
        type: b.type,
        text: b.text || '',
        src: b.src || '',
        alt: b.alt || '',
        caption: b.caption || '',
        head: Array.isArray(b.head) ? b.head : [],
        rows: Array.isArray(b.rows) ? b.rows : [],
        title: b.title || '',
        unit: b.unit || '',
        data: Array.isArray(b.data) ? b.data.map(d => ({ label: String(d.label || ''), value: Number(d.value) || 0 })) : []
    }));
}

// Giờ thi từng phần như đề thật. N3–N5 thi 2 tiết riêng: 言語知識（文字・語彙） rồi 言語知識（文法）・読解;
// N1/N2 thi chung 1 tiết nên không chia.
// - Đề có "timeParts": [{ "sections": ["moji-goi"], "min": 30 }, ...] -> dùng đúng như vậy.
// - Không có: N3/N4/N5 có phần moji-goi + phần khác và timeLimitMin = tổng giờ thật -> tự chia theo giờ thật.
// Trả về null nếu không chia (đồng hồ chung timeLimitMin như cũ).
const DEFAULT_PART_MIN = { n3: [30, 70], n4: [25, 55], n5: [20, 40] };
function timeParts(test) {
    const ids = (test.sections || []).map(s => s.id);
    let parts = null;
    if (Array.isArray(test.timeParts)) {
        parts = test.timeParts.map(p => ({ sections: (p.sections || []).filter(id => ids.includes(id)), min: +p.min || 0 }));
    } else {
        const d = DEFAULT_PART_MIN[test.level];
        if (d && ids[0] === 'moji-goi' && ids.length > 1 && test.timeLimitMin === d[0] + d[1]) {
            parts = [{ sections: ['moji-goi'], min: d[0] }, { sections: ids.slice(1), min: d[1] }];
        }
    }
    if (!parts || parts.length < 2) return null;
    const covered = [].concat(...parts.map(p => p.sections));
    // Mỗi phần phải có giờ và có phần thi; mọi phần thi phải thuộc đúng 1 tiết — sai thì bỏ, dùng đồng hồ chung
    if (parts.some(p => p.min <= 0 || !p.sections.length) || covered.length !== ids.length ||
        ids.some(id => !covered.includes(id))) return null;
    return parts.map(p => ({
        sections: p.sections,
        min: p.min,
        // Tên tiết thi: tên tiếng Nhật các phần thi, nối bằng ・ (文字・語彙 / 文法・読解)
        titleJa: p.sections.map(id => {
            const sec = test.sections.find(s => s.id === id);
            return (sec && sec.title && sec.title.ja) || id;
        }).join('・')
    }));
}

// Bản đề gửi xuống trình duyệt: bỏ answer / explanation / cardRef
function publicTest(test, lang) {
    return {
        level: test.level,
        slug: test.slug,
        title: pick(test.title, lang),
        timeLimitMin: test.timeLimitMin || 0,
        timeParts: timeParts(test),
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
                passages: Array.isArray(m.passages) ? m.passages.map(ps => ({ content: publicBlocks(ps.content) })) : null,
                questions: (m.questions || []).map(q => ({
                    id: q.id, no: q.no, prompt: q.prompt || '', options: q.options || [],
                    p: q._p === undefined ? null : q._p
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
    const scaledMax = scoring.scaledMax || 60;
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
    // Nhóm tính điểm như đề thật (言語知識 0–60, 読解 0–60...). Không khai báo thì cả đề là 1 nhóm.
    const groupDefs = Array.isArray(scoring.groups) && scoring.groups.length ? scoring.groups
        : [{ id: 'all', title: test.title, scaledMax, minScore: scoring.minScore || 0, sections: sections.map(s => s.id) }];
    const groups = groupDefs.map(g => {
        const secs = sections.filter(s => (g.sections || []).includes(s.id));
        const gc = secs.reduce((a, s) => a + s.correct, 0);
        const gt = secs.reduce((a, s) => a + s.total, 0);
        const max = g.scaledMax || 60;
        const sc = gt ? Math.round(gc / gt * max) : 0;
        return { id: g.id, title: pick(g.title, lang), correct: gc, total: gt, score: sc, scaledMax: max,
                 minScore: g.minScore || 0, belowMin: sc < (g.minScore || 0) };
    });
    const score = groups.reduce((a, g) => a + g.score, 0);
    const passScore = scoring.passScore || 0;
    return {
        correct, total: test._total, answered,
        score, scaledMax: groups.reduce((a, g) => a + g.scaledMax, 0), passScore,
        passed: score >= passScore && groups.every(g => !g.belowMin),
        groups,
        sections,
        review
    };
}

module.exports = { LEVELS, loadTest, listTests, publicTest, checkOne, grade };
