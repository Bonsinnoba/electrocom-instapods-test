@echo off
setlocal EnableExtensions
 title ElectroCom - Compact Flash Sale and Hero Refinement
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "P=%ROOT%\PATCH_FILES"
set "T=%ROOT%\storefront\src"
echo.
echo ==========================================================
echo   ElectroCom - Compact Flash Sale + Hero Refinement
echo ==========================================================
echo.
echo REPLACES:
echo   storefront\src\components\FlashSaleBanner.jsx
echo   storefront\src\style.css
echo.
echo Changes:
echo   - More compact Flash Sale banner
echo   - Explore Now / Shop Now opposite each other
echo   - Same button layout on mobile
echo   - Slightly shorter hero slider
echo   - Hero controls are not modified
echo.
echo NO BACKUPS will be created.
echo.
if not exist "%P%\storefront\src\components\FlashSaleBanner.jsx" (echo ERROR: Missing FlashSaleBanner payload.& pause & exit /b 1)
if not exist "%P%\storefront\src\style.css" (echo ERROR: Missing style.css payload.& pause & exit /b 1)
if not exist "%T%\components\FlashSaleBanner.jsx" (echo ERROR: Target FlashSaleBanner.jsx not found.& pause & exit /b 1)
if not exist "%T%\style.css" (echo ERROR: Target style.css not found.& pause & exit /b 1)
choice /C YN /N /M "Apply compact Flash Sale and hero refinement? [Y/N]: "
if errorlevel 2 (echo.& echo Cancelled. Nothing was changed.& pause& exit /b 0)
copy /Y "%P%\storefront\src\components\FlashSaleBanner.jsx" "%T%\components\FlashSaleBanner.jsx" >nul
if errorlevel 1 (echo ERROR: FlashSaleBanner.jsx replacement failed.& pause& exit /b 1)
copy /Y "%P%\storefront\src\style.css" "%T%\style.css" >nul
if errorlevel 1 (echo ERROR: style.css replacement failed.& pause& exit /b 1)
echo.
echo Replacement successful.
echo.
echo No backups created.
echo.
pause
exit /b 0
