@echo off
chcp 65001 >nul
rem Validation automatique de MON ESPACE : pilote l'application reelle (des fenetres vont s'ouvrir et se fermer seules).
cd /d "%~dp0"
echo Preparation...
call npm run build >nul 2>&1
echo Validation en cours (environ 4 a 6 minutes). Ne touchez pas aux fenetres MON ESPACE qui s'ouvrent.
node tests\validation\run.mjs
echo.
echo Rapport : RAPPORT_VALIDATION_V1.md
start notepad "%~dp0RAPPORT_VALIDATION_V1.md"
pause
