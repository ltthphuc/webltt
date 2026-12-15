// ===== Lớp lưu trữ: đọc/ghi dữ liệu trang trên kho GitHub =====
// Dữ liệu:  data/settings.json  (thông tin trường + lịch sự kiện)
//           data/users.json     (tài khoản, KHÔNG có mật khẩu – chỉ có khóa đã mã hóa)
//           data/posts.json     (MỤC LỤC bài: tiêu đề, tác giả, đoạn trích, ảnh bìa, tệp đính kèm…)
//           data/bai/<mã bài>.json (NỘI DUNG đầy đủ từng bài – chỉ tải khi bài hiện ra trên màn hình)
//           media/<năm>/<tháng>/<mã bài>/...  (ảnh + tệp đính kèm)
// Đọc:  khách xem -> lấy file tĩnh qua GitHub Pages (không giới hạn lượt);
//       đã đăng nhập -> đọc qua API (luôn mới nhất).
// Ghi:  mỗi thao tác = 1 commit (Git Data API). Nếu người khác vừa ghi xen vào thì tự đọc lại và làm lại.
// Chế độ thử: ?backend=local -> mọi thứ lưu trong trình duyệt (IndexedDB), không gửi gì lên mạng.
(function () {
  'use strict';
  const API = 'https://api.github.com';
  const ngu = ms => new Promise(r => setTimeout(r, ms));
  const encPath = s => s.split('/').map(encodeURIComponent).join('/');
  const FILES = { settings: 'data/settings.json', users: 'data/users.json', posts: 'data/posts.json' };

  class LoiKho extends Error {
    constructor(msg, status, choGiay) { super(msg); this.status = status || 0; this.choGiay = choGiay || 0; }
  }

  function utf8ToB64(s) { return Khoa.b64(new TextEncoder().encode(s)); }
  function b64ToUtf8(b) { return new TextDecoder().decode(Khoa.unb64(b.replace(/\s/g, ''))); }

  // ---------------------------------------------------------------- GitHub thật
  function taoGitHub(cfg) {
    let token = '';
    const R = `/repos/${cfg.owner}/${cfg.repo}`;

    async function goi(method, path, body, raw) {
      let r;
      try {
        r = await fetch(API + path, {
          method,
          headers: Object.assign({
            Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28'
          }, token ? { Authorization: 'Bearer ' + token } : {},
          body != null ? { 'Content-Type': 'application/json' } : {}),
          body: body == null ? undefined : ((typeof body === 'string' || body instanceof Blob) ? body : JSON.stringify(body)),
          cache: 'no-store'
        });
      } catch (e) { throw new LoiKho('Mất kết nối mạng', 0); }
      if (r.ok) return raw ? r.text() : (r.status === 204 ? null : r.json());
      let msg = 'Lỗi ' + r.status;
      try { const d = await r.json(); if (d && d.message) msg = d.message; } catch (e) { /* bỏ qua */ }
      let cho = parseInt(r.headers.get('Retry-After') || '0', 10);
      if (!cho && (r.status === 403 || r.status === 429) && /rate limit/i.test(msg)) {
        const reset = parseInt(r.headers.get('X-RateLimit-Reset') || '0', 10);
        cho = reset ? Math.max(5, reset - Math.floor(Date.now() / 1000)) : 60;
      }
      if (r.status === 401) msg = 'Token GitHub không hợp lệ hoặc đã hết hạn — báo Quản trị viên thay token mới';
      throw new LoiKho(msg, r.status, cho);
    }
    // Thử lại khi lỗi mạng / máy chủ bận / quá giới hạn tốc độ
    async function goiBen(method, path, body, raw, onCho) {
      for (let lan = 1; ; lan++) {
        try { return await goi(method, path, body, raw); }
        catch (e) {
          const tamThoi = e.status === 0 || e.status >= 500 || e.choGiay > 0;
          if (!tamThoi || lan >= 5) throw e;
          const giay = e.choGiay > 0 ? Math.min(e.choGiay, 300) : Math.min(3 * lan, 20);
          if (onCho) onCho(giay);
          await ngu(giay * 1000);
        }
      }
    }

    async function docJsonApi(path, ref) {
      try { return JSON.parse(await goiBen('GET', `${R}/contents/${encPath(path)}?ref=${encodeURIComponent(ref || cfg.branch)}`, null, true)); }
      catch (e) { if (e.status === 404) return null; throw e; }
    }
    async function docJsonTinh(path) {
      let r;
      try { r = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' }); }
      catch (e) { throw new LoiKho('Mất kết nối mạng', 0); }
      if (r.status === 404) return null;
      if (!r.ok) throw new LoiKho('Không tải được ' + path + ' (' + r.status + ')', r.status);
      return r.json();
    }

    return {
      loai: 'github',
      datToken(t) { token = t || ''; },
      coToken() { return !!token; },
      async docTatCa() {
        const doc = token ? (p => docJsonApi(p)) : docJsonTinh;
        const [settings, users, posts] = await Promise.all([doc(FILES.settings), doc(FILES.users), doc(FILES.posts)]);
        return { settings, users, posts };
      },
      // Đọc 1 file JSON (vd. data/bai/<mã>.json). Khách xem: lấy qua Pages; bài vừa đăng
      // Pages chưa kịp cập nhật (404) thì lấy thẳng từ raw.githubusercontent.
      async docJson(path) {
        if (token) return docJsonApi(path);
        const v = await docJsonTinh(path);
        if (v !== null) return v;
        try {
          const r = await fetch(`https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${encodeURIComponent(cfg.branch)}/${encPath(path)}?t=${Date.now()}`, { cache: 'no-store' });
          return r.ok ? r.json() : null;
        } catch (e) { return null; }
      },
      // Kiểm tra token có quyền ghi vào kho (trang cài đặt / thay token)
      async kiemTraToken(t) {
        const cu = token; token = t;
        try {
          const repo = await goi('GET', R);
          if (repo.permissions && !repo.permissions.push) throw new LoiKho('Token không có quyền ghi vào kho này');
          if (repo.private) throw new LoiKho('Kho đang để Private: GitHub Pages miễn phí cần kho Public');
          try { await goi('GET', `${R}/git/ref/heads/${encPath(cfg.branch)}`); }
          catch (e) {
            if (e.status === 409) throw new LoiKho('Kho đang trống — tạo kho với tùy chọn "Add a README file"');
            if (e.status === 404) throw new LoiKho(`Không thấy nhánh "${cfg.branch}" trong kho`);
            throw e;
          }
          return repo;
        } finally { token = cu; }
      },
      // opt: { sua: {path: fn(jsonCu) -> jsonMoi}, them: [{path, b64}], xoa: [path], message, tien(text) }
      // Trả về { path: jsonMoi } của các file đã sửa.
      async ghi(opt) {
        if (!token) throw new LoiKho('Chưa đăng nhập');
        const tien = opt.tien || (() => {});
        const onCho = g => tien(`GitHub đang bận, thử lại sau ${g} giây…`);
        const blobs = [];
        const them = opt.them || [];
        for (let i = 0; i < them.length; i++) {
          tien(`Đang tải lên tệp ${i + 1}/${them.length}…`);
          const body = new Blob(['{"encoding":"base64","content":"', them[i].b64, '"}'], { type: 'application/json' });
          const b = await goiBen('POST', `${R}/git/blobs`, body, false, onCho);
          blobs.push({ path: them[i].path, mode: '100644', type: 'blob', sha: b.sha });
        }
        let xoa = (opt.xoa || []).slice();
        for (let lan = 1; ; lan++) {
          tien(lan === 1 ? 'Đang lưu lên kho…' : `Có người vừa lưu cùng lúc, đang lưu lại (lần ${lan})…`);
          const ref = await goiBen('GET', `${R}/git/ref/heads/${encPath(cfg.branch)}`, null, false, onCho);
          const cha = ref.object.sha;
          const cm = await goiBen('GET', `${R}/git/commits/${cha}`, null, false, onCho);
          const ketQua = {};
          const tree = blobs.slice();
          for (const p of Object.keys(opt.sua || {})) {
            const cu = await docJsonApi(p, cha);
            const moi = opt.sua[p](cu);
            ketQua[p] = moi;
            tree.push({ path: p, mode: '100644', type: 'blob', content: JSON.stringify(moi, null, 1) + '\n' });
          }
          xoa.forEach(p => tree.push({ path: p, mode: '100644', type: 'blob', sha: null }));
          let t;
          try { t = await goiBen('POST', `${R}/git/trees`, { base_tree: cm.tree.sha, tree }, false, onCho); }
          catch (e) {
            if (e.status === 422 && xoa.length) { xoa = []; lan--; continue; }  // tệp cần xóa đã không còn
            throw e;
          }
          const c = await goiBen('POST', `${R}/git/commits`, { message: opt.message || 'Cập nhật', tree: t.sha, parents: [cha] }, false, onCho);
          try {
            await goi('PATCH', `${R}/git/refs/heads/${encPath(cfg.branch)}`, { sha: c.sha, force: false });
            return ketQua;
          } catch (e) {
            if ((e.status === 422 || e.status === 409 || e.status === 0 || e.status >= 500) && lan < 12) {
              await ngu(300 + Math.random() * 1200 * Math.min(lan, 5));
              continue;
            }
            throw e;
          }
        }
      },
      // Địa chỉ xem/tải tệp trong kho. Tệp mới đăng (< 15 phút) lấy thẳng từ raw.githubusercontent
      // vì GitHub Pages cần khoảng 1 phút để cập nhật.
      urlTep(path, moi) {
        if (!/^media\//.test(path || '')) return path;
        if (moi) return `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${encodeURIComponent(cfg.branch)}/${encPath(path)}`;
        return encPath(path);
      }
    };
  }

  // ---------------------------------------------------------------- Kho thử trong trình duyệt
  function taoLocal() {
    const TEN_DB = 'web_truong_kho_thu';
    let db = null;
    const urlCache = {};
    function moDb() {
      if (db) return Promise.resolve(db);
      return new Promise((res, rej) => {
        const r = indexedDB.open(TEN_DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('f');
        r.onsuccess = () => { db = r.result; res(db); };
        r.onerror = () => rej(r.error);
      });
    }
    async function lay(path) {
      const d = await moDb();
      return new Promise((res, rej) => {
        const r = d.transaction('f').objectStore('f').get(path);
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    }
    async function tatCaKhoa() {
      const d = await moDb();
      return new Promise((res, rej) => {
        const r = d.transaction('f').objectStore('f').getAllKeys();
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    }
    async function ghiNhieu(dat, xoa) {
      const d = await moDb();
      return new Promise((res, rej) => {
        const tx = d.transaction('f', 'readwrite');
        const s = tx.objectStore('f');
        Object.keys(dat).forEach(k => s.put(dat[k], k));
        (xoa || []).forEach(k => s.delete(k));
        tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
      });
    }
    function lamUrl(path, v) {
      if (urlCache[path]) URL.revokeObjectURL(urlCache[path]);
      const bytes = Khoa.unb64(v.b64);
      urlCache[path] = URL.createObjectURL(new Blob([bytes], { type: v.type || 'application/octet-stream' }));
    }
    function loaiTheoDuoi(path) {
      const e = (path.split('.').pop() || '').toLowerCase();
      return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain' }[e] || 'application/octet-stream';
    }
    return {
      loai: 'local',
      datToken() {}, coToken() { return true; },
      async docTatCa() {
        const keys = await tatCaKhoa();
        for (const k of keys) if (k.startsWith('media/') && !urlCache[k]) lamUrl(k, await lay(k));
        const doc = async p => { const v = await lay(p); return v ? JSON.parse(v.text) : null; };
        return { settings: await doc(FILES.settings), users: await doc(FILES.users), posts: await doc(FILES.posts) };
      },
      async docJson(path) { const v = await lay(path); return v ? JSON.parse(v.text) : null; },
      async kiemTraToken() { await ngu(150); return { full_name: 'kho thử' }; },
      async ghi(opt) {
        const tien = opt.tien || (() => {});
        const dat = {}, ketQua = {};
        for (const f of (opt.them || [])) { tien('Đang lưu tệp (chế độ thử)…'); dat[f.path] = { b64: f.b64, type: loaiTheoDuoi(f.path) }; }
        for (const p of Object.keys(opt.sua || {})) {
          const v = await lay(p);
          ketQua[p] = opt.sua[p](v ? JSON.parse(v.text) : null);
          dat[p] = { text: JSON.stringify(ketQua[p]) };
        }
        await ngu(250);
        await ghiNhieu(dat, opt.xoa);
        Object.keys(dat).forEach(k => { if (k.startsWith('media/')) lamUrl(k, dat[k]); });
        (opt.xoa || []).forEach(k => { if (urlCache[k]) { URL.revokeObjectURL(urlCache[k]); delete urlCache[k]; } });
        console.log('[THỬ] commit:', opt.message, Object.keys(dat), opt.xoa || []);
        return ketQua;
      },
      urlTep(path) { return urlCache[path] || path; },
      async xoaHet() { const keys = await tatCaKhoa(); await ghiNhieu({}, keys); }
    };
  }

  function moKho(cfg) {
    const q = new URLSearchParams(location.search);
    return q.get('backend') === 'local' ? taoLocal() : taoGitHub(cfg);
  }

  window.Kho = { moKho, FILES, LoiKho, utf8ToB64, b64ToUtf8 };
})();
