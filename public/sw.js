/* Service worker: cài web lên màn hình chính + học khi mất mạng.
 *
 * - Trang HTML: luôn lấy mạng trước (để thấy nội dung mới nhất); mất mạng thì mở bản đã xem gần nhất,
 *   chưa từng xem thì hiện /offline.html. Chỉ lưu các trang học/đọc (danh sách PAGE_PREFIXES).
 * - CSS/JS có ?v=<hash> (link do server tạo, đổi khi file đổi): lưu lần đầu rồi dùng lại, xoá các bản cũ cùng đường dẫn.
 * - CSS/JS/font khác: dùng bản đã lưu ngay, đồng thời tải bản mới về cho lần sau.
 * - Ảnh đề thi / bài viết: lưu lần đầu rồi dùng lại (file không đổi nội dung).
 * - KHÔNG bao giờ lưu /api/*, đăng nhập / đăng xuất, request không phải GET.
 * - Đăng xuất (POST /logout): xoá các trang đã lưu (có tên tài khoản, tiến độ...).
 *
 * Đổi VERSION khi muốn bỏ toàn bộ cache cũ.
 */
var VERSION = 'v2';
var STATIC = 'static-' + VERSION;
var PAGES = 'pages-' + VERSION;
var IMAGES = 'images-' + VERSION;
var CDN = 'cdn-' + VERSION;      // Google Fonts (font chữ Nhật chia thành rất nhiều file nhỏ) + thư viện từ CDN
var MAX_PAGES = 80;
var MAX_IMAGES = 300;
var MAX_CDN = 400;

var PRECACHE = ['/offline.html', '/icons/icon-192.png', '/icons/favicon-48.png'];
var PAGE_PREFIXES = ['/quizlet/', '/quiz/', '/thi-thu', '/bai-viet', '/dashboard'];
var NEVER = /^\/(api|auth|login|register|logout|lang|import)(\/|$)/;
var CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', function (e) {
    e.waitUntil(caches.open(STATIC).then(function (c) { return c.addAll(PRECACHE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
    var keep = [STATIC, PAGES, IMAGES, CDN];
    e.waitUntil(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) { return keep.indexOf(k) < 0; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
});

function trim(cacheName, max) {
    return caches.open(cacheName).then(function (c) {
        return c.keys().then(function (keys) {
            if (keys.length <= max) return;
            return Promise.all(keys.slice(0, keys.length - max).map(function (k) { return c.delete(k); }));
        });
    });
}

function isPage(path) {
    if (path === '/') return true;
    return PAGE_PREFIXES.some(function (p) { var base = p.replace(/\/$/, ''); return path === base || path.indexOf(base + '/') === 0; });
}

// Trang HTML: mạng trước, mất mạng thì dùng bản đã lưu
function networkFirstPage(e, url) {
    var req = e.request;
    return fetch(req).then(function (res) {
        // Không lưu trang bị chuyển hướng (VD: sang /login) hoặc lỗi
        if (res.ok && !res.redirected && res.type === 'basic' && isPage(url.pathname)) {
            var copy = res.clone();
            e.waitUntil(caches.open(PAGES).then(function (c) { return c.put(req, copy); }).then(function () { return trim(PAGES, MAX_PAGES); }));
        }
        return res;
    }).catch(function () {
        return caches.open(PAGES).then(function (c) {
            return c.match(req).then(function (hit) {
                // /?source=pwa (mở từ icon) dùng chung bản lưu của trang chủ
                return hit || (url.pathname === '/' ? c.match('/', { ignoreSearch: true }) : null);
            });
        }).then(function (hit) { return hit || caches.match('/offline.html'); });
    });
}

// CSS/JS/font: trả bản đã lưu ngay, tải bản mới ở nền
function staleWhileRevalidate(e, cacheName, max) {
    return caches.open(cacheName).then(function (c) {
        return c.match(e.request).then(function (hit) {
            var net = fetch(e.request).then(function (res) {
                if (res.ok || res.type === 'opaque') {
                    c.put(e.request, res.clone()).then(function () { if (max) return trim(cacheName, max); });
                }
                return res;
            });
            if (hit) { e.waitUntil(net.catch(function () {})); return hit; }
            return net;
        });
    });
}

// CSS/JS có mã phiên bản: nội dung của một link không bao giờ đổi -> có rồi thì dùng luôn.
// Tải bản mới thì xoá các bản cũ cùng đường dẫn (khác ?v=) cho cache khỏi phình.
function cacheFirstVersioned(e, url) {
    return caches.open(STATIC).then(function (c) {
        return c.match(e.request).then(function (hit) {
            if (hit) return hit;
            return fetch(e.request).then(function (res) {
                if (res.ok) {
                    var copy = res.clone();
                    e.waitUntil(c.keys().then(function (keys) {
                        return Promise.all(keys.filter(function (k) {
                            var u = new URL(k.url);
                            return u.pathname === url.pathname && u.search !== url.search;
                        }).map(function (k) { return c.delete(k); }));
                    }).then(function () { return c.put(e.request, copy); }));
                }
                return res;
            });
        });
    });
}

// Ảnh: có rồi thì dùng luôn
function cacheFirstImage(e) {
    return caches.open(IMAGES).then(function (c) {
        return c.match(e.request).then(function (hit) {
            if (hit) return hit;
            return fetch(e.request).then(function (res) {
                if (res.ok) {
                    c.put(e.request, res.clone());
                    e.waitUntil(trim(IMAGES, MAX_IMAGES));
                }
                return res;
            });
        });
    });
}

self.addEventListener('fetch', function (e) {
    var req = e.request;
    var url = new URL(req.url);
    var same = url.origin === self.location.origin;

    if (req.method !== 'GET') {
        if (same && req.method === 'POST' && url.pathname === '/logout') e.waitUntil(caches.delete(PAGES));
        return;
    }
    if (same) {
        if (NEVER.test(url.pathname) || url.pathname === '/sw.js') return;
        if (req.mode === 'navigate') { e.respondWith(networkFirstPage(e, url)); return; }
        if (/\.(css|js)$/.test(url.pathname) && url.searchParams.has('v')) { e.respondWith(cacheFirstVersioned(e, url)); return; }
        if (/\.(css|js|webmanifest)$/.test(url.pathname)) { e.respondWith(staleWhileRevalidate(e, STATIC)); return; }
        if (/^\/(de-thi|posts|icons)\//.test(url.pathname) && /\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname)) {
            e.respondWith(cacheFirstImage(e)); return;
        }
        return;
    }
    if (CDN_HOSTS.indexOf(url.hostname) >= 0) e.respondWith(staleWhileRevalidate(e, CDN, MAX_CDN));
});
