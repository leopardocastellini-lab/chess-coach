# Builds ChessCoach.exe with the C# compiler that is part of Windows (nothing to download).
# Run:  powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "The Windows C# compiler was not found at $csc" }
$out = Join-Path $PSScriptRoot 'ChessCoach.exe'
& $csc /nologo /target:winexe /optimize+ "/win32icon:$PSScriptRoot\icons\app.ico" /reference:System.Windows.Forms.dll "/out:$out" "$PSScriptRoot\launcher\ChessCoach.cs"
if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
Write-Host "Built $out"
