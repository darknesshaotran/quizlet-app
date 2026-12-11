require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const cookieParser = require('cookie-parser');

const supabase = require('./config/supabaseClient');
const supabaseAdmin = require('./config/supabaseAdmin');
const { attachUser, requireAuth, setSessionCookies, clearSessionCookies, safeNext, forgetUser } = require('./middleware/auth');
const { SUPPORTED, LANG_COOKIE, i18nMiddleware, localizeCard, localizeCards } = require('./i18n');
const jlpt = require('./jlpt');
const testHistory = require('./testHistory');
const posts = require('./posts');
const comments = require('./comments');
const account = require('./account');
const gifs = require('./gifs');
const oauth = require('./oauth');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
app.disable('x-powered-by');

// Express 4 không tự bắt lỗi của handler async: bọc mọi handler để lỗi đi tới bộ xử lý lỗi chung ở cuối file
['get', 'post', 'put', 'patch', 'delete'].forEach(method => {
    const orig = app[method].bind(app);
    app[method] = function (path, ...handlers) {
        if (method === 'get' && handlers.length === 0) return orig(path); // app.get('setting')
        return orig(path, ...handlers.map(h => typeof h !== 'function' || h.length > 3 ? h
            : function (req, res, next) {
                try { const r = h(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); }
                catch (e) { next(e); }
            }));
    };
});

// Header bảo mật cơ bản (trang HTML + API; file tĩnh trên Vercel lấy header từ vercel.json)
app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',                       // chống nhúng trang vào iframe của web khác (clickjacking)
        'Content-Security-Policy': "frame-ancestors 'self'",
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()'
    });
    next();
});

// Middleware xử lý dữ liệu gửi lên
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Ngôn ngữ giao diện (vi/en) theo cookie `lang` -> res.locals.t() cho mọi view
app.use(i18nMiddleware);

// Gắn req.user + res.locals.user cho MỌI request (không chặn trang nào ở đây,
// việc chặn cụ thể do requireAuth đảm nhận ở từng route bên dưới).
app.use(attachUser);

// Đường dẫn trang hiện tại -> link "Đăng nhập" trên mọi trang mang theo ?next= để đăng nhập xong quay lại đúng chỗ
app.use((req, res, next) => { res.locals.currentUrl = req.originalUrl; next(); });

// Cấu hình View Engine và Thư mục chứa file HTML/EJS (Đi ra ngoài thư mục api)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '../views'));

// Cấu hình thư mục chứa file tĩnh (CSS, Images, JS Client)
app.use(express.static(path.join(__dirname, '../public')));

// Mã phiên bản (hash nội dung) cho CSS/JS của web: link dạng /style.css?v=<hash>.
// Mỗi lần file đổi, link đổi theo -> trình duyệt / service worker không thể dùng nhầm bản cũ với HTML mới.
const ASSET_V = {};
['style.css', 'test-book.js', 'certificate.js'].forEach(f => {
    try { ASSET_V[f] = require('crypto').createHash('md5').update(fs.readFileSync(path.join(__dirname, '../public', f))).digest('hex').slice(0, 10); }
    catch (e) { ASSET_V[f] = (process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).slice(0, 10); } // không đọc được file: đổi theo mỗi lần deploy
});
// Tên + ảnh đại diện cho navbar / trang (xem api/account.js)
app.locals.displayName = account.displayName;
app.locals.avatarUrl = account.avatarUrl;
app.locals.asset = f => '/' + f + '?v=' + (ASSET_V[f] || '0');
// Đổi ngôn ngữ: lưu cookie 1 năm rồi quay về đúng trang đang xem
app.get('/lang/:code', (req, res) => {
    const code = SUPPORTED.includes(req.params.code) ? req.params.code : 'vi';
    res.cookie(LANG_COOKIE, code, { maxAge: 1000 * 60 * 60 * 24 * 365, sameSite: 'lax' });
    res.redirect(safeNext(req.query.next) || '/');
});

// Trang chủ
// Đọc bộ thẻ 1 lần rồi giữ trong bộ nhớ (dữ liệu JSON chỉ đổi khi deploy lại)
const homeDeckCache = {};
function readDeckCached(type, level) {
    const key = type + '/' + level;
    if (!homeDeckCache[key]) {
        let arr = [];
        try {
            const raw = fs.readFileSync(path.join(__dirname, '../data', type, `${level}.json`), 'utf-8').trim();
            arr = raw ? JSON.parse(raw) : [];
        } catch (e) { arr = []; }
        homeDeckCache[key] = Array.isArray(arr) ? arr : [];
    }
    return homeDeckCache[key];
}

