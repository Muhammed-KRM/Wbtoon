@echo off
chcp 65001 >nul
set "ROOT=%~dp0"

echo ============================================================
echo   WBTOON CHROME / EDGE EKLENTISI DERLEME
echo ============================================================
echo.

pushd "%ROOT%src\browser-extension"
if not exist "node_modules" (
  echo [1/2] npm bagimliliklari yukleniyor...
  call npm install
  if errorlevel 1 (echo [HATA] npm install basarisiz! & popd & pause & exit /b 1)
)
echo [2/2] Eklenti derleniyor (dist\)...
call npm run build
if errorlevel 1 (echo [HATA] Eklenti derlemesi basarisiz! & popd & pause & exit /b 1)
popd

echo.
echo [OK] Eklenti basariyla derlendi: %ROOT%src\browser-extension\dist
echo Chrome veya Edge adres cubuguna "chrome://extensions" yazin,
echo "Gelistirici modu"nu acin, "Paketlenmemis oge yukle" deyip acilan dist klasorunu secin.
explorer "%ROOT%src\browser-extension\dist"
pause
