# Offline policy test. Replace process discovery and activation before invoking the guard.
$ErrorActionPreference = 'Stop'
$ExpectedRoot = 'offline-test'
. "$PSScriptRoot\..\src\runtime\windows-host.ps1" -Action Discover -ExpectedRoot $ExpectedRoot
# Updates within the same major release may be considered for the separate UI checks.
$minimum = '26.1212.4238.0'
foreach ($version in @($minimum, '26.1212.4238.1', '26.1212.4239.0', '26.1213.1.0')) {
    if (!(Test-AnimeSkinStoreVersion $version $minimum)) { throw "Valid update rejected: $version" }
}
foreach ($version in @('26.1212.4237.0', '26.1211.65535.0', '27.1.1.0', '26.1212.4238',
    '26.1213.1.0-beta', '026.1213.1.0', '26.1212.65536.0', '', '26.1212.4238.0 ')) {
    if (Test-AnimeSkinStoreVersion $version $minimum) { throw "Invalid update accepted: $version" }
}
$package = [pscustomobject]@{root = $ExpectedRoot; appAlias = 'offline-test.exe'}
$script:busy = $true
$script:launches = 0
function Test-AnimeSkinClientRunning { return $script:busy }
function Invoke-AnimeSkinLaunch([object]$Package) { $script:launches++ }

try {
    Start-AnimeSkinWindow -Package $package
    throw 'Existing instance was not blocked.'
} catch {
    if ($_.Exception.Message -cne 'CODEX_ALREADY_RUNNING') { throw }
}
if ($script:launches -ne 0) { throw 'Activation attempted while busy.' }
$script:busy = $false
try {
    Start-AnimeSkinWindow -Package ([pscustomobject]@{root = 'changed'})
    throw 'Unexpected package accepted.'
} catch {
    if ($_.Exception.Message -cne 'Store package changed.') { throw }
}
Start-AnimeSkinWindow -Package $package
if ($script:launches -ne 1) { throw 'Expected one simulated launch.' }

# The registered package can advance when the first activation applies a deferred update.
$oldPackage = [pscustomobject]@{exe='old.exe'; appAlias='registered'; version='26.1212.5555.0'}
$script:registered = [pscustomobject]@{exe='new.exe'; appAlias='registered'; version='26.1215.2850.0'}
function Get-AnimeSkinPackage { return $script:registered }
$started = [pscustomobject]@{ExecutablePath='new.exe'}
if ((Resolve-AnimeSkinActivation $oldPackage $started).exe -ne 'new.exe') { throw 'Deferred update rejected.' }
foreach ($bad in @(
    @{exe='unrelated.exe'; appAlias='registered'; version='26.1215.2850.0'}
    @{exe='new.exe'; appAlias='other'; version='26.1215.2850.0'}
    @{exe='new.exe'; appAlias='registered'; version='26.1212.4238.0'}
)) {
    $script:registered = [pscustomobject]$bad
    try { $null = Resolve-AnimeSkinActivation $oldPackage $started }
    catch { if ($_.Exception.Message -eq 'Unexpected package change during activation.') { continue }; throw }
    throw 'Unsafe package change accepted.'
}

$names = @('CODEX_ELECTRON_USER_DATA_PATH', 'CODEX_HOME', 'CODEX_SQLITE_HOME')
foreach ($name in $names) {
    [Environment]::SetEnvironmentVariable($name, 'process-only-stub', 'Process')
}
$env:CODEX_THREAD_ID = 'process-only-stub'
$info = New-AnimeSkinStartInfo -Package $package -Port 39120
if ($info.FileName -cne $package.appAlias -or $info.UseShellExecute -or
    $info.Arguments -cne '--remote-debugging-address=127.0.0.1 --remote-debugging-port=39120') {
    throw 'Unexpected desktop command.'
}
if ($info.EnvironmentVariables.ContainsKey('CODEX_THREAD_ID')) { throw 'Task environment leaked.' }
foreach ($name in $names) {
    $expected = [Environment]::GetEnvironmentVariable($name, 'User')
    if (!$expected) { $expected = [Environment]::GetEnvironmentVariable($name, 'Machine') }
    if ($info.EnvironmentVariables[$name] -cne $expected) { throw "Wrong profile setting: $name" }
}

# A retry must use the same local process, creation time, arguments and listener.
$script:receiptRoot = Join-Path $PSScriptRoot ('..\build\receipt-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($script:receiptRoot)
function Get-AnimeSkinReceiptPath { return Join-Path $script:receiptRoot 'pending-launch.json' }
$package = [pscustomobject]@{ exe = 'test.exe'; appAlias = 'test-alias.exe' }
$script:processInfo = [pscustomobject]@{
    ProcessId = 12345
    CreationDate = [DateTime]::Now
    SessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId
    ExecutablePath = $package.exe
    CommandLine = 'test-alias.exe --remote-debugging-address=127.0.0.1 --remote-debugging-port=30123'
}
function Get-CimInstance { return $script:processInfo }
$script:listener = [pscustomobject]@{ LocalAddress = '127.0.0.1'; OwningProcess = 12345 }
function Get-NetTCPConnection { return $script:listener }
function Confirm-RetryDenied([string]$Id) {
    try { $null = Get-AnimeSkinHandoff $package $Id } catch { return }
    throw 'Unexpected retry authorized.'
}
$id = 'a' * 32
Confirm-RetryDenied $id
Save-AnimeSkinReceipt $script:processInfo ('b' * 32)
Save-AnimeSkinReceipt $script:processInfo $id
if ((Get-AnimeSkinHandoff $package $id).port -ne 30123) { throw 'Valid receipt refused.' }
Confirm-RetryDenied ('c' * 32)
$script:listener.LocalAddress = '0.0.0.0'
Confirm-RetryDenied $id
$script:listener.LocalAddress = '127.0.0.1'
$script:listener.OwningProcess++
Confirm-RetryDenied $id
$script:listener.OwningProcess--
$script:processInfo.CreationDate = $script:processInfo.CreationDate.AddSeconds(1)
Confirm-RetryDenied $id
$script:processInfo.CreationDate = $script:processInfo.CreationDate.AddSeconds(-1)
$script:processInfo.CommandLine += ' --user-data-dir=test'
Confirm-RetryDenied $id
$script:processInfo.CommandLine = $script:processInfo.CommandLine.Replace(' --user-data-dir=test', '')
[IO.File]::SetLastWriteTimeUtc((Get-AnimeSkinReceiptPath), [DateTime]::UtcNow.AddMinutes(-6))
Confirm-RetryDenied $id
