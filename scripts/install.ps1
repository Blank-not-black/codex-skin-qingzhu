# Per-user, versioned, manual start only. Never imports a native theme or runs the desktop.
[CmdletBinding()]
param([switch]$DesktopShortcut, [switch]$ReuseLauncher)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $repo 'package.json') | ConvertFrom-Json).version
if ($version -cnotmatch '^\d+\.\d+\.\d+$') { throw 'Invalid application version.' }
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
if ((& $node --version) -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) { throw 'Requires Node.js 24 or newer.' }
& $node (Join-Path $repo 'scripts\check.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Invalid theme.' }

$base = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CodexAnimeSkin'
$versions = Join-Path $base 'versions'
$install = Join-Path $versions $version
$app = & "$repo\src\runtime\windows-host.ps1" -Action Discover | ConvertFrom-Json
$appIcon = Join-Path $app.root 'app\resources\icon-chatgpt.ico'
$launcher = Join-Path $base 'CodexAnimeSkin.exe'
$config = Join-Path $base 'current.txt'
$programs = [Environment]::GetFolderPath('Programs')
$legacyPath = Join-Path $programs 'Codex Anime Skin - Library.lnk'
$legacyBackup = Join-Path $base 'previous-library.lnk'
$name = 'Codex ' + [char]0x00B7 + ' ' + [char]0x9752 + [char]0x732A + '.lnk'
$links = @(Join-Path $programs $name)
if ($DesktopShortcut) { $links += Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) $name }
$shell = New-Object -ComObject WScript.Shell
$description = 'Codex Anime Skin - Library (current profile)'
foreach ($path in $links) {
    if (Test-Path -LiteralPath $path) {
        $existing = $shell.CreateShortcut($path)
        if (((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $existing.Description -cne $description -or $existing.TargetPath -ine $launcher -or $existing.Arguments) {
            throw "Shortcut belongs to a different application: $path"
        }
    }
}
$migrate = Test-Path -LiteralPath $legacyPath -PathType Leaf
if ($migrate) {
    $legacy = $shell.CreateShortcut($legacyPath)
    if ($legacy.Description -cnotin @('Codex Anime Skin - isolated lab', 'Codex Anime Skin - current Codex profile') -or
        !$legacy.WorkingDirectory.StartsWith($versions + '\', [StringComparison]::OrdinalIgnoreCase) -or
        $legacy.Arguments -cnotin @(
            '"' + (Join-Path $legacy.WorkingDirectory 'src\runtime\windows.mjs') + '" --experimental'
            '"' + (Join-Path $legacy.WorkingDirectory 'src\runtime\windows.mjs') + '" --current-profile'
        ) -or (Test-Path -LiteralPath $legacyBackup) -or
        ((Get-Item -LiteralPath $legacyPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Legacy shortcut ownership or backup path is ambiguous.'
    }
}
$files = @(
    'LICENSE', 'ASSETS.md', 'THIRD_PARTY_NOTICES.md', 'SECURITY.md',
    'licenses\Bocchi-Codex-Theme.txt', 'licenses\Codex-Dynamic-Skin.txt', 'docs\windows.md',
    'scripts\check.mjs', 'scripts\check-desktop.mjs',
    'src\adapter\bundle.mjs', 'src\adapter\codex.mjs', 'src\adapter\windows.json',
    'src\renderer\geometry.mjs', 'src\renderer\install.mjs', 'src\renderer\picker.mjs', 'src\renderer\surface.css',
    'src\runtime\host.mjs', 'src\runtime\session.mjs', 'src\runtime\pet.mjs', 'src\runtime\theme.mjs',
    'src\runtime\windows.mjs', 'src\runtime\windows-host.ps1',
    'src\runtime\DesktopLauncher.cs',
    'themes\aobuta\theme.json', 'themes\aobuta\theme.css', 'themes\aobuta\codex-theme.txt'
)
$theme = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $repo 'themes\aobuta\theme.json') | ConvertFrom-Json
foreach ($asset in @($theme.scene.image) + @($theme.ornaments.PSObject.Properties.Value)) {
    if ($asset -cnotmatch '^[a-z0-9-]+\.(png|svg)$') { throw 'Invalid asset name.' }
    $files += 'themes\aobuta\assets\' + $asset
}

function Confirm-InstallFolder([string]$Path) {
    $folder = [IO.Directory]::CreateDirectory($Path)
    if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked directory refused: $Path" }
}

foreach ($folder in @($base, $versions, $install)) { Confirm-InstallFolder $folder }
foreach ($path in @($launcher, $config)) {
    if ((Test-Path -LiteralPath $path) -and
        ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Linked launcher or configuration refused.'
    }
}
if ((Test-Path -LiteralPath $launcher) -and
    [Diagnostics.FileVersionInfo]::GetVersionInfo($launcher).ProductName -cne 'Codex Anime Skin') {
    throw 'Unrecognized application at the launcher path.'
}
if ((Test-Path -LiteralPath $config) -and !(Test-Path -LiteralPath $launcher)) {
    throw 'Unrecognized existing launcher settings.'
}
if ($ReuseLauncher) {
    # An update to just the runtime must leave the active tray process alone.
    $previous = [IO.File]::ReadAllLines($config)
    if ($previous.Count -ne 2 -or $previous[0] -cnotmatch '^\d+\.\d+\.\d+$' -or $previous[1] -ine $node) {
        throw 'Cannot reuse the current launcher configuration.'
    }
    $source = 'src\runtime\DesktopLauncher.cs'
    $oldSource = Join-Path (Join-Path $versions $previous[0]) $source
    if ((Get-FileHash -LiteralPath $oldSource -Algorithm SHA256).Hash -cne
        (Get-FileHash -LiteralPath (Join-Path $repo $source) -Algorithm SHA256).Hash) {
        throw 'Launcher source changed. Use a full install after exiting the tray application.'
    }
}
foreach ($file in $files) {
    $src = Join-Path $repo $file
    $dst = Join-Path $install $file
    $parent = $install
    $segments = $file.Split('\')
    for ($i = 0; $i -lt $segments.Length - 1; $i++) {
        $parent = Join-Path $parent $segments[$i]
        Confirm-InstallFolder $parent
    }
    if (!(Test-Path -LiteralPath $dst)) { [IO.File]::Copy($src, $dst, $false) }
    $item = Get-Item -LiteralPath $dst -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash -cne (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash) {
        throw "Existing installation differs. No files overwritten. $file"
    }
}

# A stable executable path keeps the user's Start pin valid when the runtime is upgraded.
if (!$ReuseLauncher) {
    $stage = Join-Path $base ('build-' + [Guid]::NewGuid().ToString('N') + '.exe')
    & "$repo\scripts\build-launcher.ps1" -OutputPath $stage -IconFile $appIcon
    if (Test-Path -LiteralPath $launcher) {
        [IO.File]::Replace($stage, $launcher, (Join-Path $install 'previous-launcher.exe'))
    } else {
        Move-Item -LiteralPath $stage -Destination $launcher
    }
}
$tempConfig = Join-Path $base ('current-' + [Guid]::NewGuid().ToString('N') + '.tmp')
[IO.File]::WriteAllLines($tempConfig, [string[]]@($version, $node), [Text.UTF8Encoding]::new($false))
if ([IO.File]::Exists($config)) { [IO.File]::Replace($tempConfig, $config, [NullString]::Value) }
else { [IO.File]::Move($tempConfig, $config) }
# --check can only run scripts/check.mjs. It never starts Codex or displays a tray icon.
try {
    $check = Start-Process -FilePath $launcher -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
    if ($check.ExitCode -ne 0) { throw 'Background self-check failed.' }
} catch {
    if ($ReuseLauncher) { [IO.File]::WriteAllLines($config, $previous, [Text.UTF8Encoding]::new($false)) }
    throw
}
foreach ($path in $links) {
    $shortcut = $shell.CreateShortcut($path)
    $shortcut.TargetPath = $launcher
    $shortcut.WorkingDirectory = $base
    $shortcut.Arguments = ''
    # The launcher already embeds the official icon. Store version directories expire.
    $shortcut.IconLocation = $launcher + ',0'
    $shortcut.Description = $description
    $shortcut.WindowStyle = 1
    $shortcut.Save()
    $saved = $shell.CreateShortcut($path)
    if ($saved.TargetPath -ine $launcher -or $saved.Arguments -or
        $saved.WorkingDirectory -ine $base -or $saved.Description -cne $description -or
        $saved.IconLocation -ine $shortcut.IconLocation) { throw 'Shortcut verification failed.' }
}
if ($migrate) { Move-Item -LiteralPath $legacyPath -Destination $legacyBackup }
[pscustomobject]@{ Location = $install; Files = $files.Count; App = $launcher; Shortcuts = $links } | Format-List