// Bộ thẻ đã dịch theo ngôn ngữ (chỉ giữ trường của ngôn ngữ đang xem -> trang nhẹ hơn), cũng giữ trong bộ nhớ
const localizedDeckCache = {};
function localizedDeck(type, level, lang) {
    const key = type + '/' + level + '/' + lang;
    if (!localizedDeckCache[key]) localizedDeckCache[key] = localizeCards(readDeckCached(type, level), lang);
    return localizedDeckCache[key];
}

// "Từ của ngày": cùng 1 từ cho mọi người trong cả ngày (theo giờ Việt Nam), sang ngày mới thì đổi
// Nghĩa gọn cho "Từ của ngày": dữ liệu N2 có dạng "(danh từ) ●1. Nghĩa 1. ●2. Nghĩa 2. □ X suru - ～する ●..."
// -> { pos: "danh từ", meaning: "Nghĩa 1" }
function shortMeaning(m) {
    let s = String(m || '').split('□')[0].trim();
    let pos = '';
    const p = s.match(/^\(([^()]{1,30})\)\s*(?=●)/);
    if (p) { pos = p[1].trim(); s = s.slice(p[0].length); }
    const senses = s.split('●').map(x => x.replace(/^\s*\d+\.\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    let first = (senses[0] || s).replace(/[.。]\s*$/, '');
    if (first.length > 80) first = first.slice(0, 78).replace(/[\s,;]+\S*$/, '') + '…';
    return { pos, meaning: first };
}

function wordOfTheDay(lang) {
    const pool = [];
    ['n5', 'n4', 'n3', 'n2', 'n1'].forEach(level => {
        readDeckCached('tu-vung', level).forEach(c => {
            if (c && c.kanji && c.meaning) pool.push({ level, card: c });
        });
    });
    if (!pool.length) return null;
    const day = Math.floor((Date.now() + 7 * 3600 * 1000) / 86400000);
    const pick = pool[(day * 7919) % pool.length]; // nhân số nguyên tố để các ngày liền nhau không ra từ liền nhau
    const card = localizeCard(pick.card, lang);
    return {
        level: pick.level,
        kanji: card.kanji,
        furigana: card.furigana || '',
        hanviet: card.hanviet || '',
        pos: shortMeaning(card.meaning).pos,
        meaning: shortMeaning(card.meaning).meaning
    };
}

// Vài bài viết ngẫu nhiên cho trang chủ (danh sách đã cache 1 phút trong api/posts.js).
// Supabase chậm/lỗi thì bỏ qua sau 1.5 giây, trang chủ vẫn hiện bình thường.
async function homePosts(lang, n = 3) {
    try {
        const list = await Promise.race([
            posts.list(lang),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500))
        ]);
        const arr = list.slice();
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr.slice(0, n);
    } catch (e) {
        console.error('home posts:', e.message);
        return [];
    }
}

app.get('/', async (req, res) => {
    const homeCounts = {};
    ['tu-vung', 'ngu-phap'].forEach(type => {
        homeCounts[type] = {};
        ['n1', 'n2', 'n3', 'n4', 'n5'].forEach(level => { homeCounts[type][level] = readDeckCached(type, level).length; });
    });
    const suggestedPosts = await homePosts(req.lang);
    res.render('index', { isHome: true, homeCounts, wotd: wordOfTheDay(req.lang), suggestedPosts });
});

// Trang Import TXT
app.get('/import', (req, res) => res.render('import'));

