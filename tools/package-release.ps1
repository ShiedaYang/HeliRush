param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\work\releases')
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$name = "HeliRush-v$version"
$output = [IO.Path]::GetFullPath($OutputDirectory)
$folder = Join-Path $output "$name-Windows"
if (Test-Path -LiteralPath $folder) { throw "Output folder already exists: $folder" }
$null = New-Item -ItemType Directory -Path $folder -Force

foreach ($file in @('index.html','styles.css','start.cmd','README.md','tools/audio-check.html',
        'vendor/three.min.js','vendor/THREE-LICENSE.txt','vendor/three.min.js.LEGAL.txt')) {
    $destination = Join-Path $folder $file
    $null = New-Item -ItemType Directory -Path (Split-Path $destination) -Force
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination $destination
}
foreach ($directory in @('src','assets')) {
    Copy-Item -LiteralPath (Join-Path $root $directory) -Destination $folder -Recurse
}

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
$exe = Join-Path $folder 'HeliRush.exe'
$metadata = Join-Path $output 'LauncherVersion.cs'
[IO.File]::WriteAllText($metadata, '[assembly: System.Reflection.AssemblyVersion("' + $version + '.0")]')
$flags = @('/nologo','/target:winexe','/platform:anycpu','/optimize+','/codepage:65001','/reference:System.Windows.Forms.dll',"/out:$exe")
$flags += "/win32icon:$(Join-Path $PSScriptRoot 'HeliRush.ico')"
& $compiler @flags (Join-Path $PSScriptRoot 'HeliRush.cs') $metadata
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }

$zip = Join-Path $output "$name-Windows.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($folder, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
$html = Join-Path $output "$name-Offline.html"
& node (Join-Path $PSScriptRoot 'standalone.cjs') $folder $html
if ($LASTEXITCODE -ne 0) { throw 'Offline HTML build failed.' }
$checksums = foreach ($file in @($zip, $html)) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()
    "$hash  $([IO.Path]::GetFileName($file))"
}
[IO.File]::WriteAllLines((Join-Path $output 'SHA256SUMS.txt'), [string[]]$checksums, [Text.Encoding]::ASCII)
$checksums
