@echo off
cls
echo ========================================================
echo       Wbtoon Sistemi Baslatiliyor...
echo ========================================================
echo.

set "NG_CLI_ANALYTICS=false"

echo [1/4] Eski acik Wbtoon servisleri temizleniyor (Diger projelere dokunulmaz)...
taskkill /F /IM "Wbtoon.Api.exe" /T > nul 2>&1
taskkill /F /IM "Wbtoon.Worker.exe" /T > nul 2>&1
taskkill /FI "WINDOWTITLE eq Wbtoon-*" /F /T > nul 2>&1

if not exist "%~dp0.env" (
    if exist "%~dp0.env.example" (
        echo [.env] .env dosyasi bulunamadi, .env.example dosyasindan kopyalaniyor...
        copy "%~dp0.env.example" "%~dp0.env" > nul
    )
)

if exist "%~dp0.env" (
    echo [.env] Ortam degiskenleri yukleniyor...
    for /f "usebackq tokens=1* delims==" %%a in (`findstr /v "^#" "%~dp0.env"`) do (
        if not "%%a"=="" set "%%a=%%b"
    )
)

if "%WBTOON_UI_PORT%"=="" set "WBTOON_UI_PORT=4400"
if "%WBTOON_API_PORT%"=="" set "WBTOON_API_PORT=5301"
if "%WBTOON_AI_PORT%"=="" set "WBTOON_AI_PORT=5305"
echo.

echo [2/4] Docker servisleri baslatiliyor (PostgreSQL:5435, Redis:6382, RabbitMQ:5675, MinIO:9020)...
docker compose -f "%~dp0docker-compose.dev.yml" up -d --wait
if %errorlevel% neq 0 (
    echo [HATA] Docker servisleri baslatilamadi! Docker Desktop calisiyor mu?
    if not "%~1"=="--no-pause" pause
    exit /b %errorlevel%
)

echo.
echo [3/4] Docker servis saglik durumlari:
docker compose -f "%~dp0docker-compose.dev.yml" ps
echo.

echo [4/4] Mevcut Wbtoon uygulama servisleri baslatiliyor...

if exist "%~dp0src\backend\Wbtoon.slnx" (
    echo [Backend] .NET 10 cozumu derleniyor...
    dotnet build "%~dp0src\backend\Wbtoon.slnx" -c Debug
    if %errorlevel% neq 0 (
        echo [HATA] .NET backend derlenemedi!
        if not "%~1"=="--no-pause" pause
        exit /b %errorlevel%
    )
    if exist "%~dp0src\backend\Wbtoon.Api\Wbtoon.Api.csproj" (
        start "Wbtoon-API" cmd /k "cd /d "%~dp0src\backend\Wbtoon.Api" && dotnet run --no-build --urls http://127.0.0.1:%WBTOON_API_PORT%"
    )
    if exist "%~dp0src\backend\Wbtoon.Worker\Wbtoon.Worker.csproj" (
        start "Wbtoon-Worker" cmd /k "cd /d "%~dp0src\backend\Wbtoon.Worker" && dotnet run --no-build"
    )
) else (
    echo [Bilgi] Backend henuz olusturulmadi ^(Faz 0.6 / Faz 1'de eklenecek^).
)

if exist "%~dp0src\ai-worker\.venv\Scripts\python.exe" (
    if exist "%~dp0src\ai-worker\wbtoon_ai\server.py" (
        start "Wbtoon-AI" cmd /k "cd /d "%~dp0src\ai-worker" && .\.venv\Scripts\python.exe -m uvicorn wbtoon_ai.server:app --host 127.0.0.1 --port %WBTOON_AI_PORT%"
    )
) else (
    echo [Bilgi] Python 3.12 AI Worker henuz olusturulmadi ^(Faz 0.4 / Faz 2'de eklenecek^).
)

if exist "%~dp0src\web-desktop\package.json" (
    if not exist "%~dp0src\web-desktop\node_modules" (
        echo [UI] Frontend bagimliliklari yukleniyor ^(npm.cmd ci^)...
        pushd "%~dp0src\web-desktop"
        call npm.cmd ci
        popd
    )
    start "Wbtoon-UI" cmd /k "cd /d "%~dp0src\web-desktop" && npm.cmd start -- --port %WBTOON_UI_PORT%"
) else (
    echo [Bilgi] Angular UI henuz olusturulmadi ^(Faz 2.3'te eklenecek^).
)

echo.
echo ========================================================
echo Wbtoon Sistemi Hazir! (Cakismasiz Portlar)
echo Angular UI:   http://localhost:%WBTOON_UI_PORT%
echo .NET API:     http://localhost:%WBTOON_API_PORT%/swagger
echo AI Worker:    http://localhost:%WBTOON_AI_PORT%/health
echo MinIO UI:     http://localhost:9021
echo RabbitMQ UI:  http://localhost:15675
echo PostgreSQL:   127.0.0.1:5435 ^| Redis: 127.0.0.1:6382
echo ========================================================
if not "%~1"=="--no-pause" (
    echo Bu pencereyi kapatabilirsiniz.
    pause
)