// ==== Đăng ký / Đăng nhập / Đăng xuất ====
// `next`: trang cần quay lại sau khi đăng nhập (VD: đang học dở thì bị hỏi đăng nhập).
// Luôn qua safeNext() để chỉ chấp nhận đường dẫn nội bộ.
// Đăng nhập/đăng ký từ trang chủ (kể cả "/?fbclid=..." hay "/#...") thì vào Dashboard thay vì quay lại trang chủ.
function afterLoginNext(next) {
    next = safeNext(next);
    return next && /^\/(?:[?#]|$)/.test(next) ? null : next;
}
app.get('/register', (req, res) => {
    const next = afterLoginNext(req.query.next);
    if (req.user) return res.redirect(next || '/dashboard');
    res.render('register', { error: null, next });
});

app.post('/register', async (req, res) => {
    const { email, password } = req.body;
    const next = afterLoginNext(req.body.next);
    const { data, error } = await supabase.auth.signUp({ email, password });

    if (error) {
        console.error('Register error:', error.status, error.code, error.message);
        return res.render('register', { error: error.message, next });
    }

    // Nếu project bật "Confirm email" (mặc định), session sẽ null cho tới khi
    // người dùng bấm link xác nhận trong email -> chưa đăng nhập được ngay.
    if (data.session) {
        setSessionCookies(res, data.session);
        return res.redirect(next || '/dashboard');
    }
    res.render('login', { error: null, notice: req.t('auth.registered'), next });
});

app.get('/login', (req, res) => {
    const next = afterLoginNext(req.query.next);
    if (req.user) return res.redirect(next || '/dashboard');
    res.render('login', { error: null, next });
});

app.post('/login', async (req, res) => {
    const { email, password } = req.body;
    const next = afterLoginNext(req.body.next);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.session) {
        if (error) console.error('Login error:', error.status, error.code, error.message);
        // Phân biệt các lỗi hay gặp thay vì luôn báo "sai mật khẩu"
        let msg = req.t('auth.wrongCreds');
        if (error && error.code === 'email_not_confirmed') msg = req.t('auth.notConfirmed');
        else if (error && !error.status) msg = req.t('auth.noServer');
        return res.render('login', { error: msg, next });
    }
    setSessionCookies(res, data.session);
    res.redirect(next || '/dashboard');
});

// Đăng nhập bằng Google (Supabase OAuth, xem api/oauth.js). Không cần xác nhận email.
app.get('/auth/:provider', (req, res, nextMw) => {
    if (!oauth.PROVIDERS.includes(req.params.provider)) return nextMw();
    res.redirect(oauth.startUrl(req, res, req.params.provider, afterLoginNext(req.query.next)));
});

app.get('/auth/callback', async (req, res) => {
    const state = oauth.takeState(req, res);
    const next = state ? afterLoginNext(state.next) : null;
    const fail = (log) => {
        if (log) console.error('OAuth login error:', log);
        res.status(400).render('login', { error: req.t('auth.oauthFailed'), next });
    };
    // Người dùng bấm Huỷ trên trang Google, hoặc Supabase báo lỗi
    if (req.query.error) return fail(req.query.error_description || req.query.error);
    if (!req.query.code || !state) return fail(!state ? 'missing/expired oauth cookie' : 'missing code');
    try {
        const session = await oauth.exchangeCode(String(req.query.code), state.v);
        setSessionCookies(res, session);
        res.redirect(next || '/dashboard');
    } catch (e) {
        fail(e.message);
    }
});

app.post('/logout', (req, res) => {
    forgetUser(req.cookies.sb_access_token);
    clearSessionCookies(res);
    res.redirect('/');
});

// ---- Dữ liệu học của tài khoản: dùng chung cho API và để nhúng sẵn vào trang ----
// (nhúng sẵn = trình duyệt không phải gọi thêm API rồi mới vẽ: server ở xa Supabase nên mỗi lượt mất vài trăm ms)
async function loadProgressRows(userId, type, level) {
    const PAGE = 1000; // Supabase mặc định chỉ trả tối đa 1000 dòng/truy vấn -> đọc theo từng trang
    let all = [];
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabaseAdmin
            .from('user_progress')
            .select('card_id, status, updated_at')
            .eq('user_id', userId)
            .eq('type', type)
            .eq('level', level)
            .order('card_id')
            .range(from, from + PAGE - 1);
        if (error) throw error;
        all = all.concat(data);
        if (data.length < PAGE) break;
    }
    return all;
}

async function loadSessionRow(userId, type, level, mode) {
    const { data, error } = await supabaseAdmin
        .from('user_session_state')
        .select('order_ids, current_index, session_verdict, srs_on, updated_at')
        .eq('user_id', userId)
        .eq('type', type)
        .eq('level', level)
        .eq('mode', mode)
        .maybeSingle();
    if (error) throw error;
    return data || null;
}

// Số thẻ đã thuộc (detail: cả chưa thuộc) của từng type/cấp
async function loadProgressSummary(userId, detail) {
    const statuses = detail ? ['learned', 'unlearned'] : ['learned']; // phải khớp STATUS_* trong quizlet.ejs
    const result = {};
    const jobs = [];
    DECK_TYPES.forEach(type => {
        result[type] = {};
        DECK_LEVELS.forEach(level => {
            if (detail) result[type][level] = { learned: 0, unlearned: 0 };
            statuses.forEach(status => {
                jobs.push(
                    supabaseAdmin
                        .from('user_progress')
                        .select('card_id', { count: 'exact', head: true })
                        .eq('user_id', userId)
                        .eq('type', type)
                        .eq('level', level)
                        .eq('status', status)
                        .then(({ count, error }) => {
                            if (error) throw error;
                            if (detail) result[type][level][status] = count || 0;
                            else result[type][level] = count || 0;
                        })
                );
            });
        });
    });
    await Promise.all(jobs);
    return result;
}

