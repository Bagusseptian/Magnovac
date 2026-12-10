@echo off
REM Menjalankan Magnovac untuk pengembangan: backend FastAPI (auto-reload) + frontend Vite.
cd /d "%~dp0"
if not exist "backend\.venv\Scripts\python.exe" (
  echo [!] Virtualenv backend belum ada. Jalankan dulu:
  echo     cd backend ^&^& python -m venv .venv ^&^& .venv\Scripts\pip install -r requirements.txt
  pause
  exit /b 1
)
start "Magnovac Backend :8000" cmd /k "cd /d backend && .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"
start "Magnovac Frontend :5173" cmd /k "cd /d frontend && npm run dev"
echo Backend: http://127.0.0.1:8000  ^|  Frontend: http://localhost:5173
