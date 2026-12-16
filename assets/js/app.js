// ===== Cổng thông tin điện tử – bản ONLINE (dữ liệu trên kho GitHub) =====
// Chuyển từ bản offline (goc/ban_offline_goc.html): giữ giao diện + chức năng, bỏ bình luận / thích,
// thay localStorage bằng kho GitHub (assets/js/kho.js), đăng nhập bằng mật khẩu mở khóa token (khoa.js).
'use strict';

const CFG = window.CONFIG;
const kho = Kho.moKho(CFG);
const F = Kho.FILES;
const PHIEN_KEY = 'web_truong_phien_' + CFG.owner + '_' + CFG.repo;
const CATS = ['Thông báo chung', 'Góc học tập', 'Hoạt động ngoại khóa', 'Tài liệu giáo viên'];

// ---------------------------------------------------------------- Trạng thái
let schoolSettings = KhoiTao.macDinhCaiDat();
let usersDb = null;          // nội dung data/users.json
let posts = [];              // mục lục bài (data/posts.json)
const postCache = {};        // id -> nội dung đầy đủ (data/bai/<id>.json)
const postLoading = {};
let currentUser = null;
let phien = null;            // { username, m (base64), token }
let currentView = 'feed';
let currentCategory = 'ALL';
let currentSearchQuery = '';
let shownCount = CFG.postsPerPage;
let draftImages = [];        // { name, caption, url (dataURL hoặc https) }
let draftAttachments = [];   // { name, size, bytes, ext, file }
let savedRange = null;
let selectedFigureEl = null;
let lastLoaded = null;
let passwordMode = null;     // { kind: 'self' } | { kind: 'reset', userId }

const $ = id => document.getElementById(id);
const users = () => (usersDb && usersDb.users) || [];

