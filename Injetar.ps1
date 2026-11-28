# Injetar.ps1 - Injeta a DLL no Task Manager (taskmgr.exe)
# Uso: .\Injetar.ps1 [-Dll "caminho\TaskManagerHack.dll"]
# Execute como Administrador.

param(
  [string]$Dll = ""
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not $Dll) {
  $candidatos = @(
    (Join-Path $root 'x64\Release\TaskManagerHack.dll'),
    (Join-Path $root 'x64\Debug\TaskManagerHack.dll'),
    (Join-Path $root 'Release\TaskManagerHack.dll'),
    (Join-Path $root 'Debug\TaskManagerHack.dll'),
    (Join-Path $root 'TaskManagerHack\x64\Release\TaskManagerHack.dll'),
    (Join-Path $root 'TaskManagerHack\x64\Debug\TaskManagerHack.dll')
  )
  $Dll = $candidatos | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

if (-not $Dll -or -not (Test-Path -LiteralPath $Dll)) {
  Write-Host "ERRO: DLL nao encontrada." -ForegroundColor Red
  Write-Host "Compile o projeto no Visual Studio (x64/Release) ou passe o caminho:"
  Write-Host '  .\Injetar.ps1 -Dll "C:\caminho\TaskManagerHack.dll"'
  exit 1
}

$Dll = (Resolve-Path -LiteralPath $Dll).Path

$tm = Get-Process -Name Taskmgr -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $tm) {
  Write-Host "Task Manager nao esta aberto. Abrindo..."
  Start-Process taskmgr.exe
  Start-Sleep -Seconds 2
  $tm = Get-Process -Name Taskmgr -ErrorAction SilentlyContinue | Select-Object -First 1
}

if (-not $tm) {
  Write-Host "ERRO: Nao consegui encontrar/iniciar o Task Manager." -ForegroundColor Red
  exit 1
}

Write-Host "Task Manager PID: $($tm.Id)"
Write-Host "DLL: $Dll"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class Injector {
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr VirtualAllocEx(IntPtr h, IntPtr addr, UIntPtr size, uint type, uint protect);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool WriteProcessMemory(IntPtr h, IntPtr addr, byte[] buf, UIntPtr size, out UIntPtr written);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr GetProcAddress(IntPtr hModule, string procName);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr GetModuleHandle(string name);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr CreateRemoteThread(IntPtr h, IntPtr attr, UIntPtr stack, IntPtr start, IntPtr param, uint flags, out uint tid);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern uint WaitForSingleObject(IntPtr h, uint ms);

    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool CloseHandle(IntPtr h);
}
'@

$PROCESS_ALL_ACCESS = 0x1F0FFF
$MEM_COMMIT_RESERVE = 0x3000
$PAGE_READWRITE = 0x04

$hProc = [Injector]::OpenProcess($PROCESS_ALL_ACCESS, $false, $tm.Id)
if ($hProc -eq [IntPtr]::Zero) { throw "OpenProcess falhou. Execute como Administrador. Erro: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

try {
  $bytes = [System.Text.Encoding]::Unicode.GetBytes($Dll + "`0")
  $size = [UIntPtr]::new([uint32]$bytes.Length)
  $remote = [Injector]::VirtualAllocEx($hProc, [IntPtr]::Zero, $size, $MEM_COMMIT_RESERVE, $PAGE_READWRITE)
  if ($remote -eq [IntPtr]::Zero) { throw "VirtualAllocEx falhou. Erro: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

  $written = [UIntPtr]::Zero
  $ok = [Injector]::WriteProcessMemory($hProc, $remote, $bytes, $size, [ref]$written)
  if (-not $ok) { throw "WriteProcessMemory falhou. Erro: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

  $k32 = [Injector]::GetModuleHandle("kernel32.dll")
  $loadLib = [Injector]::GetProcAddress($k32, "LoadLibraryW")
  if ($loadLib -eq [IntPtr]::Zero) { throw "GetProcAddress(LoadLibraryW) falhou." }

  $tid = 0
  $hThread = [Injector]::CreateRemoteThread($hProc, [IntPtr]::Zero, [UIntPtr]::Zero, $loadLib, $remote, 0, [ref]$tid)
  if ($hThread -eq [IntPtr]::Zero) { throw "CreateRemoteThread falhou. Erro: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }

  [void][Injector]::WaitForSingleObject($hThread, 5000)
  [void][Injector]::CloseHandle($hThread)

  Write-Host "DLL injetada. Uma janela de console deve abrir pedindo o nome do processo a esconder." -ForegroundColor Green
  Write-Host "Digite o nome (ex: notepad.exe) e Enter. Digite 'q' para desinjetar/sair."
}
finally {
  [void][Injector]::CloseHandle($hProc)
}
