# Removes Chess Coach: the app folder, its Start menu entry and its file-type registration. Your PGN files are not touched.
# Run:  powershell -ExecutionPolicy Bypass -File uninstall.ps1
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ChessCoach'
$server = Join-Path $dest 'server.js'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($server) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$classes = 'HKCU:\Software\Classes'
foreach ($k in "$classes\ChessCoach.Game", "$classes\Applications\ChessCoach.exe", 'HKCU:\Software\ChessCoach') { if (Test-Path -LiteralPath $k) { Remove-Item -LiteralPath $k -Recurse -Force } }
Remove-ItemProperty -LiteralPath "$classes\.pgn\OpenWithProgids" -Name 'ChessCoach.Game' -ErrorAction SilentlyContinue
Remove-ItemProperty -LiteralPath 'HKCU:\Software\RegisteredApplications' -Name 'ChessCoach' -ErrorAction SilentlyContinue
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Chess Coach.lnk'
if (Test-Path $link) { Remove-Item $link -Force }
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
Add-Type -Namespace Win32 -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);'
[Win32.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
Write-Host 'Chess Coach removed.'
