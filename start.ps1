$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$secretFile = Join-Path $env:LOCALAPPDATA 'TripMate\agnes.dpapi'
if (!$env:AI_KEY -and (Test-Path -LiteralPath $secretFile)) {
    $secret = Get-Content -LiteralPath $secretFile -Raw | ConvertTo-SecureString
    $env:AI_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
    $env:AI_URL = 'https://api.agnes-ai.cn/v1/chat/completions'
    $env:AI_MODEL = 'agnes-3.0-flash'
}
if (Test-Path 'D:\dev\msys64\ucrt64\bin\cmake.exe') {
    $env:Path = 'D:\dev\msys64\ucrt64\bin;' + $env:Path
}
cmake -S . -B build -G Ninja
if ($LASTEXITCODE) { exit $LASTEXITCODE }
cmake --build build --parallel 3
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& .\build\tripmate.exe
