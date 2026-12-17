# United Packaging Industries — Smart Factory ERP

Web-based Manufacturing & Stock Automation system built from `United Current Stock.xlsx` and `United entry process.pdf`.

## Quick Start
Double-click `Start-United-ERP.bat` or run in PowerShell:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1 -Port 8090
```
Then open **http://localhost:8090** in your browser.

## Demo Logins (1-Tap buttons also available on Login screen)
- **Owner / Admin**: `owner` / PIN `1234`
- **Production Head**: `prodhead` / PIN `1111`
- **Machine Operators** (`corrugation`, `pasting`, `rotary`, `printing`, `slotting`, `diecutting`, `pinning`, `handgluing`): PIN `2222`
- **Production Assistant**: `assistant` / PIN `3333`
- **Accounts**: `accounts` / PIN `4444`
- **Stock Manager**: `stock` / PIN `5555`

## Files
- `db/schema.sql`: Canonical PostgreSQL DDL schema for cloud migration.
- `data/opening_stock.json`: Extracted opening stock from `United Current Stock.xlsx`.
- `data/erp_db.json`: Live persistent database (auto-created on first run).
- `src/`: C# backend server, stock engine, `.xlsx` exporter, and AI Bill parser.
- `web/`: Responsive Mobile + Desktop Web App UI.
- `server.ps1` / `Start-United-ERP.bat`: Zero-install PowerShell + .NET launcher.
