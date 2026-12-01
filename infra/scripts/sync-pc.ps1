param(
    [switch]$Pull,
    [switch]$Push,
    [string]$Message = ""
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $root

try {
    if ($Pull) {
        git pull origin main
        git status -s
        git log -5 --oneline --date=iso
    }

    if ($Push) {
        $sec = git grep -E "sk-[a-zA-Z0-9]{20,}" 2>$null
        if ($sec) { throw "GUVENLIK ENGELI: Tracked dosyalarda gercek API anahtari tespit edildi!" }
        if ([string]::IsNullOrWhiteSpace($Message)) { throw "Push icin -Message parametresi zorunludur." }
        git add -A
        git status -s
        git commit -m $Message
        git push origin main
    }
}
finally {
    Pop-Location
}
