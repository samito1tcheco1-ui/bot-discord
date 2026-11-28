@echo off
chcp 65001 >nul
title Injetar Task Manager Hider
echo ==============================================
echo   Task Manager Hider - Injecao rapida
echo ==============================================
echo.
echo Este .bat injeta a DLL no Gerenciador de Tarefas.
echo Execute como Administrador se falhar.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Injetar.ps1"
echo.
pause
