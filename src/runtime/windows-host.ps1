# Windows PowerShell 5.1. Store-package checks adapted from Bocchi / Codex Dynamic Skin.
# See licenses/. No startup registration, profile copying, process termination or file patching.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Discover', 'Launch', 'Verify', 'Complete')]
    [string]$Action,
    [string]$ExpectedRoot,
    [ValidatePattern('^[a-f0-9]{32}$')][string]$RequestId
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)


# Re-check the registered Store version on discovery, activation and handoff.
# The Node preflight additionally verifies the app release line and UI markers.
function Test-AnimeSkinStoreVersion([string]$Version, [string]$Minimum) {
    $current = $null
    if (![version]::TryParse($Version, [ref]$current) -or $current.Revision -lt 0 -or
        $current.ToString() -cne $Version) { return $false }
    $baseline = [version]$Minimum
    return $current.Major -eq $baseline.Major -and $current -ge $baseline -and
        $current.Minor -le 65535 -and $current.Build -le 65535 -and $current.Revision -le 65535
}

function Get-AnimeSkinPackage {
    $packages = @(Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction Stop)
    if ($packages.Count -ne 1) { throw 'Expected exactly one registered OpenAI.Codex package.' }
    $app = $packages[0]
    $target = Get-Content -LiteralPath "$PSScriptRoot\..\adapter\windows.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($app.PackageFamilyName -cne 'OpenAI.Codex_2p2nqsd0c76g0' -or
        $app.SignatureKind -ne 'Store' -or $app.IsDevelopmentMode -or
        [string]$app.Architecture -ine 'X64' -or
        !(Test-AnimeSkinStoreVersion ([string]$app.Version) $target.packageVersion)) {
        throw 'Unsupported Store package, version or architecture. No client was started.'
    }
    $root = [IO.Path]::GetFullPath($app.InstallLocation)
    $exe = Join-Path $root 'app\ChatGPT.exe'
    $manifest = Get-AppxPackageManifest -Package $app.PackageFullName
    $entry = @($manifest.Package.Applications.Application | Where-Object {
        $_.Id -ceq 'App' -and ([string]$_.Executable).Replace('/', '\') -ieq 'app\ChatGPT.exe'
    })
    if ($entry.Count -ne 1 -or !(Test-Path -LiteralPath $exe -PathType Leaf)) {
        throw 'Unexpected registered application.'
    }
    # Direct execution in WindowsApps can fail with Access Denied.
    $aliases = @($entry[0].SelectNodes(".//*[local-name()='ExecutionAlias']") |
        Where-Object { $_.Alias -ceq 'chatgpt-desktop.exe' })
    $appAlias = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Microsoft\WindowsApps\OpenAI.Codex_2p2nqsd0c76g0\chatgpt-desktop.exe'
    if ($aliases.Count -ne 1 -or !(Test-Path -LiteralPath $appAlias -PathType Leaf)) {
        throw 'Missing registered ChatGPT desktop alias.'
    }
    $aliasFile = Get-Item -LiteralPath $appAlias -Force
    if ($aliasFile.Length -ne 0 -or !($aliasFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unexpected application alias.'
    }
    return [pscustomobject]@{ root = $root; exe = $exe; appAlias = $appAlias; version = [string]$app.Version }
}

function Test-AnimeSkinClientRunning {
    # Include tray-only instances and processes still shutting down. No command lines needed.
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    $clients = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId -ErrorAction Stop -Filter (
        "Name = 'ChatGPT.exe' AND SessionId = $session"
    ))
    return $clients.Count -gt 0
}

