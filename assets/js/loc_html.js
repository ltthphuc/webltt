// ===== Lọc nội dung bài viết: chỉ giữ thẻ/thuộc tính an toàn (chống chèn mã độc) =====
// Dùng khi lưu bài VÀ khi hiển thị bài (phòng trường hợp ai đó sửa thẳng file JSON trên kho).
(function () {
  'use strict';
  const THE = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'FIGURE', 'FIGCAPTION', 'IMG', 'DIV', 'SPAN',
    'UL', 'OL', 'LI', 'H2', 'H3', 'H4', 'A', 'BLOCKQUOTE', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SUB', 'SUP']);
  // Thẻ bị bỏ CẢ nội dung bên trong
  const BO_HAN = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH',
    'LINK', 'META', 'TITLE', 'HEAD', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
  const LOP = /^(article-figure|article-photo-grid|align-(left|right|center)|size-(sm|md|lg|full))$/;

  function urlAnToan(u, choAnh) {
    u = (u || '').trim();
    if (/^https?:\/\//i.test(u)) return u;
    if (/^media\/[\w\-./%]+$/.test(u) && !u.includes('..')) return u;   // tệp trong kho
    if (choAnh && /^(data:image\/(png|jpe?g|gif|webp);base64,|blob:)/i.test(u)) return u; // chỉ lúc đang soạn
    return '';
  }

  function locNut(nut, choPhepTam) {
    for (const con of Array.from(nut.childNodes)) {
      if (con.nodeType === 3) continue;                       // chữ
      if (con.nodeType !== 1) { con.remove(); continue; }     // chú thích, ...
      const ten = con.tagName.toUpperCase();
      if (BO_HAN.has(ten)) { con.remove(); continue; }
      if (!THE.has(ten)) {                                    // thẻ lạ: giữ nội dung, bỏ thẻ
        locNut(con, choPhepTam);
        while (con.firstChild) nut.insertBefore(con.firstChild, con);
        con.remove();
        continue;
      }
      const giu = {};
      if (ten === 'IMG') {
        const src = urlAnToan(con.getAttribute('src'), choPhepTam);
        if (!src) { con.remove(); continue; }
        giu.src = src;
        giu.alt = (con.getAttribute('alt') || '').slice(0, 300);
        giu.loading = 'lazy';
      } else if (ten === 'A') {
        const href = urlAnToan(con.getAttribute('href'), false);
        if (href) { giu.href = href; giu.target = '_blank'; giu.rel = 'noopener noreferrer'; }
      } else if (ten === 'TD' || ten === 'TH') {
        ['colspan', 'rowspan'].forEach(k => { const v = con.getAttribute(k); if (v && /^\d{1,2}$/.test(v)) giu[k] = v; });
      }
      const lop = (con.getAttribute('class') || '').split(/\s+/).filter(c => LOP.test(c));
      if (lop.length) giu.class = lop.join(' ');
      for (const a of Array.from(con.attributes)) con.removeAttribute(a.name);
      for (const k in giu) con.setAttribute(k, giu[k]);
      locNut(con, choPhepTam);
    }
  }

  // html -> html sạch. choPhepTam = true khi còn đang soạn (giữ ảnh data:/blob: chưa tải lên)
  function locHtml(html, choPhepTam) {
    const doc = new DOMParser().parseFromString('<!DOCTYPE html><body><div id="r"></div></body>', 'text/html');
    const goc = doc.getElementById('r');
    goc.innerHTML = String(html || '');
    locNut(goc, !!choPhepTam);
    return goc.innerHTML;
  }

  window.LocHtml = { locHtml, urlAnToan };
})();
