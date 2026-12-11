// Hồ sơ tài khoản (/ho-so): tên hiển thị, cấp mục tiêu, avatar, đổi mật khẩu.
// Lưu trong user_metadata của Supabase Auth bằng service role, dùng KEY RIÊNG (display_name, target_level,
// profile_avatar*) vì đăng nhập Google ghi đè full_name / avatar_url / picture mỗi lần đăng nhập.
// Avatar: bucket Storage 'avatars' (public, supabase/schema.sql mục 8). Trình duyệt cắt vuông 256px, gửi
// data URL (vài chục KB) lên server; server kiểm tra rồi tự tải lên -> không cần URL ký sẵn.
const crypto = require('crypto');
const supabaseAdmin = require('./config/supabaseAdmin');
const supabase = require('./config/supabaseClient');

const BUCKET = 'avatars';
const AVATAR_MAX_BYTES = 200 * 1024;
const NAME_MAX = 40;
const LEVELS = ['n1', 'n2', 'n3', 'n4', 'n5'];
const PASSWORD_MIN = 8;

class AccountError extends Error {
    constructor(code, status) { super(code); this.code = code; this.status = status || 400; }
}

function meta(user) { return (user && user.user_metadata) || {}; }

// Tên hiển thị: tên tự đặt > tên Google > phần trước @ của email (không bao giờ lộ cả email)
function displayName(user) {
    const m = meta(user);
    const name = String(m.display_name || m.full_name || m.name || '').replace(/\s+/g, ' ').trim()
        || String((user && user.email) || '').split('@')[0];
    return name.slice(0, 50);
}
// Ảnh đại diện: ảnh tự tải lên > ảnh Google (chỉ nhận https) > null (hiện chữ cái đầu)
function avatarUrl(user) {
    const m = meta(user);
    const own = m.profile_avatar_url;
    if (typeof own === 'string' && own.startsWith('https://')) return own;
    const g = m.avatar_url || m.picture;
    return typeof g === 'string' && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(g) ? g : null;
}
function targetLevel(user) {
    const v = meta(user).target_level;
    return LEVELS.includes(v) ? v : null;
}
// Đăng nhập bằng gì: ['email'] / ['google'] / cả hai
function providers(user) {
    const list = (user && user.app_metadata && user.app_metadata.providers) || [];
    const fromIdentities = ((user && user.identities) || []).map(i => i.provider);
    return Array.from(new Set(list.concat(fromIdentities))).filter(Boolean);
}
function hasPassword(user) { return providers(user).includes('email'); }

async function updateMeta(user, patch) {
    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(user.id, { user_metadata: patch });
    if (error) throw error;
    return data.user;
}

// Tên + cấp mục tiêu (mỗi trường có trong body mới đổi)
async function saveInfo(user, body) {
    const patch = {};
    if (body.display_name !== undefined) {
        const name = String(body.display_name || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
        if (!name) throw new AccountError('nameEmpty');
        if (name.length > NAME_MAX) throw new AccountError('nameLong');
        patch.display_name = name;
    }
    if (body.target_level !== undefined) {
        if (body.target_level !== null && !LEVELS.includes(body.target_level)) throw new AccountError('badLevel');
        patch.target_level = body.target_level;
    }
    if (!Object.keys(patch).length) return user;
    return updateMeta(user, patch);
}

// Giới hạn tải avatar: 10 lần / 10 phút / người (trong bộ nhớ instance, đủ chống bấm liên tục)
const uploads = new Map();
function takeUpload(userId) {
    const now = Date.now(), list = (uploads.get(userId) || []).filter(t => now - t < 10 * 60 * 1000);
    if (list.length >= 10) return false;
    list.push(now); uploads.set(userId, list);
    if (uploads.size > 5000) uploads.delete(uploads.keys().next().value);
    return true;
}
function sniff(buf) {
    if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
    if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return { ext: 'png', type: 'image/png' };
    return null;
}
// user_metadata do chính người dùng sửa được (qua API của Supabase) -> KHÔNG tin đường dẫn lưu trong đó:
// chỉ xoá file nằm trong thư mục của chính người này, đúng dạng tên file server tự đặt.
function ownAvatarPath(user, path) {
    return typeof path === 'string' && path.startsWith(user.id + '/')
        && /^[0-9a-f-]{36}\/[a-z0-9]+-[0-9a-f]{12}\.(webp|jpg|png)$/.test(path);
}
async function removeAvatarFile(user, path) {
    if (!ownAvatarPath(user, path)) return;
    const { error } = await supabaseAdmin.storage.from(BUCKET).remove([path]);
    if (error) console.error('avatar remove:', error.message);
}

async function saveAvatar(user, dataUrl) {
    const m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new AccountError('badImage');
    const buf = Buffer.from(m[2], 'base64');
    const kind = sniff(buf);
    if (!kind) throw new AccountError('badImage');
    if (buf.length > AVATAR_MAX_BYTES) throw new AccountError('imageTooBig');
    if (!takeUpload(user.id)) throw new AccountError('tooFast', 429);

    const path = `${user.id}/${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${kind.ext}`;
    const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, buf, { contentType: kind.type, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    const url = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    const old = meta(user).profile_avatar_path;
    const updated = await updateMeta(user, { profile_avatar_url: url, profile_avatar_path: path });
    if (old && old !== path) await removeAvatarFile(user, old);
    return updated;
}

async function deleteAvatar(user) {
    const old = meta(user).profile_avatar_path;
    const updated = await updateMeta(user, { profile_avatar_url: null, profile_avatar_path: null });
    await removeAvatarFile(user, old);
    return updated;
}

// Đổi mật khẩu: chỉ tài khoản email, phải đúng mật khẩu hiện tại
async function changePassword(user, current, next) {
    if (!hasPassword(user) || !user.email) throw new AccountError('noPassword');
    current = String(current || ''); next = String(next || '');
    if (next.length < PASSWORD_MIN) throw new AccountError('passwordShort');
    if (next.length > 72) throw new AccountError('passwordLong');
    if (next === current) throw new AccountError('passwordSame');
    const { data, error } = await supabase.auth.signInWithPassword({ email: user.email, password: current });
    if (error || !data || !data.user || data.user.id !== user.id) {
        if (error && !error.status) throw error; // không kết nối được Supabase
        throw new AccountError('wrongPassword');
    }
    const { error: upErr } = await supabaseAdmin.auth.admin.updateUserById(user.id, { password: next });
    if (upErr) {
        if (upErr.code === 'weak_password') throw new AccountError('passwordWeak');
        throw upErr;
    }
}

// Dữ liệu hồ sơ gửi cho trình duyệt (không có token / dữ liệu nhạy cảm)
function publicProfile(user) {
    return {
        email: user.email,
        displayName: displayName(user),
        customName: meta(user).display_name || '',
        avatarUrl: avatarUrl(user),
        hasCustomAvatar: !!meta(user).profile_avatar_path,
        targetLevel: targetLevel(user),
        providers: providers(user),
        hasPassword: hasPassword(user),
        createdAt: user.created_at || null
    };
}

module.exports = { AccountError, displayName, avatarUrl, targetLevel, saveInfo, saveAvatar, deleteAvatar, changePassword, publicProfile, NAME_MAX, PASSWORD_MIN };
