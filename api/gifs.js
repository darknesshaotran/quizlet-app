// Tìm GIF qua GIPHY. Gọi từ server để API key (env GIPHY_API_KEY) không lộ ra trình duyệt.
// Không có key -> enabled() = false, trang ẩn nút GIF.
// Khi lưu bình luận, server lấy lại GIF theo id từ GIPHY (không tin URL do trình duyệt gửi lên).
const API = 'https://api.giphy.com/v1/gifs';
const RATING = 'pg-13';
const PAGE = 24;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;
const ID_RE = /^[A-Za-z0-9]{1,64}$/;
const MEDIA_HOST_RE = /^(media\d*|i)\.giphy\.com$/;

const cache = new Map();

function enabled() { return !!process.env.GIPHY_API_KEY; }

class GifError extends Error {
    constructor(code, status) { super(code); this.code = code; this.status = status || 400; }
}

async function giphy(path, params) {
    const qs = new URLSearchParams(Object.assign({ api_key: process.env.GIPHY_API_KEY }, params));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
        const r = await fetch(API + path + '?' + qs.toString(), { signal: ctrl.signal });
        if (r.status === 404) return null;
        if (!r.ok) throw new Error('GIPHY HTTP ' + r.status);
        return await r.json();
    } finally {
        clearTimeout(timer);
    }
}

function safeMediaUrl(u) {
    try {
        const url = new URL(u);
        return url.protocol === 'https:' && MEDIA_HOST_RE.test(url.hostname) ? url.href : null;
    } catch (e) { return null; }
}

// Ô chọn GIF: ảnh nhỏ, nhẹ
function toPreview(g) {
    const im = (g && g.images) || {};
    const p = im.fixed_width_downsampled || im.fixed_width || im.preview_gif;
    const url = p && safeMediaUrl(p.url);
    if (!url || !ID_RE.test(g.id || '')) return null;
    return { id: g.id, url, width: +p.width || 200, height: +p.height || 150, title: String(g.title || '').slice(0, 100) };
}

async function search(q, offset) {
    if (!enabled()) throw new GifError('disabled', 503);
    q = String(q || '').trim().slice(0, 50);
    offset = Math.max(0, Math.min(Number(offset) || 0, 500));
    const key = q.toLowerCase() + '|' + offset;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const params = { limit: PAGE, offset, rating: RATING };
    const data = q ? await giphy('/search', Object.assign({ q }, params)) : await giphy('/trending', params);
    const value = {
        items: ((data && data.data) || []).map(toPreview).filter(Boolean),
        next: data && data.pagination && (data.pagination.offset + data.pagination.count < data.pagination.total_count)
            ? offset + PAGE : null
    };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), value });
    return value;
}

// Bản dùng trong bình luận: lấy lại từ GIPHY theo id, chọn bản "downsized" (nhẹ, chất lượng ổn)
async function resolve(id) {
    if (!enabled()) throw new GifError('disabled', 503);
    if (!ID_RE.test(String(id || ''))) throw new GifError('badGif');
    const data = await giphy('/' + id, {});
    const g = data && data.data;
    if (!g || !g.images) throw new GifError('badGif');
    if (g.rating && !['g', 'pg', 'pg-13'].includes(String(g.rating).toLowerCase())) throw new GifError('badGif');
    const im = g.images;
    const pick = im.downsized_medium || im.downsized || im.fixed_width || im.original;
    const url = pick && safeMediaUrl(pick.url);
    if (!url) throw new GifError('badGif');
    return { url, width: +pick.width || null, height: +pick.height || null };
}

module.exports = { enabled, search, resolve, GifError };
