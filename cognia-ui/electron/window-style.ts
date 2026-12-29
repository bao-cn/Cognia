import { execFile } from 'node:child_process'
import { release } from 'node:os'
import path from 'node:path'
import { nativeTheme, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'

const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const build = windows ? Number(release().split('.')[2]) : 0
const legacy = windows && build >= 17134 && build < 22621
const overlay = (dark: boolean) => ({
  height: 36, color: '#00000000', symbolColor: dark ? '#f5f5f5' : '#262626',
})

export function windowStyle(): BrowserWindowConstructorOptions {
  if (mac) return {
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 14 },
    vibrancy: 'sidebar', visualEffectState: 'active', backgroundColor: '#00000000',
  }
  return {
    titleBarStyle: 'hidden', titleBarOverlay: overlay(nativeTheme.shouldUseDarkColors),
    backgroundColor: windows ? '#00000000' : '#fafafa',
    ...(build >= 22621 ? { backgroundMaterial: 'tabbed' } : {}),
    ...(legacy ? { transparent: true } : {}),
  }
}

// Electron's backgroundMaterial starts at Windows 11 22H2. Older Windows
// builds expose the composition policy and the original Mica attribute.
// This fixed helper accepts only the native HWND, never renderer input.
const composition = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CogniaBackdrop {
  [StructLayout(LayoutKind.Sequential)]
  struct Data { public int attribute; public IntPtr data; public int size; }
  [DllImport("user32.dll")]
  static extern bool SetWindowCompositionAttribute(IntPtr window, ref Data data);
  [DllImport("dwmapi.dll")]
  static extern int DwmSetWindowAttribute(IntPtr window, int key, ref int value, int bytes);
  public static bool Apply(IntPtr window, bool mica) {
    int enabled = 1;
    if (mica) return DwmSetWindowAttribute(window, 1029, ref enabled, 4) == 0;
    var buffer = Marshal.AllocHGlobal(16);
    try {
      Marshal.Copy(new int[] {4, 2, 0x40181818, 0}, 0, buffer, 4);
      var data = new Data { attribute = 19, data = buffer, size = 16 };
      return SetWindowCompositionAttribute(window, ref data);
    } finally { Marshal.FreeHGlobal(buffer); }
  }
}
'@
if (![CogniaBackdrop]::Apply([IntPtr]([long]$env:COGNIA_HWND), $env:COGNIA_BACKDROP -eq 'mica')) { exit 1 }
`

export function setupWindowStyle(win: BrowserWindow) {
  if (mac) return
  if (legacy) {
    const handle = win.getNativeWindowHandle()
    const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE()
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const child = execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', composition], {
      windowsHide: true, timeout: 12000,
      env: { ...process.env, COGNIA_HWND: String(hwnd), COGNIA_BACKDROP: build >= 22000 ? 'mica' : 'acrylic' },
    }, error => {
      if (error && !win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#202020' : '#fafafa')
    })
    win.once('closed', () => { if (child.exitCode === null) child.kill() })
  }
}

export function setCaptionTheme(win: BrowserWindow, dark: boolean, preview: boolean, source: Electron.NativeTheme['themeSource']) {
  if (mac) {
    if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source
    win.setWindowButtonVisibility(!preview)
    return
  }
  if (!windows) win.setBackgroundColor(dark ? '#171717' : '#fafafa')
  // Electron treats zero as the default title bar height on Windows and Linux.
  win.setTitleBarOverlay(preview
    ? { height: 1, color: '#00000000', symbolColor: '#00000000' }
    : overlay(dark))
}
