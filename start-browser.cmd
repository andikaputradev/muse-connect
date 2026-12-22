@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where uv >nul 2>&1 || (echo Install uv first. & goto failed)
where npm >nul 2>&1 || (echo Install Node.js and npm first. & goto failed)
pushd web || goto failed
if not exist "node_modules\@novnc\novnc\core\rfb.js" (
    call npm ci
    if errorlevel 1 goto failed
)
call npm run build
if errorlevel 1 goto failed
popd
echo Buka URL konsol lokal yang tercetak di bawah, lalu masuk ke Manajemen Akun.
uv run --locked muse-connect run --host 127.0.0.1
if errorlevel 1 goto failed
exit /b 0

:failed
echo Muse Connect tidak dapat dimulai. Lihat error di atas.
pause
exit /b 1
