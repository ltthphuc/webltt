# Cổng thông tin điện tử – bản ONLINE (GitHub Pages + tên miền riêng)

Chuyển từ bản offline `goc/ban_offline_goc.html`: giữ nguyên giao diện và chức năng. Bỏ bình luận và
nút thích. Toàn bộ dữ liệu (bài viết, ảnh, tệp, tài khoản) lưu trong **một kho GitHub công khai**,
và chính kho đó chạy trang web qua GitHub Pages. Không cần máy chủ, không cần Firebase.

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `index.html` | Trang chính (bảng tin, đăng bài, quản trị) |
| `cai_dat.html` | Cài đặt lần đầu: tạo tài khoản quản trị + lưu token đã mã hóa |
| `assets/js/config.js` | **Tên kho GitHub** (owner/repo/branch), giới hạn tệp, cỡ ảnh |
| `assets/js/kho.js` | Đọc/ghi kho GitHub (Git Data API, mỗi thao tác = 1 commit, tự thử lại khi ghi trùng) |
| `assets/js/khoa.js` | Mã hóa token bằng mật khẩu (PBKDF2 250.000 vòng + AES-256-GCM) |
| `assets/js/loc_html.js` | Lọc nội dung bài (chống chèn mã độc) |
| `assets/js/app.js` | Toàn bộ giao diện / chức năng |
| `data/settings.json` | Thông tin trường + lịch sự kiện *(trang tự tạo)* |
| `data/users.json` | Tài khoản: tên, vai trò, quyền đăng, khóa đã mã hóa — **không có mật khẩu, không có token rõ** *(trang tự tạo)* |
| `data/posts.json` | Mục lục bài: tiêu đề, tác giả, đoạn trích ~280 ký tự, ảnh bìa, danh sách tệp *(trang tự tạo)* |
| `data/bai/<mã>.json` | Nội dung đầy đủ từng bài (HTML đã lọc) *(trang tự tạo)* |
| `media/<năm>/<tháng>/<mã bài>/` | `anh_01.jpg…` (ảnh đã thu nhỏ) + `tep_01_<tên>.<đuôi>` (tệp đính kèm) *(trang tự tạo)* |
| `kiem_thu/test.html` | 26 kiểm tra với GitHub giả lập |
| `goc/` | Bản offline gốc (không đưa lên kho – `.gitignore`) |

### Cách lưu bài viết có chữ + ảnh
- Ảnh chọn từ máy được **thu nhỏ ngay khi chọn**: cạnh dài tối đa 1600 px, nén JPEG 85%. Ảnh 4–8 MB
  của điện thoại thường còn khoảng 150–400 KB. Ảnh GIF giữ nguyên để không mất chuyển động. Ảnh dán
  thẳng vào khung soạn cũng được thu nhỏ khi đăng.
- Mỗi ảnh là **một tệp riêng** trong `media/…/<mã bài>/`. Nội dung bài chỉ chứa đường dẫn tới ảnh, nên
  file bài rất nhẹ. Trình duyệt chỉ tải ảnh khi người xem cuộn tới (`loading=lazy`).
- Mục lục `data/posts.json` không chứa nội dung bài. Khách mở trang chỉ tải mục lục (vài chục KB cho
  hàng trăm bài) rồi tải nội dung của **10 bài đang hiện**. Bấm "Xem thêm" thì tải tiếp.
- Đăng một bài thì ảnh, tệp, nội dung và mục lục được ghi trong **một commit**. Nếu 2 giáo viên đăng
  cùng lúc, trang tự đọc lại và ghi lại, không mất bài của ai.
- Xóa bài thì xóa luôn ảnh và tệp của bài. Muốn khôi phục thì vào lịch sử commit trên GitHub.
- Ảnh dán bằng đường dẫn `https://…` từ nơi khác được giữ nguyên đường dẫn đó (không sao chép vào kho).

### Giới hạn của GitHub
- Mỗi tệp tối đa 100 MB. Trang đặt mức 50 MB (`maxFileMB` trong config.js).
- Kho và trang Pages nên dưới 1 GB. Với ảnh đã thu nhỏ, khoảng 1 GB chứa được vài nghìn ảnh.
  **Video nên đưa lên YouTube** rồi dán liên kết.
- Băng thông Pages khoảng 100 GB/tháng (mức mềm), quá đủ cho một trường.

## Triển khai lần đầu

1. **Tạo kho** trên GitHub (tài khoản `ltthphuc` hoặc tài khoản của trường), ví dụ tên `webltt`:
   chọn **Public**, đánh dấu **Add a README file**.
2. Sửa `assets/js/config.js` cho đúng `owner` / `repo` / `branch`.
3. Đẩy mã nguồn lên kho:
   ```powershell
   cd E:\ClaudAI\41_web_truong; git init -b main; git remote add origin https://github.com/ltthphuc/webltt.git; git pull origin main --allow-unrelated-histories; git add -A; git commit -m "Cong thong tin ban dau"; git push -u origin main
   ```
   Các lần sau dùng `Cap_Nhat_GitHub.bat`. File này kéo dữ liệu trang đã ghi về trước rồi mới đẩy lên.
