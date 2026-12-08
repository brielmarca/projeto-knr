# Run only on a dedicated Windows build/test machine after the NSIS build.
$ErrorActionPreference = 'Stop'
$config = Get-Content -Raw src-tauri/tauri.conf.json | ConvertFrom-Json
$release = 'src-tauri/target/release'
$installer = Join-Path $release "bundle/nsis/$($config.productName)_$($config.version)_x64-setup.exe"
$binary = Join-Path $release "$($config.mainBinaryName).exe"
foreach ($path in @($installer, $binary)) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf) -or (Get-Item -LiteralPath $path).Length -lt 64) {
        throw "Missing Windows executable: $path"
    }
    $stream = [System.IO.File]::OpenRead((Resolve-Path -LiteralPath $path).Path)
    try {
        $reader = [System.IO.BinaryReader]::new($stream)
        if ($reader.ReadUInt16() -ne 0x5a4d) { throw "Missing MZ header: $path" }
        $stream.Position = 60
        $offset = $reader.ReadUInt32()
        if ($offset -gt ($stream.Length - 6)) { throw "Invalid PE offset: $path" }
        $stream.Position = $offset
        if ($reader.ReadUInt32() -ne 0x00004550) { throw "Missing PE header: $path" }
        $machine = $reader.ReadUInt16()
        if ($path -eq $binary -and $machine -ne 0x8664) { throw "Expected x64 application: $path" }
    } finally { $stream.Dispose() }
}
# Install to a unique temporary directory. NSIS /D must be last and unquoted.
$installDir = Join-Path $env:RUNNER_TEMP ("FlaivorSmoke-" + [guid]::NewGuid().ToString('N'))
if (!$env:RUNNER_TEMP) { throw 'Use a disposable CI runner with RUNNER_TEMP configured.' }
$setup = Start-Process -FilePath (Resolve-Path -LiteralPath $installer).Path -ArgumentList "/S /D=$installDir" -PassThru
if (!$setup.WaitForExit(180000)) { Stop-Process -Id $setup.Id -Force; throw 'Installer timed out.' }
if ($setup.ExitCode -ne 0) { throw "Installer failed: $($setup.ExitCode)" }
$installedBinary = Join-Path $installDir "$($config.mainBinaryName).exe"
if (!(Test-Path -LiteralPath $installedBinary -PathType Leaf)) { throw 'Installed executable missing.' }
$app = Start-Process -FilePath $installedBinary -PassThru
try {
    $deadline = (Get-Date).AddSeconds(45)
    $hasWindow = $false
    do {
        Start-Sleep -Milliseconds 500
        $app.Refresh()
        if ($app.HasExited) { throw "Desktop application exited: $($app.ExitCode)" }
        $hasWindow = $app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -eq $config.productName
    } until ($hasWindow -or (Get-Date) -ge $deadline)
    if (!$hasWindow) { throw 'Expected a native Flaivor Boost window; no browser or localhost server required.' }
    Write-Host "Native window verified: $($app.MainWindowTitle)"
} finally {
    $app.Refresh()
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { Stop-Process -Id $app.Id -Force }
    }
}
# Publish only the installer, not raw application binaries or source code.
$outDir = Join-Path $env:RUNNER_TEMP ("FlaivorArtifact-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $outDir | Out-Null
$out = Join-Path $outDir 'Flaivor-Boost-Setup.exe'
Copy-Item -LiteralPath $installer -Destination $out
Get-FileHash -LiteralPath $out -Algorithm SHA256 | Format-List
Get-AuthenticodeSignature -LiteralPath $out | Select-Object Status, StatusMessage | Format-List
"installer=$out" >> $env:GITHUB_OUTPUT
