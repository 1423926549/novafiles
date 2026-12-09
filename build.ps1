$ErrorActionPreference = "Stop"

$mingwBin = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\BrechtSanders.WinLibs.POSIX.MSVCRT*" -Recurse -Filter "gcc.exe" -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty DirectoryName

if (-not $mingwBin) {
    $gccCmd = Get-Command gcc.exe -ErrorAction SilentlyContinue
    if ($gccCmd) { $mingwBin = Split-Path $gccCmd.Source }
}

if (-not $mingwBin) {
    Write-Error "未找到 MinGW-w64 (gcc.exe)，请确认已安装 BrechtSanders.WinLibs.POSIX.MSVCRT。"
}

$env:PATH = "$env:USERPROFILE\.cargo\bin;$mingwBin;$env:PATH"

Set-Location $PSScriptRoot
npm.cmd run tauri build -- --no-bundle

$releaseDir = Join-Path $PSScriptRoot "src-tauri\target\release"
$dllDest = Join-Path $releaseDir "WebView2Loader.dll"
if ((Test-Path $releaseDir) -and -not (Test-Path $dllDest)) {
    $dllSrc = Get-ChildItem (Join-Path $PSScriptRoot "src-tauri\target"), "$env:USERPROFILE\.cargo\registry" -Recurse -Filter "WebView2Loader.dll" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -notmatch '\\x86\\' -and $_.FullName -notmatch 'arm64' } |
        Select-Object -First 1
    if ($dllSrc) {
        Copy-Item $dllSrc.FullName $dllDest -Force
        Write-Host "Copied WebView2Loader.dll next to novafiles.exe"
    }
}