// Nhật ký học: số thẻ học mỗi ngày (ngày theo giờ máy người học) -> { 'YYYY-MM-DD': n }
// Bảng user_study_log + hàm add_study_log (supabase/schema.sql mục 7). Chưa tạo bảng thì báo lỗi, trang vẫn chạy bằng dữ liệu trên máy.
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function utcDayOffset(days) { return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10); }
async function loadStudyLog(userId, days) {
    const { data, error } = await supabaseAdmin
        .from('user_study_log')
        .select('day, cards')
        .eq('user_id', userId)
        .gte('day', utcDayOffset(-days))
        .order('day')
        .limit(1000);
    if (error) throw error;
    const out = {};
    (data || []).forEach(r => { if (r.cards > 0) out[r.day] = r.cards; });
    return out;
}

// Tổng số thẻ từng cấp (dữ liệu chỉ đổi khi deploy -> đọc từ cache)
function deckCounts() {
    const result = {};
    DECK_TYPES.forEach(type => {
        result[type] = {};
        DECK_LEVELS.forEach(level => { result[type][level] = readDeckCached(type, level).length; });
    });
    return result;
}

// Lỗi máy chủ cho API: ghi log đầy đủ, trình duyệt chỉ nhận câu chung (không lộ chi tiết DB)
function serverError(req, res, where, err) {
    console.error(where + ':', err && err.message ? err.message : err);
    return res.status(500).json({ error: req.t('err.server') });
}

