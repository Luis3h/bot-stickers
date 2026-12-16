@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PixelBot - Instalador para Windows
cd /d "%~dp0.."

set "CHECK_ONLY=0"
if /I "%~1"=="--check" set "CHECK_ONLY=1"

set "FATAL=0"
set "WARN=0"
set "NO_FFMPEG="
set "NO_FFPROBE="
set "NO_YTDLP="

echo.
echo  ============================================
echo   PixelBot - Instalacion en Windows
echo  ============================================
echo   Carpeta: %CD%
echo.

rem ---------- Node.js (obligatorio) ----------
where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js no esta instalado.
  echo     Instala Node 20 o superior: winget install OpenJS.NodeJS.LTS
  echo     O descargalo de https://nodejs.org
  set "FATAL=1"
) else (
  set "NODE_VERSION="
  for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VERSION=%%v"
  if not defined NODE_VERSION (
    echo [X] Node.js esta en el PATH pero no responde: node -v no devuelve version.
    echo     Reinstala Node 20 o superior: winget install OpenJS.NodeJS.LTS
    set "FATAL=1"
  ) else (
    for /f "tokens=1,2 delims=." %%a in ("!NODE_VERSION:v=!") do (
      set "NODE_MAJOR=%%a"
      set "NODE_MINOR=%%b"
    )
    if not defined NODE_MAJOR set "NODE_MAJOR=0"
    if not defined NODE_MINOR set "NODE_MINOR=0"
    set "NODE_OLD=0"
    if !NODE_MAJOR! LSS 20 set "NODE_OLD=1"
    if !NODE_MAJOR! EQU 20 if !NODE_MINOR! LSS 12 set "NODE_OLD=1"
    if "!NODE_OLD!"=="1" (
      echo [X] Node.js !NODE_VERSION! es menor que 20.12.
      echo     Actualiza con: winget install OpenJS.NodeJS.LTS
      set "FATAL=1"
    ) else (
      echo [OK] Node.js !NODE_VERSION!
    )
  )
)

rem ---------- npm (obligatorio) ----------
where npm >nul 2>nul
if errorlevel 1 (
  echo [X] npm no esta disponible. Reinstala Node.js.
  set "FATAL=1"
) else (
  echo [OK] npm disponible
)

rem ---------- Opcionales ----------
where git >nul 2>nul
if errorlevel 1 (
  echo [--] Git no esta instalado ^(opcional, solo para actualizar con git pull^).
) else (
  echo [OK] Git
)
where python >nul 2>nul
if errorlevel 1 (
  echo [--] Python no esta instalado ^(.tts usara solo el respaldo de Gemini si hay GEMINI_API_KEY^).
) else (
  echo [OK] Python ^(para .tts con edge-tts^)
)

rem ---------- Herramientas de media ----------
call :check_media ffmpeg NO_FFMPEG
call :check_media ffprobe NO_FFPROBE
call :check_media yt-dlp NO_YTDLP

set "MEDIA_MISSING="
if defined NO_FFMPEG set "MEDIA_MISSING=1"
if defined NO_FFPROBE set "MEDIA_MISSING=1"
if defined NO_YTDLP set "MEDIA_MISSING=1"

if defined MEDIA_MISSING (
  set "WARN=1"
  echo.
  echo [AVISO] Faltan herramientas de media. El bot arranca igual, pero:
  echo     - sin ffmpeg/ffprobe fallan stickers, .ss, .mp3, .audio, .fotoaudio y videos.
  echo     - sin yt-dlp fallan las descargas: .youtube, .yt, .tiktok y .dl.
  echo     Instalalas con: winget install Gyan.FFmpeg  y  winget install yt-dlp.yt-dlp
  echo.
  if "!CHECK_ONLY!"=="0" (
    where winget >nul 2>nul
    if errorlevel 1 (
      echo winget no esta disponible: descarga desde https://ffmpeg.org y https://github.com/yt-dlp/yt-dlp
    ) else (
      set /p "INST=Intentar instalar lo que falta con winget? [S/N]: "
      if /I "!INST!"=="S" (
        if defined NO_FFMPEG winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
        if not defined NO_FFMPEG if defined NO_FFPROBE winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
        if defined NO_YTDLP winget install --id yt-dlp.yt-dlp -e --accept-source-agreements --accept-package-agreements
      )
    )
    set /p "RESP=Continuar de todos modos? [S/N]: "
    if /I not "!RESP!"=="S" (
      echo Instalacion cancelada.
      exit /b 1
    )
  )
)

rem ---------- Resumen de requisitos ----------
if "!FATAL!"=="1" (
  echo.
  echo [X] Faltan requisitos obligatorios. Corrige lo anterior y vuelve a intentarlo.
  if "!CHECK_ONLY!"=="0" pause
  exit /b 1
)

if "!CHECK_ONLY!"=="1" (
  echo.
  echo [OK] Comprobacion terminada. Avisos: !WARN!
  exit /b 0
)

rem ---------- Dependencias ----------
echo.
echo [..] npm install
call npm install
if errorlevel 1 (
  echo.
  echo [X] npm install fallo. Revisa el error de arriba.
  pause
  exit /b 1
)

rem ---------- Variables de entorno ----------
if exist ".env" (
  echo [OK] .env ya existe ^(no se toca^).
) else (
  copy /Y ".env.example" ".env" >nul
  echo [AVISO] Cree .env desde .env.example. Completa GEMINI_API_KEY antes de arrancar.
)

rem ---------- Arranque ----------
echo.
set /p "START=Quieres arrancar el bot ahora? [S/N]: "
if /I "!START!"=="S" (
  call npm start
) else (
  echo Listo. Cuando quieras: npm start
)
pause
exit /b 0

:check_media
where %~1 >nul 2>nul
if errorlevel 1 (
  echo [--] %~1 no encontrado
  set "%~2=1"
) else (
  echo [OK] %~1
)
exit /b 0