function New-AnimeSkinStartInfo([object]$Package, [ValidateRange(1024,65535)][int]$Port) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.UseShellExecute = $false
    $start.FileName = $Package.appAlias
    $start.WorkingDirectory = [Environment]::GetFolderPath('UserProfile')
    $start.Arguments = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + $Port
    # Let the Store app resolve its normal paths. Discard session-specific agent and
    # shell overrides, while preserving any desktop-wide profile settings.
    foreach ($name in @($start.EnvironmentVariables.Keys)) {
        if ($name -match '^(CODEX_|ELECTRON_|NODE_OPTIONS$|NODE_CHANNEL_FD$)') {
            $start.EnvironmentVariables.Remove($name)
        }
    }
    foreach ($name in @('CODEX_ELECTRON_USER_DATA_PATH', 'CODEX_HOME', 'CODEX_SQLITE_HOME')) {
        $value = [Environment]::GetEnvironmentVariable($name, 'User')
        if (!$value) { $value = [Environment]::GetEnvironmentVariable($name, 'Machine') }
        if ($value) { $start.EnvironmentVariables[$name] = $value }
    }
    return $start
}

function Get-AnimeSkinReceiptPath {
    $base = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CodexAnimeSkin'
    $dir = [IO.Directory]::CreateDirectory($base)
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked receipt directory.' }
    $path = Join-Path $base 'pending-launch.json'
    if ((Test-Path -LiteralPath $path) -and
        ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Linked receipt file.'
    }
    return $path
}

function Confirm-AnimeSkinOwner([object]$Package, [object]$Proc, [int]$Port) {
    if (!$Proc -or $Proc.ExecutablePath -ine $Package.exe -or
        $Proc.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId -or
        $Port -lt 1024 -or $Port -gt 65535) { throw 'Unexpected application owner.' }
    $aliasPattern = [regex]::Escape($Package.appAlias)
    $command = '^(?:"' + $aliasPattern + '"|' + $aliasPattern +
        ')\s+--remote-debugging-address=127\.0\.0\.1\s+--remote-debugging-port=' + $Port + '\s*$'
    if ($Proc.CommandLine -notmatch $command) { throw 'Unexpected application arguments.' }
    $ports = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop)
    if ($ports.Count -ne 1 -or $ports[0].LocalAddress -cne '127.0.0.1' -or
        $ports[0].OwningProcess -ne $Proc.ProcessId) { throw 'Unexpected listener.' }
}

# No port, endpoint, command line or user data on disk. The handoff is short-lived
# and is consumed when the renderer reports its first state.
function Save-AnimeSkinReceipt([object]$Proc, [string]$Id) {
    if ($Id -cnotmatch '^[a-f0-9]{32}$') { throw 'Invalid launch ID.' }
    $path = Get-AnimeSkinReceiptPath
    $body = [pscustomobject]@{
        id = $Id
        owner = [int]$Proc.ProcessId
        birth = $Proc.CreationDate.ToUniversalTime().Ticks.ToString()
    } | ConvertTo-Json -Compress
    $temp = $path + '.' + $Id
    $file = [IO.File]::Open($temp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $bytes = [Text.Encoding]::ASCII.GetBytes($body)
        $file.Write($bytes, 0, $bytes.Length)
    } finally { $file.Dispose() }
    # PowerShell 5.1 converts $null to an empty path for String parameters.
    if ([IO.File]::Exists($path)) { [IO.File]::Replace($temp, $path, [NullString]::Value) }
    else { [IO.File]::Move($temp, $path) }
}

function Read-AnimeSkinReceipt([string]$Id) {
    $path = Get-AnimeSkinReceiptPath
    if (![IO.File]::Exists($path)) { throw 'CODEX_ALREADY_RUNNING' }
    $info = Get-Item -LiteralPath $path -Force
    $age = ([DateTime]::UtcNow - $info.LastWriteTimeUtc).TotalSeconds
    if ($age -lt 0 -or $age -gt 300 -or $info.Length -gt 256) { throw 'CODEX_ALREADY_RUNNING' }
    $receipt = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    if ($receipt.id -cnotmatch '^[a-f0-9]{32}$' -or ($Id -and $receipt.id -cne $Id) -or
        $receipt.owner -isnot [int] -or $receipt.owner -lt 1 -or
        $receipt.birth -cnotmatch '^\d{18}$') { throw 'Invalid launch receipt.' }
    return $receipt
}

