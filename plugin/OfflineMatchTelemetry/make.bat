@echo off
rem SPDX-License-Identifier: LicenseRef-MITNC-1.1
rem Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE

rem ----------------------------------------------------------
rem  Locate dotnet.exe
rem ----------------------------------------------------------
set "DOTNET="
set "PROJECT=%~dp0OfflineMatchTelemetry.csproj"
where dotnet >nul 2>nul
if %errorlevel% equ 0 set "DOTNET=dotnet"

if "%DOTNET%"=="" if exist "C:\Program Files\dotnet\dotnet.exe" (
    set "DOTNET=C:\Program Files\dotnet\dotnet.exe"
)

if "%DOTNET%"=="" (
    echo [ERROR] dotnet not found.
    echo   Check: C:\Program Files\dotnet\dotnet.exe
    exit /b 1
)

rem ----------------------------------------------------------
rem  Targets
rem ----------------------------------------------------------
if "%1"==""        goto :help
if /I "%1"=="help"    goto :help
if /I "%1"=="build"   goto :build
if /I "%1"=="publish" goto :publish
if /I "%1"=="release" goto :publish
if /I "%1"=="package" goto :package
if /I "%1"=="clean"   goto :clean
if /I "%1"=="restore" goto :restore

echo [ERROR] Unknown target: %1
goto :help

rem ----------------------------------------------------------
:help
echo Usage: make.bat [target]
echo.
echo Targets:
echo   build      Build the project (Debug)
echo   publish    Publish Release + stage for CS2 deploy
echo   release    Alias for publish
echo   package    Build plugin, frontend and Windows launcher into CS2SS
echo   clean      Remove bin, obj and stage directories
echo   restore    Restore NuGet packages only
echo   help       Show this message
exit /b 0

rem ----------------------------------------------------------
:build
echo [BUILD] OfflineMatchTelemetry.csproj
"%DOTNET%" build "%PROJECT%"
if %errorlevel% neq 0 exit /b 1
echo [BUILD] Done.
exit /b 0

rem ----------------------------------------------------------
:publish
echo [PUBLISH] OfflineMatchTelemetry.csproj -c Release
"%DOTNET%" publish "%PROJECT%" -c Release
if %errorlevel% neq 0 exit /b 1
echo [PUBLISH] Done.
exit /b 0

rem ----------------------------------------------------------
:package
set "ROOT=%~dp0..\.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"
set "FRONTEND=%ROOT%\CS2SSFrontend"
set "LAUNCHER=%ROOT%\launcher"
set "PACKAGE=%ROOT%\CS2SS"

where wsl.exe >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] WSL not found.
    exit /b 1
)

echo [PACKAGE] Publishing game plugin...
"%DOTNET%" publish "%PROJECT%" -c Release
if %errorlevel% neq 0 exit /b 1

for /f "delims=" %%I in ('wsl.exe wslpath -u "%ROOT%"') do set "WSL_ROOT=%%I"
if "%WSL_ROOT%"=="" (
    echo [ERROR] Failed to convert the repository path for WSL.
    exit /b 1
)
echo [PACKAGE] Building frontend and cross-compiling Windows launcher in WSL...
wsl.exe bash -lc "if [ -s \"$HOME/.nvm/nvm.sh\" ]; then . \"$HOME/.nvm/nvm.sh\"; fi; cd '%WSL_ROOT%/CS2SSFrontend' && npm install && npm run build && cd '%WSL_ROOT%/launcher' && rustup target add x86_64-pc-windows-gnu && cargo build --release --target x86_64-pc-windows-gnu"
if %errorlevel% neq 0 (
    echo [ERROR] WSL build failed. Install Node.js, Rust and MinGW in WSL.
    echo         sudo apt install gcc-mingw-w64-x86-64
    exit /b 1
)

echo [PACKAGE] Rebuilding %PACKAGE%...
if exist "%PACKAGE%" (
    rmdir /s /q "%PACKAGE%"
    if exist "%PACKAGE%" (
        echo [ERROR] Failed to remove %PACKAGE%. Close CS2SS.exe and try again.
        exit /b 1
    )
)
mkdir "%PACKAGE%"
if %errorlevel% neq 0 exit /b 1
copy /y "%LAUNCHER%\target\x86_64-pc-windows-gnu\release\cs2ss-launcher.exe" "%PACKAGE%\CS2SS.exe" >nul
if %errorlevel% neq 0 exit /b 1
xcopy "%~dp0stage" "%PACKAGE%\stage" /e /i /q /y >nul
if %errorlevel% neq 0 exit /b 1
copy /y "%LAUNCHER%\README.dist.txt" "%PACKAGE%\README.txt" >nul
if %errorlevel% neq 0 exit /b 1
copy /y "%ROOT%\LICENSE" "%PACKAGE%\LICENSE" >nul
if %errorlevel% neq 0 exit /b 1
echo [PACKAGE] Done: %PACKAGE%
exit /b 0

rem ----------------------------------------------------------
:clean
echo [CLEAN] Removing bin, obj and stage directories...
for %%D in (bin obj stage) do (
    if exist %%D (
        rmdir /s /q %%D
        echo   Removed %%D
    )
)
echo [CLEAN] Done.
exit /b 0

rem ----------------------------------------------------------
:restore
echo [RESTORE] OfflineMatchTelemetry.csproj
"%DOTNET%" restore "%PROJECT%"
if %errorlevel% neq 0 exit /b 1
echo [RESTORE] Done.
exit /b 0
