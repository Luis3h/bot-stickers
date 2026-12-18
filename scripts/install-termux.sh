#!/usr/bin/env bash
# Instalador de PixelBot para Termux (Android).
# Uso: bash scripts/install-termux.sh [--check]
set -euo pipefail

cd "$(dirname "$0")/.."

CHECK_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --check|-c) CHECK_ONLY=1 ;;
    -h|--help) echo "Uso: bash scripts/install-termux.sh [--check]"; exit 0 ;;
    *) echo "Opcion desconocida: $arg"; exit 2 ;;
  esac
done

ok() { echo "[OK] $*"; }
note() { echo "[--] $*"; }
warn() { echo "[AVISO] $*"; }
fail() { echo "[X] $*"; }
has() { command -v "$1" >/dev/null 2>&1; }

if [ -z "${PREFIX:-}" ] || [ ! -d "${PREFIX:-}" ]; then
  fail "No parece Termux: falta la variable PREFIX."
  echo "     En Linux usa tu gestor de paquetes y luego 'npm install'."
  exit 1
fi

ok "Termux detectado en $PREFIX"

# ---------- Node.js (obligatorio) ----------
NODE_OK=0
if has node; then
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||(a===20&&b>=12)?0:1)'; then
    NODE_OK=1
    ok "Node.js $(node -v)"
  else
    fail "Node.js $(node -v) es menor que 20.12."
  fi
else
  fail "Node.js no esta instalado."
fi

# ---------- Paquetes del sistema ----------
PKGS=()
[ "$NODE_OK" = 1 ] || PKGS+=(nodejs)
has ffmpeg || PKGS+=(ffmpeg)
has python || PKGS+=(python)
has git || PKGS+=(git)
has make || PKGS+=(build-essential)

has ffmpeg && ok "ffmpeg" || note "ffmpeg no encontrado: sin stickers de video, .ss, .mp3, .tts ni TikTok."
has ffprobe && ok "ffprobe" || note "ffprobe no encontrado: .mp3, .ss con audio y .tts pierden lectura de pistas."
has yt-dlp && ok "yt-dlp" || note "yt-dlp no encontrado: .yt, .youtube, .tiktok y descargas."
has python && ok "python" || note "python no encontrado: .tts sin edge-tts (queda el respaldo Gemini)."
has git && ok "git" || note "git no encontrado (solo hace falta para clonar o actualizar)."

if [ "$CHECK_ONLY" = 1 ]; then
  echo
  if [ "${#PKGS[@]}" -gt 0 ]; then
    echo "Comprobacion terminada. Falta instalar: ${PKGS[*]}"
  else
    echo "Comprobacion terminada. Todo lo necesario esta instalado."
  fi
  exit 0
fi

if [ "${#PKGS[@]}" -gt 0 ]; then
  has pkg || { fail "pkg no esta disponible; esto no parece Termux."; exit 1; }
  echo
  echo "[..] pkg install -y ${PKGS[*]}"
  pkg install -y "${PKGS[@]}"
fi

# yt-dlp y edge-tts por pip: pkg suele traer versiones viejas.
if has python; then
  echo "[..] pip install -U yt-dlp edge-tts"
  python -m pip install --upgrade yt-dlp edge-tts || warn "pip fallo: .tts y las descargas pueden no funcionar."
fi

# ---------- Dependencias de Node ----------
echo
echo "[..] npm install"
if ! npm install; then
  fail "npm install fallo. Si es por better-sqlite3 o sharp, instala build-essential y reintenta."
  exit 1
fi

# El postinstall ya parchea Baileys; se repite por si se salto (es idempotente).
node scripts/patch-baileys.mjs

# ---------- .env ----------
if [ -f .env ]; then
  ok ".env ya existe (no se toca)."
elif [ -f .env.example ]; then
  cp .env.example .env
  warn "Se creo .env desde .env.example. Completa GEMINI_API_KEY antes de arrancar."
else
  warn "No hay .env.example: crea .env a mano."
fi

# ---------- Arranque ----------
echo
if [ -t 0 ]; then
  read -r -p "Quieres arrancar el bot ahora? [s/N]: " START || START=""
  case "$START" in
    s|S|si|Si|SI|y|Y|yes) exec npm start ;;
  esac
fi
echo "Listo. Cuando quieras: npm start"
