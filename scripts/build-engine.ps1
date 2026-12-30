#requires -Version 7.0
# Reproduce the Linux ARM64 compatibility helper on the documented Windows host.
[CmdletBinding()]
param([string]$TargetDir = (Join-Path $PSScriptRoot '../native/target'))

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$target = 'aarch64-unknown-linux-musl'
$version = '1.101.0'
$compiler = rustc -Vv
if ($LASTEXITCODE -or $compiler -notcontains "release: $version" -or
    $compiler -notcontains 'host: x86_64-pc-windows-msvc') {
    throw "Run on Windows x64 with Rust $version (MSVC). See docs/build.md."
}
$chain = rustc --print sysroot
$libs = Join-Path $chain "lib/rustlib/$target"
if (!(Test-Path -LiteralPath $libs -PathType Container)) {
    throw "Run rustup target add $target for the selected toolchain."
}
$pin = [regex]::Match((Get-Content -LiteralPath "$repo/lib/guest.js" -Raw),"'haplink-arm64-v1':'([a-f0-9]{64})'").Groups[1].Value
if (!$pin) { throw 'Missing engine SHA-256 pin' }

$dest = [IO.Path]::GetFullPath($TargetDir)
[IO.Directory]::CreateDirectory($dest) | Out-Null
$dest = (Resolve-Path -LiteralPath $dest).Path
$scratch = Join-Path $dest ('sysroot-' + [guid]::NewGuid().ToString('N'))
$prior = @{}
foreach ($name in 'CARGO_TARGET_DIR','CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER',
    'CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTFLAGS') {
    $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
Push-Location -LiteralPath $repo
try {
    # Keep optional rust-src components and paths out of the target sysroot.
    $rustlib = Join-Path $scratch 'lib/rustlib'
    [IO.Directory]::CreateDirectory($rustlib) | Out-Null
    Copy-Item -LiteralPath $libs -Destination $rustlib -Recurse
    $registry = if ($env:CARGO_HOME) { Join-Path $env:CARGO_HOME 'registry/src' } else { Join-Path $HOME '.cargo/registry/src' }
    $env:CARGO_TARGET_DIR = $dest
    $env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER = 'rust-lld'
    $env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_RUSTFLAGS = $null
    $env:RUSTFLAGS = $null
    $env:CARGO_ENCODED_RUSTFLAGS = @("--sysroot=$scratch",'-C','link-self-contained=yes',
        "--remap-path-prefix=$registry=/rust/crates","--remap-path-prefix=$HOME=/rust/build",
        "--remap-path-prefix=$repo=/src") -join [char]31
    cargo build --manifest-path native/Cargo.toml --locked --release --target $target --no-default-features
    if ($LASTEXITCODE) { throw 'Production build failed' }
    $binary = Join-Path $dest "$target/release/hap-lab"
    $digest = (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($digest -cne $pin) { throw "Engine digest mismatch ($digest). Do not change the pin to silence this error." }
    [PSCustomObject]@{ File = $binary; SHA256 = $digest; Bytes = (Get-Item -LiteralPath $binary).Length }
} finally {
    Pop-Location
    foreach ($name in $prior.Keys) {
        [Environment]::SetEnvironmentVariable($name, $prior[$name], 'Process')
    }
    # Remove only our private, non-linked staging tree. Never clean a user-supplied output directory.
    if ((Test-Path -LiteralPath $scratch -PathType Container) -and
        (Resolve-Path -LiteralPath $scratch).Path -ceq $scratch -and
        (Split-Path $scratch -Parent) -ceq $dest -and
        (Split-Path $scratch -Leaf) -cmatch '^sysroot-[0-9a-f]{32}$' -and
        !((Get-Item -LiteralPath $scratch).Attributes -band [IO.FileAttributes]::ReparsePoint) -and
        !(Get-ChildItem -LiteralPath $scratch -Force -Recurse | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint })) {
        Remove-Item -LiteralPath $scratch -Recurse -Force
    }
}
