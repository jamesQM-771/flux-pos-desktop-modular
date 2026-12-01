@echo off
title Construyendo Flux POS .exe
color 0A
echo.
echo  ==========================================
echo   Flux POS - Generando .exe
echo  ==========================================
echo.

echo Paso 1/3: Instalando dependencias...
call npm install
if errorlevel 1 (
    echo.
    echo ERROR en npm install.
    pause
    exit /b 1
)

echo.
echo Paso 2/3: Construyendo aplicacion...
call npm run build
if errorlevel 1 (
    echo.
    echo ERROR al construir.
    pause
    exit /b 1
)

echo.
echo ==========================================
echo  LISTO! El instalador esta en:
echo  dist\Flux-POS-Setup-1.0.0.exe
echo ==========================================
echo.
pause
