param(
    [string]$EnvFile = (Join-Path $PSScriptRoot "..\..\.env")
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

if (Test-Path $EnvFile) {
    Get-Content $EnvFile -Encoding UTF8 | ForEach-Object {
        if ($_ -match "^\s*([^#][^=]+)=(.*)$") {
            [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
        }
    }
}

$baseUrl = if ([string]::IsNullOrWhiteSpace($env:ANTIGRAVITY_PROXY_URL)) { "http://127.0.0.1:8045/v1" } else { $env:ANTIGRAVITY_PROXY_URL }
$apiKey = $env:ANTIGRAVITY_PROXY_KEY
if ([string]::IsNullOrWhiteSpace($apiKey) -or $apiKey -like "*REPLACE*") {
    throw ".env icinde gecerli ANTIGRAVITY_PROXY_KEY tanimli degil."
}

$headers = @{
    "Authorization" = "Bearer $apiKey"
}

Write-Host "[0.5] Proxy Model Listesi Cekiliyor: $baseUrl/models"
$catalog = Invoke-RestMethod -Uri "$baseUrl/models" -Headers $headers -TimeoutSec 10
$ids = $catalog.data | Select-Object -ExpandProperty id | Sort-Object
Write-Host "[0.5] Toplam $($ids.Count) model bulundu."

$testModels = @("gemini-3.8-flash-tiered", "gemini-3.5-flash-lite", "claude-sonnet-5-5-medium")
$koText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("7JWI64WVISDsmKTripgg642Y7KCE7JeQIOuTpaydlrTqsIgg7KSA67mEIOuQkOyWtOyWtD8="))
$jaText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("5rCX44KS44Gk44GR44KN44CB5pW144GM5p2l44KL44Ge77yB"))
$samplePayload = "Translate webtoon dialogue balloons to natural Turkish. Return ONLY JSON array [{""id"":1,""tr"":""...""},{""id"":2,""tr"":""...""}]. Input: [{""id"":1,""lang"":""ko"",""text"":""$koText""},{""id"":2,""lang"":""ja"",""text"":""$jaText""}]"

$passed = 0
foreach ($m in $testModels) {
    if ($ids -notcontains $m) { continue }
    try {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $jsonBody = @{
            model    = $m
            messages = @(
                @{ role = "system"; content = "You are a webtoon localization engine. Output valid JSON only." },
                @{ role = "user"; content = $samplePayload }
            )
        } | ConvertTo-Json -Depth 5
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($jsonBody)
        $resp = Invoke-RestMethod -Method Post -Uri "$baseUrl/chat/completions" -Headers $headers -ContentType "application/json; charset=utf-8" -Body $bytes -TimeoutSec 25
        $sw.Stop()
        $raw = $resp.choices[0].message.content.Trim()
        $clean = $raw -replace "^```json\s*", "" -replace "^```\s*", "" -replace "\s*```$", ""
        $parsed = $clean | ConvertFrom-Json
        if ($parsed.Count -lt 2) { throw "JSON cikti beklenen 2 ogeyi icermiyor." }
        Write-Host "[0.5] PASS -> $m ($($sw.ElapsedMilliseconds) ms) | [1] $($parsed[0].tr) | [2] $($parsed[1].tr)"
        $passed++
    }
    catch {
        Write-Host "[0.5] WARN -> $m hata verdi: $($_.Exception.Message)"
    }
}

if ($passed -lt 1) { throw "[0.5] ERROR: Hicbir LLM modeli canli testten gecemedi!" }
Write-Host "[0.5] SUCCESS: $passed model canli Korece/Japonca -> Turkce JSON testini gecti."
