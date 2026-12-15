// ===== Cấu hình trang Cổng thông tin (sửa 3 dòng đầu cho đúng kho GitHub của trường) =====
window.CONFIG = {
  owner: 'ltthphuc',        // tài khoản GitHub chủ kho
  repo: 'webltt',       // tên kho chứa trang web + dữ liệu (kho CÔNG KHAI, bật GitHub Pages)
  branch: 'main',           // nhánh GitHub Pages đang chạy

  maxFileMB: 50,            // giới hạn mỗi tệp đính kèm (GitHub cho tối đa ~100 MB/tệp)
  maxImagePx: 1600,         // ảnh lớn hơn sẽ tự thu nhỏ trước khi tải lên
  imageQuality: 0.85,       // chất lượng JPEG khi thu nhỏ ảnh
  pbkdf2Iter: 250000,       // số vòng băm mật khẩu (càng lớn càng khó dò mật khẩu)
  minPassword: 8,           // độ dài mật khẩu tối thiểu
  postsPerPage: 10          // số bài hiện mỗi lần, bấm "Xem thêm" để hiện tiếp
};
