# Build a local Windows GUI entry. Only source code is shipped in the repository.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$OutputPath,
    [string]$IconFile
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$compiler = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Requires the .NET Framework 4 x64 compiler.' }
if (Test-Path -LiteralPath $OutputPath) { throw 'Refusing to overwrite existing build output.' }
$source = Join-Path $PSScriptRoot '..\src\runtime\DesktopLauncher.cs'
$options = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
    '/warnaserror+', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll', "/out:$OutputPath")
if ($IconFile) { $options += "/win32icon:$IconFile" }
& $compiler @options $source
if ($LASTEXITCODE -or !(Test-Path -LiteralPath $OutputPath -PathType Leaf)) { throw 'Launcher build failed.' }
