@echo off

rem ----------------------------------------------------------
rem  Locate dotnet.exe
rem ----------------------------------------------------------
set "DOTNET="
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
echo   clean      Remove bin, obj and stage directories
echo   restore    Restore NuGet packages only
echo   help       Show this message
exit /b 0

rem ----------------------------------------------------------
:build
echo [BUILD] OfflineMatchTelemetry.csproj
%DOTNET% build OfflineMatchTelemetry.csproj
if %errorlevel% neq 0 exit /b 1
echo [BUILD] Done.
exit /b 0

rem ----------------------------------------------------------
:publish
echo [PUBLISH] OfflineMatchTelemetry.csproj -c Release
%DOTNET% publish OfflineMatchTelemetry.csproj -c Release
if %errorlevel% neq 0 exit /b 1
echo [PUBLISH] Done.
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
%DOTNET% restore OfflineMatchTelemetry.csproj
if %errorlevel% neq 0 exit /b 1
echo [RESTORE] Done.
exit /b 0