// ---------------------------------------------------------------- Tiện ích
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
}
function thoiGian(iso) {
    const t = Date.parse(iso);
    if (!t) return iso || '';
    const giay = Math.floor((Date.now() - t) / 1000);
    if (giay < 60) return 'Vừa xong';
    if (giay < 3600) return Math.floor(giay / 60) + ' phút trước';
    if (giay < 86400) return Math.floor(giay / 3600) + ' giờ trước';
    if (giay < 7 * 86400) return Math.floor(giay / 86400) + ' ngày trước';
    return new Date(t).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function laBaiMoi(iso) { const t = Date.parse(iso); return t && Date.now() - t < 15 * 60 * 1000; }
function boDau(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'); }
function tenTepAnToan(ten) {
    const m = ten.match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/);
    const goc = boDau(m[1]).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'tep';
    return goc + (m[2] || '').toLowerCase();
}
function taoMaBai() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return 'p' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
        + Math.random().toString(36).slice(2, 6);
}
function docBase64(fileOrBlob) {
    return new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => { const s = r.result; res(s.substring(s.indexOf(',') + 1)); };
        r.onerror = () => rej(new Error('Không đọc được tệp ' + (fileOrBlob.name || '')));
        r.readAsDataURL(fileOrBlob);
    });
}
function docDataUrl(file) {
    return new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = () => rej(new Error('Không đọc được ảnh ' + file.name));
        r.readAsDataURL(file);
    });
}
// Thu nhỏ ảnh (dataURL) về tối đa CFG.maxImagePx, nén JPEG. GIF giữ nguyên (ảnh động).
function thuNhoAnh(dataUrl) {
    return new Promise(resolve => {
        if (/^data:image\/gif/i.test(dataUrl)) return resolve(dataUrl);
        const img = new Image();
        img.onload = () => {
            const max = CFG.maxImagePx;
            let w = img.naturalWidth, h = img.naturalHeight;
            const tiLe = Math.min(1, max / Math.max(w, h));
            const coNen = /^data:image\/png/i.test(dataUrl);
            // Ảnh đã nhỏ và nhẹ thì để nguyên
            if (tiLe === 1 && dataUrl.length < 400 * 1024) return resolve(dataUrl);
            w = Math.round(w * tiLe); h = Math.round(h * tiLe);
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const g = c.getContext('2d');
            g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);   // nền trắng cho ảnh PNG trong suốt
            g.drawImage(img, 0, 0, w, h);
            const kq = c.toDataURL('image/jpeg', CFG.imageQuality);
            resolve(coNen && kq.length > dataUrl.length ? dataUrl : kq);
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
}
function duoiTuDataUrl(u) {
    const m = u.match(/^data:image\/(png|jpe?g|gif|webp)/i);
    return m ? '.' + m[1].toLowerCase().replace('jpeg', 'jpg') : '.jpg';
}

// ---------------------------------------------------------------- Phiên đăng nhập
function luuPhien(nho) {
    const s = JSON.stringify(phien);
    sessionStorage.removeItem(PHIEN_KEY); localStorage.removeItem(PHIEN_KEY);
    if (phien) (nho ? localStorage : sessionStorage).setItem(PHIEN_KEY, s);
}
function docPhien() {
    try { return JSON.parse(sessionStorage.getItem(PHIEN_KEY) || localStorage.getItem(PHIEN_KEY) || 'null'); }
    catch (e) { return null; }
}
function boPhien() {
    phien = null; currentUser = null;
    sessionStorage.removeItem(PHIEN_KEY); localStorage.removeItem(PHIEN_KEY);
    kho.datToken('');
}

// ---------------------------------------------------------------- Tải dữ liệu
async function taiDuLieu() {
    const d = await kho.docTatCa();
    usersDb = d.users;
    schoolSettings = Object.assign(KhoiTao.macDinhCaiDat(), d.settings || {});
    posts = (d.posts && d.posts.posts) || [];
    lastLoaded = new Date();
}

async function khoiDong() {
    $('maxFileMBText').textContent = CFG.maxFileMB;
    $('footerYear').textContent = new Date().getFullYear();
    if (kho.loai === 'local') {
        const bar = $('testModeBar');
        bar.classList.remove('hidden');
        bar.innerHTML = 'CHẾ ĐỘ THỬ — dữ liệu chỉ lưu trong trình duyệt này. Tài khoản: <b>admin / admin1234</b>, <b>gv_toan / giaovien1</b>, <b>gv_van / giaovien1</b> '
            + '· <button onclick="xoaKhoThu()" class="underline">Xóa dữ liệu thử</button>';
    }
    $('postsContainer').innerHTML = '<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500"><i class="fa-solid fa-circle-notch fa-spin mr-2 text-school-600"></i>Đang tải bản tin…</div>';

    phien = docPhien();
    if (phien && phien.token) kho.datToken(phien.token);
    try {
        await taiDuLieu();
        if (!usersDb && kho.loai === 'local') { await KhoiTao.napMau(kho, CFG); await taiDuLieu(); }
    } catch (e) {
        if (phien && (e.status === 401 || e.status === 403 || e.status === 404)) {
            // Token đã bị thay / thu hồi: đăng xuất rồi đọc lại như khách
            boPhien();
            showToast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', true);
            try { await taiDuLieu(); } catch (e2) { return baoLoiTai(e2); }
        } else return baoLoiTai(e);
    }
    if (phien) {
        currentUser = users().find(u => u.username === phien.username) || null;
        if (!currentUser) boPhien();
    }
    if (!usersDb) $('setupNeededBar').classList.remove('hidden');
    const dc = docDiaChi();
    currentPostId = dc.bai || null;
    currentCategory = dc.muc || 'ALL';
    danhDauNutMuc();
    veLaiTatCa();
    nhacTokenHetHan();
}

function baoLoiTai(e) {
    $('postsContainer').innerHTML = `<div class="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-sm text-rose-700">
        <b>Không tải được dữ liệu:</b> ${escapeHtml(e.message)}<br>
        <button onclick="location.reload()" class="mt-3 px-4 py-2 rounded-xl bg-white border border-rose-300 font-semibold">Thử lại</button></div>`;
    $('dataStatusText').textContent = 'Lỗi tải dữ liệu';
}

async function reloadData() {
    try {
        await taiDuLieu();
        Object.keys(postCache).forEach(k => delete postCache[k]);
        if (currentUser) currentUser = users().find(u => u.username === currentUser.username) || null;
        veLaiTatCa();
        showToast('Đã tải lại bản tin mới nhất.');
    } catch (e) { showToast('Không tải lại được: ' + e.message, true); }
}

function veLaiTatCa() {
    applySchoolSettingsToUI();
    renderAuthUI();
    renderPostComposerArea();
    renderEvents();
    updateSidebarStats();
    renderPosts();
    if (currentView === 'admin') renderAdminDashboard();
    const nguon = kho.loai === 'local' ? 'kho thử trong trình duyệt' : (kho.coToken() ? 'kho GitHub (trực tiếp)' : 'GitHub Pages');
    $('dataStatusText').textContent = `Dữ liệu tải lúc ${lastLoaded ? lastLoaded.toLocaleTimeString('vi-VN') : '—'} từ ${nguon}. Bài mới đăng có thể cần khoảng 1 phút để hiện với mọi người.`;
}

async function xoaKhoThu() {
    if (!confirm('Xóa toàn bộ dữ liệu thử trong trình duyệt này?')) return;
    await kho.xoaHet(); boPhien(); location.reload();
}

// ---------------------------------------------------------------- Ghi lên kho (dùng chung)
function showSaving(text) { $('savingText').textContent = text || 'Đang lưu…'; $('savingOverlay').classList.remove('hidden'); }
function hideSaving() { $('savingOverlay').classList.add('hidden'); }

// Ghi + cập nhật trạng thái trong máy. Trả về kết quả hoặc null nếu lỗi (đã báo lỗi).
async function luu(message, opt, nhan) {
    showSaving(nhan || 'Đang lưu lên kho…');
    try {
        const kq = await kho.ghi(Object.assign({ message, tien: t => { $('savingText').textContent = t; } }, opt));
        if (kq[F.posts]) posts = kq[F.posts].posts;
        if (kq[F.settings]) schoolSettings = Object.assign(KhoiTao.macDinhCaiDat(), kq[F.settings]);
        if (kq[F.users]) {
            usersDb = kq[F.users];
            if (currentUser) currentUser = users().find(u => u.id === currentUser.id) || null;
        }
        return kq;
    } catch (e) {
        console.error(e);
        showToast('Chưa lưu được: ' + e.message, true);
        return null;
    } finally { hideSaving(); }
}

// ---------------------------------------------------------------- Giao diện chung
function homNay() {
    const d = new Date();
    const thu = d.getDay() === 0 ? 'Chủ nhật' : 'Thứ ' + ['', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy'][d.getDay()];
    return `${thu}, ngày ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
function applySchoolSettingsToUI() {
    const s = schoolSettings;
    if (!currentPostId) document.title = `Cổng Thông Tin Điện Tử - ${s.schoolName}`;
    $('topNoticeText').textContent = s.announcement;
    $('topAddressText').textContent = s.address;
    $('topPhoneText').textContent = s.phone;
    $('headerSchoolName').textContent = s.schoolName;
    $('headerSubtitle').textContent = s.subtitle;
    $('heroToday').textContent = homNay();
    $('heroDescription').textContent = s.heroDesc;
    $('sidebarSchoolName').textContent = s.schoolName;
    $('sidebarAddress').textContent = s.address;
    $('sidebarPhone').textContent = s.phone;
    $('sidebarEmail').textContent = s.email;
    $('footerSchoolName').textContent = s.schoolName;
    $('footerCopyName').textContent = s.schoolName;
    $('footerAddress').innerHTML = `<i class="fa-solid fa-location-dot mr-1.5 text-slate-400"></i>${escapeHtml(s.address)}`;
    $('footerPhone').textContent = s.phone;
    $('footerEmail').textContent = s.email;

    $('settingSchoolName').value = s.schoolName;
    $('settingSubtitle').value = s.subtitle;
    $('settingAddress').value = s.address;
    $('settingPhone').value = s.phone;
    $('settingEmail').value = s.email;
    $('settingAnnouncement').value = s.announcement;
    $('settingHeroDesc').value = s.heroDesc;
    $('settingEvents').value = (s.events || []).map(ev => {
        const [y, m, d] = (ev.ngay || '').split('-');
        return `${d}/${m}/${y} | ${ev.tieuDe || ''} | ${ev.ghiChu || ''}`;
    }).join('\n');
}

function renderEvents() {
    const box = $('eventsWidget');
    const homNay = new Date(); homNay.setHours(0, 0, 0, 0);
    const mau = ['bg-amber-50 border-amber-200 text-amber-800', 'bg-blue-50 border-blue-200 text-blue-800', 'bg-emerald-50 border-emerald-200 text-emerald-800'];
    const ds = (schoolSettings.events || [])
        .filter(ev => Date.parse(ev.ngay + 'T23:59:59') >= homNay.getTime())
        .sort((a, b) => a.ngay.localeCompare(b.ngay)).slice(0, 5);
    if (!ds.length) { box.innerHTML = '<p class="text-xs text-slate-400 italic">Chưa có sự kiện sắp tới.</p>'; return; }
    box.innerHTML = ds.map((ev, i) => {
        const [, m, d] = ev.ngay.split('-');
        return `<div class="flex items-start space-x-3">
            <div class="${mau[i % 3]} border rounded-xl p-2 text-center min-w-[52px]">
                <span class="block text-[10px] font-bold uppercase">Tháng ${m}</span>
                <span class="block text-lg font-extrabold leading-none mt-0.5">${d}</span>
            </div>
            <div>
                <h4 class="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">${escapeHtml(ev.tieuDe)}</h4>
                ${ev.ghiChu ? `<p class="text-[11px] text-slate-500 mt-1"><i class="fa-regular fa-clock mr-1"></i>${escapeHtml(ev.ghiChu)}</p>` : ''}
            </div></div>`;
    }).join('');
}

function canCurrentUserPost() {
    if (!currentUser) return false;
    if (currentUser.role === 'admin') return true;
    return Boolean(currentUser.canPost);
}

function renderAuthUI() {
    const authArea = $('authHeaderArea');
    $('headerCreatePostBtn').classList.toggle('hidden', !canCurrentUserPost());
    const navAdminBtn = $('navAdminBtn');
    if (currentUser && currentUser.role === 'admin') {
        navAdminBtn.classList.remove('hidden');
        $('navAdminBtnText').textContent = currentView === 'admin' ? 'Xem Bảng tin' : 'Quản trị hệ thống';
    } else navAdminBtn.classList.add('hidden');

    if (!currentUser) {
        authArea.innerHTML = `
            <button onclick="openLoginModal()" title="Đăng nhập dành cho Giáo viên" class="bg-slate-900 hover:bg-slate-800 text-white font-semibold w-10 h-10 sm:w-auto sm:h-auto sm:px-4 sm:py-2.5 rounded-xl text-sm flex items-center justify-center space-x-1.5 transition shadow-sm">
                <i class="fa-solid fa-right-to-bracket"></i><span class="hidden sm:inline">Đăng nhập GV</span>
            </button>`;
        return;
    }
    const badgeClass = currentUser.role === 'admin' ? 'bg-amber-100 text-amber-800 border-amber-300'
        : (currentUser.canPost ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-slate-200 text-slate-700 border-slate-300');
    const statusLabel = currentUser.role === 'admin' ? 'Quản trị viên' : (currentUser.canPost ? 'GV có quyền đăng' : 'GV chưa cấp quyền');
    authArea.innerHTML = `
        <div class="flex items-center space-x-2 bg-slate-100 border border-slate-200 rounded-xl pl-2.5 pr-1.5 py-1">
            <div class="hidden sm:block text-right leading-tight">
                <div class="text-xs font-bold text-slate-800 truncate max-w-[130px]">${escapeHtml(currentUser.fullName)}</div>
                <span class="inline-block text-[10px] font-semibold px-1.5 rounded border ${badgeClass}">${statusLabel}</span>
            </div>
            <button onclick="openPasswordModal('self')" title="Đổi mật khẩu" class="w-8 h-8 rounded-lg bg-white hover:bg-school-50 text-slate-600 hover:text-school-700 flex items-center justify-center transition border border-slate-200/80">
                <i class="fa-solid fa-key text-xs"></i>
            </button>
            <button onclick="handleLogout()" title="Đăng xuất" class="w-8 h-8 rounded-lg bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 flex items-center justify-center transition border border-slate-200/80">
                <i class="fa-solid fa-power-off text-xs"></i>
            </button>
        </div>`;
}

function renderPostComposerArea() {
    const container = $('postComposerArea');
    container.classList.toggle('hidden', !currentUser || !!currentPostId);
    if (!currentUser) {
        container.innerHTML = '';
    } else if (!canCurrentUserPost()) {
        container.innerHTML = `
            <div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center space-x-3">
                <div class="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-user-lock text-base"></i></div>
                <div>
                    <h4 class="text-xs sm:text-sm font-bold text-amber-900">Xin chào ${escapeHtml(currentUser.fullName)} (${escapeHtml(currentUser.department)})</h4>
                    <p class="text-[11px] sm:text-xs text-amber-800">Tài khoản của Thầy/Cô hiện <strong>chưa được cấp quyền đăng bài</strong>. Vui lòng liên hệ Quản trị viên (Ban Giám Hiệu).</p>
                </div>
            </div>`;
    } else {
        container.innerHTML = `
            <div class="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-4">
                <div class="flex items-center space-x-3">
                    <div class="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-school-100 text-school-700 flex items-center justify-center font-bold text-base sm:text-lg flex-shrink-0"><i class="fa-solid fa-user-pen"></i></div>
                    <button onclick="openCreatePostModal()" class="flex-1 text-left bg-slate-100 hover:bg-slate-200/70 text-slate-500 text-xs sm:text-sm px-4 py-3 rounded-full transition truncate">
                        ${escapeHtml(currentUser.fullName)} ơi, nhấn vào đây để đăng thông báo, hình ảnh hoặc tệp đính kèm...
                    </button>
                </div>
                <div class="border-t border-slate-100 mt-3 pt-3 grid grid-cols-3 gap-1 sm:gap-2">
                    <button onclick="openCreatePostModal('image')" class="flex items-center justify-center space-x-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 py-2 px-2 rounded-xl transition"><i class="fa-solid fa-images text-emerald-500 text-sm sm:text-base"></i><span class="truncate">Thêm hình ảnh</span></button>
                    <button onclick="openCreatePostModal('file')" class="flex items-center justify-center space-x-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 py-2 px-2 rounded-xl transition"><i class="fa-solid fa-paperclip text-blue-500 text-sm sm:text-base"></i><span class="truncate">Đính kèm File</span></button>
                    <button onclick="openCreatePostModal('notice')" class="flex items-center justify-center space-x-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 py-2 px-2 rounded-xl transition"><i class="fa-solid fa-bullhorn text-amber-500 text-sm sm:text-base"></i><span class="truncate">Thông báo</span></button>
                </div>
            </div>`;
    }
}

function switchView(viewName) {
    if (viewName === 'admin' && (!currentUser || currentUser.role !== 'admin')) {
        showToast('Chỉ Quản trị viên (Ban Giám Hiệu) mới được truy cập trang quản trị!', true);
        return;
    }
    currentView = viewName;
    $('feedViewContainer').classList.toggle('hidden', viewName === 'admin');
    $('adminViewContainer').classList.toggle('hidden', viewName !== 'admin');
    if (viewName === 'admin') renderAdminDashboard(); else renderPosts();
    renderAuthUI();
}
function toggleAdminView() { switchView(currentView === 'admin' ? 'feed' : 'admin'); }

function switchAdminTab(tabKey) {
    ['settings', 'teachers', 'posts', 'security'].forEach(k => {
        const on = k === tabKey;
        $(`adminTabContent-${k}`).classList.toggle('hidden', !on);
        $(`adminTabBtn-${k}`).className = on
            ? 'admin-tab-btn flex-shrink-0 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-school-600 text-white shadow-sm transition flex items-center space-x-2'
            : 'admin-tab-btn flex-shrink-0 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition flex items-center space-x-2';
    });
    renderAdminDashboard();
}

// ---------------------------------------------------------------- Trang quản trị
function renderAdminDashboard() {
    $('adminTeacherCount').textContent = users().length;
    $('adminPostCount').textContent = posts.length;
    const soAdmin = users().filter(u => u.role === 'admin').length;

    $('adminTeachersTableBody').innerHTML = users().map(u => {
        const isAdmin = u.role === 'admin';
        const laToi = currentUser && u.id === currentUser.id;
        return `
            <tr class="hover:bg-slate-50/80">
                <td class="py-3 pr-3">
                    <div class="font-bold text-slate-900">${escapeHtml(u.fullName)}${laToi ? ' <span class="text-[10px] text-school-600">(bạn)</span>' : ''}</div>
                    <div class="text-xs text-slate-500">${escapeHtml(u.department)}</div>
                </td>
                <td class="py-3 px-3"><code class="text-xs bg-slate-100 px-2 py-0.5 rounded font-semibold text-slate-700">${escapeHtml(u.username)}</code></td>
                <td class="py-3 px-3">${isAdmin
                    ? '<span class="text-[11px] font-bold bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">Quản trị viên</span>'
                    : '<span class="text-[11px] font-semibold bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-full">Giáo viên</span>'}
                    ${u.needReset ? '<div class="text-[10px] text-rose-600 mt-1">Chưa có mật khẩu – bấm Đặt lại MK</div>' : ''}</td>
                <td class="py-3 px-3 text-center">${isAdmin
                    ? '<span class="text-xs font-bold text-emerald-600"><i class="fa-solid fa-check-double mr-1"></i>Mặc định</span>'
                    : `<button onclick="toggleTeacherPostPermission('${u.id}')" class="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold transition ${u.canPost ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'}">
                        <i class="fa-solid ${u.canPost ? 'fa-toggle-on text-emerald-600 text-base' : 'fa-toggle-off text-slate-500 text-base'}"></i>
                        <span>${u.canPost ? 'Được đăng bài' : 'Đã khóa đăng'}</span></button>`}
                </td>
                <td class="py-3 pl-3 text-right whitespace-nowrap">
                    <button onclick="openPasswordModal('reset', '${u.id}')" class="text-slate-500 hover:text-school-700 px-2 py-1 rounded-lg hover:bg-school-50 transition text-xs font-semibold" title="Đặt mật khẩu mới cho tài khoản này"><i class="fa-solid fa-key mr-1"></i>Đặt lại MK</button>
                    ${laToi || (isAdmin && soAdmin <= 1) ? '' : `<button onclick="deleteTeacherAccount('${u.id}')" class="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition" title="Xóa tài khoản"><i class="fa-regular fa-trash-can"></i></button>`}
                </td>
            </tr>`;
    }).join('');

    $('adminPostsTableBody').innerHTML = sapXepBai(posts).map(p => `
        <tr class="hover:bg-slate-50/80">
            <td class="py-3 pr-3 max-w-xs">
                <div class="font-bold text-slate-900 truncate flex items-center space-x-1.5">
                    ${p.pinned ? '<span class="text-amber-500" title="Đã ghim"><i class="fa-solid fa-thumbtack"></i></span>' : ''}
                    <span class="truncate">${escapeHtml(p.title)}</span>
                </div>
                <div class="text-[11px] text-slate-400">${escapeHtml(thoiGian(p.createdAt))}</div>
            </td>
            <td class="py-3 px-3"><span class="text-xs font-semibold px-2 py-0.5 rounded-full border ${getCategoryStyle(p.category)}">${escapeHtml(p.category)}</span></td>
            <td class="py-3 px-3 text-xs font-medium text-slate-700">${escapeHtml(p.author)}</td>
            <td class="py-3 px-3 text-center text-xs text-slate-500">
                <span><i class="fa-regular fa-image mr-1"></i>${p.imageCount || 0}</span><span class="mx-1.5">•</span>
                <span><i class="fa-solid fa-paperclip mr-1"></i>${(p.attachments || []).length}</span>
            </td>
            <td class="py-3 pl-3 text-right space-x-1 whitespace-nowrap">
                <button onclick="togglePinPost('${p.id}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold border ${p.pinned ? 'bg-amber-50 border-amber-300 text-amber-700' : 'border-slate-200 text-slate-600 hover:bg-slate-100'} transition">
                    <i class="fa-solid fa-thumbtack mr-1"></i>${p.pinned ? 'Bỏ ghim' : 'Ghim'}</button>
                <button onclick="deletePost('${p.id}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-50 text-rose-600 hover:bg-rose-100 transition">Xóa</button>
            </td>
        </tr>`).join('');

    const het = usersDb && usersDb.tokenExpiry;
    $('tokenInfoText').textContent = het ? 'hết hạn ngày ' + new Date(het + 'T00:00:00').toLocaleDateString('vi-VN') : 'chưa ghi ngày hết hạn';
}

function nhacTokenHetHan() {
    if (!currentUser || currentUser.role !== 'admin' || !usersDb || !usersDb.tokenExpiry) return;
    const con = Math.ceil((Date.parse(usersDb.tokenExpiry + 'T00:00:00') - Date.now()) / 86400000);
    if (con <= 30) showToast(con > 0 ? `Token GitHub còn ${con} ngày là hết hạn — vào Quản trị › Bảo mật để thay.` : 'Token GitHub đã hết hạn — vào Quản trị › Bảo mật để thay token mới.', true);
}

function docLichSuKien(text) {
    const ds = [], loi = [];
    text.split('\n').map(x => x.trim()).filter(Boolean).forEach((dong, i) => {
        const [ngay, tieuDe, ghiChu] = dong.split('|').map(x => (x || '').trim());
        const m = (ngay || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!m || !tieuDe) { loi.push(i + 1); return; }
        const p = n => String(n).padStart(2, '0');
        ds.push({ ngay: `${m[3]}-${p(m[2])}-${p(m[1])}`, tieuDe, ghiChu: ghiChu || '' });
    });
    return { ds, loi };
}

async function saveSchoolSettings(event) {
    event.preventDefault();
    const sk = docLichSuKien($('settingEvents').value);
    if (sk.loi.length) { showToast('Dòng sự kiện số ' + sk.loi.join(', ') + ' chưa đúng dạng "ngày/tháng/năm | Tên | Ghi chú"', true); return; }
    const moi = {
        schoolName: $('settingSchoolName').value.trim(),
        subtitle: $('settingSubtitle').value.trim(),
        address: $('settingAddress').value.trim(),
        phone: $('settingPhone').value.trim(),
        email: $('settingEmail').value.trim(),
        announcement: $('settingAnnouncement').value.trim(),
        heroDesc: $('settingHeroDesc').value.trim(),
        events: sk.ds
    };
    if (await luu('Cập nhật thông tin trường', { sua: { [F.settings]: cu => Object.assign({}, cu || {}, moi) } })) {
        veLaiTatCa();
        showToast('Đã lưu thông tin nhà trường!');
    }
}

async function toggleTeacherPostPermission(userId) {
    const u = users().find(x => x.id === userId);
    if (!u || u.role === 'admin') return;
    const bat = !u.canPost;
    const ok = await luu(`${bat ? 'Cấp' : 'Thu hồi'} quyền đăng bài: ${u.username}`, {
        sua: { [F.users]: db => { const x = db.users.find(y => y.id === userId); if (x) x.canPost = bat; return db; } }
    });
    if (ok) { veLaiTatCa(); showToast(`Đã ${bat ? 'CẤP QUYỀN' : 'THU HỒI QUYỀN'} đăng bài của ${u.fullName}`); }
}

function layM() { return Khoa.unb64(phien.m); }

async function addNewTeacher(event) {
    event.preventDefault();
    const fullName = $('newTeacherName').value.trim();
    const department = $('newTeacherDept').value.trim();
    const username = $('newTeacherUsername').value.trim().toLowerCase();
    const password = $('newTeacherPassword').value;
    const role = $('newTeacherRole').value;
    const canPost = $('newTeacherCanPost').checked;
    if (!/^[a-z0-9_.-]{3,30}$/.test(username)) { showToast('Tên đăng nhập 3–30 ký tự, chỉ gồm chữ không dấu, số, dấu _ . -', true); return; }
    if (password.length < CFG.minPassword) { showToast(`Mật khẩu cần ít nhất ${CFG.minPassword} ký tự`, true); return; }
    if (users().some(u => u.username === username)) { showToast('Tên đăng nhập này đã tồn tại, vui lòng chọn tên khác!', true); return; }
    showSaving('Đang mã hóa khóa cho tài khoản mới…');
    let moi;
    try { moi = KhoiTao.taoNguoiDung({ fullName, department, username, role, canPost }, await Khoa.goiChoNguoiDung(password, layM(), usersDb.iter)); }
    finally { hideSaving(); }
    const ok = await luu(`Thêm tài khoản: ${username}`, {
        sua: { [F.users]: db => {
            if (db.users.some(u => u.username === username)) throw new Error('Tên đăng nhập vừa được người khác tạo');
            db.users.push(moi); return db;
        } }
    });
    if (ok) {
        ['newTeacherName', 'newTeacherDept', 'newTeacherUsername', 'newTeacherPassword'].forEach(id => { $(id).value = ''; });
        renderAdminDashboard();
        showToast(`Đã thêm tài khoản: ${fullName}. Gửi riêng tên đăng nhập + mật khẩu cho người dùng.`);
    }
}

async function deleteTeacherAccount(userId) {
    const u = users().find(x => x.id === userId);
    if (!u) return;
    if (!confirm(`Xóa tài khoản "${u.fullName}" (${u.username})?\n\nNếu người này đã nghỉ, nên dùng thêm "Thu hồi toàn bộ" ở tab Bảo mật để họ không thể dùng khóa cũ.`)) return;
    const ok = await luu(`Xóa tài khoản: ${u.username}`, {
        sua: { [F.users]: db => { db.users = db.users.filter(x => x.id !== userId); return db; } }
    });
    if (ok) { renderAdminDashboard(); showToast('Đã xóa tài khoản ' + u.fullName); }
}

// ---------------------------------------------------------------- Đổi / đặt lại mật khẩu
function openPasswordModal(kind, userId) {
    passwordMode = { kind, userId };
    const u = kind === 'reset' ? users().find(x => x.id === userId) : currentUser;
    if (!u) return;
    $('passwordModalTitle').textContent = kind === 'self' ? 'Đổi mật khẩu của tôi' : 'Đặt lại mật khẩu';
    $('passwordModalNote').textContent = kind === 'self'
        ? 'Mật khẩu mới chỉ áp dụng cho tài khoản ' + u.username + '.'
        : `Đặt mật khẩu mới cho ${u.fullName} (${u.username}). Sau đó gửi riêng mật khẩu này cho người dùng.`;
    $('passwordOldWrap').classList.toggle('hidden', kind !== 'self');
    $('passwordOld').required = kind === 'self';
    ['passwordOld', 'passwordNew', 'passwordNew2'].forEach(id => { $(id).value = ''; });
    $('passwordModal').classList.remove('hidden');
}
function closePasswordModal() { $('passwordModal').classList.add('hidden'); }

async function submitPasswordModal(event) {
    event.preventDefault();
    const moi = $('passwordNew').value;
    if (moi !== $('passwordNew2').value) { showToast('Hai lần nhập mật khẩu mới không khớp', true); return; }
    if (moi.length < CFG.minPassword) { showToast(`Mật khẩu cần ít nhất ${CFG.minPassword} ký tự`, true); return; }
    const userId = passwordMode.kind === 'self' ? currentUser.id : passwordMode.userId;
    const u = users().find(x => x.id === userId);
    showSaving('Đang kiểm tra…');
    let goi;
    try {
        if (passwordMode.kind === 'self') {
            try { await Khoa.moChoNguoiDung(u, $('passwordOld').value, usersDb.iter); }
            catch (e) { hideSaving(); showToast('Mật khẩu hiện tại không đúng', true); return; }
        }
        goi = await Khoa.goiChoNguoiDung(moi, layM(), usersDb.iter);
    } finally { hideSaving(); }
    const ok = await luu(`Đổi mật khẩu: ${u.username}`, {
        sua: { [F.users]: db => {
            const x = db.users.find(y => y.id === userId);
            if (!x) throw new Error('Tài khoản không còn tồn tại');
            x.salt = goi.salt; x.wrap = goi.wrap; delete x.needReset;
            return db;
        } }
    });
    if (ok) { closePasswordModal(); renderAdminDashboard(); showToast('Đã lưu mật khẩu mới.'); }
}

// ---------------------------------------------------------------- Token: thay / thu hồi
async function replaceToken(event) {
    event.preventDefault();
    const token = $('newTokenInput').value.trim();
    showSaving('Đang kiểm tra token với GitHub…');
    try { await kho.kiemTraToken(token); }
    catch (e) { hideSaving(); showToast('Token chưa dùng được: ' + e.message, true); return; }
    const box = await Khoa.dongToken(layM(), token);
    hideSaving();
    kho.datToken(token);   // ghi bằng token mới (token cũ có thể đã hết hạn)
    const het = $('newTokenExpiry').value;
    const ok = await luu('Thay token GitHub', { sua: { [F.users]: db => { db.tokenBox = box; db.tokenExpiry = het; return db; } } });
    if (ok) {
        phien.token = token; luuPhien(!!localStorage.getItem(PHIEN_KEY));
        $('newTokenInput').value = '';
        renderAdminDashboard();
        showToast('Đã thay token mới. Mọi người đăng nhập như cũ.');
    } else kho.datToken(phien.token);
}

function matKhauTam() {
    const kt = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = crypto.getRandomValues(new Uint8Array(10));
    return Array.from(r, x => kt[x % kt.length]).join('');
}

async function revokeAll(event) {
    event.preventDefault();
    const token = $('revokeTokenInput').value.trim();
    const myPw = $('revokeMyPassword').value;
    if (!confirm('Thu hồi toàn bộ: mọi tài khoản khác sẽ được đặt mật khẩu tạm mới. Tiếp tục?')) return;
    showSaving('Đang kiểm tra…');
    let m2, box, goiMoi = {}, dsTam = [];
    try {
        try { await Khoa.moChoNguoiDung(currentUser, myPw, usersDb.iter); }
        catch (e) { throw new Error('Mật khẩu hiện tại của Thầy/Cô không đúng'); }
        await kho.kiemTraToken(token);
        m2 = Khoa.taoM();
        box = await Khoa.dongToken(m2, token);
        for (const u of users()) {
            $('savingText').textContent = `Đang tạo khóa mới cho ${u.username}…`;
            const pw = u.id === currentUser.id ? myPw : matKhauTam();
            goiMoi[u.id] = await Khoa.goiChoNguoiDung(pw, m2, usersDb.iter);
            if (u.id !== currentUser.id) dsTam.push({ u, pw });
        }
    } catch (e) { hideSaving(); showToast(e.message, true); return; }
    hideSaving();
    kho.datToken(token);
    const het = $('revokeTokenExpiry').value;
    const ok = await luu('Thu hồi toàn bộ khóa, thay token', {
        sua: { [F.users]: db => {
            db.tokenBox = box; db.tokenExpiry = het;
            db.users.forEach(u => {
                if (goiMoi[u.id]) { u.salt = goiMoi[u.id].salt; u.wrap = goiMoi[u.id].wrap; delete u.needReset; }
                else { u.salt = ''; u.wrap = null; u.needReset = true; }   // tài khoản vừa được thêm xen vào
            });
            return db;
        } }
    });
    if (!ok) { kho.datToken(phien.token); return; }
    phien = { username: currentUser.username, m: Khoa.b64(m2), token };
    luuPhien(!!localStorage.getItem(PHIEN_KEY));
    ['revokeTokenInput', 'revokeMyPassword'].forEach(id => { $(id).value = ''; });
    const kq = $('revokeResult');
    kq.classList.remove('hidden');
    kq.innerHTML = `<div class="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs space-y-2">
        <p class="font-bold text-amber-900">Mật khẩu tạm mới (chỉ hiện 1 lần — chép lại và gửi riêng cho từng người):</p>
        <table class="w-full">${dsTam.map(x => `<tr><td class="pr-2">${escapeHtml(x.u.fullName)}</td><td class="pr-2"><code>${escapeHtml(x.u.username)}</code></td><td><code class="font-bold">${x.pw}</code></td></tr>`).join('')}</table>
        <p class="text-amber-800">Người dùng nên đổi mật khẩu sau khi đăng nhập (nút <i class="fa-solid fa-key"></i> cạnh tên).</p></div>`;
    renderAdminDashboard();
    showToast('Đã thu hồi toàn bộ và thay token mới.');
}

// ---------------------------------------------------------------- Đăng nhập
function openLoginModal() { $('loginErrorBox').classList.add('hidden'); $('loginModal').classList.remove('hidden'); setTimeout(() => $('loginUsername').focus(), 50); }
function closeLoginModal() { $('loginModal').classList.add('hidden'); }
function baoLoiDangNhap(msg) { const b = $('loginErrorBox'); b.textContent = msg; b.classList.remove('hidden'); }

async function handleLoginSubmit(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (!usersDb) { baoLoiDangNhap('Trang chưa được cài đặt (chưa có data/users.json).'); return; }
    const username = $('loginUsername').value.trim().toLowerCase();
    const password = $('loginPassword').value;
    const u = users().find(x => x.username === username);
    const btn = $('loginSubmitBtn');
    btn.disabled = true; btn.textContent = 'Đang kiểm tra…';
    try {
        if (!u || !u.wrap) throw new Error('sai');
        let m;
        try { m = await Khoa.moChoNguoiDung(u, password, usersDb.iter); } catch (e) { throw new Error('sai'); }
        const token = await Khoa.moToken(m, usersDb.tokenBox);
        phien = { username: u.username, m: Khoa.b64(m), token };
        luuPhien($('loginRemember').checked);
        kho.datToken(token);
        currentUser = u;
        $('loginPassword').value = '';
        closeLoginModal();
        try { await taiDuLieu(); currentUser = users().find(x => x.username === username) || u; }
        catch (e) { showToast('Đăng nhập được nhưng chưa đọc được kho: ' + e.message, true); }
        veLaiTatCa();
        showToast(u.role === 'admin' ? 'Chào mừng Ban Giám Hiệu! Bạn có thể truy cập Quản trị hệ thống.'
            : (u.canPost ? `Chào mừng ${u.fullName}! Thầy/Cô đã được cấp quyền đăng bài.` : `Xin chào ${u.fullName}! Tài khoản hiện ở chế độ xem (chưa cấp quyền đăng bài).`));
        nhacTokenHetHan();
    } catch (e) {
        baoLoiDangNhap(e.message === 'sai' ? 'Tên đăng nhập hoặc mật khẩu không chính xác!' : 'Lỗi: ' + e.message);
    } finally { btn.disabled = false; btn.textContent = 'Đăng nhập ngay'; }
}

function handleLogout() {
    boPhien();
    if (currentView === 'admin') switchView('feed');
    veLaiTatCa();
    showToast('Đã đăng xuất khỏi tài khoản.');
}

// ---------------------------------------------------------------- Bảng tin
function getFileBadgeConfig(ext) {
    const e = (ext || '').toLowerCase();
    if (e === 'pdf') return { icon: 'fa-file-pdf', color: 'text-rose-600 bg-rose-50 border-rose-200', badge: 'bg-rose-600 text-white', label: 'PDF' };
    if (['doc', 'docx'].includes(e)) return { icon: 'fa-file-word', color: 'text-blue-600 bg-blue-50 border-blue-200', badge: 'bg-blue-600 text-white', label: 'WORD' };
    if (['xls', 'xlsx', 'csv'].includes(e)) return { icon: 'fa-file-excel', color: 'text-emerald-600 bg-emerald-50 border-emerald-200', badge: 'bg-emerald-600 text-white', label: 'EXCEL' };
    if (['ppt', 'pptx'].includes(e)) return { icon: 'fa-file-powerpoint', color: 'text-orange-600 bg-orange-50 border-orange-200', badge: 'bg-orange-500 text-white', label: 'SLIDE' };
    if (['zip', 'rar', '7z'].includes(e)) return { icon: 'fa-file-zipper', color: 'text-purple-600 bg-purple-50 border-purple-200', badge: 'bg-purple-600 text-white', label: 'ARCHIVE' };
    if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(e)) return { icon: 'fa-file-image', color: 'text-teal-600 bg-teal-50 border-teal-200', badge: 'bg-teal-600 text-white', label: 'ẢNH' };
    return { icon: 'fa-file-lines', color: 'text-slate-600 bg-slate-100 border-slate-300', badge: 'bg-slate-600 text-white', label: (e || 'FILE').toUpperCase() };
}
function getCategoryStyle(category) {
    switch (category) {
        case 'Thông báo chung': return 'bg-amber-50 text-amber-700 border-amber-200';
        case 'Góc học tập': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
        case 'Hoạt động ngoại khóa': return 'bg-purple-50 text-purple-700 border-purple-200';
        case 'Tài liệu giáo viên': return 'bg-blue-50 text-blue-700 border-blue-200';
        default: return 'bg-slate-100 text-slate-700 border-slate-200';
    }
}
function sapXepBai(ds) {
    return ds.slice().sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}
function urlTep(path, createdAt) { return kho.urlTep(path, laBaiMoi(createdAt)); }

// Nội dung bài đã lọc + đổi đường dẫn ảnh trong kho thành địa chỉ xem được
function htmlNoiDung(post, full) {
    const div = document.createElement('div');
    div.innerHTML = LocHtml.locHtml(full.richHtml || '');
    div.querySelectorAll('img').forEach(img => {
        const src = img.getAttribute('src');
        img.setAttribute('src', urlTep(src, post.createdAt));
        img.setAttribute('data-lightbox', '1');
        img.setAttribute('loading', 'lazy');
    });
    return div.innerHTML;
}

async function taiNoiDungBai(id) {
    if (postCache[id] || postLoading[id]) return;
    const post = posts.find(p => p.id === id);
    if (!post) return;
    postLoading[id] = true;
    try {
        const full = await kho.docJson(post.file);
        postCache[id] = full || { richHtml: '<p><em>(Không tìm thấy nội dung bài — có thể bài vừa bị xóa.)</em></p>' };
    } catch (e) {
        postCache[id] = { loi: e.message };
    } finally { delete postLoading[id]; }
    const el = document.querySelector(`[data-post-body="${CSS.escape(id)}"]`);
    if (el) el.innerHTML = thanBai(post);
}

function thanBai(post) {
    const full = postCache[post.id];
    if (full && full.loi) return `<p class="text-xs text-rose-600">Không tải được nội dung: ${escapeHtml(full.loi)} <button class="underline" onclick="delete postCache['${post.id}']; taiNoiDungBai('${post.id}')">Thử lại</button></p>`;
    if (full) return `<div class="rich-article-content mt-2">${htmlNoiDung(post, full)}</div>`;
    return `<div class="text-xs sm:text-sm text-slate-600 leading-relaxed">${escapeHtml(post.excerpt || '')}…</div>
        ${post.cover ? `<img src="${escapeHtml(urlTep(post.cover, post.createdAt))}" data-lightbox="1" loading="lazy" class="mt-3 rounded-2xl w-full max-h-80 object-cover border border-slate-200">` : ''}
        <p class="text-[11px] text-slate-400 mt-2"><i class="fa-solid fa-circle-notch fa-spin mr-1"></i>Đang tải toàn bộ nội dung…</p>`;
}

// ---------------------------------------------------------------- Điều hướng
// Địa chỉ: (trống) = trang chủ theo chuyên mục · #muc/<chuyên mục> = danh sách 1 chuyên mục
//          #bai/<mã bài> = xem toàn bộ bài. Nút Back của trình duyệt/điện thoại cũng quay về được.
let currentPostId = null;
let listScroll = 0;          // vị trí cuộn của trang danh sách trước khi mở bài
let moTuTrong = false;       // bài được mở từ trong trang (thì "Quay lại" = history.back)

function docDiaChi() {
    let h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch (e) { /* để nguyên */ }
    if (h.startsWith('bai/')) return { bai: h.slice(4) };
    if (h.startsWith('muc/') && CATS.includes(h.slice(4))) return { muc: h.slice(4) };
    return {};
}
function hashCuaMuc(cat) { return cat && cat !== 'ALL' ? '#muc/' + encodeURIComponent(cat) : ''; }
function diToi(hash) {
    if ((location.hash || '') === hash) { apDungDiaChi(); return; }
    if (hash) location.hash = hash;                 // sự kiện hashchange sẽ vẽ lại
    else { history.pushState(null, '', location.pathname + location.search); apDungDiaChi(); }
}
function apDungDiaChi() {
    const d = docDiaChi();
    if (currentView === 'admin') {
        currentView = 'feed';
        $('feedViewContainer').classList.remove('hidden');
        $('adminViewContainer').classList.add('hidden');
        renderAuthUI();
    }
    const dangXemBai = !!currentPostId;
    currentPostId = d.bai || null;
    if (!d.bai) {
        const cat = d.muc || 'ALL';
        if (cat !== currentCategory) { currentCategory = cat; shownCount = CFG.postsPerPage; }
        danhDauNutMuc();
    }
    renderPosts();
    if (currentPostId) cuonToiNoiDung();
    else if (dangXemBai) window.scrollTo(0, listScroll);
}
window.addEventListener('hashchange', apDungDiaChi);

function cuonToiNoiDung() {
    const el = $('postsContainer');
    const header = document.querySelector('header');
    const y = el.getBoundingClientRect().top + window.scrollY - (header ? header.offsetHeight : 0) - 12;
    window.scrollTo(0, Math.max(0, y));
}
function openPost(id) {
    if (!currentPostId) listScroll = window.scrollY;
    moTuTrong = true;
    diToi('#bai/' + encodeURIComponent(id));
}
function backFromPost() {
    if (moTuTrong && history.length > 1) { moTuTrong = false; history.back(); return; }
    moTuTrong = false;
    diToi(hashCuaMuc(currentCategory));
}
function danhDauNutMuc() {
    document.querySelectorAll('.cat-btn').forEach(btn => {
        btn.className = btn.getAttribute('data-cat') === currentCategory
            ? 'cat-btn w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold bg-school-50 text-school-700 transition'
            : 'cat-btn w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 transition';
    });
    document.querySelectorAll('.mob-cat-btn').forEach(btn => {
        btn.className = btn.getAttribute('data-cat') === currentCategory
            ? 'mob-cat-btn flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold bg-school-600 text-white shadow-sm transition'
            : 'mob-cat-btn flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white text-slate-700 border border-slate-200 transition';
    });
}

// ---------------------------------------------------------------- Mảnh giao diện dùng chung
const CAT_ICON = {
    'Thông báo chung': 'fa-bullhorn text-amber-500',
    'Góc học tập': 'fa-book-open text-emerald-500',
    'Hoạt động ngoại khóa': 'fa-people-group text-purple-500',
    'Tài liệu giáo viên': 'fa-folder-open text-blue-500'
};
function moiNhat(ds) { return ds.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))); }
function ngayNgan(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('vi-VN'); }
function tomTat(post, n) {
    const s = String(post.excerpt || post.text || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s;
}
function anhBia(post, cls) {
    if (!post.cover) return `<div class="${cls} bg-gradient-to-br from-school-100 to-school-200 text-school-600 flex items-center justify-center"><i class="fa-solid ${(CAT_ICON[post.category] || 'fa-newspaper').split(' ')[0]} text-2xl opacity-60"></i></div>`;
    return `<img src="${escapeHtml(urlTep(post.cover, post.createdAt))}" alt="" loading="lazy" class="${cls} object-cover">`;
}
function dauBai(post) {
    const files = (post.attachments || []).length;
    return `<span><i class="fa-regular fa-clock mr-1"></i>${escapeHtml(thoiGian(post.createdAt))}</span>
        ${post.author ? `<span class="truncate"><i class="fa-regular fa-user mr-1"></i>${escapeHtml(post.author)}</span>` : ''}
        ${post.imageCount ? `<span><i class="fa-regular fa-image mr-1"></i>${post.imageCount}</span>` : ''}
        ${files ? `<span><i class="fa-solid fa-paperclip mr-1"></i>${files}</span>` : ''}`;
}
function nutGhim(post) {
    return post.pinned ? '<span class="inline-flex items-center text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 mr-1.5 align-middle"><i class="fa-solid fa-thumbtack mr-1"></i>Ghim</span>' : '';
}
// Thẻ bài dạng hàng (danh sách chuyên mục / kết quả tìm kiếm)
function theBai(post) {
    return `
        <article onclick="openPost('${escapeHtml(post.id)}')" class="post-card group bg-white rounded-2xl shadow-sm border ${post.pinned ? 'border-amber-300' : 'border-slate-200/80'} hover:border-school-400 hover:shadow-md transition cursor-pointer overflow-hidden flex fade-in">
            ${anhBia(post, 'w-28 sm:w-44 flex-shrink-0 self-stretch min-h-[7rem]')}
            <div class="p-3.5 sm:p-4 min-w-0 flex-1">
                <span class="text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-full border ${getCategoryStyle(post.category)}">${escapeHtml(post.category)}</span>
                <h3 class="mt-1.5 font-bold text-slate-900 text-sm sm:text-base leading-snug group-hover:text-school-700 kep-2">${nutGhim(post)}${escapeHtml(post.title)}</h3>
                <p class="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed kep-2">${escapeHtml(tomTat(post, 220))}</p>
                <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">${dauBai(post)}</div>
            </div>
        </article>`;
}
function hopTrong(tieuDe, moTa, nut) {
    return `
        <div class="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center space-y-3">
            <div class="w-14 h-14 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto text-2xl"><i class="fa-regular fa-folder-open"></i></div>
            <h3 class="font-bold text-slate-700 text-base">${tieuDe}</h3>
            ${moTa ? `<p class="text-xs text-slate-500 max-w-sm mx-auto">${moTa}</p>` : ''}
            ${nut || ''}
        </div>`;
}

// ---------------------------------------------------------------- Vẽ bảng tin
function renderPosts() {
    const xemBai = !!currentPostId;
    if (!xemBai) document.title = `Cổng Thông Tin Điện Tử - ${schoolSettings.schoolName || ''}`;
    $('postComposerArea').classList.toggle('hidden', xemBai || !currentUser);
    $('heroBanner').classList.toggle('hidden', xemBai);
    if (xemBai) { $('filterStatusBar').classList.add('hidden'); renderArticle(); return; }

    const onlyHasFiles = $('filterHasFiles').checked;
    const onlyHasImages = $('filterHasImages').checked;
    const q = boDau(currentSearchQuery.trim().toLowerCase());
    if (currentCategory === 'ALL' && !q && !onlyHasFiles && !onlyHasImages) {
        $('filterStatusBar').classList.add('hidden');
        renderHome();
        return;
    }
    const filtered = sapXepBai(posts.filter(post => {
        const matchCategory = currentCategory === 'ALL' || post.category === currentCategory;
        const matchSearch = !q || [post.title, post.text, post.author, ...(post.attachments || []).map(f => f.name)]
            .some(s => boDau(String(s || '').toLowerCase()).includes(q));
        const matchFiles = !onlyHasFiles || (post.attachments && post.attachments.length > 0);
        const matchImages = !onlyHasImages || post.imageCount > 0;
        return matchCategory && matchSearch && matchFiles && matchImages;
    }));
    renderList(filtered, !!(q || onlyHasFiles || onlyHasImages));
}

// Trang chủ: lần lượt từng chuyên mục — 1 bài mới nhất (tiêu đề + tóm tắt) + vài bài gần đây
function renderHome() {
    const container = $('postsContainer');
    if (!posts.length) { container.innerHTML = hopTrong('Chưa có bài viết nào', 'Bài viết của nhà trường sẽ hiện ở đây.'); return; }
    const SO_GAN_DAY = 4;
    const ghim = moiNhat(posts.filter(p => p.pinned));
    let html = '';
    if (ghim.length) {
        html += `
        <section class="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 sm:p-4 fade-in">
            <h2 class="text-xs font-bold text-amber-800 uppercase tracking-wider mb-2 flex items-center"><i class="fa-solid fa-thumbtack mr-2"></i>Thông báo quan trọng</h2>
            <ul class="space-y-1.5">${ghim.map(p => `
                <li><button onclick="openPost('${escapeHtml(p.id)}')" class="w-full text-left flex items-start gap-2 text-sm text-slate-800 hover:text-school-700">
                    <i class="fa-solid fa-angle-right text-amber-500 mt-1 text-xs"></i>
                    <span class="flex-1 font-semibold leading-snug">${escapeHtml(p.title)}</span>
                    <span class="text-[11px] text-slate-400 flex-shrink-0 mt-0.5">${escapeHtml(ngayNgan(p.createdAt))}</span>
                </button></li>`).join('')}</ul>
        </section>`;
    }
    CATS.forEach(cat => {
        const ds = moiNhat(posts.filter(p => p.category === cat));
        if (!ds.length) return;
        const [dau, ...con] = ds;
        const ganDay = con.slice(0, SO_GAN_DAY);
        html += `
        <section class="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden fade-in" data-home-cat="${escapeHtml(cat)}">
            <div class="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-100">
                <h2 class="font-extrabold text-slate-900 text-sm sm:text-base flex items-center">
                    <i class="fa-solid ${CAT_ICON[cat] || 'fa-newspaper'} mr-2"></i>${escapeHtml(cat)}
                    <span class="ml-2 text-[11px] font-semibold text-slate-400">(${ds.length})</span>
                </h2>
                <button onclick="filterCategory('${escapeHtml(cat)}')" class="text-xs font-semibold text-school-600 hover:text-school-800 flex-shrink-0">Xem tất cả <i class="fa-solid fa-angle-right ml-0.5"></i></button>
            </div>
            <div onclick="openPost('${escapeHtml(dau.id)}')" class="group p-4 sm:p-5 flex flex-col sm:flex-row gap-3 sm:gap-4 cursor-pointer hover:bg-slate-50/70 transition">
                ${anhBia(dau, dau.cover ? 'w-full sm:w-56 h-44 sm:h-36 rounded-xl flex-shrink-0 border border-slate-200'
                                        : 'hidden sm:flex sm:w-56 sm:h-36 rounded-xl flex-shrink-0 border border-slate-200')}
                <div class="min-w-0 flex-1">
                    <h3 class="font-bold text-slate-900 text-base sm:text-lg leading-snug group-hover:text-school-700">${nutGhim(dau)}${escapeHtml(dau.title)}</h3>
                    <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">${dauBai(dau)}</div>
                    <p class="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed kep-3">${escapeHtml(tomTat(dau, 300))}</p>
                    <span class="inline-block mt-2 text-xs font-semibold text-school-600 group-hover:underline">Đọc tiếp →</span>
                </div>
            </div>
            ${ganDay.length ? `
            <ul class="border-t border-slate-100 divide-y divide-slate-100">${ganDay.map(p => `
                <li><button onclick="openPost('${escapeHtml(p.id)}')" class="w-full text-left px-4 sm:px-5 py-2.5 flex items-start gap-2 hover:bg-slate-50 transition group">
                    <i class="fa-solid fa-circle text-[5px] text-school-500 mt-2"></i>
                    <span class="flex-1 text-xs sm:text-sm text-slate-700 group-hover:text-school-700 leading-snug">${nutGhim(p)}${escapeHtml(p.title)}</span>
                    <span class="text-[11px] text-slate-400 flex-shrink-0 mt-0.5">${escapeHtml(ngayNgan(p.createdAt))}</span>
                </button></li>`).join('')}</ul>` : ''}
        </section>`;
    });
    // Bài thuộc chuyên mục cũ không còn trong danh sách
    const khac = moiNhat(posts.filter(p => !CATS.includes(p.category)));
    if (khac.length) {
        html += `<section class="space-y-3"><h2 class="font-extrabold text-slate-900 text-sm px-1">Bài khác</h2>${khac.slice(0, 5).map(theBai).join('')}</section>`;
    }
    container.innerHTML = html;
}

// Danh sách 1 chuyên mục / kết quả tìm kiếm, lọc
function renderList(filtered, dangLoc) {
    const container = $('postsContainer');
    const statusBar = $('filterStatusBar');
    if (dangLoc) {
        statusBar.classList.remove('hidden');
        $('filterStatusText').innerHTML = `Tìm thấy <strong>${filtered.length}</strong> bài viết phù hợp.`;
    } else statusBar.classList.add('hidden');

    const tieuDe = `
        <div class="flex items-center justify-between gap-2">
            <button onclick="resetFilters()" class="inline-flex items-center text-xs sm:text-sm font-semibold text-slate-600 hover:text-school-700 bg-white border border-slate-200 hover:border-school-300 rounded-xl px-3 py-2 transition">
                <i class="fa-solid fa-arrow-left mr-1.5"></i>Trang chủ</button>
            <h2 class="font-extrabold text-slate-900 text-sm sm:text-base truncate">
                ${currentCategory === 'ALL' ? 'Tất cả bài viết' : `<i class="fa-solid ${CAT_ICON[currentCategory] || 'fa-newspaper'} mr-1.5"></i>${escapeHtml(currentCategory)}`}</h2>
        </div>`;
    if (!filtered.length) {
        container.innerHTML = tieuDe + hopTrong('Không tìm thấy bài viết nào', 'Thử thay đổi từ khóa tìm kiếm hoặc chọn chuyên mục khác.',
            '<button onclick="resetFilters()" class="mt-2 px-4 py-2 rounded-xl bg-school-50 text-school-600 text-xs font-semibold hover:bg-school-100 transition">Về trang chủ</button>');
        return;
    }
    const hien = filtered.slice(0, shownCount);
    container.innerHTML = tieuDe + `<div class="space-y-3">${hien.map(theBai).join('')}</div>` + (filtered.length > hien.length ? `
        <div class="text-center"><button onclick="showMorePosts()" class="px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-700 transition">
            Xem thêm bài (còn ${filtered.length - hien.length})</button></div>` : '');
}
function showMorePosts() { shownCount += CFG.postsPerPage; renderPosts(); }

// Xem toàn bộ 1 bài
function renderArticle() {
    const container = $('postsContainer');
    const post = posts.find(p => p.id === currentPostId);
    const nutVe = (cls) => `<button onclick="backFromPost()" class="${cls} inline-flex items-center font-semibold text-school-700 bg-school-50 hover:bg-school-100 border border-school-200 rounded-xl transition">
        <i class="fa-solid fa-arrow-left mr-2"></i>Quay lại</button>`;
    if (!post) {
        container.innerHTML = `<div class="space-y-4">${nutVe('px-3.5 py-2 text-sm')}
            ${hopTrong('Không tìm thấy bài viết', 'Bài có thể đã bị xóa hoặc đường dẫn chưa đúng.')}</div>`;
        return;
    }
    const canDelete = currentUser && (currentUser.role === 'admin' || currentUser.username === post.authorUsername);
    let attachmentsHtml = '';
    if (post.attachments && post.attachments.length) {
        attachmentsHtml = `
            <div class="mt-6 bg-slate-50 border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 space-y-2">
                <div class="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center"><i class="fa-solid fa-paperclip mr-1.5 text-school-600"></i>Tệp đính kèm (${post.attachments.length})</div>
                <div class="space-y-2">${post.attachments.map(file => {
                    const cfg = getFileBadgeConfig(file.ext);
                    return `
                    <div class="flex items-center justify-between bg-white border border-slate-200 hover:border-school-400 rounded-xl p-2.5 transition group gap-2">
                        <div class="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                            <div class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border ${cfg.color} flex items-center justify-center flex-shrink-0 text-base sm:text-lg"><i class="fa-solid ${cfg.icon}"></i></div>
                            <div class="min-w-0">
                                <div class="text-xs sm:text-sm font-semibold text-slate-800 truncate group-hover:text-school-600 transition">${escapeHtml(file.name)}</div>
                                <div class="flex items-center space-x-2 mt-0.5"><span class="text-[10px] font-bold px-1.5 rounded ${cfg.badge}">${cfg.label}</span><span class="text-[11px] text-slate-400">${escapeHtml(file.size)}</span></div>
                            </div>
                        </div>
                        <a href="${escapeHtml(urlTep(file.path, post.createdAt))}" download="${escapeHtml(file.name)}" target="_blank" rel="noopener"
                           class="flex-shrink-0 bg-school-50 hover:bg-school-600 text-school-700 hover:text-white text-xs font-semibold px-3 py-2 rounded-xl transition flex items-center space-x-1.5" title="Tải tệp xuống máy">
                            <i class="fa-solid fa-download"></i><span class="hidden sm:inline">Tải xuống</span></a>
                    </div>`;
                }).join('')}</div>
            </div>`;
    }
    const cungMuc = moiNhat(posts.filter(p => p.category === post.category && p.id !== post.id)).slice(0, 4);
    container.innerHTML = `
        <div class="space-y-4 fade-in">
            <div class="flex items-center justify-between gap-2">
                ${nutVe('px-3.5 py-2 text-sm')}
                <div class="flex items-center gap-1.5">
                    <button onclick="saoChepLienKet()" class="text-xs font-semibold text-slate-600 hover:text-school-700 bg-white border border-slate-200 rounded-xl px-3 py-2 transition" title="Sao chép đường dẫn bài để gửi qua Zalo, Messenger…"><i class="fa-solid fa-link mr-1"></i><span class="hidden sm:inline">Sao chép liên kết</span></button>
                    ${canDelete ? `<button onclick="deletePost('${escapeHtml(post.id)}')" class="text-xs font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-xl px-3 py-2 transition" title="Xóa bài viết"><i class="fa-regular fa-trash-can"></i><span class="hidden sm:inline ml-1">Xóa</span></button>` : ''}
                </div>
            </div>
            <article class="bg-white rounded-2xl shadow-sm border ${post.pinned ? 'border-amber-300' : 'border-slate-200/80'} p-4 sm:p-7" data-article="${escapeHtml(post.id)}">
                <div class="flex flex-wrap items-center gap-2">
                    <button onclick="filterCategory('${escapeHtml(post.category)}')" class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getCategoryStyle(post.category)} hover:underline">${escapeHtml(post.category)}</button>
                    ${post.pinned ? '<span class="text-[11px] font-bold text-amber-700"><i class="fa-solid fa-thumbtack mr-1"></i>Thông báo ghim</span>' : ''}
                </div>
                <h1 class="mt-3 text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug">${escapeHtml(post.title)}</h1>
                <div class="mt-3 pb-4 border-b border-slate-100 flex items-center gap-3">
                    <div class="w-10 h-10 rounded-2xl bg-gradient-to-br from-school-500 to-school-700 text-white font-bold flex items-center justify-center flex-shrink-0">${escapeHtml((post.author || '?').charAt(0).toUpperCase())}</div>
                    <div class="min-w-0 text-xs">
                        <div class="font-bold text-slate-800 truncate">${escapeHtml(post.author || '')}${post.department ? ` <span class="font-normal text-slate-500">· ${escapeHtml(post.department)}</span>` : ''}</div>
                        <div class="text-slate-400 mt-0.5"><i class="fa-regular fa-clock mr-1"></i>${escapeHtml(new Date(post.createdAt).toLocaleString('vi-VN'))}</div>
                    </div>
                </div>
                <div class="mt-4" data-post-body="${escapeHtml(post.id)}">${thanBai(post)}</div>
                ${attachmentsHtml}
            </article>
            <div class="flex justify-center">${nutVe('px-5 py-2.5 text-sm')}</div>
            ${cungMuc.length ? `
            <section class="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
                <h2 class="px-4 sm:px-5 py-3 border-b border-slate-100 font-bold text-slate-800 text-sm">Bài khác trong “${escapeHtml(post.category)}”</h2>
                <ul class="divide-y divide-slate-100">${cungMuc.map(p => `
                    <li><button onclick="openPost('${escapeHtml(p.id)}')" class="w-full text-left px-4 sm:px-5 py-2.5 flex items-start gap-2 hover:bg-slate-50 transition group">
                        <i class="fa-solid fa-circle text-[5px] text-school-500 mt-2"></i>
                        <span class="flex-1 text-xs sm:text-sm text-slate-700 group-hover:text-school-700">${escapeHtml(p.title)}</span>
                        <span class="text-[11px] text-slate-400 flex-shrink-0 mt-0.5">${escapeHtml(ngayNgan(p.createdAt))}</span>
                    </button></li>`).join('')}</ul>
            </section>` : ''}
        </div>
        <button onclick="backFromPost()" class="lg:hidden fixed left-4 bottom-5 z-40 w-12 h-12 rounded-full bg-school-600 text-white shadow-lg shadow-school-600/30 flex items-center justify-center" title="Quay lại"><i class="fa-solid fa-arrow-left"></i></button>`;
    document.title = post.title + ' - ' + (schoolSettings.schoolName || 'Cổng thông tin');
    if (!postCache[post.id]) taiNoiDungBai(post.id);
}
function saoChepLienKet() {
    const url = location.href;
    const xong = () => showToast('Đã sao chép liên kết bài viết.');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(xong, () => prompt('Sao chép liên kết:', url));
    else prompt('Sao chép liên kết:', url);
}

function updateSidebarStats() {
    let totalFiles = 0, totalImages = 0;
    const allFiles = [];
    const catCounts = { ALL: posts.length };
    CATS.forEach(c => { catCounts[c] = 0; });
    sapXepBai(posts).forEach(p => {
        if (catCounts[p.category] !== undefined) catCounts[p.category]++;
        totalImages += p.imageCount || 0;
        (p.attachments || []).forEach(f => { totalFiles++; allFiles.push({ f, p }); });
    });
    $('statPosts').textContent = posts.length;
    $('statFiles').textContent = totalFiles;
    $('statImages').textContent = totalImages;
    Object.keys(catCounts).forEach(k => { const b = $(`count-${k}`); if (b) b.textContent = catCounts[k]; });

    allFiles.sort((a, b) => String(b.p.createdAt).localeCompare(String(a.p.createdAt)));
    const w = $('recentFilesWidget');
    if (!allFiles.length) { w.innerHTML = '<p class="text-xs text-slate-400 italic">Chưa có tệp đính kèm nào.</p>'; return; }
    w.innerHTML = allFiles.slice(0, 5).map(({ f, p }) => {
        const cfg = getFileBadgeConfig(f.ext);
        return `
            <a href="${escapeHtml(urlTep(f.path, p.createdAt))}" download="${escapeHtml(f.name)}" target="_blank" rel="noopener" class="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-200 cursor-pointer transition group">
                <div class="flex items-center space-x-2.5 min-w-0">
                    <div class="w-8 h-8 rounded-lg border ${cfg.color} flex items-center justify-center flex-shrink-0 text-sm"><i class="fa-solid ${cfg.icon}"></i></div>
                    <div class="min-w-0"><p class="text-xs font-semibold text-slate-700 truncate group-hover:text-school-600">${escapeHtml(f.name)}</p><p class="text-[10px] text-slate-400">${escapeHtml(f.size)}</p></div>
                </div>
                <i class="fa-solid fa-download text-xs text-slate-400 group-hover:text-school-600 ml-2"></i>
            </a>`;
    }).join('');
}

function filterCategory(category) {
    shownCount = CFG.postsPerPage;
    moTuTrong = false;
    diToi(hashCuaMuc(category));
}
function handleSearch(value) {
    currentSearchQuery = value;
    if (currentPostId && value.trim()) {
        currentPostId = null;
        history.replaceState(null, '', location.pathname + location.search + hashCuaMuc(currentCategory));
    }
    shownCount = CFG.postsPerPage;
    $('clearSearchBtn').classList.toggle('hidden', !value.trim());
    renderPosts();
}
function clearSearch() { $('searchInput').value = ''; $('mobileSearchInput').value = ''; handleSearch(''); }
function resetFilters() { $('filterHasFiles').checked = false; $('filterHasImages').checked = false; clearSearch(); filterCategory('ALL'); }

async function togglePinPost(postId) {
    const p = posts.find(x => x.id === postId);
    if (!p) return;
    const ghim = !p.pinned;
    const ok = await luu(`${ghim ? 'Ghim' : 'Bỏ ghim'} bài: ${p.title}`, {
        sua: { [F.posts]: db => { const x = db.posts.find(y => y.id === postId); if (x) x.pinned = ghim; return db; } }
    });
    if (ok) { renderAdminDashboard(); renderPosts(); showToast(ghim ? 'Đã ghim bài viết lên đầu bảng tin!' : 'Đã bỏ ghim bài viết.'); }
}

async function deletePost(postId) {
    const post = posts.find(p => p.id === postId);
    if (!post) return;
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.username !== post.authorUsername)) {
        showToast('Bạn chỉ có thể xóa bài viết của chính mình!', true); return;
    }
    if (!confirm(`Xóa bài "${post.title}" cùng toàn bộ ảnh và tệp đính kèm của bài?\n(Vẫn khôi phục được từ lịch sử GitHub nếu cần.)`)) return;
    const ok = await luu(`Xóa bài: ${post.title}`, {
        sua: { [F.posts]: db => { db.posts = db.posts.filter(p => p.id !== postId); return db; } },
        xoa: [post.file].concat(post.media || [])
    });
    if (ok) { delete postCache[postId]; updateSidebarStats(); if (currentPostId === postId) backFromPost(); else renderPosts(); if (currentView === 'admin') renderAdminDashboard(); showToast('Đã xóa bài viết.'); }
}

// ---------------------------------------------------------------- Phóng to ảnh
function openLightbox(imgUrl) { $('lightboxImage').src = imgUrl; $('lightboxModal').classList.remove('hidden'); }
function closeLightbox() { $('lightboxModal').classList.add('hidden'); }
document.addEventListener('click', e => {
    const img = e.target.closest && e.target.closest('img[data-lightbox]');
    if (img) openLightbox(img.currentSrc || img.src);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeLightbox(); } });

let toastTimeout;
function showToast(message, loi) {
    $('toastMessage').textContent = message;
    $('toastIcon').className = loi ? 'fa-solid fa-triangle-exclamation text-amber-400 text-lg' : 'fa-solid fa-circle-check text-emerald-400 text-lg';
    $('toast').classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => $('toast').classList.add('hidden'), loi ? 6000 : 3200);
}

// ---------------------------------------------------------------- Soạn bài
function openCreatePostModal(focusSection) {
    if (!currentUser) { showToast('Vui lòng đăng nhập tài khoản Giáo viên được cấp quyền để đăng bài!', true); openLoginModal(); return; }
    if (!canCurrentUserPost()) { showToast('Tài khoản của Thầy/Cô chưa được cấp quyền đăng bài!', true); return; }
    $('postAuthor').value = `${currentUser.fullName} (${currentUser.department})`;
    $('modalCurrentAuthorName').textContent = `${currentUser.fullName} — ${currentUser.department}`;
    const editor = $('richEditorCanvas');
    if (!editor.innerHTML.trim()) editor.innerHTML = '<p>Nhập nội dung đoạn mở đầu tại đây...</p><p>Nhập nội dung đoạn tiếp theo tại đây...</p>';
    $('createPostModal').classList.remove('hidden');
    if (focusSection === 'notice') $('postCategory').value = 'Thông báo chung';
    if (focusSection === 'image') $('imageFileInput').click();
    if (focusSection === 'file') $('attachmentFileInput').click();
}
function closeCreatePostModal() { clearSelectedFigure(); $('createPostModal').classList.add('hidden'); }

function execEditorCmd(command) { $('richEditorCanvas').focus(); document.execCommand(command, false, null); saveEditorSelection(); }
function insertParagraphAtEnd() {
    const p = document.createElement('p');
    p.innerHTML = 'Nhập đoạn văn mới tại đây...';
    $('richEditorCanvas').appendChild(p);
    p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function saveEditorSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if ($('richEditorCanvas').contains(range.commonAncestorContainer)) savedRange = range.cloneRange();
    }
}
function handleEditorClick(event) {
    saveEditorSelection();
    const figure = event.target.closest('.article-figure');
    if (figure && $('richEditorCanvas').contains(figure)) {
        if (selectedFigureEl) selectedFigureEl.classList.remove('selected-figure');
        selectedFigureEl = figure;
        figure.classList.add('selected-figure');
        $('selectedImageToolbar').classList.remove('hidden');
    } else clearSelectedFigure();
}
function clearSelectedFigure() {
    if (selectedFigureEl) { selectedFigureEl.classList.remove('selected-figure'); selectedFigureEl = null; }
    const t = $('selectedImageToolbar'); if (t) t.classList.add('hidden');
}
function updateSelectedFigureAlign(alignClass, recommendedSize) {
    if (!selectedFigureEl) return;
    const parentGrid = selectedFigureEl.closest('.article-photo-grid');
    if (parentGrid) {
        parentGrid.parentNode.insertBefore(selectedFigureEl, parentGrid);
        if (parentGrid.children.length === 0) parentGrid.remove();
    }
    selectedFigureEl.classList.remove('align-left', 'align-center', 'align-right');
    selectedFigureEl.classList.add(alignClass);
    if (recommendedSize) {
        selectedFigureEl.classList.remove('size-sm', 'size-md', 'size-lg', 'size-full');
        selectedFigureEl.classList.add(recommendedSize);
    }
    showToast('Đã cập nhật vị trí góc hiển thị của hình ảnh!');
}
function updateSelectedFigureSize(sizeClass) {
    if (!selectedFigureEl) return;
    selectedFigureEl.classList.remove('size-sm', 'size-md', 'size-lg', 'size-full');
    selectedFigureEl.classList.add(sizeClass);
}
function moveSelectedFigure(direction) {
    if (!selectedFigureEl) return;
    const editor = $('richEditorCanvas');
    const el = selectedFigureEl;
    const cha = el.parentNode;
    if (direction === 'up' && el.previousElementSibling) cha.insertBefore(el, el.previousElementSibling);
    else if (direction === 'down' && el.nextElementSibling) cha.insertBefore(el.nextElementSibling, el);
    else if (direction === 'bottom') editor.appendChild(el);
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function removeSelectedFigure() {
    if (!selectedFigureEl) return;
    const parentGrid = selectedFigureEl.closest('.article-photo-grid');
    selectedFigureEl.remove();
    if (parentGrid && parentGrid.children.length === 0) parentGrid.remove();
    clearSelectedFigure();
    showToast('Đã xóa ảnh khỏi bài viết.');
}
function createFigureElement(imgObj, alignClass = 'align-center', sizeClass = 'size-lg') {
    const figure = document.createElement('figure');
    figure.className = `article-figure ${alignClass} ${sizeClass}`;
    figure.setAttribute('contenteditable', 'false');
    const img = document.createElement('img');
    img.src = imgObj.url;
    img.alt = imgObj.caption || imgObj.name || 'Hình ảnh bài viết';
    const caption = document.createElement('figcaption');
    caption.setAttribute('contenteditable', 'true');
    caption.textContent = imgObj.caption || imgObj.name || 'Nhấp vào đây để nhập chú thích ảnh...';
    figure.appendChild(img);
    figure.appendChild(caption);
    return figure;
}
function insertStagedImageAt(index, placementMode) {
    const imgObj = draftImages[index];
    if (!imgObj) return;
    const editor = $('richEditorCanvas');
    const mode = placementMode || $('defaultInsertPosition').value;
    let alignClass = 'align-center', sizeClass = 'size-lg';
    if (mode.includes('left')) { alignClass = 'align-left'; sizeClass = 'size-md'; }
    else if (mode.includes('right')) { alignClass = 'align-right'; sizeClass = 'size-md'; }
    const figureEl = createFigureElement(imgObj, alignClass, sizeClass);

    if (mode === 'top-left') { figureEl.className = 'article-figure align-left size-md'; editor.insertBefore(figureEl, editor.firstChild); }
    else if (mode === 'middle-center') {
        figureEl.className = 'article-figure align-center size-lg';
        const children = Array.from(editor.children);
        const mid = children[Math.floor(children.length / 2)];
        if (mid) editor.insertBefore(figureEl, mid); else editor.appendChild(figureEl);
    } else if (mode === 'bottom-grid') {
        const grids = editor.querySelectorAll('.article-photo-grid');
        let lastGrid = grids[grids.length - 1];
        if (!lastGrid) { lastGrid = document.createElement('div'); lastGrid.className = 'article-photo-grid'; editor.appendChild(lastGrid); }
        lastGrid.appendChild(figureEl);
    } else if (mode === 'bottom-full') {
        figureEl.className = 'article-figure align-center size-lg';
        editor.appendChild(figureEl);
        const p = document.createElement('p'); p.innerHTML = '<br>'; editor.appendChild(p);
    } else if (savedRange && editor.contains(savedRange.commonAncestorContainer)) {
        const node = savedRange.commonAncestorContainer;
        const blockEl = node.nodeType === 3 ? node.parentElement.closest('p, div, figure') : node.closest('p, div, figure');
        if (blockEl && blockEl !== editor && editor.contains(blockEl)) {
            if (alignClass === 'align-left' || alignClass === 'align-right') blockEl.parentNode.insertBefore(figureEl, blockEl);
            else blockEl.insertAdjacentElement('afterend', figureEl);
        } else savedRange.insertNode(figureEl);
    } else editor.appendChild(figureEl);

    if (!editor.lastElementChild || editor.lastElementChild.tagName !== 'P') {
        const p = document.createElement('p'); p.innerHTML = 'Tiếp tục nhập nội dung...'; editor.appendChild(p);
    }
    figureEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showToast('Đã chèn ảnh vào bài viết! Nhấp vào ảnh để chỉnh góc hoặc kích thước.');
}
function insertAllStagedAsGrid() {
    if (!draftImages.length) return;
    const editor = $('richEditorCanvas');
    const grid = document.createElement('div');
    grid.className = 'article-photo-grid';
    draftImages.forEach(img => grid.appendChild(createFigureElement(img, 'align-center', 'size-full')));
    editor.appendChild(grid);
    const p = document.createElement('p'); p.innerHTML = 'Nhập nội dung tiếp theo...'; editor.appendChild(p);
    grid.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showToast(`Đã chèn cụm ${draftImages.length} ảnh vào bài viết!`);
}
async function handleImageFilesSelect(event) {
    const files = Array.from(event.target.files || []).filter(f => f.type.startsWith('image/'));
    event.target.value = '';
    if (!files.length) return;
    showSaving('Đang thu nhỏ ảnh…');
    try {
        for (let i = 0; i < files.length; i++) {
            $('savingText').textContent = `Đang thu nhỏ ảnh ${i + 1}/${files.length}…`;
            const url = await thuNhoAnh(await docDataUrl(files[i]));
            const cleanName = files[i].name.replace(/\.[^/.]+$/, '');
            draftImages.push({ name: cleanName, caption: cleanName, url });
        }
    } catch (e) { showToast(e.message, true); }
    finally { hideSaving(); renderDraftImages(); }
}
function addImageFromUrl() {
    const input = $('imageUrlInput');
    const url = input.value.trim();
    if (!/^https:\/\//i.test(url)) { showToast('Đường dẫn ảnh phải bắt đầu bằng https://', true); return; }
    draftImages.push({ name: 'Hình ảnh minh họa', caption: 'Hình ảnh hoạt động nhà trường', url });
    input.value = '';
    renderDraftImages();
}
function updateDraftCaption(index, value) { if (draftImages[index]) { draftImages[index].caption = value; draftImages[index].name = value; } }
function removeDraftImage(index) { draftImages.splice(index, 1); renderDraftImages(); }
function renderDraftImages() {
    const container = $('imagePreviewContainer');
    const gridBtn = $('insertAllGridBtn');
    if (!draftImages.length) { container.classList.add('hidden'); gridBtn.classList.add('hidden'); container.innerHTML = ''; return; }
    container.classList.remove('hidden');
    gridBtn.classList.toggle('hidden', draftImages.length < 2);
    const nut = (idx, mode, nhan, lop) => `<button type="button" onclick="insertStagedImageAt(${idx}, '${mode}')" class="px-2 py-1 rounded-lg ${lop} font-semibold transition text-center">${nhan}</button>`;
    const thuong = 'bg-slate-100 hover:bg-school-600 hover:text-white text-slate-700';
    const xanh = 'bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800';
    container.innerHTML = draftImages.map((img, idx) => `
        <div class="bg-white rounded-2xl border border-emerald-300 p-2.5 shadow-sm flex flex-col gap-2">
            <div class="flex items-start space-x-2.5">
                <img src="${escapeHtml(img.url)}" class="w-20 h-16 rounded-xl object-cover flex-shrink-0 border border-slate-200">
                <div class="flex-1 min-w-0 space-y-1">
                    <div class="flex items-center justify-between">
                        <span class="text-[10px] font-bold uppercase text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">Ảnh #${idx + 1}${img.url.startsWith('data:') ? ' · ' + formatFileSize(Math.round((img.url.length - img.url.indexOf(',')) * 0.75)) : ''}</span>
                        <button type="button" onclick="removeDraftImage(${idx})" class="text-slate-400 hover:text-rose-600 text-xs" title="Xóa khỏi kho ảnh"><i class="fa-solid fa-trash-can"></i></button>
                    </div>
                    <input type="text" value="${escapeHtml(img.caption || '')}" oninput="updateDraftCaption(${idx}, this.value)" placeholder="Nhập chú thích ảnh..." class="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg focus:border-emerald-500 outline-none">
                </div>
            </div>
            <div class="border-t border-slate-100 pt-2">
                <span class="block text-[10px] font-bold text-slate-400 uppercase mb-1">Chọn vị trí đặt ảnh này vào bài:</span>
                <div class="grid grid-cols-3 gap-1 text-[11px]">
                    ${nut(idx, 'cursor-left', '◧ Góc trái', thuong)}${nut(idx, 'cursor-center', 'Giữa bài', thuong)}${nut(idx, 'cursor-right', '◨ Góc phải', thuong)}
                    ${nut(idx, 'top-left', '↖ Đầu bài', xanh)}${nut(idx, 'bottom-full', '↓ Cuối bài', xanh)}${nut(idx, 'bottom-grid', '⊞ Ghép lưới', 'bg-amber-50 hover:bg-amber-500 hover:text-slate-950 text-amber-800')}
                </div>
            </div>
        </div>`).join('');
}
function handleAttachmentFilesSelect(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    const quaLon = [];
    files.forEach(file => {
        if (file.size > CFG.maxFileMB * 1048576) { quaLon.push(file.name); return; }
        const parts = file.name.split('.');
        draftAttachments.push({ name: file.name, size: formatFileSize(file.size), bytes: file.size, ext: parts.length > 1 ? parts.pop().toLowerCase() : 'file', file });
    });
    if (quaLon.length) showToast(`Tệp quá ${CFG.maxFileMB} MB không đính kèm được: ${quaLon.join(', ')}`, true);
    renderDraftAttachments();
}
function removeDraftAttachment(index) { draftAttachments.splice(index, 1); renderDraftAttachments(); }
function renderDraftAttachments() {
    const container = $('attachmentPreviewContainer');
    if (!draftAttachments.length) { container.classList.add('hidden'); container.innerHTML = ''; return; }
    container.classList.remove('hidden');
    container.innerHTML = draftAttachments.map((file, idx) => {
        const cfg = getFileBadgeConfig(file.ext);
        return `
            <div class="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-blue-200 text-xs">
                <div class="flex items-center space-x-2.5 min-w-0">
                    <i class="fa-solid ${cfg.icon} text-base ${cfg.color.split(' ')[0]}"></i>
                    <span class="font-semibold text-slate-800 truncate">${escapeHtml(file.name)}</span>
                    <span class="text-slate-400">(${file.size})</span>
                </div>
                <button type="button" onclick="removeDraftAttachment(${idx})" class="text-rose-500 hover:text-rose-700 font-semibold ml-2"><i class="fa-solid fa-trash-can"></i></button>
            </div>`;
    }).join('');
}

// Đăng bài: ảnh (data:/blob:) -> tệp riêng trong media/<năm>/<tháng>/<mã bài>/, nội dung -> data/bai/<mã>.json,
// mục lục -> data/posts.json. Tất cả trong MỘT commit.
async function submitNewPost(event) {
    event.preventDefault();
    if (!canCurrentUserPost()) { showToast('Bạn không có quyền đăng bài!', true); return; }
    const title = $('postTitle').value.trim();
    const category = $('postCategory').value;
    const editor = $('richEditorCanvas');
    clearSelectedFigure();

    if (draftImages.length > 0 && editor.querySelectorAll('img').length === 0) {
        const mode = $('defaultInsertPosition').value;
        if (draftImages.length > 1 && mode === 'bottom-grid') insertAllStagedAsGrid();
        else draftImages.forEach((_, idx) => insertStagedImageAt(idx, mode));
    }
    const plain = editor.innerText.replace(/\n{3,}/g, '\n\n').trim();
    if (!title || (!plain && !editor.querySelector('img'))) { showToast('Vui lòng nhập tiêu đề và nội dung bài viết!', true); return; }

    const id = taoMaBai();
    const d = new Date();
    const thuMuc = `media/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${id}/`;
    const them = [], media = [], images = [];
    const btn = $('submitPostBtn');
    btn.disabled = true;
    showSaving('Đang chuẩn bị ảnh…');
    try {
        const clone = document.createElement('div');
        clone.innerHTML = editor.innerHTML;
        clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
        clone.querySelectorAll('.selected-figure').forEach(el => el.classList.remove('selected-figure'));
        const imgs = Array.from(clone.querySelectorAll('img'));
        let n = 0;
        for (const img of imgs) {
            let src = img.getAttribute('src') || '';
            if (src.startsWith('blob:')) src = await new Promise(async res => { const b = await (await fetch(src)).blob(); const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
            if (src.startsWith('data:image/')) {
                src = await thuNhoAnh(src);              // ảnh dán thẳng vào trình soạn cũng được thu nhỏ
                n++;
                const path = `${thuMuc}anh_${String(n).padStart(2, '0')}${duoiTuDataUrl(src)}`;
                them.push({ path, b64: src.substring(src.indexOf(',') + 1) });
                media.push(path);
                img.setAttribute('src', path);
            } else if (!/^https:\/\//i.test(src)) { img.closest('figure') ? img.closest('figure').remove() : img.remove(); continue; }
            const cap = img.closest('figure') && img.closest('figure').querySelector('figcaption');
            images.push({ name: cap ? cap.textContent.trim() : (img.alt || 'Hình ảnh'), url: img.getAttribute('src') });
        }
        const richHtml = LocHtml.locHtml(clone.innerHTML);

        const attachments = [];
        for (let i = 0; i < draftAttachments.length; i++) {
            const a = draftAttachments[i];
            $('savingText').textContent = `Đang đọc tệp ${i + 1}/${draftAttachments.length}…`;
            const path = `${thuMuc}tep_${String(i + 1).padStart(2, '0')}_${tenTepAnToan(a.name)}`;
            them.push({ path, b64: await docBase64(a.file) });
            media.push(path);
            attachments.push({ name: a.name, size: a.size, bytes: a.bytes, ext: a.ext, path });
        }
        hideSaving();

        const file = `data/bai/${id}.json`;
        const muc = {
            id, title, category,
            author: currentUser.fullName, authorUsername: currentUser.username, department: currentUser.department,
            pinned: false, createdAt: d.toISOString(),
            excerpt: plain.replace(/\s+/g, ' ').slice(0, 280),
            text: plain.replace(/\s+/g, ' ').slice(0, 3000),
            cover: images.length ? images[0].url : '',
            imageCount: images.length,
            attachments, media, file
        };
        const noiDung = { id, richHtml, images };
        const ok = await luu(`Đăng bài: ${title}`, {
            them,
            sua: {
                [file]: () => noiDung,
                [F.posts]: db => { db = db || { v: 1, posts: [] }; db.posts.unshift(muc); return db; }
            }
        }, 'Đang tải bài lên kho…');
        if (!ok) return;
        postCache[id] = noiDung;
        $('postTitle').value = '';
        editor.innerHTML = '<p>Nhập nội dung đoạn mở đầu tại đây...</p><p>Nhập nội dung đoạn tiếp theo tại đây...</p>';
        draftImages = []; draftAttachments = [];
        renderDraftImages(); renderDraftAttachments();
        closeCreatePostModal();
        resetFilters();
        updateSidebarStats();
        if (currentView === 'admin') renderAdminDashboard();
        showToast('Đã đăng bài! Khách xem sẽ thấy bài sau khoảng 1 phút.');
    } catch (e) {
        hideSaving();
        showToast('Chưa đăng được: ' + e.message, true);
    } finally { btn.disabled = false; }
}

window.addEventListener('beforeunload', e => {
    if (!$('createPostModal').classList.contains('hidden') && ($('postTitle').value.trim() || draftImages.length || draftAttachments.length)) {
        e.preventDefault(); e.returnValue = '';
    }
});

khoiDong();
