/* Chế độ "lật trang" cho trang thi thử (kiểu app Books trên iPad).
 *
 * Lật kiểu gập giấy: góc trang đi theo ngón tay, thấy mặt sau tờ giấy và bóng đổ (xem _setPoint).
 * Nhận #t-body đã vẽ sẵn ở dạng cuộn (h2 + section.tm...), cắt nội dung thành từng trang
 * vừa khít chiều cao cho trước rồi cho lật bằng: kéo ngón tay / chuột theo chiều ngang,
 * chạm mép trái/phải, nút ‹ › hoặc phím mũi tên.
 * Phần tử câu hỏi được DI CHUYỂN (không nhân bản) nên id #q-... và mọi listener ở #t-body vẫn dùng được.
 */
(function () {
    'use strict';

    var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var INTERACTIVE = 'button, a, input, select, textarea, label, [role="radio"], .tp-table-wrap';

    function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function ease(t) { return 1 - Math.pow(1 - t, 3); }

    function TestBook(body, opts) {
        this.body = body;
        this.opts = opts || {};
        this.pages = [];
        this.cur = 0;
        this.turn = null;      // { dir, page, under, p }
        this.drag = null;
        this.anim = 0;
        this.suppressClick = false;
        this._bound = [];
    }

    // ---------- Chia trang ----------
    TestBook.prototype.build = function (height) {
        var self = this, body = this.body;
        var units = [];
        Array.prototype.slice.call(body.children).forEach(function (ch) {
            if (ch.matches('h2')) { units.push({ kind: 'pre', el: ch }); return; }
            if (!ch.matches('section.tm')) return;
            var head = ch.querySelector(':scope > .tm-head');
            var instr = ch.querySelector(':scope > .tm-instr');
            if (head) { ch._headClone = head.cloneNode(true); ch._headClone.classList.add('tm-head-cont'); }
            units.push({ kind: 'mhead', els: [head, instr].filter(Boolean), sec: ch });
            Array.prototype.slice.call(ch.children).forEach(function (c) {
                if (c !== head && c !== instr) units.push({ kind: 'item', el: c, sec: ch });
            });
        });
        body.innerHTML = '';

        var book = el('div', 'book');
        var stage = el('div', 'book-stage');
        stage.style.height = Math.round(height) + 'px';
        var ctrl = el('div', 'book-ctrl');
        ctrl.innerHTML =
            '<button type="button" class="book-btn" data-dir="prev" aria-label="' + (this.opts.prevLabel || 'Previous') + '">‹</button>' +
            '<span class="book-label"></span>' +
            '<button type="button" class="book-btn" data-dir="next" aria-label="' + (this.opts.nextLabel || 'Next') + '">›</button>';
        book.appendChild(stage);
        book.appendChild(ctrl);
        body.appendChild(book);
        this.book = book; this.stage = stage; this.ctrl = ctrl;
        this.label = ctrl.querySelector('.book-label');
        // Lớp vẽ lúc đang lật: bóng trên trang dưới + phần giấy bị gập (mặt sau)
        var shadowWrap = el('div', 'bk-shadow-wrap'), shadow = el('div', 'bk-shadow');
        shadowWrap.appendChild(shadow);
        var flapWrap = el('div', 'bk-flap-wrap'), flap = el('div', 'bk-flap');
        var flapInk = el('div', 'bk-flap-ink'), flapShade = el('div', 'bk-flap-shade');
        flap.appendChild(flapInk); flap.appendChild(flapShade); flapWrap.appendChild(flap);
        stage.appendChild(shadowWrap); stage.appendChild(flapWrap);
        this.shadowWrap = shadowWrap; this.shadow = shadow;
        this.flapWrap = flapWrap; this.flap = flap; this.flapInk = flapInk; this.flapShade = flapShade;

        var pages = this.pages = [];
        function newPage() {
            var pg = el('div', 'bp');
            var front = el('div', 'bp-front');
            var content = el('div', 'bp-content');
            var foot = el('div', 'bp-foot');
            front.appendChild(content); front.appendChild(foot);
            pg.appendChild(front);
            pg.appendChild(el('div', 'bp-back'));
            pg.appendChild(el('div', 'bp-shade'));
            stage.appendChild(pg);
            pg._content = content; pg._foot = foot; pg._wrap = null; pg._items = 0;
            pages.push(pg);
            return pg;
        }
        function newWrap(pg, sec) {
            var w = el('section', sec.className);
            w.setAttribute('data-type', sec.getAttribute('data-type') || '');
            w._sec = sec;
            pg._content.appendChild(w);
            pg._wrap = w;
            return w;
        }
        // Đặt (các phần mở đầu đang chờ +) 1 mục vào trang; tràn thì gỡ ra và báo false
        function place(pg, pend, item, allowOverflow) {
            var added = [], prevWrap = pg._wrap, wrap = null;
            pend.forEach(function (u) {
                if (u.kind === 'pre') { pg._content.appendChild(u.el); added.push(u.el); pg._wrap = null; }
                else { wrap = newWrap(pg, u.sec); u.els.forEach(function (e) { wrap.appendChild(e); }); added.push(wrap); }
            });
            if (!wrap) {
                if (pg._wrap && pg._wrap._sec === item.sec) wrap = pg._wrap;
                else {
                    wrap = newWrap(pg, item.sec);
                    if (item.sec._headClone) wrap.appendChild(item.sec._headClone.cloneNode(true));
                    added.push(wrap);
                }
            }
            wrap.appendChild(item.el);
            var c = pg._content;
            if (!allowOverflow && pg._items > 0 && c.scrollHeight > c.clientHeight + 1) {
                if (added.indexOf(wrap) < 0) wrap.removeChild(item.el);
                added.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
                pg._wrap = prevWrap;
                return false;
            }
            pg._items++;
            return true;
        }

        var pg = newPage(), pend = [];
        units.forEach(function (u) {
            if (u.kind !== 'item') { pend.push(u); return; }
            if (!place(pg, pend, u, false)) { pg = newPage(); place(pg, pend, u, true); }
            pend = [];
        });

        var n = pages.length;
        pages.forEach(function (p, i) { p._foot.textContent = (i + 1) + ' / ' + n; });
        this.cur = clamp(this.cur, 0, n - 1);
        this._wire();
        this.render();
    };

    // ---------- Hiển thị trạng thái tĩnh ----------
    TestBook.prototype.render = function () {
        var cur = this.cur;
        this.pages.forEach(function (p, i) {
            var on = i === cur || i === cur + 1;
            p.style.visibility = on ? 'visible' : 'hidden';
            p.style.transform = '';
            p.style.clipPath = ''; p.style.webkitClipPath = '';
            p.style.zIndex = i === cur ? 30 : (i === cur + 1 ? 20 : 10);
            p.classList.toggle('is-current', i === cur);
            p.setAttribute('aria-hidden', i === cur ? 'false' : 'true');
        });
        var n = this.pages.length;
        this.label.textContent = (this.opts.pageLabel ? this.opts.pageLabel(cur + 1, n) : (cur + 1) + ' / ' + n);
        this.ctrl.querySelector('[data-dir="prev"]').disabled = cur <= 0;
        this.ctrl.querySelector('[data-dir="next"]').disabled = cur >= n - 1;
        if (this.opts.onChange) this.opts.onChange(cur, n);
    };

    // ---------- Lật kiểu gập giấy (như app Books) ----------
    // Trang rộng W, cao H, gáy sách ở x = 0. Góc đang lật C = (W, cy) (cy = 0: góc trên, H: góc dưới).
    // Góc giấy được kéo tới điểm P; đường gấp là đường trung trực của đoạn CP:
    //   - phía gáy của đường gấp: mặt trước của tờ đang lật (clip-path)
    //   - phía góc C: lộ ra trang bên dưới (có bóng đổ dọc đường gấp)
    //   - phần bị gập = đối xứng của phần phía C qua đường gấp: mặt sau tờ giấy (chữ in ngược, mờ)
    // Lật tới: P đi từ C tới (-W, cy). Lật lùi: tờ trước "mở" lại, P đi từ (-W, cy) về C.
    function clipHalf(poly, f, keepPositive) {   // Sutherland–Hodgman với 1 nửa mặt phẳng
        var out = [];
        for (var i = 0; i < poly.length; i++) {
            var a = poly[i], b = poly[(i + 1) % poly.length];
            var fa = f(a), fb = f(b);
            var ina = keepPositive ? fa >= 0 : fa < 0, inb = keepPositive ? fb >= 0 : fb < 0;
            if (ina) out.push(a);
            if (ina !== inb) { var t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
        }
        return out;
    }
    function polyCss(pts) {
        if (pts.length < 3) return 'polygon(0 0, 0 0, 0 0)';
        return 'polygon(' + pts.map(function (p) { return p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px'; }).join(', ') + ')';
    }
    function setClip(node, v) { node.style.clipPath = v; node.style.webkitClipPath = v; }

    TestBook.prototype._startTurn = function (dir, cornerY) {
        var cur = this.cur, pages = this.pages;
        if (dir === 'next' && cur >= pages.length - 1) return false;
        if (dir === 'prev' && cur <= 0) return false;
        var page = dir === 'next' ? pages[cur] : pages[cur - 1];   // tờ đang lật
        var under = dir === 'next' ? pages[cur + 1] : pages[cur];   // trang lộ ra bên dưới
        pages.forEach(function (p) { if (p !== page && p !== under) p.style.visibility = 'hidden'; });
        page.style.visibility = 'visible'; page.style.zIndex = 30;
        under.style.visibility = 'visible'; under.style.zIndex = 20;

        var W = this.stage.clientWidth || 1, H = this.stage.clientHeight || 1;
        var cy = cornerY === 0 ? 0 : H;
        // Mặt sau tờ giấy: bản sao mờ của chính trang đó (sẽ bị lật ngược bởi phép đối xứng)
        this.flapInk.innerHTML = '';
        var clone = page.querySelector('.bp-front').cloneNode(true);
        clone.removeAttribute('id');
        Array.prototype.forEach.call(clone.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
        this.flapInk.appendChild(clone);
        var cc = clone.querySelector('.bp-content'); if (cc) cc.scrollTop = page._content.scrollTop;

        this.turn = { dir: dir, page: page, under: under, W: W, H: H, cy: cy, x: 0, y: cy };
        this.book.classList.add('is-turning');
        if (dir === 'next') this._setPoint(W, cy); else this._setPoint(-W, cy);
        return true;
    };

    TestBook.prototype._setPoint = function (x, y) {
        var t = this.turn; if (!t) return;
        var W = t.W, H = t.H, cy = t.cy;
        // Tờ giấy dính ở gáy: góc không thể xa điểm gáy cùng cạnh hơn W, xa điểm gáy cạnh kia hơn đường chéo
        var dx = x, dy = y - cy, r = Math.sqrt(dx * dx + dy * dy);
        if (r > W) { x = dx * W / r; y = cy + dy * W / r; }
        var D = Math.sqrt(W * W + H * H), oy = H - cy;
        dx = x; dy = y - oy; r = Math.sqrt(dx * dx + dy * dy);
        if (r > D) { x = dx * D / r; y = oy + dy * D / r; }
        t.x = x; t.y = y;

        var vx = x - W, vy = y - cy, len = Math.sqrt(vx * vx + vy * vy);
        if (len < 0.5) {   // chưa gập
            setClip(t.page, ''); this.flapWrap.style.display = 'none'; this.shadowWrap.style.display = 'none';
            return;
        }
        this.flapWrap.style.display = ''; this.shadowWrap.style.display = '';
        var nx = vx / len, ny = vy / len, mx = (x + W) / 2, my = (y + cy) / 2, k = mx * nx + my * ny;
        function f(p) { return p[0] * nx + p[1] * ny - k; }   // > 0: phía gáy, < 0: phía góc C
        var rect = [[0, 0], [W, 0], [W, H], [0, H]];
        var front = clipHalf(rect, f, true), fold = clipHalf(rect, f, false);

        setClip(t.page, polyCss(front));
        // Phần gập: phần phía C, đối xứng qua đường gấp
        var a = 1 - 2 * nx * nx, b = -2 * nx * ny, d = 1 - 2 * ny * ny;
        this.flap.style.transform = 'matrix(' + [a, b, b, d, 2 * k * nx, 2 * k * ny].map(function (v) { return v.toFixed(5); }).join(',') + ')';
        setClip(this.flap, polyCss(fold));
        setClip(this.shadowWrap, polyCss(fold));

        // Dải màu dọc đường gấp (cùng 1 hệ toạ độ cho bóng trên trang dưới và độ cong trên mặt sau)
        var ang = Math.atan2(-ny, -nx) * 180 / Math.PI;   // hướng từ đường gấp về phía góc C
        var g = 'translate(' + mx.toFixed(1) + 'px,' + my.toFixed(1) + 'px) rotate(' + ang.toFixed(2) + 'deg) translate(0,-50%)';
        var reach = Math.max(1, len / 2);                // khoảng cách đường gấp -> góc C
        var prog = clamp(len / (2 * W), 0, 1), s = Math.sin(Math.PI * prog);
        this.flapShade.style.transform = g;
        this.flapShade.style.width = reach + 'px';
        this.shadow.style.transform = g;
        this.shadow.style.width = Math.min(reach, W * 0.35) + 'px';
        this.shadow.style.opacity = (0.25 + 0.75 * s).toFixed(3);
        this.flapWrap.style.setProperty('--curl', (0.35 + 0.65 * s).toFixed(3));
    };

    TestBook.prototype._progress = function () {
        var t = this.turn; if (!t) return 0;
        var p = (t.W - t.x) / (2 * t.W);              // 0: phẳng ở bên phải, 1: đã lật hết sang trái
        return t.dir === 'next' ? p : 1 - p;
    };

    // Chạy P tới đích; lift: nhấc góc lên một chút giữa đường (lật bằng nút/phím cho tự nhiên)
    TestBook.prototype._finish = function (complete, done, lift) {
        var self = this, t = this.turn; if (!t) return;
        var W = t.W, cy = t.cy;
        var toX = (t.dir === 'next') === !!complete ? -W : W;
        var fromX = t.x, fromY = t.y;
        var dist = Math.abs(toX - fromX) / (2 * W);
        var dur = REDUCED ? 0 : 160 + 520 * dist;
        var start = null;
        cancelAnimationFrame(this.anim);
        function step(ts) {
            if (start === null) start = ts;
            var k = dur ? clamp((ts - start) / dur, 0, 1) : 1, e = ease(k);
            var y = fromY + (cy - fromY) * e + (lift || 0) * Math.sin(Math.PI * k);
            self._setPoint(fromX + (toX - fromX) * e, y);
            if (k < 1) { self.anim = requestAnimationFrame(step); return; }
            if (complete) self.cur += t.dir === 'next' ? 1 : -1;
            self.turn = null;
            self.book.classList.remove('is-turning');
            self.flapInk.innerHTML = '';
            self.render();
            if (complete && t.dir === 'next') self.pages[self.cur]._content.scrollTop = 0;
            if (done) done();
        }
        this.anim = requestAnimationFrame(step);
    };

    TestBook.prototype._auto = function (dir, done) {
        if (this.turn) return;
        var H = this.stage.clientHeight || 1;
        if (this._startTurn(dir, H)) this._finish(true, done, -H * 0.18);   // góc dưới nhấc lên giữa đường
    };
    TestBook.prototype.next = function (done) { this._auto('next', done); };
    TestBook.prototype.prev = function (done) { this._auto('prev', done); };
    TestBook.prototype.goTo = function (i, animate, done) {
        i = clamp(i, 0, this.pages.length - 1);
        if (i === this.cur || this.turn) { if (done) done(); return; }
        if (animate && Math.abs(i - this.cur) === 1) { (i > this.cur ? this.next : this.prev).call(this, done); return; }
        this.cur = i; this.render(); if (done) done();
    };
    TestBook.prototype.pageIndexOf = function (node) {
        var pg = node && node.closest ? node.closest('.bp') : null;
        return this.pages.indexOf(pg);
    };
    // Mở trang chứa phần tử rồi cuộn (bên trong trang) tới nó
    TestBook.prototype.reveal = function (node) {
        var self = this, i = this.pageIndexOf(node);
        if (i < 0) return;
        this.goTo(i, true, function () {
            var c = self.pages[i]._content;
            var top = node.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop - 12;
            c.scrollTop = Math.max(0, top);
            node.classList.add('is-flash');
            setTimeout(function () { node.classList.remove('is-flash'); }, 900);
        });
    };
    // Câu hỏi đầu tiên đang thấy (để giữ chỗ khi chia lại trang)
    TestBook.prototype.anchorId = function () {
        var pg = this.pages[this.cur]; if (!pg) return null;
        var q = pg.querySelector('.tq');
        return q ? q.getAttribute('data-id') : null;
    };

    // ---------- Cử chỉ ----------
    TestBook.prototype._on = function (target, type, fn, opt) {
        target.addEventListener(type, fn, opt);
        this._bound.push([target, type, fn, opt]);
    };
    TestBook.prototype._wire = function () {
        var self = this, stage = this.stage;

        this._on(this.ctrl, 'click', function (e) {
            var b = e.target.closest('.book-btn'); if (!b) return;
            if (b.getAttribute('data-dir') === 'next') self.next(); else self.prev();
        });

        this._on(stage, 'pointerdown', function (e) {
            if (self.turn || (e.pointerType === 'mouse' && e.button !== 0)) return;
            var r = stage.getBoundingClientRect();
            self.drag = { x: e.clientX, y: e.clientY, sx: e.clientX - r.left, sy: e.clientY - r.top, id: e.pointerId, mode: null, lx: e.clientX, lt: performance.now(), v: 0 };
        });
        this._on(window, 'pointermove', function (e) {
            var d = self.drag; if (!d || e.pointerId !== d.id) return;
            var dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (!d.mode) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (Math.abs(dx) > Math.abs(dy) * 1.2) {
                    var dir = dx < 0 ? 'next' : 'prev';
                    // Chạm nửa trên thì lật góc trên, nửa dưới thì góc dưới
                    var cornerY = d.sy < (stage.clientHeight || 1) / 2 ? 0 : 1;
                    d.mode = self._startTurn(dir, cornerY) ? dir : 'none';
                    if (d.mode !== 'none') { try { stage.setPointerCapture(e.pointerId); } catch (err) {} }
                } else { d.mode = 'none'; }
            }
            if (d.mode !== 'next' && d.mode !== 'prev') return;
            e.preventDefault();
            var t = self.turn, W = t.W;
            var y = t.cy + dy;
            if (d.mode === 'next') {
                self._setPoint(W + dx, y);                       // góc giấy đi theo ngón tay
            } else {
                // Lật lùi: mép gập đi từ gáy sang phải theo ngón tay, tới mép phải màn hình là mở hết
                var foldX = clamp(dx * W / Math.max(60, W - d.sx), 0, W);
                self._setPoint(2 * foldX - W, y);
            }
            var now = performance.now();
            d.v = (e.clientX - d.lx) / Math.max(1, now - d.lt);   // px/ms
            d.lx = e.clientX; d.lt = now;
        }, { passive: false });
        function end(e, cancelled) {
            var d = self.drag; if (!d || e.pointerId !== d.id) return;
            self.drag = null;
            if (d.mode === 'next' || d.mode === 'prev') {
                self.suppressClick = true;
                setTimeout(function () { self.suppressClick = false; }, 60);
                var fast = d.mode === 'next' ? d.v < -0.45 : d.v > 0.45;
                var back = d.mode === 'next' ? d.v > 0.3 : d.v < -0.3;   // đang kéo ngược lại thì huỷ
                self._finish(!cancelled && !back && (self._progress() > 0.22 || fast));
            }
        }
        this._on(window, 'pointerup', function (e) { end(e, false); });
        this._on(window, 'pointercancel', function (e) { end(e, true); });

        // Vừa kéo lật xong thì bỏ cú click (để không lỡ chọn đáp án)
        this._on(stage, 'click', function (e) {
            if (self.suppressClick) { e.preventDefault(); e.stopPropagation(); }
        }, true);
        // Chạm mép trái/phải trang để lật (như app Books)
        this._on(stage, 'click', function (e) {
            if (self.turn || e.defaultPrevented || e.target.closest(INTERACTIVE)) return;
            var r = stage.getBoundingClientRect(), x = e.clientX - r.left;
            if (x < r.width * 0.12) self.prev();
            else if (x > r.width * 0.88) self.next();
        });
        this._on(document, 'keydown', function (e) {
            if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
            if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); self.next(); }
            else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); self.prev(); }
        });
    };

    TestBook.prototype.destroy = function () {
        cancelAnimationFrame(this.anim);
        this._bound.forEach(function (b) { b[0].removeEventListener(b[1], b[2], b[3]); });
        this._bound = [];
        this.turn = null; this.drag = null;
    };

    window.TestBook = TestBook;
})();
