@echo off
echo ========================================================
echo       Wbtoon Sistemi Durduruluyor...
echo ========================================================
echo.

echo [1/2] YALNIZCA Wbtoon uygulama pencereleri ve surecleri kapatiliyor...
echo       ^(OtoEdit, VideoOzet, SesliKitap ve diger dotnet/node sureclerine dokunulmaz^)
taskkill /F /IM "Wbtoon.Api.exe" /T > nul 2>&1
taskkill /F /IM "Wbtoon.Worker.exe" /T > nul 2>&1
taskkill /FI "WINDOWTITLE eq Wbtoon-*" /F /T > nul 2>&1

if /I "%~1"=="--temizle" (
    echo.
    echo [UYARI] --temizle parametresi verildi.
    echo Bu islem Wbtoon veritabani ve MinIO verilerini kalici olarak silecek ^(docker compose down -v^)!
    set /p ONAY="Devam etmek istiyor musunuz? (E/H): "
    if /I "%ONAY%"=="E" (
        echo [2/2] Wbtoon Docker servisleri ve birimleri ^(volumes^) siliniyor...
        docker compose -f "%~dp0docker-compose.dev.yml" down -v
    ) else (
        echo Islem iptal edildi, yalnizca servisler durduruluyor...
        docker compose -f "%~dp0docker-compose.dev.yml" stop
    )
) else (
    echo [2/2] Wbtoon Docker servisleri durduruluyor ^(veriler korunur^)...
    docker compose -f "%~dp0docker-compose.dev.yml" stop
)

echo.
echo Wbtoon servisleri guvenle durduruldu.
if not "%~1"=="--no-pause" pause