// JSON an toàn để nhúng vào <script> (không để chuỗi "</script>" trong dữ liệu đóng thẻ sớm)
function jsonForScript(v) {
    return JSON.stringify(v === undefined ? null : v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
app.locals.jsonForScript = jsonForScript;

// Trang Học Quizlet (Chung cho cả bài mới lẫn bài Chưa Thuộc)
// Chỉ cho phép đúng các bộ thẻ có thật (chặn kiểu /quizlet/..%2f..%2fpackage để đọc file ngoài thư mục data)
const DECK_TYPES = ['tu-vung', 'ngu-phap'];
const DECK_LEVELS = ['n1', 'n2', 'n3', 'n4', 'n5'];
function isValidDeck(type, level) {
    return DECK_TYPES.includes(type) && DECK_LEVELS.includes(level);
}

// Học flashcard KHÔNG cần đăng nhập (khách lưu tiến độ trên thiết bị; có tài khoản thì lưu lên DB)
app.get('/quizlet/:type/:level', async (req, res) => {
    const { type, level } = req.params;
    if (!isValidDeck(type, level)) return notFound(req, res, req.t('err.deckNotFound'));
    const mode = req.query.mode;
    const isUnlearned = mode === 'unlearned'; // Chế độ xem từ CHƯA THUỘC
    const isLearned = mode === 'learned';     // Chế độ xem từ ĐÃ THUỘC
    const cards = localizedDeck(type, level, req.lang);

    // Đã đăng nhập: lấy sẵn tiến độ + vị trí đang học (song song) để trang vẽ thẻ ngay, không chờ thêm API.
    // Lỗi thì để null -> trang tự gọi API như trước.
    let initialProgress = null, initialSession = null;
    if (req.user) {
        const modeKey = isLearned ? 'learned' : (isUnlearned ? 'unlearned' : 'normal');
        const [p, sess] = await Promise.all([
            loadProgressRows(req.user.id, type, level).catch(e => { console.error('preload progress:', e.message); return null; }),
            loadSessionRow(req.user.id, type, level, modeKey).then(r => ({ row: r })).catch(e => { console.error('preload session:', e.message); return null; })
        ]);
        initialProgress = p;
        initialSession = sess;
    }

    res.render('quizlet', { type, level, cards, isUnlearned, isLearned, initialProgress, initialSession });
});

// Trang Quiz trắc nghiệm (chọn nghĩa đúng trong 4 đáp án)
// Quiz trắc nghiệm cũng không cần đăng nhập
app.get('/quiz/:type/:level', (req, res) => {
    const { type, level } = req.params;
    if (!isValidDeck(type, level)) return notFound(req, res, req.t('err.deckNotFound'));
    res.render('quiz', { type, level, cards: localizedDeck(type, level, req.lang) });
});

// ===== Bài viết (bảng posts trên Supabase, xem api/posts.js) =====
app.get('/bai-viet', async (req, res) => {
    let list = [], failed = false;
    try { list = await posts.list(req.lang); }
    catch (e) { console.error('posts list:', e.message); failed = true; }
    res.render('posts', { posts: list, failed });
});

app.get('/bai-viet/:slug', async (req, res) => {
    let post = null;
    try { post = await posts.get(req.params.slug, req.lang); }
    catch (e) { console.error('post:', e.message); return res.status(500).send(req.t('post.loadError')); }
    if (!post) return res.status(404).render('posts', { posts: [], failed: false, notFound: true });
    // Lỗi tải bình luận không được làm hỏng trang bài viết
    let commentList = [], commentsFailed = false;
    try { commentList = await comments.list(post.id, req.user); }
    catch (e) { console.error('comments list:', e.message); commentsFailed = true; }
    res.render('post', { post, comments: commentList, commentsFailed, commentMax: comments.MAX_LEN, gifEnabled: gifs.enabled() });
});

// Ảnh bình luận: cấp link tải lên (dùng 1 lần) để trình duyệt PUT thẳng lên Supabase Storage
app.post('/api/comment-uploads', requireAuth, async (req, res) => {
    try {
        res.json(await comments.uploadTicket(req.user, req.body && req.body.contentType));
    } catch (e) {
        if (e instanceof comments.CommentError) return res.status(e.status).json({ error: e.code });
        console.error('comment upload ticket:', e.message);
        res.status(500).json({ error: 'error' });
    }
});

// Tìm GIF (GIPHY) cho ô bình luận; chỉ người đã đăng nhập để không ai dùng chùa API key
app.get('/api/gif-search', requireAuth, async (req, res) => {
    try {
        res.set('Cache-Control', 'private, max-age=300');
        res.json(await gifs.search(req.query.q, req.query.offset));
    } catch (e) {
        if (e instanceof gifs.GifError) return res.status(e.status).json({ error: e.code });
        console.error('gif search:', e.message);
        res.status(502).json({ error: 'gifError' });
    }
});

// Bình luận: chỉ người đã đăng nhập; server tự gắn user_id + tên hiển thị
app.post('/api/bai-viet/:slug/comments', requireAuth, async (req, res) => {
    try {
        const post = await posts.get(req.params.slug, req.lang);
        if (!post) return res.status(404).json({ error: 'notFound' });
        const b = req.body || {};
        const c = await comments.add(req.user, post.id, { body: b.body, parentId: b.parentId, attachment: b.attachment });
        res.status(201).json({ comment: c });
    } catch (e) {
        if (e instanceof comments.CommentError) return res.status(e.status).json({ error: e.code });
        console.error('comment add:', e.message);
        res.status(500).json({ error: 'error' });
    }
});

app.delete('/api/post-comments/:id', requireAuth, async (req, res) => {
    try {
        await comments.remove(req.user, req.params.id);
        res.json({ ok: true });
    } catch (e) {
        if (e instanceof comments.CommentError) return res.status(e.status).json({ error: e.code });
        console.error('comment delete:', e.message);
        res.status(500).json({ error: 'error' });
    }
});

// ===== Thi thử JLPT (đề + đáp án trong data/de-thi, chấm ở server) =====
// Lịch sử điểm: đã đăng nhập -> bảng user_test_results (api/testHistory.js); chưa đăng nhập -> localStorage.
// history = null nghĩa là trang dùng localStorage.
app.get('/thi-thu', async (req, res) => {
    let history = null;
    if (req.user) {
        try { history = await testHistory.summary(req.user.id); }
        catch (e) { console.error('test history summary:', e.message); }
    }
    res.render('tests', { tests: jlpt.listTests(req.lang), levels: jlpt.LEVELS, history });
});

app.get('/thi-thu/:level/:slug', async (req, res) => {
    const test = jlpt.loadTest(req.params.level, req.params.slug);
    if (!test) return notFound(req, res, req.t('test.notFound'));
    let history = null;
    if (req.user) {
        try { history = await testHistory.forTest(req.user.id, test.level, req.params.slug); }
        catch (e) { console.error('test history:', e.message); }
    }
    res.render('test', { test: jlpt.publicTest(test, req.lang), history });
});

// Luyện tập: chấm từng câu ngay khi chọn
app.post('/api/thi-thu/:level/:slug/check', (req, res) => {
    const test = jlpt.loadTest(req.params.level, req.params.slug);
    if (!test) return res.status(404).json({ error: 'not found' });
    const r = jlpt.checkOne(test, String((req.body || {}).id || ''), (req.body || {}).choice, req.lang);
    if (!r) return res.status(400).json({ error: 'bad question id' });
    res.json(r);
});

// Nộp bài: chấm cả đề, trả điểm + đáp án + giải thích. Đã đăng nhập thì lưu kết quả vào lịch sử (saved: true).
app.post('/api/thi-thu/:level/:slug/submit', async (req, res) => {
    const test = jlpt.loadTest(req.params.level, req.params.slug);
    if (!test) return res.status(404).json({ error: 'not found' });
    const body = req.body || {};
    const r = jlpt.grade(test, body.answers, req.lang);
    r.saved = false;
    if (req.user) {
        try {
            await testHistory.record(req.user.id, test.level, req.params.slug, body.mode, r, body.answers, body.durationSec);
            r.saved = true;
        } catch (e) { console.error('test history record:', e.message); }
    }
    res.json(r);
});

// Xoá lịch sử làm 1 đề của tài khoản đang đăng nhập
app.delete('/api/thi-thu/:level/:slug/history', requireAuth, async (req, res) => {
    const test = jlpt.loadTest(req.params.level, req.params.slug);
    if (!test) return res.status(404).json({ error: 'not found' });
    try {
        await testHistory.clear(req.user.id, test.level, req.params.slug);
        res.json({ ok: true });
    } catch (e) {
        serverError(req, res, 'test history clear', e);
    }
});

// Trang Dashboard tổng quan (tiến độ N1-N5, streak, tổng số từ đã học) — BẮT BUỘC đăng nhập
app.get('/dashboard', requireAuth, async (req, res) => {
    // Danh sách đề thi thử + tóm tắt điểm (cho mục "Hôm nay nên làm gì" và huy hiệu)
    const all = jlpt.listTests(req.lang), tests = {};
    Object.keys(all).forEach(level => {
        tests[level] = all[level].map(t => ({ slug: t.slug, title: t.title, questionCount: t.questionCount,
                                               timeLimitMin: t.timeLimitMin, passScore: t.passScore }));
    });
    // Tóm tắt điểm + tiến độ đã thuộc lấy song song, nhúng sẵn vào trang (trình duyệt không phải gọi thêm API)
    const [testSummary, initialProgress, studyLog] = await Promise.all([
        testHistory.summary(req.user.id).catch(e => { console.error('dashboard test summary:', e.message); return {}; }),
        loadProgressSummary(req.user.id, true).catch(e => { console.error('dashboard progress:', e.message); return null; }),
        loadStudyLog(req.user.id, 380).catch(e => { console.error('dashboard study log:', e.message); return null; })
    ]);
    res.render('dashboard', { tests, testSummary, initialCounts: deckCounts(), initialProgress, studyLog, profileTarget: account.targetLevel(req.user) });
});

// API: Lấy toàn bộ tiến trình (Đã thuộc/Chưa thuộc) của TÀI KHOẢN ĐANG ĐĂNG NHẬP
// cho 1 type+level. FE dùng để đồng bộ lại localStorage khi vào trang trên thiết bị khác.
app.get('/api/progress/:type/:level', requireAuth, async (req, res) => {
    try { res.json(await loadProgressRows(req.user.id, req.params.type, req.params.level)); }
    catch (e) { serverError(req, res, req.method + ' ' + req.path, e); }
});

// API: Lưu (upsert) trạng thái Đã thuộc/Chưa thuộc của 1 thẻ cho tài khoản đang đăng nhập.
// Yêu cầu bảng user_progress đã có UNIQUE constraint trên (user_id, type, level, card_id),
// nếu không upsert sẽ chèn trùng dòng thay vì cập nhật.
app.post('/api/progress', requireAuth, async (req, res) => {
    const { type, level, card_id, status } = req.body;
    if (!type || !level || !card_id || !status) {
        return res.status(400).json({ error: 'Thiếu dữ liệu' });
    }

    const { error } = await supabaseAdmin
        .from('user_progress')
        .upsert({
            user_id: req.user.id,
            type,
            level,
            card_id: String(card_id),
            status,
            updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,type,level,card_id' });

    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true });
});

// API: Lưu nhiều thẻ một lúc (dùng để chuyển dữ liệu cũ từ localStorage lên DB)
app.post('/api/progress/bulk', requireAuth, async (req, res) => {
    const { type, level, items } = req.body;
    if (!type || !level || !Array.isArray(items)) {
        return res.status(400).json({ error: 'Thiếu dữ liệu' });
    }
    const now = new Date().toISOString();
    const rows = items
        .filter(i => i && i.card_id != null && i.status)
        .map(i => ({
            user_id: req.user.id,
            type,
            level,
            card_id: String(i.card_id),
            status: i.status,
            updated_at: now
        }));
    if (!rows.length) return res.json({ ok: true, count: 0 });

    const { error } = await supabaseAdmin
        .from('user_progress')
        .upsert(rows, { onConflict: 'user_id,type,level,card_id' });

    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true, count: rows.length });
});

