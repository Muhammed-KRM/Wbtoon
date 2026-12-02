param(
    [switch]$SkipIntegration,
    [switch]$SkipUi
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $root

try {
    if (Test-Path "src\backend\Wbtoon.slnx") {
        Write-Host "=== [1/6] .NET 10 Build & Test ==="
        dotnet build "src\backend\Wbtoon.slnx" -c Release --nologo
        if ($LASTEXITCODE -ne 0) { throw ".NET build basarisiz." }
        if ($SkipIntegration) {
            dotnet test "src\backend\tests\Wbtoon.UnitTests\Wbtoon.UnitTests.csproj" -c Release --no-build --nologo
        } else {
            dotnet test "src\backend\Wbtoon.slnx" -c Release --no-build --nologo
        }
        if ($LASTEXITCODE -ne 0) { throw ".NET testleri basarisiz." }
    }

    Write-Host "=== [2/6] Python 3.12 AI Worker Lint & Pytest ==="
    $py = "src\ai-worker\.venv\Scripts\python.exe"
    if (Test-Path $py) {
        & $py -m ruff check --config "src\ai-worker\pyproject.toml" "src\ai-worker\wbtoon_ai" "src\ai-worker\tests"
        if ($LASTEXITCODE -ne 0) { throw "Python ruff lint basarisiz." }
        if (Test-Path "src\ai-worker\tests") {
            & $py -m pytest "src\ai-worker\tests" -q
            if ($LASTEXITCODE -ne 0) { throw "Python pytest basarisiz." }
        }
    }

    Write-Host "=== [3/6] TypeScript universal-capture & browser-extension Vitest ==="
    if (Test-Path "src\packages\universal-capture\package.json") {
        Push-Location "src\packages\universal-capture"
        cmd.exe /c "npm test"
        if ($LASTEXITCODE -ne 0) { throw "universal-capture testleri basarisiz." }
        Pop-Location
    }
    if (Test-Path "src\browser-extension\package.json") {
        Push-Location "src\browser-extension"
        try {
            cmd.exe /c "npm run typecheck"
            if ($LASTEXITCODE -ne 0) { throw "browser-extension typecheck basarisiz." }
            cmd.exe /c "npm test"
            if ($LASTEXITCODE -ne 0) { throw "browser-extension testleri basarisiz." }
            cmd.exe /c "npm run build"
            if ($LASTEXITCODE -ne 0) { throw "browser-extension build basarisiz." }
        }
        finally {
            Pop-Location
        }
    }

    if (-not $SkipUi -and (Test-Path "src\web-desktop\package.json")) {
        Write-Host "=== [4/6] RemixIcon Audit, Angular 22.3 Test & Build ==="
        $remixCss = "src\web-desktop\node_modules\remixicon\fonts\remixicon.css"
        if (Test-Path $remixCss) {
            $cssRaw = Get-Content $remixCss -Raw
            $validIcons = [System.Collections.Generic.HashSet[string]]::new()
            foreach ($m in [regex]::Matches($cssRaw, '\.(ri-[a-z0-9-]+):before')) { [void]$validIcons.Add($m.Groups[1].Value) }
            $uiFiles = Get-ChildItem "src\web-desktop\src" -Recurse -Include *.ts,*.html | Where-Object { $_.Name -notlike '*.spec.ts' }
            foreach ($f in $uiFiles) {
                $txt = Get-Content $f.FullName -Raw
                foreach ($m in [regex]::Matches($txt, 'ri-[a-z0-9-]+')) {
                    $cls = $m.Value
                    if ($cls -in @('ri-lg','ri-xl','ri-xxs','ri-xs','ri-sm','ri-1x','ri-2x','ri-3x','ri-fw','ri-spin')) { continue }
                    if (-not $validIcons.Contains($cls)) { throw "Gecersiz RemixIcon sinifi '$cls' ($($f.FullName))" }
                }
            }
            Write-Host "RemixIcon dogrulamasi PASS ($($validIcons.Count) ikon glifi mevcut)."
        }
        Push-Location "src\web-desktop"
        try {
            cmd.exe /c "npm test -- --watch=false"
            if ($LASTEXITCODE -ne 0) { throw "Angular Vitest testleri basarisiz." }
            cmd.exe /c "npm run build"
            if ($LASTEXITCODE -ne 0) { throw "Angular build basarisiz." }
        }
        finally {
            Pop-Location
        }
    }

    $flutterExe = Join-Path $env:USERPROFILE "flutter\bin\flutter.bat"
    if (-not (Test-Path $flutterExe)) {
        $cmd = Get-Command flutter -ErrorAction SilentlyContinue
        if ($cmd) { $flutterExe = $cmd.Source }
    }
    if ($flutterExe -and (Test-Path "src\mobile\pubspec.yaml")) {
        Write-Host "=== [5/6] Flutter 3.50 Mobile Analyze & Test ==="
        Push-Location "src\mobile"
        try {
            & $flutterExe analyze
            if ($LASTEXITCODE -ne 0) { throw "Flutter analyze basarisiz." }
            & $flutterExe test
            if ($LASTEXITCODE -ne 0) { throw "Flutter testleri basarisiz." }
        }
        finally {
            Pop-Location
        }
    }

    $cargoExe = Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe"
    if (-not (Test-Path $cargoExe)) {
        $cmdCargo = Get-Command cargo -ErrorAction SilentlyContinue
        if ($cmdCargo) { $cargoExe = $cmdCargo.Source }
    }
    if ($cargoExe -and (Test-Path "src\web-desktop\src-tauri\Cargo.toml")) {
        Write-Host "=== [6/6] Rust Tauri Core Cargo Test ==="
        $vcvars = "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat"
        $sdkLib = "C:\Program Files\Microsoft Visual Studio\18\Insiders\SDK\ScopeCppSDK\vc15\SDK\lib"
        $vcLib  = "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Tools\MSVC\14.51.36231\lib\x64"
        if ((Test-Path $vcvars) -and (Test-Path $sdkLib)) {
            cmd.exe /c "call `"$vcvars`" >nul && set `"LIB=%LIB%;$vcLib;$sdkLib`" && cd /d src\web-desktop\src-tauri && `"$cargoExe`" test"
        } else {
            Push-Location "src\web-desktop\src-tauri"
            try { & $cargoExe test } finally { Pop-Location }
        }
        if ($LASTEXITCODE -ne 0) { throw "Rust cargo test basarisiz." }
    }

    if (Test-Path "infra\scripts\verify-store-compliance.ps1") {
        Write-Host "=== [7/7] Store Compliance & Secret Audit ==="
        & powershell -ExecutionPolicy Bypass -File "infra\scripts\verify-store-compliance.ps1"
        if ($LASTEXITCODE -ne 0) { throw "Store compliance audit basarisiz." }
    }

    Write-Host "=== QUALITY GATE: TUM KONTROLLER PASS ==="
}
finally {
    Pop-Location
}
