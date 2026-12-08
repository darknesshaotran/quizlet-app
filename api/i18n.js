// ==== Đa ngôn ngữ (Tiếng Việt / English) ====
// Ngôn ngữ lưu ở cookie `lang` ('vi' mặc định | 'en'), đổi qua route GET /lang/:code (xem server.js).
// - Trong view EJS: dùng t('key') hoặc t('key', { n: 5 }) -> thay {n} trong chuỗi.
// - Trong script phía trình duyệt: dùng T('key', vars) (index.ejs nhúng sẵn từ điển của ngôn ngữ đang chọn).
// Thêm chuỗi mới: thêm CÙNG key vào cả `vi` và `en`. Thiếu bản `en` thì tự rơi về `vi`.

const SUPPORTED = ['vi', 'en'];
const LANG_COOKIE = 'lang';

const DICT = {
    vi: {
        'meta.homeTitle': 'JLPT Quizlet - Ôn Thi Từ Vựng & Ngữ Pháp Tiếng Nhật N1-N5',
        'meta.homeDesc': 'Ứng dụng học và ôn thi JLPT N1, N2, N3, N4, N5 qua Flashcard Quizlet. Học từ vựng, ngữ pháp tiếng Nhật hiệu quả với bài tập trắc nghiệm miễn phí.',

        'type.tu-vung': 'Từ vựng',
        'type.ngu-phap': 'Ngữ pháp',

        // Navbar
        'nav.textbook': 'textBook',
        'nav.unlearned': '⚠ Chưa thuộc',
        'nav.learned': '✓ Đã thuộc',
        'nav.exam': 'Luyện thi',
        'nav.login': 'Đăng nhập',
        'nav.logout': 'Đăng xuất',
        'nav.quizTitle': 'Chế độ Quiz trắc nghiệm',
        'nav.hideMenu': 'Ẩn thanh menu',
        'nav.showMenu': 'Hiện lại thanh menu',
        'nav.toggleTheme': 'Chuyển giao diện sáng/tối',
        'nav.toLight': 'Chuyển sang giao diện sáng',
        'nav.toDark': 'Chuyển sang giao diện tối',
        'nav.switchLang': 'Switch to English',
        'nav.langBtn': 'EN',

        // Trang chủ
        'home.levelsAria': 'Các cấp độ JLPT',
        'home.title': 'Học JLPT mỗi ngày',
        'home.sub': 'Chọn một cấp độ bên dưới để bắt đầu.',
        'home.subContinue': 'Học tiếp chỗ đang dở, hoặc chọn cấp độ khác bên dưới.',
        'home.continue': 'Tiếp tục học',
        'home.continueDone': 'Lần trước bạn đã học xong 🎉',
        'home.continueDoneMeta': 'Bấm để học tiếp hoặc ôn lại',
        'home.modeUnlearned': ' · ôn chưa thuộc',
        'home.modeLearned': ' · xem lại đã thuộc',
        'home.wotd': 'Từ của ngày',
        'home.cards': '{n} thẻ',
        'home.learnedOf': '{a} / {b} đã thuộc',
        'home.start': 'Bắt đầu →',
        'home.reviewUnlearned': 'Ôn các từ chưa thuộc',
        'home.reviewUnlearnedN': 'Ôn {n} từ chưa thuộc',
        'home.quiz': 'Quiz trắc nghiệm',
        'home.soon': 'Sắp có:',
        'level.n5': 'Sơ cấp',
        'level.n4': 'Sơ trung cấp',
        'level.n3': 'Trung cấp',
        'level.n2': 'Trung cao cấp',
        'level.n1': 'Cao cấp',

        'common.card': 'Thẻ {a} / {b}',
        'common.listen': 'Nghe phát âm',

        // Trang học flashcard
        'study.pageTitle': 'Học {type} - {level}',
        'study.headUnlearned': '⚠️ Đang ôn (chưa thuộc):',
        'study.headLearned': '✅ Xem lại (đã thuộc):',
        'study.headNormal': 'Đang học:',
        'study.guestNote': 'Bạn đang học ở chế độ khách: tiến độ chỉ lưu trên thiết bị này.',
        'study.guestLogin': 'Đăng nhập',
        'study.guestNoteTail': 'để lưu lên tài khoản và đồng bộ giữa các thiết bị.',
        'study.undo': '↩️ Hoàn tác',
        'study.undoTitle': 'Hoàn tác thao tác vừa rồi',
        'study.furigana': 'あ Phiên âm',
        'study.furiganaTitle': 'Ẩn/hiện phiên âm ở mặt trước thẻ',
        'study.on': 'HIỆN',
        'study.off': 'ẨN',
        'study.options': '⚙️ Tuỳ chọn ▾',
        'study.shuffle': '🔀 Trộn thẻ',
        'study.shuffleTitle': 'Trộn ngẫu nhiên các thẻ chưa xem',
        'study.srsOn': '🧠 SRS: BẬT',
        'study.srsOff': '🧠 SRS: TẮT',
        'study.srsTitle': 'Bật/tắt chế độ Spaced Repetition (SM-2)',
        'study.reset': '↺ Học lại từ đầu',
        'study.resetTitle': 'Xoá tiến trình phiên này và học lại từ đầu',
        'study.clearAll': '🗑️ Xoá tiến độ',
        'study.clearAllTitle': 'Xoá vĩnh viễn toàn bộ Đã thuộc / Chưa thuộc / lịch SRS của mục này',
        'study.prev': 'Thẻ trước',
        'study.next': 'Thẻ tiếp theo',
        'study.swipeUnknown': 'CHƯA THUỘC',
        'study.swipeKnown': 'ĐÃ THUỘC',
        'study.hint': 'Space/Enter: lật thẻ · ←/→: chuyển thẻ · 1/2: đánh dấu · vuốt trái/phải trên di động · đánh dấu lại một thẻ sẽ luôn thay thế lượt trước đó',
        'study.unknown': 'Chưa thuộc',
        'study.known': 'Đã thuộc',
        'study.again': 'Lại',
        'study.hard': 'Khó',
        'study.good': 'Tốt',
        'study.easy': 'Dễ',
        'study.knownCount': 'Đã thuộc:',
        'study.unknownCount': 'Chưa thuộc:',
        'study.srsEmpty': '🎉 Không còn thẻ nào cần ôn hôm nay!',
        'study.srsEmptySub': 'Các thẻ sẽ tự động quay lại đúng lịch (SM-2) khi đến hạn ôn tập.',
        'study.srsDisableAll': 'Tắt SRS, học toàn bộ ngay',
        'study.complete': '🎉 Bạn đã hoàn thành lượt học!',
        'study.restartAll': 'Học lại toàn bộ',
        'study.restartUnknown': 'Chỉ học lại các từ CHƯA THUỘC',
        'study.syncError': 'Không lưu được lên máy chủ. Kiểm tra kết nối rồi thử lại.',
        'study.syncErrorDetail': 'Không lưu được lên máy chủ: {msg}',
        'study.sessionExpired': 'Phiên đăng nhập đã hết hạn, tiến độ mới chưa được lưu lên tài khoản.',
        'study.loginAgain': 'Đăng nhập lại',
        'study.localSaveError': 'Không lưu được tiến độ trên thiết bị này (bộ nhớ trình duyệt bị chặn hoặc đầy).',
        'study.noJaVoice': 'Thiết bị chưa có giọng đọc tiếng Nhật. Hãy cài gói ngôn ngữ tiếng Nhật trong cài đặt hệ thống để nghe đúng.',
        'study.empty': 'Chưa có từ nào trong danh mục này.',
        'study.hanviet': 'Hán Việt:',
        'study.meaning': 'Nghĩa:',
        'study.noDetail': 'Chưa có chi tiết',
        'study.tapToFlip': 'Chạm để lật thẻ',
        'study.examples': 'Ví dụ',
        'study.structure': 'Cấu trúc',
        'study.noUnknownThisRound': '👍 Lượt này không có từ nào CHƯA THUỘC.',
        'study.confirmShuffle': 'Trộn lại thứ tự các thẻ CHƯA xem?\nCác thẻ đã học trong lượt này giữ nguyên.',
        'study.confirmSrsOff': 'Tắt SRS và học toàn bộ thẻ?\nLượt học hiện tại sẽ bắt đầu lại từ thẻ đầu tiên (tiến độ Đã thuộc / Chưa thuộc vẫn giữ).',
        'study.confirmSrsOn': 'Bật SRS (chỉ ôn các thẻ đến hạn)?\nLượt học hiện tại sẽ bắt đầu lại từ thẻ đầu tiên (tiến độ Đã thuộc / Chưa thuộc vẫn giữ).',
        'study.confirmReset': 'Học lại từ đầu?\nVị trí đang học của lượt này sẽ bị xoá (tiến độ Đã thuộc / Chưa thuộc vẫn giữ).',
        'study.confirmClearAll': 'Thao tác này sẽ XOÁ VĨNH VIỄN:\n- Toàn bộ danh sách "Đã thuộc" và "Chưa thuộc"\n- Toàn bộ lịch ôn tập SRS\ncủa mục {deck}.\n\nBạn có chắc chắn muốn tiếp tục không?',
        'study.clearAllError': 'Không xoá được tiến độ trên máy chủ. Thử lại sau.',
        'study.loading': 'Đang tải tiến trình...',
        'study.loadError': 'Không tải được tiến trình từ máy chủ.',

        // Quiz
        'quiz.next': 'Câu tiếp theo →',
        'quiz.result': 'Kết quả',
        'quiz.restart': 'Làm lại',
        'quiz.backToCards': 'Về học Flashcard',
        'quiz.needTwo': 'Cần ít nhất 2 thẻ trong danh mục này để tạo Quiz.',
        'quiz.unknownLabel': '(không rõ)',
        'quiz.stats': 'Câu {a} / {b} · Đúng: {c}',
        'quiz.resultText': 'Bạn trả lời đúng {c}/{n} câu ({pct}%).',
        'quiz.pick': 'Chọn nghĩa đúng:',
        'quiz.correct': '✅ Chính xác!',
        'quiz.wrong': '❌ Chưa đúng.',

        // Dashboard
        'dash.sub': 'Tổng quan tiến độ học tập của bạn.',
        'dash.streak': '🔥 Ngày liên tiếp',
        'dash.totalLearned': '📚 Tổng số từ đã thuộc',
        'dash.totalCards': '🗂️ Tổng số thẻ có sẵn',
        'dash.vocabByLevel': 'Từ vựng theo cấp độ',
        'dash.grammarByLevel': 'Ngữ pháp theo cấp độ',

        // Đăng nhập / Đăng ký
        'auth.loginTitle': 'Đăng nhập',
        'auth.registerTitle': 'Đăng ký tài khoản',
        'auth.backStudy': 'Quay lại trang đang học',
        'auth.backHome': 'Về trang chủ',
        'auth.home': 'Trang chủ',
        'auth.password': 'Mật khẩu',
        'auth.passwordMin': 'Mật khẩu (tối thiểu 6 ký tự)',
        'auth.loginBtn': 'Đăng nhập',
        'auth.registerBtn': 'Đăng ký',
        'auth.noAccount': 'Chưa có tài khoản?',
        'auth.registerNow': 'Đăng ký ngay',
        'auth.haveAccount': 'Đã có tài khoản?',
        'auth.guestNote': 'Không cần tài khoản vẫn học được: tiến độ sẽ lưu trên thiết bị này.',
        'auth.guestLink': 'Học không cần đăng nhập',
        'auth.registered': 'Đăng ký thành công! Vui lòng kiểm tra email để xác nhận, sau đó đăng nhập.',
        'auth.wrongCreds': 'Sai email hoặc mật khẩu.',
        'auth.notConfirmed': 'Email chưa được xác nhận. Hãy bấm link xác nhận trong hộp thư rồi đăng nhập lại.',
        'auth.noServer': 'Không kết nối được máy chủ đăng nhập. Vui lòng thử lại sau.',

        // Import
        'import.title': 'Import Dữ Liệu',
        'import.heading': 'Import dữ liệu TXT -> JSON',
        'import.type': 'Loại dữ liệu:',
        'import.submit': 'Import & Tải file JSON',
        'import.noFile': 'Vui lòng chọn file TXT',

        'err.deckNotFound': 'Không tìm thấy bộ thẻ'
    },

    en: {
        'meta.homeTitle': 'JLPT Quizlet - Japanese Vocabulary & Grammar Practice N1-N5',
        'meta.homeDesc': 'Study for JLPT N1, N2, N3, N4 and N5 with flashcards. Learn Japanese vocabulary and grammar with free multiple-choice quizzes.',

        'type.tu-vung': 'Vocabulary',
        'type.ngu-phap': 'Grammar',

        'nav.textbook': 'Textbooks',
        'nav.unlearned': '⚠ Not learned',
        'nav.learned': '✓ Learned',
        'nav.exam': 'Practice tests',
        'nav.login': 'Log in',
        'nav.logout': 'Log out',
        'nav.quizTitle': 'Multiple-choice quiz',
        'nav.hideMenu': 'Hide menu',
        'nav.showMenu': 'Show menu',
        'nav.toggleTheme': 'Toggle light/dark theme',
        'nav.toLight': 'Switch to light theme',
        'nav.toDark': 'Switch to dark theme',
        'nav.switchLang': 'Chuyển sang tiếng Việt',
        'nav.langBtn': 'VI',

        'home.levelsAria': 'JLPT levels',
        'home.title': 'Study JLPT every day',
        'home.sub': 'Pick a level below to get started.',
        'home.subContinue': 'Pick up where you left off, or choose another level below.',
        'home.continue': 'Continue studying',
        'home.continueDone': 'You finished last time 🎉',
        'home.continueDoneMeta': 'Tap to keep going or review',
        'home.modeUnlearned': ' · not learned',
        'home.modeLearned': ' · learned',
        'home.wotd': 'Word of the day',
        'home.cards': '{n} cards',
        'home.learnedOf': '{a} / {b} learned',
        'home.start': 'Start →',
        'home.reviewUnlearned': 'Review cards you have not learned',
        'home.reviewUnlearnedN': 'Review {n} cards not learned yet',
        'home.quiz': 'Multiple-choice quiz',
        'home.soon': 'Coming soon:',
        'level.n5': 'Beginner',
        'level.n4': 'Elementary',
        'level.n3': 'Intermediate',
        'level.n2': 'Upper intermediate',
        'level.n1': 'Advanced',

        'common.card': 'Card {a} / {b}',
        'common.listen': 'Listen',

        'study.pageTitle': 'Study {type} - {level}',
        'study.headUnlearned': '⚠️ Reviewing (not learned):',
        'study.headLearned': '✅ Reviewing (learned):',
        'study.headNormal': 'Studying:',
        'study.guestNote': 'You are studying as a guest: progress is saved on this device only.',
        'study.guestLogin': 'Log in',
        'study.guestNoteTail': 'to save it to your account and sync across devices.',
        'study.undo': '↩️ Undo',
        'study.undoTitle': 'Undo the last action',
        'study.furigana': 'あ Reading',
        'study.furiganaTitle': 'Show/hide the reading on the front of the card',
        'study.on': 'ON',
        'study.off': 'OFF',
        'study.options': '⚙️ Options ▾',
        'study.shuffle': '🔀 Shuffle',
        'study.shuffleTitle': 'Shuffle the cards you have not seen yet',
        'study.srsOn': '🧠 SRS: ON',
        'study.srsOff': '🧠 SRS: OFF',
        'study.srsTitle': 'Turn Spaced Repetition (SM-2) on/off',
        'study.reset': '↺ Start over',
        'study.resetTitle': 'Clear this session and start from the beginning',
        'study.clearAll': '🗑️ Clear progress',
        'study.clearAllTitle': 'Permanently delete all Learned / Not learned / SRS data for this deck',
        'study.prev': 'Previous card',
        'study.next': 'Next card',
        'study.swipeUnknown': 'NOT LEARNED',
        'study.swipeKnown': 'LEARNED',
        'study.hint': 'Space/Enter: flip · ←/→: change card · 1/2: mark · swipe left/right on mobile · marking a card again always replaces the previous mark',
        'study.unknown': 'Not learned',
        'study.known': 'Learned',
        'study.again': 'Again',
        'study.hard': 'Hard',
        'study.good': 'Good',
        'study.easy': 'Easy',
        'study.knownCount': 'Learned:',
        'study.unknownCount': 'Not learned:',
        'study.srsEmpty': '🎉 No cards due for review today!',
        'study.srsEmptySub': 'Cards come back automatically when they are due (SM-2 schedule).',
        'study.srsDisableAll': 'Turn off SRS and study everything',
        'study.complete': '🎉 You finished this round!',
        'study.restartAll': 'Study all again',
        'study.restartUnknown': 'Only repeat cards NOT LEARNED',
        'study.syncError': 'Could not save to the server. Check your connection and try again.',
        'study.syncErrorDetail': 'Could not save to the server: {msg}',
        'study.sessionExpired': 'Your session has expired; new progress is not being saved to your account.',
        'study.loginAgain': 'Log in again',
        'study.localSaveError': 'Could not save progress on this device (browser storage is blocked or full).',
        'study.noJaVoice': 'This device has no Japanese voice. Install the Japanese language pack in your system settings to hear correct pronunciation.',
        'study.empty': 'This deck has no cards yet.',
        'study.hanviet': 'Sino-Vietnamese:',
        'study.meaning': 'Meaning:',
        'study.noDetail': 'No details yet',
        'study.tapToFlip': 'Tap to flip',
        'study.examples': 'Examples',
        'study.structure': 'Structure',
        'study.noUnknownThisRound': '👍 No cards marked NOT LEARNED this round.',
        'study.confirmShuffle': 'Shuffle the cards you have NOT seen yet?\nCards already studied this round stay as they are.',
        'study.confirmSrsOff': 'Turn off SRS and study all cards?\nThis round restarts from the first card (your Learned / Not learned progress is kept).',
        'study.confirmSrsOn': 'Turn on SRS (only review cards that are due)?\nThis round restarts from the first card (your Learned / Not learned progress is kept).',
        'study.confirmReset': 'Start over?\nYour position in this round will be cleared (your Learned / Not learned progress is kept).',
        'study.confirmClearAll': 'This will PERMANENTLY DELETE:\n- All "Learned" and "Not learned" lists\n- The whole SRS review schedule\nfor {deck}.\n\nAre you sure you want to continue?',
        'study.clearAllError': 'Could not clear progress on the server. Please try again later.',
        'study.loading': 'Loading progress...',
        'study.loadError': 'Could not load progress from the server.',

        'quiz.next': 'Next question →',
        'quiz.result': 'Result',
        'quiz.restart': 'Try again',
        'quiz.backToCards': 'Back to flashcards',
        'quiz.needTwo': 'This deck needs at least 2 cards to make a quiz.',
        'quiz.unknownLabel': '(unknown)',
        'quiz.stats': 'Question {a} / {b} · Correct: {c}',
        'quiz.resultText': 'You got {c}/{n} correct ({pct}%).',
        'quiz.pick': 'Choose the correct meaning:',
        'quiz.correct': '✅ Correct!',
        'quiz.wrong': '❌ Not quite.',

        'dash.sub': 'An overview of your study progress.',
        'dash.streak': '🔥 Day streak',
        'dash.totalLearned': '📚 Cards learned',
        'dash.totalCards': '🗂️ Cards available',
        'dash.vocabByLevel': 'Vocabulary by level',
        'dash.grammarByLevel': 'Grammar by level',

        'auth.loginTitle': 'Log in',
        'auth.registerTitle': 'Create an account',
        'auth.backStudy': 'Back to studying',
        'auth.backHome': 'Back to home',
        'auth.home': 'Home',
        'auth.password': 'Password',
        'auth.passwordMin': 'Password (at least 6 characters)',
        'auth.loginBtn': 'Log in',
        'auth.registerBtn': 'Sign up',
        'auth.noAccount': "Don't have an account?",
        'auth.registerNow': 'Sign up now',
        'auth.haveAccount': 'Already have an account?',
        'auth.guestNote': 'You can study without an account: progress is saved on this device.',
        'auth.guestLink': 'Study without logging in',
        'auth.registered': 'Sign-up successful! Check your email to confirm, then log in.',
        'auth.wrongCreds': 'Wrong email or password.',
        'auth.notConfirmed': 'Your email is not confirmed yet. Click the confirmation link in your inbox, then log in again.',
        'auth.noServer': 'Could not reach the login server. Please try again later.',

        'import.title': 'Import Data',
        'import.heading': 'Import TXT -> JSON',
        'import.type': 'Data type:',
        'import.submit': 'Import & download JSON',
        'import.noFile': 'Please choose a TXT file',

        'err.deckNotFound': 'Deck not found'
    }
};

