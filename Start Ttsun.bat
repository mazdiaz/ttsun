@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Ttsun - local reader

rem Keep the full launcher in one parsed block so a git update can replace
rem this file safely while the current invocation finishes.
(
    pushd "%~dp0" || (
        echo Could not open the Ttsun folder.
        pause
        exit /b 1
    )

    where git >nul 2>&1
    if errorlevel 1 (
        echo Git is not installed or is not on PATH.
        popd
        pause
        exit /b 1
    )
    where node >nul 2>&1
    if errorlevel 1 (
        echo Node.js is not installed or is not on PATH.
        popd
        pause
        exit /b 1
    )
    where pnpm >nul 2>&1
    if errorlevel 1 (
        echo pnpm is not installed or is not on PATH.
        popd
        pause
        exit /b 1
    )
    if not exist "package.json" (
        echo This launcher must stay inside the Ttsun repository.
        popd
        pause
        exit /b 1
    )
    if not exist "pnpm-lock.yaml" (
        echo Ttsun's lockfile is missing.
        popd
        pause
        exit /b 1
    )

    rem Read the actual branch instead of relying on a pipe's exit code.
    set "TTSUN_ON_MAIN="
    for /f "delims=" %%B in ('git branch --show-current') do if "%%B"=="main" set "TTSUN_ON_MAIN=1"
    if not defined TTSUN_ON_MAIN (
        echo Please switch the Ttsun repository to main first.
        echo Current branch, if any:
        git branch --show-current
        echo This launcher will not switch branches automatically.
        popd
        pause
        exit /b 1
    )
    git status --porcelain >nul
    if errorlevel 1 (
        echo Could not inspect the local repository.
        popd
        pause
        exit /b 1
    )
    for /f "delims=" %%I in ('git status --porcelain') do (
        echo Local changes detected. Commit or move them safely before updating.
        echo No files have been reset, stashed or deleted.
        popd
        pause
        exit /b 1
    )

    echo.
    echo [1/3] Updating Ttsun...
    git pull --ff-only origin main
    if errorlevel 1 (
        echo Update failed. No forced reset will be performed.
        popd
        pause
        exit /b 1
    )

    echo.
    echo [2/3] Checking dependencies...
    call pnpm install --frozen-lockfile
    if errorlevel 1 (
        echo Dependency installation failed. Check the messages above.
        popd
        pause
        exit /b 1
    )

    echo.
    echo [3/3] Starting Ttsun at http://localhost:5173/
    echo Keep this window open while reading. Press Ctrl+C to stop.
    echo Use your usual browser profile to access your existing library.
    call pnpm run dev --host localhost --port 5173 --strictPort --open
    if errorlevel 1 (
        echo The local server stopped or could not start.
        echo Check whether another Ttsun server is already using port 5173.
        popd
        pause
        exit /b 1
    )
    popd
    exit /b 0
)
