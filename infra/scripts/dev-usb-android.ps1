param(
    [int]$ApiPort = 5301
)

$ErrorActionPreference = "Stop"
$adb = Get-Command adb -ErrorAction SilentlyContinue
if (-not $adb) {
    Write-Host "[USB] 'adb' bulunamadi. Android Platform Tools kurulduktan sonra tekrar calistirin."
    exit 1
}

Write-Host "[USB] Bagli Android cihazlar kontrol ediliyor..."
& adb devices
Write-Host "[USB] Modemsiz ofis tuneli aciliyor: telefon localhost:$ApiPort -> PC 127.0.0.1:$ApiPort"
& adb reverse "tcp:$ApiPort" "tcp:$ApiPort"
& adb reverse --list