// API: Xoá trạng thái của 1 thẻ (dùng cho nút Hoàn tác)
app.delete('/api/progress/:type/:level/:cardId', requireAuth, async (req, res) => {
    const { type, level, cardId } = req.params;
    const { error } = await supabaseAdmin
        .from('user_progress')
        .delete()
        .eq('user_id', req.user.id)
        .eq('type', type)
        .eq('level', level)
        .eq('card_id', String(cardId));

    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true });
});

// API: Số thẻ ĐÃ THUỘC theo từng type+level của tài khoản đang đăng nhập
// -> { 'tu-vung': { n1: 12, ... }, 'ngu-phap': { ... } }  (dùng cho Dashboard + thanh % ở navbar)
// ?detail=1 -> { 'tu-vung': { n1: { learned: 12, unlearned: 3 }, ... } } cho trang chủ.
app.get('/api/progress-summary', requireAuth, async (req, res) => {
    try { res.json(await loadProgressSummary(req.user.id, req.query.detail === '1')); }
    catch (e) { serverError(req, res, req.method + ' ' + req.path, e); }
});

// API: Xoá toàn bộ tiến độ (Đã thuộc/Chưa thuộc) của 1 type+level cho tài khoản đang đăng nhập.
app.delete('/api/progress/:type/:level', requireAuth, async (req, res) => {
    const { type, level } = req.params;
    const { error } = await supabaseAdmin
        .from('user_progress')
        .delete()
        .eq('user_id', req.user.id)
        .eq('type', type)
        .eq('level', level);

    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true });
});

