// Bình luận bài viết (bảng public.post_comments trên Supabase).
// Trình duyệt không ghi thẳng vào DB: server kiểm tra đăng nhập, tự gắn user_id/author_name rồi ghi bằng service role.
// body là chữ thường (không phải HTML) -> luôn hiển thị bằng textContent.
// Đính kèm (tối đa 1): GIF của GIPHY (server lấy lại URL theo id) hoặc ảnh trong bucket Storage "comment-images"
// (trình duyệt tải thẳng lên bằng link ký sẵn do server cấp, trong thư mục <user_id>/).
const crypto = require('crypto');
const supabaseAdmin = require('./config/supabaseAdmin');
const gifs = require('./gifs');

const TABLE = 'post_comments';
const BUCKET = 'comment-images';
const MAX_LEN = 2000;
const NAME_MAX = 50;
const RATE_WINDOW_MS = 60 * 1000; // tối đa RATE_MAX bình luận / phút / người
const RATE_MAX = 3;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024; // khớp file_size_limit của bucket
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const COLS = 'id, user_id, parent_id, author_name, body, created_at, attachment_type, attachment_url, attachment_width, attachment_height';

class CommentError extends Error {
    constructor(code, status) { super(code); this.code = code; this.status = status || 400; }
}

// Tên hiển thị: tên từ Google (nếu đăng nhập bằng Google), không thì phần trước @ của email. Không bao giờ lộ cả email.
function authorName(user) {
    const meta = (user && user.user_metadata) || {};
    let name = String(meta.display_name || meta.full_name || meta.name || meta.user_name || '').trim(); // display_name: tên tự đặt ở /ho-so
    if (!name) name = String((user && user.email) || '').split('@')[0];
    name = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    return name || 'user';
}

function cleanBody(text, allowEmpty) {
    const body = String(text == null ? '' : text)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '') // ký tự điều khiển
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (!body && !allowEmpty) throw new CommentError('empty');
    if (body.length > MAX_LEN) throw new CommentError('tooLong');
    return body;
}

function dim(n) {
    n = Math.round(Number(n));
    return Number.isFinite(n) && n > 0 && n <= 10000 ? n : null;
}

function toPublic(row, user) {
    const c = {
        id: row.id,
        parentId: row.parent_id,
        author: row.author_name,
        body: row.body,
        createdAt: row.created_at,
        mine: !!(user && row.user_id === user.id)
    };
    if (row.attachment_type && row.attachment_url) {
        c.attachment = { type: row.attachment_type, url: row.attachment_url, width: row.attachment_width, height: row.attachment_height };
    }
    return c;
}

// Bình luận của 1 bài, cũ trước mới sau (bình luận gốc + trả lời 1 cấp, ghép ở view)
async function list(postId, user) {
    const { data, error } = await supabaseAdmin
        .from(TABLE)
        .select(COLS)
        .eq('post_id', postId)
        .eq('is_hidden', false)
        .order('created_at', { ascending: true })
        .limit(1000);
    if (error) throw error;
    return (data || []).map(r => toPublic(r, user));
}

async function recentCount(user) {
    const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
    const { count, error } = await supabaseAdmin
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .gte('created_at', since);
    if (error) throw error;
    return count || 0;
}

// Link tải ảnh lên (dùng 1 lần) trong thư mục riêng của người dùng. Trình duyệt PUT file thẳng lên Storage.
// Giới hạn thêm số link tải lên (kể cả khi không gửi bình luận) để không bị dùng làm kho chứa file:
// tối đa TICKET_MAX link / 10 phút / người (đếm trong bộ nhớ của instance)
const TICKET_WINDOW_MS = 10 * 60 * 1000;
const TICKET_MAX = 10;
const tickets = new Map(); // user_id -> [thời điểm]
function takeTicket(userId) {
    const now = Date.now();
    const list = (tickets.get(userId) || []).filter(t => now - t < TICKET_WINDOW_MS);
    if (list.length >= TICKET_MAX) return false;
    list.push(now);
    tickets.set(userId, list);
    if (tickets.size > 5000) tickets.delete(tickets.keys().next().value);
    return true;
}

