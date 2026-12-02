@echo off
chcp 65001 >nul
set "ROOT=%~dp0"

echo ============================================================
echo   WBTOON AI STUDIO - MASAUSTU UYGULAMASI (TAURI 2 / WEBVIEW2)
echo ============================================================
echo.

if not exist "%ROOT%src\ai-worker\.venv\Scripts\python.exe" (
  echo [HATA] Python .venv bulunamadi! Once wbtoon-kurulum.bat dosyasini calistirin.
  pause
  exit /b 1
)

echo [1/4] Python AI Worker baslatiliyor (http://127.0.0.1:5305)...
start "Wbtoon AI Worker (5305)" cmd /k "cd /d ""%ROOT%src\ai-worker"" && set WBTOON_LOW_VRAM_MODE=false && .venv\Scripts\python.exe -m uvicorn wbtoon_ai.server:app --host 127.0.0.1 --port 5305"

echo [2/4] .NET 10 API baslatiliyor (http://127.0.0.1:5301)...
start "Wbtoon .NET API (5301)" cmd /k "cd /d ""%ROOT%src\backend"" && dotnet run --project Wbtoon.Api\Wbtoon.Api.csproj --no-launch-profile --urls http://127.0.0.1:5301"

echo [3/4] Angular arayuz sunucusu baslatiliyor (http://127.0.0.1:4400)...
start "Wbtoon Web Studio (4400)" cmd /k "cd /d ""%ROOT%src\web-desktop"" && npx ng serve --host 127.0.0.1 --port 4400"

echo Servislerin hazirlanmasi icin 5 saniye bekleniyor...
timeout /t 5 /nobreak >nul

set "EXE_REL=%ROOT%src\web-desktop\src-tauri\target\release\wbtoon_desktop.exe"
set "EXE_DBG=%ROOT%src\web-desktop\src-tauri\target\debug\wbtoon_desktop.exe"

if exist "%EXE_REL%" (
  echo [4/4] Masaustu uygulamasi (Release) baslatiliyor...
  start "" "%EXE_REL%"
  exit /b 0
)

if exist "%EXE_DBG%" (
  echo [4/4] Masaustu uygulamasi (Debug) baslatiliyor...
  start "" "%EXE_DBG%"
  exit /b 0
)

echo [UYARI] wbtoon_desktop.exe henuz derlenmemis!
echo Derlemek icin src\web-desktop klasorunde "npx tauri build" veya "npx tauri dev" calistirin.
echo Detaylar icin BENI_OKU.md -> Masaustu Uygulamasi bolumune bakin.
pause
