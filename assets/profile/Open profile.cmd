@echo off
setlocal
if not defined LOCALAPPDATA exit /b 1
if not exist "%LOCALAPPDATA%\Odyssey\." (
 echo Run Odyssey once to create your profile.
 pause
 exit /b 1
)
start "" "%SystemRoot%\explorer.exe" "%LOCALAPPDATA%\Odyssey"