function format(str, vars) {
    if (!vars) return str;
    return str.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

function translate(lang, key, vars) {
    const table = DICT[lang] || DICT.vi;
    const str = table[key] !== undefined ? table[key] : (DICT.vi[key] !== undefined ? DICT.vi[key] : key);
    return format(str, vars);
}

function getLang(req) {
    const c = req.cookies && req.cookies[LANG_COOKIE];
    return SUPPORTED.includes(c) ? c : 'vi';
}

// Middleware: gắn req.lang + res.locals.{lang, t, i18nDict} cho mọi view
function i18nMiddleware(req, res, next) {
    const lang = getLang(req);
    req.lang = lang;
    req.t = (key, vars) => translate(lang, key, vars);
    res.locals.lang = lang;
    res.locals.t = req.t;
    res.locals.i18nDict = Object.assign({}, DICT.vi, DICT[lang]);
    next();
}

// Thẻ học: tiếng Anh thì dùng các cột *_en (nếu có), bỏ Hán Việt (chỉ có nghĩa với người Việt).
// Luôn bỏ các cột *_en khỏi dữ liệu gửi xuống trình duyệt để trang nhẹ hơn.
function localizeCard(card, lang) {
    if (!card || typeof card !== 'object') return card;
    const out = {};
    Object.keys(card).forEach(k => { if (!/_en$/.test(k)) out[k] = card[k]; });
    if (lang === 'en') {
        if (card.meaning_en) out.meaning = card.meaning_en;
        if (card.example_en) out.example = card.example_en;
        if (card.furigana_en) out.furigana = card.furigana_en;
        delete out.hanviet;
        delete out['han-viet'];
    }
    return out;
}
function localizeCards(cards, lang) {
    return (cards || []).map(c => localizeCard(c, lang));
}

module.exports = { SUPPORTED, LANG_COOKIE, i18nMiddleware, translate, localizeCard, localizeCards };
