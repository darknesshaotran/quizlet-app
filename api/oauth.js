// Đăng nhập bằng Google qua Supabase Auth (OAuth + PKCE), làm hoàn toàn ở server.
// Server tự giữ phiên bằng cookie (xem middleware/auth.js) nên không dùng supabase-js phía trình duyệt:
//   GET /auth/google   -> tạo code_verifier (lưu cookie httpOnly 10 phút) rồi chuyển sang trang đăng nhập Google
//   GET /auth/callback -> đổi ?code lấy phiên (access/refresh token) rồi set cookie như đăng nhập thường
// Tài khoản Google được Supabase coi là đã xác minh email -> không cần bấm link xác nhận.
// Cần cấu hình trên Supabase: bật provider Google, thêm <origin>/auth/callback vào Redirect URLs.
const crypto = require('crypto');

const OAUTH_COOKIE = 'sb_oauth';
const PROVIDERS = ['google'];

const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Địa chỉ gốc của trang (Vercel đứng sau proxy -> đọc x-forwarded-*). SITE_URL (nếu đặt) được ưu tiên.
function siteOrigin(req) {
    if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    return proto + '://' + host;
}

function cookieOpts(maxAge) {
    return { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge, path: '/auth' };
}

// URL đăng nhập của nhà cung cấp; lưu code_verifier + trang cần quay về vào cookie
function startUrl(req, res, provider, next) {
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    res.cookie(OAUTH_COOKIE, JSON.stringify({ v: verifier, next: next || '' }), cookieOpts(10 * 60 * 1000));
    const params = new URLSearchParams({
        provider,
        redirect_to: siteOrigin(req) + '/auth/callback',
        code_challenge: challenge,
        code_challenge_method: 's256'
    });
    return process.env.SUPABASE_URL.replace(/\/+$/, '') + '/auth/v1/authorize?' + params.toString();
}

// Đọc (và xoá) cookie của lượt đăng nhập đang dở
function takeState(req, res) {
    res.clearCookie(OAUTH_COOKIE, { path: '/auth' });
    try {
        const s = JSON.parse(req.cookies[OAUTH_COOKIE] || 'null');
        return s && typeof s.v === 'string' ? s : null;
    } catch (e) {
        return null;
    }
}

// Đổi mã ?code lấy phiên đăng nhập -> { access_token, refresh_token, user, ... }
async function exchangeCode(code, verifier) {
    const r = await fetch(process.env.SUPABASE_URL.replace(/\/+$/, '') + '/auth/v1/token?grant_type=pkce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: process.env.SUPABASE_ANON_KEY },
        body: JSON.stringify({ auth_code: code, code_verifier: verifier })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.access_token || !data.refresh_token) {
        const err = new Error(data.error_description || data.msg || data.error || ('HTTP ' + r.status));
        err.status = r.status;
        throw err;
    }
    return data;
}

module.exports = { PROVIDERS, startUrl, takeState, exchangeCode };
