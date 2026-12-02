@echo off
chcp 65001 >nul
set "ROOT=%~dp0"

echo ============================================================
echo   WBTOON AI STUDIO - WEB SURUMU BASLATILIYOR
echo   AI Worker (5305, Sicak VRAM) + .NET API (5301) + Web (4400)
echo ============================================================
echo.

if not exist "%ROOT%src\ai-worker\.venv\Scripts\python.exe" (
  echo [HATA] Python .venv bulunamadi! Once wbtoon-kurulum.bat dosyasini calistirin.
  pause
  exit /b 1
)

echo [1/3] Python AI Worker baslatiliyor (http://127.0.0.1:5305)...
start "Wbtoon AI Worker (5305)" cmd /k "cd /d ""%ROOT%src\ai-worker"" && set WBTOON_LOW_VRAM_MODE=false && .venv\Scripts\python.exe -m uvicorn wbtoon_ai.server:app --host 127.0.0.1 --port 5305"

echo [2/3] .NET 10 API baslatiliyor (http://127.0.0.1:5301)...
start "Wbtoon .NET API (5301)" cmd /k "cd /d ""%ROOT%src\backend"" && dotnet run --project Wbtoon.Api\Wbtoon.Api.csproj --no-launch-profile --urls http://127.0.0.1:5301"

echo [3/3] Angular Web Studio baslatiliyor (http://127.0.0.1:4400)...
start "Wbtoon Web Studio (4400)" cmd /k "cd /d ""%ROOT%src\web-desktop"" && npx ng serve --host 127.0.0.1 --port 4400"

echo.
echo Servislerin ayaga kalkmasi icin 5 saniye bekleniyor...
timeout /t 5 /nobreak >nul
start "" "http://127.0.0.1:4400"
echo [OK] Tarayicida http://127.0.0.1:4400 acildi.