4. Bật **Settings › Pages** của kho: Source = *Deploy from a branch*, nhánh `main`, thư mục `/ (root)`.
5. **Tạo token**: GitHub › Settings › Developer settings › Personal access tokens › **Fine-grained tokens**.
   - *Repository access*: Only select repositories → chọn **đúng kho này**.
   - *Permissions › Repository › Contents*: **Read and write** (các quyền khác để trống).
   - *Expiration*: tối đa 1 năm. Ghi lại ngày hết hạn.
6. Mở `https://<tên miền>/cai_dat.html` (hoặc `https://ltthphuc.github.io/webltt/cai_dat.html`).
   Dán token, ngày hết hạn, tạo tài khoản quản trị với mật khẩu **dài, khó đoán**.
7. Vào trang chủ, đăng nhập, rồi vào **Quản trị › Phân quyền Giáo viên** để thêm tài khoản cho từng thầy cô.

## Gắn tên miền riêng

1. Mua tên miền (`.com`, `.vn`…) ở nhà đăng ký trong nước (Mắt Bão, PA Việt Nam, iNET…). Muốn dùng
   `.edu.vn` thì cần hồ sơ pháp lý của trường.
2. Ở trang **quản lý DNS** của nhà đăng ký, thêm:
   | Loại | Tên (Host) | Giá trị |
   |---|---|---|
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | CNAME | `www` | `ltthphuc.github.io` |
3. Vào **Settings › Pages** của **kho webltt** (không phải kho `ltthphuc.github.io`), mục
   *Custom domain*, gõ tên miền (ví dụ `thcslethanhtong.vn`) và bấm Save. GitHub tự tạo file `CNAME` trong kho.
   Gắn vào kho `ltthphuc.github.io` thì mọi trang khác (`/py`, `/cpp`, `/helloschool`, `/NopbaiKt`)
   cũng bị chuyển sang tên miền mới.
4. Chờ DNS cập nhật (vài phút đến vài giờ), rồi đánh dấu **Enforce HTTPS**. Trang **bắt buộc chạy HTTPS**
   vì chức năng mã hóa của trình duyệt chỉ hoạt động trên HTTPS.
5. Nên bật thêm *Verified domains* (GitHub › Settings › Pages) để người khác không chiếm được tên miền.

## Bảo mật – cần biết
- Token GitHub **không** nằm rõ trong mã nguồn. Nó được mã hóa bằng một khóa chung, và khóa chung đó
  được mã hóa riêng bằng **mật khẩu của từng người**. Không có mật khẩu thì không dùng được token.
- `data/users.json` ai cũng tải được, nên người xấu có thể **thử đoán mật khẩu trên máy của họ**. Mật khẩu
  ≥ 8 ký tự là bắt buộc. Nên dùng ≥ 10 ký tự gồm chữ và số, và không dùng 123456 hay ngày sinh.
- Quyền "được đăng bài" và vai trò chỉ được kiểm soát trên giao diện. Người đã có mật khẩu (bất kỳ vai trò
  nào) về kỹ thuật vẫn ghi được vào kho. Chỉ cấp tài khoản cho người tin cậy.
- **Token sắp hết hạn**: Quản trị › Bảo mật › *Thay token*. Mật khẩu của mọi người giữ nguyên. Trang nhắc
  trước 30 ngày nếu đã ghi ngày hết hạn.
- **Có người nghỉ hoặc lộ mật khẩu**:
  1. Vào GitHub xóa token cũ.
  2. Tạo token mới.
  3. Vào Quản trị › Bảo mật › *Thu hồi toàn bộ*. Mọi người khác nhận mật khẩu tạm mới (hiện ra 1 lần).
- "Nhớ đăng nhập" lưu khóa trên máy. Chỉ đánh dấu trên máy riêng, không đánh dấu trên máy phòng máy.
- Mọi thay đổi đều có trong lịch sử commit, nên sửa hoặc xóa sai vẫn khôi phục được trên GitHub.

## Thử trên máy (không đụng dữ liệu thật)
```powershell
cd E:\ClaudAI\41_web_truong; python -m http.server 8041
```
- `http://localhost:8041/index.html?backend=local`: chế độ thử, dữ liệu lưu trong trình duyệt.
  Tài khoản mẫu: `admin / admin1234`, `gv_toan / giaovien1`, `gv_van / giaovien1` (chưa có quyền đăng).
- `http://localhost:8041/kiem_thu/test.html`: 26 kiểm tra với GitHub giả lập (mã hóa, lọc HTML, đăng bài
  có ảnh và tệp, ghi đồng thời, xóa, thêm tài khoản, thay token, thu hồi).
- Sửa file `.js` hoặc `.css` thì **tăng số `?v=`** trong `index.html` và `cai_dat.html`, để trình duyệt
  của khách lấy bản mới.

## Chưa làm (có thể thêm sau)
- Sửa bài đã đăng (hiện tại chỉ xóa rồi đăng lại).
- Trang riêng cho từng bài (đường dẫn chia sẻ lên Zalo hoặc Facebook có ảnh xem trước).
- Tailwind đang tải từ CDN (`cdn.tailwindcss.com`). Chạy được, nhưng trình duyệt có báo nhắc "không dùng
  cho sản phẩm thật". Có thể biên dịch thành 1 file CSS sau.