function Get-AnimeSkinHandoff([object]$Package, [string]$Id) {
    $receipt = Read-AnimeSkinReceipt -Id $Id
    $proc = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $($receipt.owner)"
    if (!$proc -or $proc.CreationDate.ToUniversalTime().Ticks.ToString() -cne $receipt.birth -or
        $proc.CommandLine -notmatch '--remote-debugging-port=(\d+)\s*$') { throw 'CODEX_ALREADY_RUNNING' }
    $port = [int]$Matches[1]
    Confirm-AnimeSkinOwner -Package $Package -Proc $proc -Port $port
    return [pscustomobject]@{ port = $port; owner = $receipt.owner; id = $receipt.id }
}

# Windows may register a staged Store update on activation of the execution alias.
# Never accept a different executable solely on the basis of its process name.
function Resolve-AnimeSkinActivation([object]$Package, [object]$Proc) {
    if ($Proc.ExecutablePath -ieq $Package.exe) { return $Package }
    $current = Get-AnimeSkinPackage
    if ($current.appAlias -ine $Package.appAlias -or [version]$current.version -le [version]$Package.version -or
        $Proc.ExecutablePath -ine $current.exe) { throw 'Unexpected package change during activation.' }
    return $current
}

function Invoke-AnimeSkinLaunch([object]$Package) {
    if (!$RequestId) { throw 'Launch ID required.' }
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        $port = $listener.LocalEndpoint.Port
        $start = New-AnimeSkinStartInfo -Package $Package -Port $port
    } finally { $listener.Stop() }

    $started = [DateTime]::UtcNow.AddSeconds(-1)
    $child = [Diagnostics.Process]::Start($start)
    try { $ownerId = $child.Id } finally { $child.Dispose() }
    if ($ownerId -le 0) { throw 'Activation failed.' }
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    while ([DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 400
        $ports = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
        if (!$ports.Count) { continue }
        $proc = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $ownerId"
        if (!$proc -or $proc.CreationDate.ToUniversalTime() -lt $started) {
            throw 'Unverified application instance.'
        }
        $activated = Resolve-AnimeSkinActivation -Package $Package -Proc $proc
        Confirm-AnimeSkinOwner -Package $activated -Proc $proc -Port $port
        Save-AnimeSkinReceipt -Proc $proc -Id $RequestId
        return
    }
    throw 'No verified listener. If Codex opened, exit it from the tray when safe.'
}

function Start-AnimeSkinWindow([object]$Package) {
    if (!$ExpectedRoot -or $ExpectedRoot -ine $Package.root) { throw 'Store package changed.' }
    # Serialize double clicks until the official process is visible to other launchers.
    $gate = [Threading.Mutex]::new($false, 'Local\CodexAnimeSkin.CurrentProfile')
    $held = $false
    try {
        try { $held = $gate.WaitOne(0) } catch [Threading.AbandonedMutexException] { $held = $true }
        if (!$held -or (Test-AnimeSkinClientRunning)) { throw 'CODEX_ALREADY_RUNNING' }
        Invoke-AnimeSkinLaunch -Package $Package
    } finally {
        if ($held) { $gate.ReleaseMutex() }
        $gate.Dispose()
    }
}

# Allow offline tests to exercise the launch policy with a stubbed process boundary.
if ($MyInvocation.InvocationName -eq '.') { return }
$package = Get-AnimeSkinPackage
if ($Action -eq 'Discover') {
    $package | Add-Member -NotePropertyName running -NotePropertyValue (Test-AnimeSkinClientRunning)
    $package | ConvertTo-Json -Compress
} else {
    if (!$ExpectedRoot -or $ExpectedRoot -ine $package.root) { throw 'Store package changed.' }
    try {
        switch ($Action) {
            'Launch' { Start-AnimeSkinWindow -Package $package }
            'Verify' { Get-AnimeSkinHandoff -Package $package -Id $RequestId | ConvertTo-Json -Compress }
            'Complete' {
                if (!$RequestId) { throw 'Launch ID required.' }
                $null = Read-AnimeSkinReceipt -Id $RequestId
                Remove-Item -LiteralPath (Get-AnimeSkinReceiptPath) -ErrorAction Stop
            }
        }
    } catch {
        if ($_.Exception.Message -ceq 'CODEX_ALREADY_RUNNING') { exit 23 }
        throw
    }
}
