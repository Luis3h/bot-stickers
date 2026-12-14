# watchdog.ps1 - mantiene vivo `npm start` y reinicia si el bot se cuelga.
# Uso: powershell.exe -ExecutionPolicy Bypass -File .\scripts\watchdog.ps1 `
#        [-StaleMs 120000] [-LogDir logs]
param(
    [int]$StaleMs = 120000,
    [string]$LogDir = 'logs'
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($LogDir)) { $LogDir = 'logs' }
if (-not [System.IO.Path]::IsPathRooted($LogDir)) { $LogDir = Join-Path $Root $LogDir }
$null = New-Item -ItemType Directory -Path $LogDir -Force

$HealthFile = Join-Path $Root 'data' 'health.json'
$Backoffs = @(5, 10, 30, 60)
$script:CurrentLog = Join-Path $LogDir ('bot-{0}.log' -f (Get-Date).ToString('yyyy-MM-dd'))

function Write-Log {
    param([string]$Message)
    $line = '{0} [WATCHDOG] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Message
    Write-Host $line
    try {
        Add-Content -LiteralPath $script:CurrentLog -Value $line -Encoding UTF8 -ErrorAction Stop
    } catch {
        # El proceso hijo puede tener el archivo abierto: no es crítico.
    }
}

function Get-LogPath {
    param([string]$Directory, [datetime]$Date)
    return Join-Path $Directory ('bot-{0}.log' -f $Date.ToString('yyyy-MM-dd'))
}

function Clear-OldLogs {
    param([string]$Directory)
    try {
        $cutoff = (Get-Date).AddDays(-14)
        Get-ChildItem -LiteralPath $Directory -File -Filter '*.log' -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTime -lt $cutoff } |
            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
    } catch {
        Write-Log "no pude limpiar logs antiguos: $($_.Exception.Message)"
    }
}

function Start-Bot {
    param([string]$LogPath)
    $errPath = [System.IO.Path]::ChangeExtension($LogPath, '.err.log')
    # npm en Windows es un .cmd: lo lanzamos mediante cmd.exe para poder
    # redirigir stdout y stderr a archivos distintos (y luego unirlos).
    $process = Start-Process -FilePath $env:ComSpec -ArgumentList '/d /c npm start' `
        -WorkingDirectory $Root -RedirectStandardOutput $LogPath `
        -RedirectStandardError $errPath -PassThru -WindowStyle Hidden
    return @{
        Process  = $process
        Out      = $LogPath
        Err      = $errPath
        StartedAt = Get-Date
    }
}

function Merge-ErrLog {
    param([string]$Out, [string]$Err)
    try {
        if (Test-Path -LiteralPath $Err) {
            $content = Get-Content -LiteralPath $Err -Raw -ErrorAction SilentlyContinue
            if ($content) { Add-Content -LiteralPath $Out -Value $content -Encoding UTF8 }
            Remove-Item -LiteralPath $Err -Force -ErrorAction SilentlyContinue
        }
    } catch {
        # Ignorar: el log de errores es solo informativo.
    }
}

function Stop-BotProcess {
    param($Process)
    if ($null -eq $Process) { return }
    try {
        if ($Process.HasExited) { return }
        # /T mata también a node.exe (hijo de npm).
        & taskkill.exe /PID $Process.Id /T /F 2>&1 | Out-Null
        if (-not $Process.HasExited) { $Process.Kill() }
        $Process.WaitForExit(5000) | Out-Null
    } catch {
        try {
            if (-not $Process.HasExited) {
                Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
            }
        } catch {
        }
    }
}

$bot = $null
$backoffIndex = 0
$nextHealthCheck = Get-Date
$nextCleanup = (Get-Date).AddHours(1)
$lastLogDate = (Get-Date).ToString('yyyy-MM-dd')

try {
    Clear-OldLogs $LogDir
    Write-Log "iniciado (StaleMs=$StaleMs, LogDir=$LogDir)"

    while ($true) {
        $today = (Get-Date).ToString('yyyy-MM-dd')
        if ($today -ne $lastLogDate) {
            # Rotación diaria: el siguiente arranque escribe en el log de hoy.
            $lastLogDate = $today
            Write-Log "nuevo día, rotando a bot-$today.log"
        }

        if ($null -eq $bot) {
            $logPath = Get-LogPath -Directory $LogDir -Date (Get-Date)
            $script:CurrentLog = $logPath
            Write-Log "arrancando npm start -> $logPath"
            $bot = Start-Bot -LogPath $logPath
            $nextHealthCheck = (Get-Date).AddSeconds(30)
        }

        # Nunca dormir más de 30s: así podemos revisar el health y el Ctrl+C.
        Start-Sleep -Seconds 1

        $exited = $false
        try {
            $exited = $bot.Process.HasExited
        } catch {
            $exited = $true
        }

        if ($exited) {
            Merge-ErrLog -Out $bot.Out -Err $bot.Err
            $code = $null
            try { $code = $bot.Process.ExitCode } catch {}
            $aliveSeconds = ((Get-Date) - $bot.StartedAt).TotalSeconds
            if ($aliveSeconds -ge 60) { $backoffIndex = 0 }

            $wait = $Backoffs[$backoffIndex]
            Write-Log "proceso terminó (código=$code); esperando ${wait}s antes de relanzar"
            Start-Sleep -Seconds $wait
            if ($backoffIndex -lt ($Backoffs.Count - 1)) { $backoffIndex++ }
            $bot = $null
            continue
        }

        if ((Get-Date) -ge $nextHealthCheck) {
            $nextHealthCheck = (Get-Date).AddSeconds(30)
            $stale = $true
            $health = $null
            try {
                if (Test-Path -LiteralPath $HealthFile) {
                    $health = Get-Content -LiteralPath $HealthFile -Raw | ConvertFrom-Json
                    if ($health.heartbeatAt) {
                        $heartbeat = [datetime]::Parse($health.heartbeatAt)
                        $ageMs = ((Get-Date) - $heartbeat).TotalMilliseconds
                        $stale = ($ageMs -gt $StaleMs)
                    }
                }
            } catch {
                $stale = $true
            }

            # Si lleva mucho desconectado (más de 3x el umbral) también se relanza:
            # permite escanear el QR con calma, pero evita bucles de reconexión eternos.
            if (-not $stale -and $health -and $health.connected -eq $false -and $health.disconnectedAt) {
                try {
                    $downMs = ((Get-Date) - [datetime]::Parse($health.disconnectedAt)).TotalMilliseconds
                    if ($downMs -gt (3 * $StaleMs)) { $stale = $true }
                } catch {
                }
            }

            if ($stale) {
                Write-Log "health.json sin latido o desconectado demasiado tiempo (> $StaleMs ms); matando y relanzando"
                Stop-BotProcess -Process $bot.Process
                Merge-ErrLog -Out $bot.Out -Err $bot.Err
                $bot = $null
                $backoffIndex = 0
            }
        }

        if ((Get-Date) -ge $nextCleanup) {
            Clear-OldLogs $LogDir
            $nextCleanup = (Get-Date).AddHours(1)
        }
    }
} finally {
    Write-Log 'saliendo: matando al proceso hijo'
    if ($null -ne $bot) {
        Stop-BotProcess -Process $bot.Process
        Merge-ErrLog -Out $bot.Out -Err $bot.Err
    }
}
