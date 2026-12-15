// ===== Mã hóa token GitHub bằng mật khẩu (Web Crypto: PBKDF2-SHA256 + AES-GCM) =====
// Mô hình 2 lớp:
//   - Khóa chung M (32 byte ngẫu nhiên). Token GitHub được mã hóa bằng M  -> users.json.tokenBox
//   - Mỗi tài khoản có bản M được mã hóa bằng mật khẩu của người đó       -> users[i].wrap
// Đăng nhập đúng mật khẩu => mở được M => mở được token => ghi được lên kho.
// Đổi token khi hết hạn: chỉ cần mã hóa lại token bằng M (mật khẩu mọi người giữ nguyên).
(function () {
  'use strict';
  const te = new TextEncoder(), td = new TextDecoder();

  function b64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }
  function ngauNhien(n) { return crypto.getRandomValues(new Uint8Array(n)); }

  async function khoaTuMatKhau(matKhau, saltB64, iter) {
    const goc = await crypto.subtle.importKey('raw', te.encode(matKhau.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: unb64(saltB64), iterations: iter, hash: 'SHA-256' },
      goc, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function khoaTuM(m) { return crypto.subtle.importKey('raw', m, 'AES-GCM', false, ['encrypt', 'decrypt']); }

  async function dong(khoa, u8) {
    const iv = ngauNhien(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, khoa, u8));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function mo(khoa, hop) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(hop.iv) }, khoa, unb64(hop.ct)));
  }

  // Tạo khóa chung mới
  function taoM() { return ngauNhien(32); }

  // Gói M cho 1 tài khoản bằng mật khẩu -> { salt, wrap }
  async function goiChoNguoiDung(matKhau, m, iter) {
    const salt = b64(ngauNhien(16));
    const wrap = await dong(await khoaTuMatKhau(matKhau, salt, iter), m);
    return { salt, wrap };
  }
  // Mở M bằng mật khẩu (sai mật khẩu -> ném lỗi)
  async function moChoNguoiDung(user, matKhau, iter) {
    const m = await mo(await khoaTuMatKhau(matKhau, user.salt, iter), user.wrap);
    if (m.length !== 32) throw new Error('Khóa hỏng');
    return m;
  }
  async function dongToken(m, token) { return dong(await khoaTuM(m), te.encode(token)); }
  async function moToken(m, hop) { return td.decode(await mo(await khoaTuM(m), hop)); }

  window.Khoa = { b64, unb64, taoM, goiChoNguoiDung, moChoNguoiDung, dongToken, moToken };
})();
