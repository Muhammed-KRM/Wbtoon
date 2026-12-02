$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $root

try {
    Write-Host "=== [Store Compliance Audit] Policy, Secrets & Android Release Guard ==="

    # 1. Required policy & deployment artifacts
    $requiredDocs = @(
        "docs\store-compliance\PRIVACY_POLICY_TR_EN.md",
        "docs\store-compliance\STORE_SUBMISSION_CHECKLIST.md",
        "infra\deploy\Dockerfile.api",
        "infra\deploy\Dockerfile.ai-worker-cuda",
        "infra\deploy\modal_serverless_worker.py",
        "infra\deploy\docker-compose.prod.yml",
        "infra\deploy\Caddyfile"
    )
    foreach ($doc in $requiredDocs) {
        if (-not (Test-Path $doc)) { throw "Eksik magaza/dagitim dosyasi: $doc" }
    }

    # 2. Android main manifest MUST NOT enable global cleartextTraffic
    $mainManifest = Get-Content "src\mobile\android\app\src\main\AndroidManifest.xml" -Raw
    if ($mainManifest -match 'usesCleartextTraffic\s*=\s*"true"') {
        throw "GUVENLIK IHLALI: main/AndroidManifest.xml icinde usesCleartextTraffic='true' yasaktir (yalnizca debug xml icinde olmali)."
    }
    $debugNetSec = "src\mobile\android\app\src\debug\res\xml\network_security_config.xml"
    if (-not (Test-Path $debugNetSec)) {
        throw "Eksik debug network_security_config.xml: $debugNetSec"
    }

    # 3. Ensure no hardcoded OpenAI/Google API keys exist in src/ (excluding unit/mock tests)
    $srcFiles = Get-ChildItem "src" -Recurse -File | Where-Object {
        $_.FullName -notmatch '\\(bin|obj|node_modules|\.venv|target|dist|build|\.dart_tool)\\' -and
        $_.Name -notmatch 'test|spec'
    }
    foreach ($f in $srcFiles) {
        if ($f.Extension -in @('.ttf','.png','.jpg','.ico','.exe','.onnx','.jar','.lock','.so','.dll')) { continue }
        $txt = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
        if (-not $txt) { continue }
        if ($txt -match 'sk-[A-Za-z0-9]{20,}' -or $txt -match 'AIza[0-9A-Za-z_-]{20,}') {
            throw "GIZLI ANAHTAR SIZINTISI tespit edildi: $($f.FullName)"
        }
    }

    Write-Host "Store Compliance Audit PASS (0 ihlal)."
}
finally {
    Pop-Location
}