// API: Lấy vị trí đang học (thứ tự thẻ, index hiện tại, phán quyết phiên, SRS bật/tắt)
// riêng cho từng mode (normal / unlearned / learned) của tài khoản đang đăng nhập.
app.get('/api/session/:type/:level/:mode', requireAuth, async (req, res) => {
    const { type, level, mode } = req.params;
    try { res.json(await loadSessionRow(req.user.id, type, level, mode)); }
    catch (e) { serverError(req, res, req.method + ' ' + req.path, e); }
});

// API: Lưu (upsert) vị trí đang học hiện tại.
app.post('/api/session', requireAuth, async (req, res) => {
    const { type, level, mode, order_ids, current_index, session_verdict, srs_on } = req.body;
    if (!type || !level || !mode) {
        return res.status(400).json({ error: 'Thiếu dữ liệu' });
    }

    const { error } = await supabaseAdmin
        .from('user_session_state')
        .upsert({
            user_id: req.user.id,
            type,
            level,
            mode,
            order_ids: order_ids || [],
            current_index: current_index || 0,
            session_verdict: session_verdict || {},
            srs_on: !!srs_on,
            updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,type,level,mode' });

    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true });
});

// ---- Hồ sơ (/ho-so): tên hiển thị, cấp mục tiêu, avatar, mật khẩu — api/account.js ----
app.get('/ho-so', requireAuth, (req, res) => {
    res.render('profile', { profile: account.publicProfile(req.user), nameMax: account.NAME_MAX, passwordMin: account.PASSWORD_MIN });
});
// Chạy 1 thao tác hồ sơ: xong thì bỏ user đã nhớ tạm (trang sau thấy ngay tên/ảnh mới), lỗi thì trả thông báo đã dịch
function profileAction(fn) {
    return async (req, res) => {
        try {
            const updated = await fn(req);
            forgetUser(req.cookies.sb_access_token);
            res.json({ ok: true, profile: account.publicProfile(updated || req.user) });
        } catch (e) {
            if (e instanceof account.AccountError) return res.status(e.status).json({ error: req.t('profile.err.' + e.code), code: e.code });
            console.error('profile:', e.message);
            res.status(500).json({ error: req.t('profile.err.server') });
        }
    };
}
app.post('/api/profile', requireAuth, profileAction(req => account.saveInfo(req.user, req.body || {})));
app.post('/api/profile/avatar', requireAuth, profileAction(req => account.saveAvatar(req.user, req.body && req.body.image)));
app.delete('/api/profile/avatar', requireAuth, profileAction(req => account.deleteAvatar(req.user)));
app.post('/api/profile/password', requireAuth, profileAction(async req => {
    await account.changePassword(req.user, req.body && req.body.current, req.body && req.body.password);
    return req.user;
}));

