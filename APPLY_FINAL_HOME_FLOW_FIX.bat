@echo off
setlocal EnableExtensions
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "H=%ROOT%\PATCH_FILES\storefront\src\pages\Home.jsx"
set "C=%ROOT%\PATCH_FILES\storefront\src\style.css"
set "TH=%ROOT%\storefront\src\pages\Home.jsx"
set "TC=%ROOT%\storefront\src\style.css"
title ElectroCom - Final Home Flow Fix

echo.
echo ==========================================================
echo   ElectroCom - Final Home Flow / Recommendation Fix
echo ==========================================================
echo.
echo REPLACES:
echo   storefront\src\pages\Home.jsx
echo   storefront\src\style.css
echo.
echo Fixes:
echo   - Hero, Flash Sale, Recommendations and Catalog flow
necho   - Recommendation list gets its own desktop vertical scroll
necho   - Right rail itself does NOT scroll
necho   - Prevents overlap with Recently Viewed
necho   - Mobile hero is explicitly visible
necho   - Slightly reduces hero height without touching controls
necho.
echo NO BACKUPS will be created.
echo.
if not exist "%H%" (echo ERROR: Missing Home payload.&pause&exit /b 1)
if not exist "%C%" (echo ERROR: Missing CSS payload.&pause&exit /b 1)
if not exist "%TH%" (echo ERROR: Missing target Home.jsx.&pause&exit /b 1)
if not exist "%TC%" (echo ERROR: Missing target style.css.&pause&exit /b 1)
choice /C YN /N /M "Apply final Home flow fix? [Y/N]: "
if errorlevel 2 (echo Cancelled.&pause&exit /b 0)
copy /Y "%H%" "%TH%" >nul || (echo ERROR: Home replacement failed.&pause&exit /b 1)
copy /Y "%C%" "%TC%" >nul || (echo ERROR: CSS replacement failed.&pause&exit /b 1)
echo.
echo Replacement successful.
echo.
echo Recommendation scrolling is now isolated to the recommendation list.
echo The right rail remains sticky without trapping the page.
echo Mobile hero flow is explicit and visible.
echo.
pause
exit /b 0
