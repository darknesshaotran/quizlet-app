/* Chế độ "lật trang" cho trang thi thử (kiểu app Books trên iPad).
 *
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
            p.style.transform = i < cur ? 'rotateY(-180deg)' : '';
            p.style.zIndex = i === cur ? 30 : (i === cur + 1 ? 20 : (i < cur ? 40 : 10));
            p.style.setProperty('--turn', 0);
            p.style.setProperty('--shade', 0);
            p.classList.toggle('is-current', i === cur);
            p.setAttribute('aria-hidden', i === cur ? 'false' : 'true');
        });
        var n = this.pages.length;
        this.label.textContent = (this.opts.pageLabel ? this.opts.pageLabel(cur + 1, n) : (cur + 1) + ' / ' + n);
        this.ctrl.querySelector('[data-dir="prev"]').disabled = cur <= 0;
        this.ctrl.querySelector('[data-dir="next"]').disabled = cur >= n - 1;
        if (this.opts.onChange) this.opts.onChange(cur, n);
    };

    // ---------- Lật ----------
    TestBook.prototype._startTurn = function (dir) {
        var cur = this.cur;
        if (dir === 'next' && cur >= this.pages.length - 1) return false;
        if (dir === 'prev' && cur <= 0) return false;
        var page = dir === 'next' ? this.pages[cur] : this.pages[cur - 1];
        var under = dir === 'next' ? this.pages[cur + 1] : this.pages[cur];
        page.style.visibility = 'visible';
        under.style.visibility = 'visible';
        page.style.zIndex = 40;
        under.style.zIndex = 20;
        // Lật lùi: trang kế tiếp (cur+1) cũng đang z-index 20 và nằm sau trong DOM -> sẽ che mất trang đang xem
        if (dir === 'prev' && this.pages[cur + 1]) this.pages[cur + 1].style.visibility = 'hidden';
        this.turn = { dir: dir, page: page, under: under, p: 0 };
        this.book.classList.add('is-turning');
        this._setP(0);
        return true;
    };
    TestBook.prototype._setP = function (p) {
        var t = this.turn; if (!t) return;
        t.p = p;
        // Lật lùi: tờ giấy đi từ -90° (dựng đứng ở gáy) về 0°. Đoạn -180°..-90° nằm bên trái gáy = ngoài màn hình,
        // nếu đi qua đó thì nửa đầu cú vuốt không thấy gì chuyển động.
        var deg = t.dir === 'next' ? -180 * p : -90 * (1 - p);
        t.page.style.transform = 'rotateY(' + deg.toFixed(2) + 'deg)';
        var bend = Math.sin(Math.PI * clamp(-deg / 180, 0, 1));    // tối nhất khi trang dựng đứng
        t.page.style.setProperty('--turn', (bend * 0.55).toFixed(3));
        var shade = t.dir === 'next' ? (1 - p) * 0.28 : p * 0.28;  // bóng đổ lên trang bên dưới
        t.under.style.setProperty('--shade', shade.toFixed(3));
    };
    TestBook.prototype._finish = function (complete, done) {
        var self = this, t = this.turn; if (!t) return;
        var from = t.p, to = complete ? 1 : 0;
        var dur = REDUCED ? 0 : 120 + 420 * Math.abs(to - from);
        var start = null;
        cancelAnimationFrame(this.anim);
        function step(ts) {
            if (start === null) start = ts;
            var k = dur ? clamp((ts - start) / dur, 0, 1) : 1;
            self._setP(from + (to - from) * ease(k));
            if (k < 1) { self.anim = requestAnimationFrame(step); return; }
            if (complete) self.cur += t.dir === 'next' ? 1 : -1;
            self.turn = null;
            self.book.classList.remove('is-turning');
            self.render();
            if (complete) self.pages[self.cur]._content.scrollTop = t.dir === 'next' ? 0 : self.pages[self.cur]._content.scrollTop;
            if (done) done();
        }
        this.anim = requestAnimationFrame(step);
    };

    TestBook.prototype.next = function (done) { if (!this.turn && this._startTurn('next')) this._finish(true, done); };
    TestBook.prototype.prev = function (done) { if (!this.turn && this._startTurn('prev')) this._finish(true, done); };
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
            self.drag = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, mode: null, lx: e.clientX, lt: performance.now(), v: 0 };
        });
        this._on(window, 'pointermove', function (e) {
            var d = self.drag; if (!d || e.pointerId !== d.id) return;
            var dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (!d.mode) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (Math.abs(dx) > Math.abs(dy) * 1.2) {
                    var dir = dx < 0 ? 'next' : 'prev';
                    d.mode = self._startTurn(dir) ? dir : 'none';
                    if (d.mode !== 'none') { try { stage.setPointerCapture(e.pointerId); } catch (err) {} }
                } else { d.mode = 'none'; }
            }
            if (d.mode !== 'next' && d.mode !== 'prev') return;
            e.preventDefault();
            var w = stage.clientWidth || 1;
            var p = clamp((d.mode === 'next' ? -dx : dx) / (w * 0.9), 0, 1);
            var now = performance.now();
            d.v = (e.clientX - d.lx) / Math.max(1, now - d.lt);   // px/ms
            d.lx = e.clientX; d.lt = now;
            self._setP(p);
        }, { passive: false });
        function end(e, cancelled) {
            var d = self.drag; if (!d || e.pointerId !== d.id) return;
            self.drag = null;
            if (d.mode === 'next' || d.mode === 'prev') {
                self.suppressClick = true;
                setTimeout(function () { self.suppressClick = false; }, 60);
                var fast = d.mode === 'next' ? d.v < -0.45 : d.v > 0.45;
                self._finish(!cancelled && (self.turn.p > 0.35 || fast));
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
