@echo off
cd /d "%~dp0"
echo Starting United Packaging Industries ERP Web Server on http://localhost:8090 ...
start "" "http://localhost:8090"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8090
