@echo off
title SaffronNote — Local Recipe Server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
