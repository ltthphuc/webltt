@echo off
chcp 65001 >nul
rem Đưa thay đổi MÃ NGUỒN của Cổng thông tin lên kho GitHub.
rem Trang web tự ghi bài viết/tài khoản lên kho, nên phải KÉO VỀ trước rồi mới đẩy lên.
cd /d "%~dp0"
git pull --rebase
if errorlevel 1 (
  echo.
  echo Keo ve bi loi - kiem tra lai truoc khi day len.
  pause
  exit /b 1
)
git add -A
git commit -m "Cap nhat ma nguon cong thong tin"
git push
echo.
echo Xong. GitHub Pages cap nhat sau khoang 1 phut.
echo Nho tang so ?v= trong index.html neu sua file .js/.css de trinh duyet lay ban moi.
pause