async function uploadTicket(user, contentType) {
    const ext = IMAGE_TYPES[String(contentType || '').toLowerCase()];
    if (!ext) throw new CommentError('badImage');
    if (await recentCount(user) >= RATE_MAX || !takeTicket(user.id)) throw new CommentError('tooFast', 429);
    const path = `${user.id}/${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    return { path, signedUrl: data.signedUrl };
}

// Kiểm tra ảnh đã tải lên: đúng thư mục của người này, tồn tại, đúng loại, không quá lớn
async function verifyImage(user, att) {
    const path = String(att.path || '');
    const m = path.match(/^([0-9a-f-]{36})\/([a-z0-9]+-[0-9a-f]{12}\.(jpg|png|webp|gif))$/);
    if (!m || m[1] !== user.id) throw new CommentError('badImage');
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).list(m[1], { search: m[2], limit: 1 });
    if (error) throw error;
    const obj = (data || []).find(o => o.name === m[2]);
    const meta = (obj && obj.metadata) || {};
    if (!obj) throw new CommentError('badImage');
    if (meta.size && meta.size > IMAGE_MAX_BYTES) throw new CommentError('badImage');
    if (meta.mimetype && !IMAGE_TYPES[String(meta.mimetype).toLowerCase()]) throw new CommentError('badImage');
    const url = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    return { attachment_type: 'image', attachment_url: url, attachment_path: path, attachment_width: dim(att.width), attachment_height: dim(att.height) };
}

async function resolveAttachment(user, att) {
    if (!att || typeof att !== 'object') return null;
    if (att.type === 'gif') {
        const g = await gifs.resolve(att.id);
        return { attachment_type: 'gif', attachment_url: g.url, attachment_path: null, attachment_width: dim(g.width), attachment_height: dim(g.height) };
    }
    if (att.type === 'image') return verifyImage(user, att);
    throw new CommentError('badAttachment');
}

async function removeFiles(paths) {
    paths = paths.filter(Boolean);
    if (!paths.length) return;
    const { error } = await supabaseAdmin.storage.from(BUCKET).remove(paths);
    if (error) console.error('comment image remove:', error.message);
}

async function add(user, postId, input) {
    input = input || {};
    const attachment = input.attachment && typeof input.attachment === 'object' ? input.attachment : null;
    const body = cleanBody(input.body, !!attachment);

    // Chống spam: đếm ở DB để đúng cả khi chạy nhiều instance
    if (await recentCount(user) >= RATE_MAX) throw new CommentError('tooFast', 429);

    // Trả lời: cha phải thuộc cùng bài; trả lời của trả lời thì gắn vào bình luận gốc (chỉ 1 cấp)
    let parent = null;
    const parentId = input.parentId;
    if (parentId != null && parentId !== '') {
        const pid = Number(parentId);
        if (!Number.isSafeInteger(pid) || pid <= 0) throw new CommentError('badParent');
        const { data: p, error: pErr } = await supabaseAdmin
            .from(TABLE).select('id, post_id, parent_id, is_hidden').eq('id', pid).maybeSingle();
        if (pErr) throw pErr;
        if (!p || p.post_id !== postId || p.is_hidden) throw new CommentError('badParent');
        parent = p.parent_id || p.id;
    }

    let att = null;
    try { att = await resolveAttachment(user, attachment); }
    catch (e) {
        if (e instanceof gifs.GifError) throw new CommentError(e.code, e.status);
        throw e;
    }

    const row = Object.assign({ post_id: postId, user_id: user.id, parent_id: parent, author_name: authorName(user), body }, att || {});
    const { data, error } = await supabaseAdmin.from(TABLE).insert(row).select(COLS).single();
    if (error) throw error;
    return toPublic(data, user);
}

// Chỉ xoá được bình luận của chính mình; các trả lời bên dưới tự xoá theo on delete cascade.
// Xoá luôn file ảnh của bình luận đó và của các trả lời bên dưới.
async function remove(user, id) {
    const cid = Number(id);
    if (!Number.isSafeInteger(cid) || cid <= 0) throw new CommentError('notFound', 404);
    const { data: own, error: oErr } = await supabaseAdmin
        .from(TABLE).select('id, attachment_path').eq('id', cid).eq('user_id', user.id).maybeSingle();
    if (oErr) throw oErr;
    if (!own) throw new CommentError('notFound', 404);
    const { data: replies, error: rErr } = await supabaseAdmin
        .from(TABLE).select('attachment_path').eq('parent_id', cid);
    if (rErr) throw rErr;
    const { error } = await supabaseAdmin.from(TABLE).delete().eq('id', cid).eq('user_id', user.id);
    if (error) throw error;
    await removeFiles([own.attachment_path].concat((replies || []).map(r => r.attachment_path)));
}

module.exports = { list, add, remove, uploadTicket, CommentError, MAX_LEN, IMAGE_MAX_BYTES };
