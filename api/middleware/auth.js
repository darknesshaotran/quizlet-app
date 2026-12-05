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

// Gắn req.user + res.locals.user nếu có session hợp lệ. KHÔNG chặn request nếu chưa đăng nhập
// -> dùng làm middleware toàn cục để mọi trang (kể cả trang public) đều biết ai đang đăng nhập.
async function attachUser(req, res, next) {
    req.user = null;
    res.locals.user = null;

    const accessToken = req.cookies[ACCESS_COOKIE];
    if (!accessToken) return next();

    try {
        const { data, error } = await supabase.auth.getUser(accessToken);
        if (data && data.user && !error) {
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

module.exports = { attachUser, requireAuth, setSessionCookies, clearSessionCookies, safeNext };
