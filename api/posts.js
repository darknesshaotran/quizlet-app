// Bài viết (bảng public.posts trên Supabase). Bài được viết trực tiếp trên Supabase (Table Editor / SQL);
// app chỉ đọc các bài published = true bằng service role ở server, client không ghi được (RLS chỉ có policy select).
// body_html là phần thân HTML; luôn được lọc bằng sanitize-html trước khi in ra trang.
const sanitizeHtml = require('sanitize-html');
const supabaseAdmin = require('./config/supabaseAdmin');

const TABLE = 'posts';
const SLUG_RE = /^[a-z0-9-]+$/;
const LIST_COLS = 'slug, title, title_en, excerpt, excerpt_en, cover_image, tags, published_at';
const CACHE_MS = 60 * 1000; // bài sửa trên Supabase hiện lên sau tối đa 1 phút

const SANITIZE = {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
        'img', 'figure', 'figcaption', 'h1', 'h2', 'h5', 'h6', 'ruby', 'rt', 'rp',
        'mark', 'del', 'ins', 'sup', 'sub', 'details', 'summary', 'iframe', 'span'
    ]),
    allowedAttributes: {
        '*': ['class', 'id', 'lang', 'title'],
        a: ['href', 'name', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height', 'loading'],
        iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'title'],
        td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan', 'scope'],
        ol: ['start', 'type']
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
    // Chỉ cho nhúng video YouTube
    allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com'],
    transformTags: {
        // Link ra ngoài mở tab mới; ảnh tải lười
        a: (tag, attribs) => {
            if (/^https?:\/\//i.test(attribs.href || '')) {
                attribs.target = '_blank';
                attribs.rel = 'noopener noreferrer';
            }
            return { tagName: 'a', attribs };
        },
        img: (tag, attribs) => ({ tagName: 'img', attribs: Object.assign({ loading: 'lazy' }, attribs) })
    }
};

const cache = new Map(); // key -> { at, value }
async function cached(key, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = await load();
    if (value !== null) cache.set(key, { at: Date.now(), value }); // không cache slug không tồn tại
    return value;
}

function pick(row, field, lang) {
    return (lang === 'en' && row[field + '_en']) ? row[field + '_en'] : (row[field] || '');
}

function summary(row, lang) {
    return {
        slug: row.slug,
        title: pick(row, 'title', lang),
        excerpt: pick(row, 'excerpt', lang),
        cover: row.cover_image || '',
        tags: row.tags || [],
        publishedAt: row.published_at
    };
}

// Danh sách bài đã đăng, mới nhất trước
async function list(lang) {
    const rows = await cached('list', async () => {
        const { data, error } = await supabaseAdmin
            .from(TABLE)
            .select(LIST_COLS)
            .eq('published', true)
            .order('published_at', { ascending: false, nullsFirst: false })
            .limit(200);
        if (error) throw error;
        return data || [];
    });
    return rows.map(r => summary(r, lang));
}

// Một bài theo slug; null nếu không có / chưa đăng
async function get(slug, lang) {
    if (!SLUG_RE.test(slug || '')) return null;
    const row = await cached('post:' + slug, async () => {
        const { data, error } = await supabaseAdmin
            .from(TABLE)
            .select('*')
            .eq('slug', slug)
            .eq('published', true)
            .maybeSingle();
        if (error) throw error;
        if (!data) return null;
        // Lọc sẵn cả 2 ngôn ngữ một lần rồi cache
        data.body_html = sanitizeHtml(data.body_html || '', SANITIZE);
        data.body_html_en = data.body_html_en ? sanitizeHtml(data.body_html_en, SANITIZE) : '';
        return data;
    });
    if (!row) return null;
    return Object.assign(summary(row, lang), {
        id: row.id,
        bodyHtml: pick(row, 'body_html', lang),
        updatedAt: row.updated_at
    });
}

module.exports = { list, get, sanitize: html => sanitizeHtml(html || '', SANITIZE) };
