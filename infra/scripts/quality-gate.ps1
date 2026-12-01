param(
    [switch]$SkipIntegration,
    [switch]$SkipUi
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $root

try {
    Write-Host "=== [1/5] .NET 10 Build & Test ==="
    if (Test-Path "src\backend\Wbtoon.slnx") {
        dotnet build "src\backend\Wbtoon.slnx" -c Release --nologo
        if ($LASTEXITCODE -ne 0) { throw ".NET build basarisiz." }
        if ($SkipIntegration) {
            dotnet test "src\backend\tests\Wbtoon.UnitTests\Wbtoon.UnitTests.csproj" -c Release --no-build --nologo
        } else {
            dotnet test "src\backend\Wbtoon.slnx" -c Release --no-build --nologo
        }
        if ($LASTEXITCODE -ne 0) { throw ".NET testleri basarisiz." }
    }

    Write-Host "=== [2/5] Python 3.12 AI Worker Lint & Pytest ==="
    $py = "src\ai-worker\.venv\Scripts\python.exe"
    if (Test-Path $py) {
        & $py -m ruff check --config "src\ai-worker\pyproject.toml" "src\ai-worker\wbtoon_ai" "src\ai-worker\tests"
        if ($LASTEXITCODE -ne 0) { throw "Python ruff lint basarisiz." }
        if (Test-Path "src\ai-worker\tests") {
            & $py -m pytest "src\ai-worker\tests" -q
            if ($LASTEXITCODE -ne 0) { throw "Python pytest basarisiz." }
        }
    }

    Write-Host "=== [3/5] TypeScript universal-capture Vitest ==="
    if (Test-Path "src\packages\universal-capture\package.json") {
        Push-Location "src\packages\universal-capture"
        cmd.exe /c "npm test"
        if ($LASTEXITCODE -ne 0) { throw "universal-capture testleri basarisiz." }
        Pop-Location
    }

    if (-not $SkipUi -and (Test-Path "src\web-desktop\package.json")) {
        Write-Host "=== [4/5] Angular 22.3 Web UI Test & Build ==="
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
        Write-Host "=== [5/5] Flutter 3.50 Mobile Analyze & Test ==="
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

    Write-Host "=== QUALITY GATE: TUM KONTROLLER PASS ==="
}
finally {
    Pop-Location
}