// API: Nhật ký học (mục tiêu hằng ngày + lịch học). GET ?days=60 -> { 'YYYY-MM-DD': n }
app.get('/api/study-log', requireAuth, async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 60, 1), 380);
    try { res.json(await loadStudyLog(req.user.id, days)); }
    catch (e) { serverError(req, res, req.method + ' ' + req.path, e); }
});
// POST { day: 'YYYY-MM-DD' (giờ máy người học), add: số thẻ (âm khi Hoàn tác) }
// Chỉ nhận ngày trong khoảng 40 ngày trước đến 1 ngày sau (giờ UTC): đủ cho múi giờ + dữ liệu gửi bù khi mất mạng.
app.post('/api/study-log', requireAuth, async (req, res) => {
    const day = String((req.body && req.body.day) || '');
    const add = Number(req.body && req.body.add);
    if (!DAY_RE.test(day) || day < utcDayOffset(-40) || day > utcDayOffset(1) || isNaN(Date.parse(day))) {
        return res.status(400).json({ error: 'Ngày không hợp lệ' });
    }
    if (!Number.isInteger(add) || add < -500 || add > 2000) return res.status(400).json({ error: 'Số thẻ không hợp lệ' });
    if (!add) return res.json({ ok: true });
    const { error } = await supabaseAdmin.rpc('add_study_log', { p_user: req.user.id, p_day: day, p_n: add });
    if (error) return serverError(req, res, req.method + ' ' + req.path, error);
    res.json({ ok: true });
});

// API: Trả về tổng số thẻ (từ vựng / ngữ pháp) của từng cấp N1-N5
// Dùng để FE tính % tiến độ học (đã thuộc / tổng số * 100)
app.get('/api/counts', (req, res) => {
    res.set('Cache-Control', 'private, max-age=300'); // chỉ đổi khi deploy
    res.json(deckCounts());
});

// API Convert File TXT -> JSON
app.post('/api/convert', upload.single('txtFile'), (req, res) => {
    if (!req.file) return res.status(400).send(req.t('import.noFile'));

    const type = req.body.type;
    const content = req.file.buffer.toString('utf-8');
    const lines = content.split(/\r?\n/).filter(line => line.trim() !== '');

    let resultJson = [];
    if (type === 'tu-vung') {
        resultJson = lines.map((line, index) => {
            const cols = line.split('\t').map(c => c.replace(/[\r\n]+/g, ' ').trim()).filter(Boolean);
            let id = (index + 1).toString();
            let kanji = '', furigana = '', hanviet = '', example = '', meaning = '';

            if (cols.length > 0 && !isNaN(cols[0])) id = cols.shift();
            if (cols.length > 0) kanji = cols.shift();
            if (cols.length > 0) furigana = cols.shift();

            cols.forEach(col => {
                if (col.startsWith('□') || col.includes(' - ') || col.includes('He is related')) {
                    example += (example ? ' | ' : '') + col;
                } else if (col.includes('(') || col.includes('●') || col.includes('◆') || col.includes('tính từ') || col.includes('danh từ') || col.includes('trạng từ')) {
                    meaning += (meaning ? ' | ' : '') + col;
                } else if (!hanviet && col.length <= 15 && !col.includes(' ')) {
                    hanviet = col;
                } else {
                    meaning += (meaning ? ' | ' : '') + col;
                }
            });

            return { id, kanji, furigana, hanviet, example, meaning };
        });
    } else {
        resultJson = lines.map((line, index) => {
            const cols = line.split('\t').map(c => c.replace(/[\r\n]+/g, ' ').trim()).filter(Boolean);
            return {
                id: (index + 1).toString(),
                structure: cols[0] || '',
                meaning: cols.slice(1).join(' - ') || ''
            };
        });
    }

    res.setHeader('Content-disposition', 'attachment; filename=data_converted.json');
    res.setHeader('Content-type', 'application/json');
    res.send(JSON.stringify(resultJson, null, 2));
});

// ---- 404 + lỗi chung (phải nằm SAU mọi route) ----
// API: JSON; trang: views/error.ejs có thanh menu để người dùng đi tiếp
function notFound(req, res, message) {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'notFound' });
    res.status(404).render('error', { code: 404, title: req.t('err.404Title'), message: message || req.t('err.404Text') });
}
app.use((req, res) => notFound(req, res));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    // Body JSON sai cú pháp / quá lớn: lỗi của request, không phải của server
    const status = err && (err.status || err.statusCode) >= 400 && (err.status || err.statusCode) < 500 ? (err.status || err.statusCode) : 500;
    if (status === 500) console.error('Unhandled error:', req.method, req.originalUrl, err && err.stack ? err.stack : err);
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: status === 500 ? req.t('err.server') : 'badRequest' });
    try {
        res.status(status).render('error', { code: status, title: req.t(status === 500 ? 'err.500Title' : 'err.400Title'), message: req.t(status === 500 ? 'err.500Text' : 'err.400Text') });
    } catch (e) {
        res.status(status).send(req.t('err.500Text'));
    }
});

// const PORT = 3000;
// app.listen(PORT, () => console.log(`Server running: http://localhost:${PORT}`));
module.exports = app;