@echo off
rem Start-SeqEditor.cmd - Copies SeqEditor-portable.exe from a shared/network folder
rem into %LOCALAPPDATA%\SeqEditor-Local and launches the local copy so nobody holds
rem a file lock on the shared executable while SeqEditor is running.
rem Searches app\SeqEditor-portable.exe, bin\SeqEditor-portable.exe, or the same folder.
setlocal EnableExtensions

set "SRC_DIR=%~dp0"
set "LOCAL_DIR=%LOCALAPPDATA%\SeqEditor-Local"
if not exist "%LOCAL_DIR%" mkdir "%LOCAL_DIR%" >nul 2>&1

call :find_src
if defined SRC goto :have_src
rem Shared exe may be in the middle of being replaced; retry briefly, then fall back to latest local copy.
ping -n 3 127.0.0.1 >nul
call :find_src
if not defined SRC goto :fallback_local

:have_src
for %%I in ("%SRC%") do set "SIZE=%%~zI"
for %%I in ("%SRC%") do set "MTIME=%%~tI"

set "STAMP=%SIZE%_%MTIME%"
set "STAMP=%STAMP::=-%"
set "STAMP=%STAMP:/=-%"
set "STAMP=%STAMP:.=-%"
set "STAMP=%STAMP:,=-%"
set "STAMP=%STAMP: =_%"
set "TARGET_NAME=SeqEditor-portable_%STAMP%.exe"
set "TARGET=%LOCAL_DIR%\%TARGET_NAME%"
set "TMP=%TARGET%.tmp.%RANDOM%"

if exist "%TARGET%" goto :cleanup_and_launch

echo Updating local copy of SeqEditor...
copy /Y /B "%SRC%" "%TMP%" >nul
if errorlevel 1 goto :copy_failed
move /Y "%TMP%" "%TARGET%" >nul
if exist "%TARGET%" goto :cleanup_and_launch
goto :copy_failed

:copy_failed
del /F /Q "%TMP%" >nul 2>&1
if exist "%TARGET%" goto :cleanup_and_launch
goto :fallback_local

:cleanup_and_launch
rem Clean up closed older local copies so %LOCALAPPDATA% does not accumulate old builds.
for %%F in ("%LOCAL_DIR%\SeqEditor-portable_*.exe") do if /I not "%%~nxF"=="%TARGET_NAME%" del /F /Q "%%~fF" >nul 2>&1

start "" "%TARGET%" %*
exit /b 0

:find_src
set "SRC="
if exist "%SRC_DIR%app\SeqEditor-portable.exe" set "SRC=%SRC_DIR%app\SeqEditor-portable.exe" & exit /b 0
if exist "%SRC_DIR%bin\SeqEditor-portable.exe" set "SRC=%SRC_DIR%bin\SeqEditor-portable.exe" & exit /b 0
if exist "%SRC_DIR%SeqEditor-portable.exe" set "SRC=%SRC_DIR%SeqEditor-portable.exe" & exit /b 0
exit /b 0

:fallback_local
set "LATEST="
for /F "delims=" %%F in ('dir /B /O-D "%LOCAL_DIR%\SeqEditor-portable_*.exe" 2^>nul') do if not defined LATEST set "LATEST=%LOCAL_DIR%\%%F"
if not defined LATEST goto :not_found
start "" "%LATEST%" %*
exit /b 0

:not_found
echo SeqEditor-portable.exe was not found in:
echo   %SRC_DIR%app\SeqEditor-portable.exe
echo   %SRC_DIR%bin\SeqEditor-portable.exe
echo   %SRC_DIR%SeqEditor-portable.exe
echo Place SeqEditor-portable.exe in an "app" subfolder next to Start-SeqEditor.cmd and try again.
pause
exit /b 1
