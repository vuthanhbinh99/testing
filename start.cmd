@echo off
rem Bấm đúp vào file này để mở tool. Lần đầu sẽ cài Node.js (nếu chưa có) và các thư viện cần dùng.
rem Không viết lệnh trong ngoặc ( ) vì tên thư mục có thể chứa dấu ngoặc, ví dụ "Testing-main (1)".
setlocal
chcp 65001 <nul >nul
title Trợ lý kiểm thử
set "TOOL=%~dp0"
if not exist "%TOOL%package-lock.json" goto notExtracted

:findNode
where node >nul 2>nul
if errorlevel 1 set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto askInstall
node -e "process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)"
if errorlevel 1 goto askInstall

rem So danh sách thư viện với lần cài trước, để tải bản mới của tool về thì tự cài lại.
fc /b "%TOOL%package-lock.json" "%TOOL%node_modules\.installed" >nul 2>nul
if not errorlevel 1 goto run
echo Đang cài các thư viện cần dùng, mất khoảng một phút. Việc này chỉ làm một lần.
echo.
pushd "%TOOL%"
call npm ci --no-audit --no-fund --loglevel=error
if errorlevel 1 goto installFailed
copy /y package-lock.json node_modules\.installed >nul
popd
cls

:run
if "%~1"=="" cd /d "%TOOL%"
node "%TOOL%testkit.js" %*
if errorlevel 1 pause
exit /b

:askInstall
if defined TRIED goto noNode
echo Tool cần Node.js phiên bản 22 trở lên, máy này chưa có hoặc đang dùng bản cũ.
echo Node.js là phần mềm miễn phí, lấy từ nguồn chính thức của Windows (winget).
echo.
set "ANSWER="
set /p "ANSWER=Cài Node.js bây giờ? (c: có, k: không) "
if /i not "%ANSWER%"=="c" goto noNode
set "TRIED=1"
where winget >nul 2>nul
if errorlevel 1 goto noNode
echo.
echo Nếu Windows hỏi có cho phép thay đổi trên máy không, hãy chọn Yes.
winget install --id OpenJS.NodeJS.LTS --exact --source winget
rem Bản vừa cài phải được dùng trước bản cũ còn sót trên máy.
set "PATH=%ProgramFiles%\nodejs;%PATH%"
goto findNode

:noNode
echo.
echo Hãy vào https://nodejs.org, tải bản LTS về cài, rồi mở lại file này.
goto stop

:notExtracted
echo Chưa giải nén nên không chạy được.
echo Hãy đóng cửa sổ này, bấm chuột phải vào file ZIP, chọn "Extract All...", rồi mở start.cmd trong thư mục vừa giải nén.
goto stop

:installFailed
popd
echo.
echo Cài thư viện không thành công. Hãy kiểm tra kết nối mạng rồi mở lại file này.

:stop
echo.
pause
exit /b 1
