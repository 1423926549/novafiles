param(
  [string]$Version,
  [string]$Notes = "NovaFiles 更新版本"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$tauriConfPath = Join-Path $PSScriptRoot "src-tauri\tauri.conf.json"
$tauriConf = Get-Content $tauriConfPath -Raw | ConvertFrom-Json
if (-not $Version) {
  $Version = $tauriConf.version
}

$keyPath = Join-Path $env:USERPROFILE ".tauri\novafiles.key"
if (-not (Test-Path $keyPath)) {
  throw "未找到签名私钥: $keyPath"
}

Stop-Process -Name "novafiles" -Force -ErrorAction SilentlyContinue

$mingw = Get-ChildItem -Path "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Directory -Filter "BrechtSanders.WinLibs.POSIX.MSVCRT*" -ErrorAction SilentlyContinue | Select-Object -First 1
$mingwBin = if ($mingw) { (Get-ChildItem -Path $mingw.FullName -Recurse -Filter "gcc.exe" | Select-Object -First 1).DirectoryName } else { "" }
if (-not $mingwBin -and (Test-Path "C:\msys64\mingw64\bin\gcc.exe")) {
  $mingwBin = "C:\msys64\mingw64\bin"
}
$env:PATH = "$env:USERPROFILE\.cargo\bin;$mingwBin;$env:PATH"
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $keyPath -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""

npm.cmd run tauri build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$tag = "v$Version"
$nsisExe = Join-Path $PSScriptRoot "src-tauri\target\release\bundle\nsis\NovaFiles_${Version}_x64-setup.exe"
$nsisSig = "$nsisExe.sig"
$msiFile = Join-Path $PSScriptRoot "src-tauri\target\release\bundle\msi\NovaFiles_${Version}_x64_zh-CN.msi"
$msiSig = "$msiFile.sig"

foreach ($f in @($nsisExe, $nsisSig, $msiFile, $msiSig)) {
  if (-not (Test-Path $f)) {
    throw "缺少构建产物或签名文件: $f"
  }
}

$nsisSigText = (Get-Content $nsisSig -Raw).Trim()
$msiSigText = (Get-Content $msiSig -Raw).Trim()
$baseUrl = "https://github.com/1423926549/novafiles/releases/download/$tag"

$latestObj = [ordered]@{
  version  = $Version
  notes    = $Notes
  pub_date = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = $nsisSigText
      url       = "$baseUrl/NovaFiles_${Version}_x64-setup.exe"
    }
    "windows-x86_64-nsis" = [ordered]@{
      signature = $nsisSigText
      url       = "$baseUrl/NovaFiles_${Version}_x64-setup.exe"
    }
    "windows-x86_64-msi" = [ordered]@{
      signature = $msiSigText
      url       = "$baseUrl/NovaFiles_${Version}_x64_zh-CN.msi"
    }
  }
}

$latestJsonPath = Join-Path $PSScriptRoot "src-tauri\target\release\bundle\latest.json"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($latestJsonPath, ($latestObj | ConvertTo-Json -Depth 5), $utf8NoBom)

git tag -f $tag
git push origin $tag --force

$existing = gh release view $tag --repo 1423926549/novafiles 2>$null
if ($LASTEXITCODE -eq 0) {
  gh release upload $tag $nsisExe $nsisSig $msiFile $msiSig $latestJsonPath --repo 1423926549/novafiles --clobber
} else {
  gh release create $tag $nsisExe $nsisSig $msiFile $msiSig $latestJsonPath --repo 1423926549/novafiles --title "NovaFiles $tag" --notes $Notes
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "已发布 Release ${tag}（含 latest.json 与数字签名）"
