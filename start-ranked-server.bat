@echo off
cd /d "%~dp0"
set "GOOGLE_APPLICATION_CREDENTIALS=%~dp0key.json"
set "FIREBASE_DATABASE_URL=https://pokemonchampionsguide-df4c3-default-rtdb.asia-southeast1.firebasedatabase.app"
if not exist node_modules\firebase-admin call npm i --no-save firebase-admin
:run
node server\worker.js
echo Ranked worker stopped, restarting in 5 seconds (close this window to quit)
timeout /t 5 >nul
goto run
