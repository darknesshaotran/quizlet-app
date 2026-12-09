// Lịch sử thi thử của tài khoản đăng nhập (bảng user_test_results trên Supabase).
// Chỉ server ghi vào bảng (service role), bằng kết quả server tự chấm -> người dùng không gửi điểm giả được.
// Người chưa đăng nhập: lịch sử chỉ nằm trong localStorage của trình duyệt (xem views/test.ejs).
const supabaseAdmin = require('./config/supabaseAdmin');

const TABLE = 'user_test_results';
const PAGE = 1000; // Supabase trả tối đa 1000 dòng/truy vấn

// Dạng dùng chung với localStorage: { at, mode, score, max, correct, total, passed }
function toEntry(r) {
    return { at: Date.parse(r.created_at), mode: r.mode, score: r.score, max: r.max_score,
             correct: r.correct, total: r.total, passed: r.passed };
}

// Các lần làm 1 đề, cũ -> mới (tối đa 200 lần gần nhất)
async function forTest(userId, level, slug) {
    const { data, error } = await supabaseAdmin
        .from(TABLE)
        .select('mode, score, max_score, correct, total, passed, created_at')
        .eq('user_id', userId).eq('level', level).eq('slug', slug)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw error;
    return data.reverse().map(toEntry);
}

// Tóm tắt cho trang danh sách đề / dashboard: { "n2/de-2024-12": { last, best, count, passed } } (passed = từng đậu)
async function summary(userId) {
    const out = {};
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabaseAdmin
            .from(TABLE)
            .select('level, slug, score, max_score, passed, created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: true })
            .range(from, from + PAGE - 1);
        if (error) throw error;
        data.forEach(r => {
            const key = r.level + '/' + r.slug;
            const s = out[key] || (out[key] = { best: r.score, count: 0 });
            s.count++;
            s.best = Math.max(s.best, r.score);
            s.passed = !!(s.passed || r.passed);
            s.last = { score: r.score, max: r.max_score, passed: r.passed };
        });
        if (data.length < PAGE) break;
    }
    return out;
}

// Ghi 1 lần nộp bài (r = kết quả của jlpt.grade)
async function record(userId, level, slug, mode, r, answers, durationSec) {
    const clean = {};
    Object.keys(answers || {}).forEach(id => {
        const n = Number(answers[id]);
        if (/^q\d+$/.test(id) && Number.isInteger(n) && n >= 0 && n <= 3) clean[id] = n;
    });
    const dur = Number(durationSec);
    const { error } = await supabaseAdmin.from(TABLE).insert({
        user_id: userId,
        level,
        slug,
        mode: mode === 'practice' ? 'practice' : 'exam',
        score: r.score,
        max_score: r.scaledMax,
        correct: r.correct,
        total: r.total,
        passed: !!r.passed,
        groups: r.groups.map(g => ({ id: g.id, score: g.score, scaledMax: g.scaledMax, correct: g.correct, total: g.total })),
        answers: clean,
        duration_sec: Number.isInteger(dur) && dur >= 0 && dur <= 86400 ? dur : null
    });
    if (error) throw error;
}

async function clear(userId, level, slug) {
    const { error } = await supabaseAdmin
        .from(TABLE).delete()
        .eq('user_id', userId).eq('level', level).eq('slug', slug);
    if (error) throw error;
}

module.exports = { forTest, summary, record, clear };
