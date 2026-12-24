# Installs Chess Coach for the current user (no admin needed):
#   - copies the app to %LOCALAPPDATA%\Programs\ChessCoach
#   - adds it to "Open with" for .pgn files (it does not replace the app you use now: you choose that yourself)
#   - adds "Chess Coach" to the Start menu
# Run:  powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = 'Stop'
$src  = $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ChessCoach'
$exe  = Join-Path $dest 'ChessCoach.exe'
if (-not (Test-Path (Join-Path $src 'ChessCoach.exe'))) { & (Join-Path $src 'build.ps1') }

# Stop only this app's own server, if it is running from the installed copy
$server = Join-Path $dest 'server.js'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($server) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
New-Item -ItemType Directory $dest -Force | Out-Null
foreach ($item in 'ChessCoach.exe', 'server.js', 'package.json', 'index.html', 'manifest.webmanifest', 'css', 'data', 'js', 'vendor', 'icons') { Copy-Item (Join-Path $src $item) $dest -Recurse -Force }
Write-Host "Copied app to $dest"

$classes = 'HKCU:\Software\Classes'
function Set-Key([string]$path, [hashtable]$values) {
    if (-not (Test-Path -LiteralPath $path)) { New-Item -Path $path -Force | Out-Null }
    foreach ($name in $values.Keys) { Set-ItemProperty -LiteralPath $path -Name $name -Value $values[$name] }
}
$open = "`"$exe`" `"%1`""
Set-Key "$classes\ChessCoach.Game" @{ '(default)' = 'Chess game'; 'FriendlyTypeName' = 'Chess game' }
Set-Key "$classes\ChessCoach.Game\DefaultIcon" @{ '(default)' = "`"$exe`",0" }
Set-Key "$classes\ChessCoach.Game\shell\open" @{ '(default)' = 'Open in Chess Coach' }
Set-Key "$classes\ChessCoach.Game\shell\open\command" @{ '(default)' = $open }
Set-Key "$classes\Applications\ChessCoach.exe" @{ 'FriendlyAppName' = 'Chess Coach' }
Set-Key "$classes\Applications\ChessCoach.exe\SupportedTypes" @{ '.pgn' = '' }
Set-Key "$classes\Applications\ChessCoach.exe\shell\open\command" @{ '(default)' = $open }
Set-Key 'HKCU:\Software\ChessCoach\Capabilities' @{ 'ApplicationName' = 'Chess Coach'; 'ApplicationDescription' = 'Explains the threats, best moves and mistakes in your finished chess games.' }
Set-Key 'HKCU:\Software\ChessCoach\Capabilities\FileAssociations' @{ '.pgn' = 'ChessCoach.Game' }
Set-Key 'HKCU:\Software\RegisteredApplications' @{ 'ChessCoach' = 'Software\ChessCoach\Capabilities' }
Set-Key "$classes\.pgn\OpenWithProgids" @{ 'ChessCoach.Game' = '' }

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Chess Coach.lnk'))
$link.TargetPath = $exe; $link.WorkingDirectory = $dest; $link.Description = 'Learn from your finished chess games'; $link.Save()

Add-Type -Namespace Win32 -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);'
[Win32.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host ''
Write-Host 'Installed. Last step (Windows only lets you do this yourself):' -ForegroundColor Green
Write-Host '  Right-click any .pgn file > Open with > Choose another app >'
Write-Host '  pick "Chess Coach" > click "Always".'
