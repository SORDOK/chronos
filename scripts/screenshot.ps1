[CmdletBinding()]
param(
    [switch]$NoBuild
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root "src-tauri\target\debug\chronos.exe"
$outDir = Join-Path $root "docs\screenshots"
$out = Join-Path $outDir "latest.png"

if (-not (Test-Path $exe)) {
    if ($NoBuild) {
        throw "chronos.exe not found. Run: npm run tauri build -- --debug --no-bundle"
    }

    Write-Host "chronos.exe not found, building debug bundle..."
    Push-Location $root
    try {
        & npm.cmd run tauri build -- --debug --no-bundle
        if ($LASTEXITCODE -ne 0) {
            throw "tauri build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

New-Item -ItemType Directory -Force $outDir | Out-Null
Add-Type -AssemblyName System.Drawing

if (-not ("ChronosScreenshot.Win32" -as [type])) {
    Add-Type @"
using System;
using System.Runtime.InteropServices;

namespace ChronosScreenshot {
    public static class Win32 {
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    }
}
"@
}

$process = $null
try {
    $process = Start-Process -FilePath $exe -PassThru
    $hwnd = [IntPtr]::Zero

    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        $process.Refresh()
        if ($process.MainWindowHandle -ne 0) {
            $hwnd = $process.MainWindowHandle
            break
        }
    }

    if ($hwnd -eq [IntPtr]::Zero) {
        throw "chronos window did not appear"
    }

    [ChronosScreenshot.Win32]::ShowWindow($hwnd, 9) | Out-Null
    [ChronosScreenshot.Win32]::SetForegroundWindow($hwnd) | Out-Null
    Start-Sleep -Milliseconds 1500

    $rect = [ChronosScreenshot.Win32+RECT]::new()
    [ChronosScreenshot.Win32]::GetWindowRect($hwnd, [ref]$rect) | Out-Null

    $cropX = 6
    $cropY = 2
    $width = ($rect.Right - $rect.Left) - (2 * $cropX)
    $height = ($rect.Bottom - $rect.Top) - (2 * $cropY)

    if ($width -le 0 -or $height -le 0) {
        throw "invalid window size"
    }

    $bmp = New-Object System.Drawing.Bitmap($width, $height)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($bmp)
        try {
            $graphics.CopyFromScreen(
                $rect.Left + $cropX,
                $rect.Top + $cropY,
                0,
                0,
                $bmp.Size
            )
        } finally {
            $graphics.Dispose()
        }

        $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $bmp.Dispose()
    }

    Write-Host "saved: $out"
} finally {
    if ($process -and -not $process.HasExited) {
        Stop-Process -Id $process.Id -Force
    }
}
