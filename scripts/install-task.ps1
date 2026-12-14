# Registra el watchdog como tarea programada de Windows al iniciar sesión.
# Debe ejecutarse desde una PowerShell elevada (el parámetro /rl HIGHEST lo exige).
$ErrorActionPreference = 'Stop'

$Watchdog = Join-Path $PSScriptRoot 'watchdog.ps1'
if (-not (Test-Path -LiteralPath $Watchdog)) {
    Write-Error "No encuentro watchdog.ps1 en $PSScriptRoot"
    exit 1
}

$TaskRun = 'powershell.exe -ExecutionPolicy Bypass -File "{0}"' -f $Watchdog

& schtasks.exe /create /tn "PixelBot" /tr $TaskRun /sc ONLOGON /rl HIGHEST /f
if ($LASTEXITCODE -ne 0) {
    Write-Error "schtasks /create falló (código $LASTEXITCODE). Ejecuta PowerShell como administrador."
    exit $LASTEXITCODE
}

Write-Host 'Tarea "PixelBot" registrada: se inicia al iniciar sesión.'
Write-Host 'Para quitarla: schtasks /delete /tn PixelBot /f'
