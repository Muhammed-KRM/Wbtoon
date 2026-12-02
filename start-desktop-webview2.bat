@echo off
set "EXE=%~dp0src\web-desktop\src-tauri\target\debug\wbtoon_desktop.exe"
if not exist "%EXE%" (
  echo [Wbtoon] wbtoon_desktop.exe henuz derlenmemis. Once desktop-gui derlemesi calistiriliyor...
  exit /b 1
)
start "" "%EXE%"
