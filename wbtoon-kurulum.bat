@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
set "ROOT=%~dp0"

echo ============================================================
echo   WBTOON AI STUDIO - TEK TIKLA KURULUM BETIGI
echo ============================================================
echo.

echo [1/5] On kosullar kontrol ediliyor (dotnet, python, node, npm)...
where dotnet >nul 2>nul || (echo [HATA] .NET 10 SDK bulunamadi! https://dotnet.microsoft.com adresinden yukleyin. & pause & exit /b 1)
where python >nul 2>nul || (echo [HATA] Python 3.11/3.12 bulunamadi! https://python.org adresinden yukleyin. & pause & exit /b 1)
where node >nul 2>nul || (echo [HATA] Node.js bulunamadi! https://nodejs.org adresinden yukleyin. & pause & exit /b 1)
where npm >nul 2>nul || (echo [HATA] npm bulunamadi! Node.js kurulumunu kontrol edin. & pause & exit /b 1)
echo [OK] Temel araclar hazir.
echo.

echo [2/5] Python AI Worker (.venv) kuruluyor...
pushd "%ROOT%src\ai-worker"
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 (echo [HATA] Python venv olusturulamadi! & popd & pause & exit /b 1)
)
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -e ".[dev]"
if errorlevel 1 (echo [HATA] Python paketleri yuklenemedi! & popd & pause & exit /b 1)
popd
echo [OK] Python AI Worker hazir.
echo.

echo [3/5] .NET 10 Backend derleniyor...
pushd "%ROOT%src\backend"
dotnet restore Wbtoon.Api\Wbtoon.Api.csproj
dotnet build Wbtoon.Api\Wbtoon.Api.csproj -c Debug
if errorlevel 1 (echo [HATA] .NET Backend derlenemedi! & popd & pause & exit /b 1)
popd
echo [OK] .NET Backend hazir.
echo.

echo [4/5] Universal Capture + Chrome/Edge Eklentisi kuruluyor ve derleniyor...
pushd "%ROOT%src\packages\universal-capture"
call npm install
if errorlevel 1 (echo [HATA] universal-capture npm install basarisiz! & popd & pause & exit /b 1)
popd

pushd "%ROOT%src\browser-extension"
call npm install
call npm run build
if errorlevel 1 (echo [HATA] Chrome/Edge eklentisi derlenemedi! & popd & pause & exit /b 1)
popd
echo [OK] Chrome/Edge Eklentisi dist\ klasorune derlendi.
echo.

echo [5/5] Web + Masaustu (Angular) bagimliliklari kuruluyor...
pushd "%ROOT%src\web-desktop"
call npm install
if errorlevel 1 (echo [HATA] web-desktop npm install basarisiz! & popd & pause & exit /b 1)
popd
echo [OK] Web + Masaustu arayuzu hazir.
echo.

echo ============================================================
echo   KURULUM TAMAMLANDI!
echo   - Web icin:       wbtoon-baslat-web.bat
echo   - Masaustu icin:  wbtoon-baslat-masaustu.bat
echo   - Chrome eklenti: chrome://extensions -> Paketlenmemis oge yukle
echo                     -> src\browser-extension\dist
echo   Detaylar icin BENI_OKU.md dosyasini inceleyin.
echo ============================================================
pause
