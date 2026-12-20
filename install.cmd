@echo off
rem Double-click friendly: asks for anything not given. Example: install.cmd -TvIp 192.168.50.82 -CertDir C:\certs
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
pause
