@echo off
rem Lance FILORBE sans installeur (programme Electron officiel, non modifie).
cd /d "%~dp0"
if not exist "out\main\index.js" (
  echo Premiere execution : preparation de l'application, patientez...
  call npm run build
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0." %*
