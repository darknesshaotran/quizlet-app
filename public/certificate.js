/* Giấy chứng nhận hoàn thành bộ thẻ (PDF tạo ngay trên trình duyệt, không cần thư viện).
 *
 * Certificate.offer({ type: 'tu-vung' | 'ngu-phap', level: 'n2', count: 1117, celebrate: true })
 *   -> hộp thoại chúc mừng + ô nhập tên -> bấm "Có" thì tải về chung-nhan-jlpt-n2-tu-vung.pdf
 *
 * Cách làm: vẽ chứng nhận lên <canvas> bằng font của web (tiếng Việt + tiếng Nhật hiển thị đúng),
 * xuất JPEG rồi gói vào một file PDF A4 ngang tự viết (1 trang, 1 ảnh DCTDecode).
 * Cần window.T (index.ejs); tên mặc định lấy từ window.USER_NAME (tài khoản) hoặc tên đã nhập lần trước.
 */
(function () {
    var NAME_KEY = 'certName';
    var FONT_CSS = 'https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@600&family=Playfair+Display:ital,wght@0,700;1,600&family=Manrope:wght@500;700;800&display=swap';
    var W = 2480, H = 1754; // A4 ngang ~210 dpi

    function T(k, v) { return window.T ? window.T(k, v) : k; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function locale() { return window.LANG === 'en' ? 'en-GB' : 'vi-VN'; }
    function num(n) { return Number(n || 0).toLocaleString(locale()); }

    // ---------- Font: tải đủ trước khi vẽ (canvas không tự chờ font web) ----------
    var fontsReady = null;
    function loadFonts() {
        if (fontsReady) return fontsReady;
        if (!document.fonts || !document.fonts.load) return (fontsReady = Promise.resolve());
        // Chờ file CSS font tải xong (có khai báo @font-face) rồi mới yêu cầu tải font
        var cssLoaded = new Promise(function (resolve) {
            var l = document.createElement('link');
            l.rel = 'stylesheet'; l.href = FONT_CSS; l.setAttribute('data-cert-fonts', '');
            l.onload = l.onerror = function () { resolve(); };
            document.head.appendChild(l);
        });
        var vi = 'CHỨNG NHẬN HOÀN THÀNH Chứng nhận rằng đã thuộc toàn bộ từ vựng ngữ pháp Ngày ÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ';
        var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        fontsReady = Promise.race([cssLoaded, wait(3000)]).then(function () {
            return Promise.race([
                Promise.all([
                    document.fonts.load('700 100px "Playfair Display"', vi),
                    document.fonts.load('italic 600 100px "Playfair Display"', vi + vi.toLowerCase()),
                    document.fonts.load('600 100px "Noto Serif JP"', '日本語能力試験修了証'),
                    document.fonts.load('700 50px Manrope', vi + vi.toLowerCase()),
                    document.fonts.load('500 50px Manrope', vi + vi.toLowerCase()),
                    document.fonts.load('800 50px Manrope', vi)
                ]),
                wait(4000) // mạng chậm / offline: vẽ bằng font dự phòng
            ]);
        }).catch(function () {});
        return fontsReady;
    }

    // ---------- Vẽ chứng nhận ----------
    var NAVY = '#0d1424', GOLD = '#c9a24d', GOLD_D = '#a8822f', INK = '#3a4150', PAPER = '#fbf8f0';
    var SERIF = '"Playfair Display", Georgia, "Times New Roman", serif';
    var SANS = 'Manrope, "Segoe UI", Arial, sans-serif';
    var JP = '"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", serif';

    function fitFont(ctx, text, style, size, family, maxW) {
        do { ctx.font = style + ' ' + size + 'px ' + family; size -= 4; } while (ctx.measureText(text).width > maxW && size > 30);
    }
    function spaced(ctx, text, x, y, spacing) { // chữ giãn cách, canh giữa tại x
        var chars = Array.from(text), widths = chars.map(function (c) { return ctx.measureText(c).width; });
        var total = widths.reduce(function (a, b) { return a + b; }, 0) + spacing * (chars.length - 1);
        var cx = x - total / 2;
        ctx.textAlign = 'left';
        chars.forEach(function (c, i) { ctx.fillText(c, cx, y); cx += widths[i] + spacing; });
        ctx.textAlign = 'center';
    }

    function draw(o) {
        var c = document.createElement('canvas');
        c.width = W; c.height = H;
        var ctx = c.getContext('2d');
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';

        // Nền giấy + vầng sáng nhẹ ở giữa
        ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
        var g = ctx.createRadialGradient(W / 2, H * 0.45, 100, W / 2, H * 0.45, W * 0.65);
        g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(201,162,77,0.10)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

        // Chữ chìm lớn
        ctx.save();
        ctx.fillStyle = 'rgba(201,162,77,0.07)';
        ctx.font = '600 760px ' + JP;
        ctx.fillText('修了', W / 2, H * 0.74);
        ctx.restore();

        // Khung: viền navy dày + viền vàng mảnh bên trong + góc trang trí
        ctx.strokeStyle = NAVY; ctx.lineWidth = 22; ctx.strokeRect(70, 70, W - 140, H - 140);
        ctx.strokeStyle = GOLD; ctx.lineWidth = 5; ctx.strokeRect(112, 112, W - 224, H - 224);
        ctx.lineWidth = 2; ctx.strokeRect(128, 128, W - 256, H - 256);
        ctx.fillStyle = GOLD;
        [[112, 112], [W - 112, 112], [112, H - 112], [W - 112, H - 112]].forEach(function (p) {
            ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(Math.PI / 4); ctx.fillRect(-22, -22, 44, 44);
            ctx.fillStyle = PAPER; ctx.fillRect(-11, -11, 22, 22); ctx.restore();
        });

        // Đầu trang
        ctx.fillStyle = GOLD_D; ctx.font = '600 46px ' + JP;
        spaced(ctx, '日本語能力試験 · JLPT', W / 2, 300, 14);
        ctx.fillStyle = NAVY; ctx.font = '700 118px ' + SERIF;
        spaced(ctx, T('cert.pdfTitle'), W / 2, 450, 10);
        // gạch trang trí
        ctx.fillStyle = GOLD;
        ctx.fillRect(W / 2 - 300, 510, 230, 4); ctx.fillRect(W / 2 + 70, 510, 230, 4);
        ctx.save(); ctx.translate(W / 2, 512); ctx.rotate(Math.PI / 4); ctx.fillRect(-14, -14, 28, 28); ctx.restore();

        // Người nhận
        ctx.fillStyle = INK; ctx.font = '500 50px ' + SANS;
        ctx.fillText(T('cert.pdfGiven'), W / 2, 650);
        ctx.fillStyle = NAVY;
        fitFont(ctx, o.name, 'italic 600', 150, SERIF, W - 700);
        ctx.fillText(o.name, W / 2, 830);
        ctx.fillStyle = GOLD; ctx.fillRect(W / 2 - 620, 880, 1240, 4);

        // Nội dung
        ctx.fillStyle = INK; ctx.font = '500 56px ' + SANS;
        var body = T('cert.pdfBody', { n: num(o.count), what: T('cert.what.' + o.type), lv: o.level.toUpperCase() });
        fitFont(ctx, body, '500', 56, SANS, W - 600);
        ctx.fillText(body, W / 2, 1000);

        // Con dấu cấp độ
        var sx = W / 2, sy = 1290, r = 165;
        ctx.save();
        ctx.shadowColor = 'rgba(13,20,36,0.25)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
        var sg = ctx.createLinearGradient(sx - r, sy - r, sx + r, sy + r);
        sg.addColorStop(0, '#e2c27a'); sg.addColorStop(0.5, GOLD); sg.addColorStop(1, '#9c7428');
        ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(sx, sy, r - 18, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([3, 11]); ctx.beginPath(); ctx.arc(sx, sy, r - 34, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#fff'; ctx.font = '700 130px ' + SERIF;
        ctx.fillText(o.level.toUpperCase(), sx, sy + 30);
        ctx.font = '600 44px ' + JP;
        ctx.fillText(o.type === 'ngu-phap' ? '文法 修了' : '語彙 修了', sx, sy + 98);

        // Chân trang: ngày (trái) + tên web (phải)
        var dateStr = new Date().toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
        [[520, T('cert.pdfDate'), dateStr], [W - 520, T('cert.pdfSite'), location.host]].forEach(function (f) {
            ctx.fillStyle = NAVY; ctx.font = '700 50px ' + SANS; ctx.fillText(f[2], f[0], 1330);
            ctx.fillStyle = GOLD; ctx.fillRect(f[0] - 230, 1360, 460, 3);
            ctx.fillStyle = INK; ctx.font = '500 38px ' + SANS; ctx.fillText(f[1], f[0], 1420);
        });
        return c;
    }

    // ---------- PDF tối giản: 1 trang A4 ngang, 1 ảnh JPEG phủ kín ----------
    function dataUrlBytes(url) {
        var bin = atob(url.split(',')[1]), out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    function pdfFromJpeg(jpeg, wPx, hPx, title) {
        var PW = 841.89, PH = 595.28, parts = [], offsets = [], len = 0;
        function add(x) { var b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); len += b.length; }
        function obj(n, body) { offsets[n] = len; add(n + ' 0 obj\n'); body(); add('\nendobj\n'); }
        // Tiêu đề trong PDF: chuỗi UTF-16BE dạng hex (có dấu tiếng Việt)
        var hex = 'FEFF';
        for (var i = 0; i < title.length; i++) hex += ('000' + title.charCodeAt(i).toString(16)).slice(-4).toUpperCase();
        var content = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
        add('%PDF-1.4\n');
        obj(1, function () { add('<< /Type /Catalog /Pages 2 0 R >>'); });
        obj(2, function () { add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'); });
        obj(3, function () { add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>'); });
        obj(4, function () { add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
        obj(5, function () {
            add('<< /Type /XObject /Subtype /Image /Width ' + wPx + ' /Height ' + hPx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
            add(jpeg); add('\nendstream');
        });
        obj(6, function () { add('<< /Title <' + hex + '> /Producer (JLPT Quizlet) >>'); });
        var xref = len, x = 'xref\n0 7\n0000000000 65535 f \n';
        for (var n = 1; n <= 6; n++) x += ('000000000' + offsets[n]).slice(-10) + ' 00000 n \n';
        add(x + 'trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
        return new Blob(parts, { type: 'application/pdf' });
    }

    function download(o) {
        return loadFonts().then(function () {
            var canvas = draw(o);
            var jpeg = dataUrlBytes(canvas.toDataURL('image/jpeg', 0.9));
            var title = T('cert.pdfTitle') + ' — JLPT ' + o.level.toUpperCase();
            var blob = pdfFromJpeg(jpeg, W, H, title);
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = T('cert.file', { lv: o.level, type: o.type });
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
        });
    }

    // ---------- Hộp thoại ----------
    var open = null;
    function close() {
        if (!open) return;
        open.el.remove();
        document.removeEventListener('keydown', open.onKey);
        if (open.prevFocus && open.prevFocus.focus) open.prevFocus.focus();
        open = null;
    }
    function offer(o) {
        close();
        loadFonts(); // tải font trong lúc người dùng đọc / nhập tên
        var saved = ''; try { saved = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
        var name = saved || window.USER_NAME || '';
        var what = T('cert.what.' + o.type), lv = o.level.toUpperCase();
        var el = document.createElement('div');
        el.className = 'cert-overlay';
        el.innerHTML =
            '<div class="cert-dialog" role="dialog" aria-modal="true" aria-labelledby="cert-h">' +
                '<div class="cert-seal" aria-hidden="true"><b>' + esc(lv) + '</b><span>' + (o.type === 'ngu-phap' ? '文法' : '語彙') + '</span></div>' +
                '<h2 id="cert-h">' + esc(o.celebrate ? T('cert.congrats') : T('cert.title')) + '</h2>' +
                '<p class="cert-text">' + esc(T('cert.doneText', { n: num(o.count), what: what, lv: lv })) + '</p>' +
                '<p class="cert-ask">' + esc(T('cert.ask')) + '</p>' +
                '<label class="cert-label" for="cert-name">' + esc(T('cert.nameLabel')) + '</label>' +
                '<input id="cert-name" class="cert-input" type="text" maxlength="60" autocomplete="name" placeholder="' + esc(T('cert.namePh')) + '" value="' + esc(name) + '">' +
                '<p class="cert-err" role="alert"></p>' +
                '<div class="cert-actions">' +
                    '<button type="button" class="cert-btn cert-later">' + esc(T('cert.later')) + '</button>' +
                    '<button type="button" class="cert-btn cert-yes">' + esc(T('cert.yes')) + '</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(el);
        var input = el.querySelector('#cert-name'), yes = el.querySelector('.cert-yes'), err = el.querySelector('.cert-err');
        open = { el: el, prevFocus: document.activeElement, onKey: function (e) { if (e.key === 'Escape') close(); } };
        document.addEventListener('keydown', open.onKey);
        el.addEventListener('click', function (e) { if (e.target === el) close(); });
        el.querySelector('.cert-later').addEventListener('click', close);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') yes.click(); });
        yes.addEventListener('click', function () {
            var n = input.value.normalize('NFC').replace(/\s+/g, ' ').trim();
            if (!n) { err.textContent = T('cert.needName'); input.focus(); return; }
            try { localStorage.setItem(NAME_KEY, n); } catch (e) {}
            yes.disabled = true; yes.textContent = T('cert.making');
            download({ name: n, type: o.type, level: o.level, count: o.count })
                .then(close)
                .catch(function () { yes.disabled = false; yes.textContent = T('cert.yes'); err.textContent = T('cert.fail'); });
        });
        setTimeout(function () { (name ? yes : input).focus(); }, 50);
    }

    window.Certificate = { offer: offer, _draw: function (o) { return loadFonts().then(function () { return draw(o); }); } };
})();
