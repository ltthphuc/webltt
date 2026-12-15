// ===== Dữ liệu ban đầu: dùng ở trang cài đặt (cai_dat.html) và chế độ thử (?backend=local) =====
(function () {
  'use strict';

  function macDinhCaiDat() {
    return {
      schoolName: 'Trường THCS Lê Thánh Tông',
      subtitle: 'Cổng Thông Tin & Học Liệu Số',
      address: 'Ấp Gia Canh, Xã Định Quán, TP. Đồng Nai',
      phone: '0251.3851.888',
      email: 'c2lethanhtong@dongnai.edu.vn',
      announcement: 'Chào mừng quý Thầy Cô, Phụ huynh và các em Học sinh đến với Cổng thông tin điện tử Trường THCS Lê Thánh Tông!',
      heroDesc: 'Không gian thông tin chính thức kết nối Ban Giám Hiệu, Giáo viên, Phụ huynh và Học sinh Trường THCS Lê Thánh Tông. Cập nhật thông báo, hình ảnh hoạt động và chia sẻ tài liệu học tập trực tuyến.',
      events: []
    };
  }

  function taoNguoiDung(info, goi) {
    return {
      id: 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      username: info.username.trim().toLowerCase(),
      fullName: info.fullName.trim(),
      department: (info.department || '').trim(),
      role: info.role || 'teacher',
      canPost: info.role === 'admin' ? true : !!info.canPost,
      salt: goi.salt,
      wrap: goi.wrap
    };
  }

  // Tạo users.json mới: 1 tài khoản quản trị + token đã mã hóa. Trả về { db, m }
  async function taoUsersDb(admin, token, iter, hetHan) {
    const m = Khoa.taoM();
    const db = {
      v: 1,
      iter,
      tokenBox: await Khoa.dongToken(m, token),
      tokenExpiry: hetHan || '',
      users: [taoNguoiDung(Object.assign({ role: 'admin' }, admin), await Khoa.goiChoNguoiDung(admin.password, m, iter))]
    };
    return { db, m };
  }

  function baiChaoMung(tenTruong, tacGia) {
    const id = 'p' + Date.now().toString(36);
    const html = '<p><strong>Cổng thông tin điện tử của ' + tenTruong + ' đã hoạt động.</strong></p>' +
      '<p>Tại đây nhà trường sẽ đăng thông báo, hình ảnh hoạt động và tài liệu học tập. Quý Thầy Cô được cấp tài khoản có thể đăng bài bằng nút <em>Đăng bài</em> phía trên.</p>';
    const text = 'Cổng thông tin điện tử của ' + tenTruong + ' đã hoạt động. Tại đây nhà trường sẽ đăng thông báo, hình ảnh hoạt động và tài liệu học tập.';
    const muc = {
      id, title: 'Chào mừng đến với Cổng thông tin điện tử', category: 'Thông báo chung',
      author: tacGia.fullName, authorUsername: tacGia.username, department: tacGia.department || '',
      pinned: true, createdAt: new Date().toISOString(),
      excerpt: text, text, cover: '', imageCount: 0, attachments: [], media: [], file: 'data/bai/' + id + '.json'
    };
    return { muc, noiDung: { id, richHtml: html, images: [] } };
  }

  // Chế độ thử: nạp sẵn dữ liệu mẫu (admin / admin1234, gv_toan / giaovien1)
  async function napMau(kho, cfg) {
    const { db, m } = await taoUsersDb({ username: 'admin', fullName: 'Ban Giám Hiệu (Quản Trị)', department: 'Ban Giám Hiệu', password: 'admin1234' },
      'token-thu', cfg.pbkdf2Iter, '');
    db.users.push(taoNguoiDung({ username: 'gv_toan', fullName: 'Thầy Nguyễn Văn An', department: 'Tổ Toán - Tin Học', role: 'teacher', canPost: true },
      await Khoa.goiChoNguoiDung('giaovien1', m, cfg.pbkdf2Iter)));
    db.users.push(taoNguoiDung({ username: 'gv_van', fullName: 'Cô Trần Thị Bích', department: 'Tổ Ngữ Văn - Sử Địa', role: 'teacher', canPost: false },
      await Khoa.goiChoNguoiDung('giaovien1', m, cfg.pbkdf2Iter)));
    const cd = macDinhCaiDat();
    const nam = new Date().getFullYear();
    cd.events = [
      { ngay: (nam + 1) + '-01-10', tieuDe: 'Hội khỏe Phù Đổng cấp Trường', ghiChu: '07:30 - Khu giáo dục thể chất' },
      { ngay: (nam + 1) + '-03-26', tieuDe: 'Kỷ niệm ngày thành lập Đoàn 26/3', ghiChu: 'Sân trường' }
    ];
    const bai = baiChaoMung(cd.schoolName, db.users[0]);
    await kho.ghi({
      message: 'Khởi tạo dữ liệu thử',
      sua: {
        [Kho.FILES.users]: () => db,
        [Kho.FILES.settings]: () => cd,
        [Kho.FILES.posts]: () => ({ v: 1, posts: [bai.muc] }),
        [bai.muc.file]: () => bai.noiDung
      }
    });
  }

  window.KhoiTao = { macDinhCaiDat, taoNguoiDung, taoUsersDb, baiChaoMung, napMau };
})();
