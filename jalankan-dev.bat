@echo off
REM Menjalankan Magnovac untuk pengembangan: backend FastAPI (auto-reload) + frontend Vite.
cd /d "%~dp0"
if not exist "backend\.venv\Scripts\python.exe" (
  echo [!] Virtualenv backend belum ada. Jalankan dulu:
  echo     cd backend ^&^& python -m venv .venv ^&^& .venv\Scripts\pip install -r requirements.txt
  pause
  exit /b 1
)
REM Hentikan server lama yang masih memakai port 8000 (backend) dan 5173 (frontend),
REM termasuk yang terikat di 127.0.0.1 maupun 0.0.0.0, agar tidak ada dua backend berjalan bersamaan.
echo Menghentikan server lama di port 8000 dan 5173 (jika ada)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 8000,5173 } | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Write-Host (\"  - menghentikan PID \" + $_ + \" beserta anak prosesnya\"); taskkill /T /F /PID $_ 2>$null | Out-Null }"
REM uvicorn --reload menjalankan worker terpisah yang ikut memegang port 8000. Bila induknya mati duluan,
REM worker itu tertinggal dan tetap menjawab request dengan pengaturan .env lama. Hentikan worker yatim tersebut.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ids = (Get-CimInstance Win32_Process).ProcessId; Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -match 'multiprocessing.spawn' -and ($ids -notcontains $_.ParentProcessId) } | ForEach-Object { Write-Host (\"  - menghentikan worker backend lama PID \" + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 2 /nobreak >nul
start "Magnovac Backend :8000" cmd /k "cd /d backend && .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app --timeout-graceful-shutdown 3"
start "Magnovac Frontend :5173" cmd /k "cd /d frontend && npm run dev"
echo.
echo Backend : http://127.0.0.1:8000/api/health  (harus berisi "api_version":"2.3")
echo Frontend: http://localhost:5173
