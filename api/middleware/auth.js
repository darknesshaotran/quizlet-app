const supabase = require('../config/supabaseClient');

const ACCESS_COOKIE = 'sb_access_token';
const REFRESH_COOKIE = 'sb_refresh_token';

const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
};

function setSessionCookies(res, session) {
    res.cookie(ACCESS_COOKIE, session.access_token, { ...cookieOptions, maxAge: 1000 * 60 * 60 *24 }); // 1 ngày
    res.cookie(REFRESH_COOKIE, session.refresh_token, { ...cookieOptions, maxAge: 1000 * 60 * 60 * 24 * 30 }); // 30 ngày
}

function clearSessionCookies(res) {
    res.clearCookie(ACCESS_COOKIE);
    res.clearCookie(REFRESH_COOKIE);
}

// Gộp các lần refresh trùng refresh token (nhiều request song song cùng lúc hết hạn access token)
// -> chỉ gọi Supabase 1 lần. PHẢI nằm ở cấp module: trước đây khai báo bằng const bên trong
// attachUser, sau dòng gọi refreshOnce() -> ReferenceError (TDZ) -> refresh không bao giờ chạy,
// người dùng bị đăng xuất mỗi khi access token (1 giờ) hết hạn.
const inFlightRefresh = new Map();
function refreshOnce(refreshToken) {
    if (inFlightRefresh.has(refreshToken)) {
        return inFlightRefresh.get(refreshToken);
    }
    const promise = supabase.auth.refreshSession({ refresh_token: refreshToken })
        .finally(() => inFlightRefresh.delete(refreshToken));
    inFlightRefresh.set(refreshToken, promise);
    return promise;
}

// Nhớ tạm user theo access token (trong bộ nhớ của instance đang chạy) để mỗi request không phải
// hỏi lại Supabase Auth: server ở xa Supabase nên mỗi lần getUser() mất vài trăm ms, mà mở 1 trang
// học kéo theo 2-3 request. Giữ tối đa 60 giây và không quá hạn của chính token; đăng xuất thì xoá.
const USER_CACHE_MS = 60 * 1000;
const USER_CACHE_MAX = 500;
const userCache = new Map(); // access token -> { user, until }

function tokenExpiryMs(token) {
    try {
        const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
        return payload && payload.exp ? payload.exp * 1000 : 0;
    } catch (e) { return 0; }
}
function cachedUser(token) {
    const e = userCache.get(token);
    if (!e) return null;
    if (e.until > Date.now()) return e.user;
    userCache.delete(token);
    return null;
}
function rememberUser(token, user) {
    if (!token || !user) return;
    const exp = tokenExpiryMs(token);
    const until = Math.min(Date.now() + USER_CACHE_MS, exp || Infinity);
    if (until <= Date.now()) return;
    if (userCache.size >= USER_CACHE_MAX) userCache.delete(userCache.keys().next().value); // bỏ mục cũ nhất
    userCache.set(token, { user, until });
}
function forgetUser(token) { if (token) userCache.delete(token); }

// Gắn req.user + res.locals.user nếu có session hợp lệ. KHÔNG chặn request nếu chưa đăng nhập
// -> dùng làm middleware toàn cục để mọi trang (kể cả trang public) đều biết ai đang đăng nhập.
async function attachUser(req, res, next) {
    req.user = null;
    res.locals.user = null;

    const accessToken = req.cookies[ACCESS_COOKIE];
    if (!accessToken) return next();

    const known = cachedUser(accessToken);
    if (known) {
        req.user = known;
        res.locals.user = known;
        return next();
    }

    try {
        const { data, error } = await supabase.auth.getUser(accessToken);
        if (data && data.user && !error) {
            rememberUser(accessToken, data.user);
            req.user = data.user;
            res.locals.user = data.user;
            return next();
        }
    } catch (e) {
        // rơi xuống thử refresh bên dưới
    }

    // access token hết hạn/không hợp lệ -> thử refresh bằng refresh token
    const refreshToken = req.cookies[REFRESH_COOKIE];
    if (refreshToken) {
        try {
            const { data, error } = await refreshOnce(refreshToken);
            if (data && data.session && !error) {
                setSessionCookies(res, data.session);
                rememberUser(data.session.access_token, data.session.user);
                req.user = data.session.user;
                res.locals.user = data.session.user;
            } else {
                clearSessionCookies(res);
            }
        } catch (e) {
            clearSessionCookies(res);
        }
    }
    next();
}

// Chặn truy cập nếu chưa đăng nhập -> dùng cho các trang cần gắn với 1 tài khoản
// (học flashcard, quiz, dashboard, API lưu tiến trình).
function requireAuth(req, res, next) {
    if (req.user) return next();
    // API (fetch từ trang học): trả 401 JSON để trang tự xử lý, KHÔNG redirect sang HTML trang login
    if (req.originalUrl.startsWith('/api/')) {
        return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn' });
    }
    // Trang thường: đưa sang login, đăng nhập xong quay lại đúng trang đang mở
    res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

// Chỉ chấp nhận đường dẫn nội bộ (chặn open redirect kiểu ?next=https://evil.com hoặc //evil.com)
function safeNext(next) {
    if (typeof next !== 'string') return null;
    if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
    if (/^\/(login|register|logout)\b/.test(next)) return null;
    return next;
}

module.exports = { attachUser, requireAuth, setSessionCookies, clearSessionCookies, safeNext, forgetUser };
