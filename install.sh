#!/usr/bin/env bash
set -euo pipefail

# Muse Connect Linux Docker Compose installer
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/andikaputradev/muse-connect/main/install.sh | bash
#   bash install.sh --dir /opt/muse-connect --port 8080 --ffmpeg --allow-remote-http --yes

REPO="andikaputradev/muse-connect"
BRANCH="main"
INSTALL_DIR="/opt/muse-connect"
HOST_PORT="8080"
ADMIN_TOKEN=""
USE_FFMPEG=""
USE_BROWSER=""
ALLOW_REMOTE_HTTP=""
PROXY_URL=""
IMAGE_TAG=""
BUILD_LOCAL=0
ASSUME_YES=0
DRY_RUN=0

if [ -t 1 ]; then
  C_RESET='\033[0m'
  C_BOLD='\033[1m'
  C_GREEN='\033[32m'
  C_YELLOW='\033[33m'
  C_RED='\033[31m'
  C_CYAN='\033[36m'
else
  C_RESET=''
  C_BOLD=''
  C_GREEN=''
  C_YELLOW=''
  C_RED=''
  C_CYAN=''
fi

info()  { printf "%b[Muse Connect]%b %s\n" "${C_CYAN}${C_BOLD}" "${C_RESET}" "$*"; }
ok()    { printf "%b[OK]%b %s\n" "${C_GREEN}${C_BOLD}" "${C_RESET}" "$*"; }
warn()  { printf "%b[WARN]%b %s\n" "${C_YELLOW}${C_BOLD}" "${C_RESET}" "$*"; }
err()   { printf "%b[ERROR]%b %s\n" "${C_RED}${C_BOLD}" "${C_RESET}" "$*" >&2; }
die()   { err "$*"; exit 1; }

usage() {
  cat <<'EOF'
Muse Connect Linux Skrip penerapan satu klik (Docker Compose)

Cara penggunaan:
  curl -fsSL https://raw.githubusercontent.com/andikaputradev/muse-connect/main/install.sh | bash
  bash install.sh [opsi]

Pilihan:
  --dir <path>            Direktori instalasi (default: /opt/muse-connect)
  --port <port>           Port host konsol web (default: 8080)
  --token <token>          ADMIN_TOKEN kustom (Jika dikosongkan, token acak yang sangat kuat akan dibuat secara otomatis)
  --ffmpeg                Gunakan citra yang berisi FFmpeg transkode audio/video (latest-ffmpeg)
  --no-ffmpeg             Gunakan gambar sistem yang ringkas, tanpa menginstal FFmpeg (terbaru)
  --browser               Aktifkan muse-browser wadah browser tanpa antarmuka, mendukung login situs web lintas komputer
  --no-browser            Tidak dijalankan muse-browser Kontainer (cocok untuk memori rendah VPS, hanya untuk impor manual Cookie)
  --allow-remote-http     Mengizinkan jaringan lokal tepercaya untuk langsung menggunakan halaman web tertanam melalui HTTP guna melakukan login
  --proxy <URL>           Alamat proxy keluar opsional (misalnya http://127.0.0.1:7890)
  --tag <tag>            Tentukan tag image (default dipilih otomatis dari --ffmpeg: "latest" atau "latest-ffmpeg" secara otomatis)
  --build                 Membuat image secara lokal, bukan mengambil image yang sudah dibuat sebelumnya
  --repo <owner/repo>     Repo GitHub (default: andikaputradev/muse-connect)
  --branch <branch>         Cabang unduhan berkas konfigurasi (default: main)
  -y, --yes               Lewati pertanyaan interaktif, langsung lakukan penerapan sesuai parameter dan nilai default
  --dry-run               Hanya membuat berkas konfigurasi, tanpa menarik gambar atau menjalankan kontainer
  -h, --help              Menampilkan pesan bantuan ini
EOF
}

parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --dir)
        [ "$#" -ge 2 ] || die "--dir Harus menyertakan parameter jalur"
        INSTALL_DIR="$2"; shift 2 ;;
      --port)
        [ "$#" -ge 2 ] || die "--port Perlu menyertakan parameter port"
        HOST_PORT="$2"; shift 2 ;;
      --token)
        [ "$#" -ge 2 ] || die "--token Perlu menyertakan parameter token"
        ADMIN_TOKEN="$2"; shift 2 ;;
      --ffmpeg)
        USE_FFMPEG="true"; shift ;;
      --no-ffmpeg)
        USE_FFMPEG="false"; shift ;;
      --browser)
        USE_BROWSER="true"; shift ;;
      --no-browser)
        USE_BROWSER="false"; shift ;;
      --allow-remote-http)
        ALLOW_REMOTE_HTTP="true"; shift ;;
      --no-allow-remote-http)
        ALLOW_REMOTE_HTTP="false"; shift ;;
      --proxy)
        [ "$#" -ge 2 ] || die "--proxy Harus mencantumkan alamat proxy"
        PROXY_URL="$2"; shift 2 ;;
      --tag)
        [ "$#" -ge 2 ] || die "--tag Harus menyertakan label gambar"
        IMAGE_TAG="$2"; shift 2 ;;
      --build)
        BUILD_LOCAL=1; shift ;;
      --repo)
        [ "$#" -ge 2 ] || die "--repo Harus mencantumkan pemilik/repo"
        REPO="$2"; shift 2 ;;
      --branch)
        [ "$#" -ge 2 ] || die "--branch Harus mencantumkan nama cabang"
        BRANCH="$2"; shift 2 ;;
      -y|--yes)
        ASSUME_YES=1; shift ;;
      --dry-run)
        DRY_RUN=1; shift ;;
      -h|--help)
        usage; exit 0 ;;
      *)
        die "Parameter tidak dikenal: $1 (gunakan --help untuk melihat bantuan)" ;;
    esac
  done
}

can_prompt() {
  if [ "$ASSUME_YES" -eq 1 ]; then
    return 1
  fi
  if [ -t 0 ]; then
    return 0
  fi
  if [ -r /dev/tty ]; then
    return 0
  fi
  return 1
}

read_line() {
  local prompt="$1"
  local default_val="${2:-}"
  local reply=""
  if [ -n "$default_val" ]; then
    printf "%s [%s]: " "$prompt" "$default_val" >/dev/tty 2>/dev/null || printf "%s [%s]: " "$prompt" "$default_val"
  else
    printf "%s: " "$prompt" >/dev/tty 2>/dev/null || printf "%s: " "$prompt"
  fi
  if [ -t 0 ]; then
    IFS= read -r reply || true
  elif [ -r /dev/tty ]; then
    IFS= read -r reply </dev/tty || true
  fi
  if [ -z "$reply" ]; then
    printf "%s" "$default_val"
  else
    printf "%s" "$reply"
  fi
}

ask_yes_no() {
  local prompt="$1"
  local default_yes="$2" # true | false
  local hint="y/N"
  [ "$default_yes" = "true" ] && hint="Y/n"
  local ans=""
  ans="$(read_line "${prompt} (${hint})" "")"
  ans="$(printf "%s" "$ans" | tr '[:upper:]' '[:lower:]')"
  case "$ans" in
    y|yes|1) printf "true" ;;
    n|no|0)  printf "false" ;;
    "")      printf "%s" "$default_yes" ;;
    *)       printf "%s" "$default_yes" ;;
  esac
}

validate_port() {
  case "$1" in
    ''|*[!0-9]*) die "Nomor port harus berupa angka antara 1 hingga 65535: $1" ;;
  esac
  if [ "$1" -lt 1 ] || [ "$1" -gt 65535 ]; then
    die "Port di luar rentang (1-65535): $1"
  fi
}

generate_token() {
  if [ -r /dev/urandom ]; then
    od -An -tx1 -N 24 /dev/urandom | tr -d ' \n'
  elif command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c 'import secrets; print(secrets.token_hex(24))'
  elif command -v python >/dev/null 2>&1; then
    python -c 'import secrets; print(secrets.token_hex(24))'
  else
    die "Tidak dapat membuat token acak yang aman: /dev/urandom, openssl, atau python3 tidak ditemukan."
  fi
}

SUDO=""
detect_sudo() {
  if [ "$(id -u)" -eq 0 ]; then
    SUDO=""
  elif command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    SUDO=""
  fi
}

run_root() {
  if [ -n "$SUDO" ]; then
    $SUDO "$@"
  else
    "$@"
  fi
}

download_file() {
  local url="$1"
  local dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    die "curl atau wget tidak ditemukan. Silakan instal salah satunya terlebih dahulu."
  fi
}

DOCKER_CMD=(docker)
ensure_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    warn "Docker tidak terdeteksi."
    local do_install="true"
    if can_prompt; then
      do_install="$(ask_yes_no "Instal Docker dan Docker Compose otomatis lewat skrip resmi?" "true")"
    fi
    if [ "$do_install" != "true" ]; then
      die "Silakan instal Docker dan Docker Compose v2 secara manual terlebih dahulu, lalu coba lagi."
    fi
    info "Sedang diinstal Docker..."
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL https://get.docker.com | run_root sh
    else
      wget -qO- https://get.docker.com | run_root sh
    fi
    if command -v systemctl >/dev/null 2>&1; then
      run_root systemctl enable --now docker || true
    fi
  fi

  if docker info >/dev/null 2>&1; then
    DOCKER_CMD=(docker)
  elif [ -n "$SUDO" ] && $SUDO docker info >/dev/null 2>&1; then
    DOCKER_CMD=($SUDO docker)
  else
    die "Tidak dapat terhubung ke Docker daemon. Pastikan layanan Docker telah dijalankan dan pengguna saat ini memiliki izin akses."
  fi

  if ! "${DOCKER_CMD[@]}" compose version >/dev/null 2>&1; then
    die "Plugin Docker Compose v2 (docker-compose) tidak terdeteksi. Silakan lakukan pembaruan ke versi Docker atau instal docker-compose-plugin."
  fi
  ok "Docker dan Docker Compose sudah siap"
}

escape_env_value() {
  # Strip CR/LF to prevent env injection. Use single quotes for literal values
  # (Compose and shell both keep $ literal), and double quotes with $$ for $
  # escaping when the value itself contains a single quote.
  local value escaped
  value="$(printf "%s" "$1" | tr -d '\r\n')"
  case "$value" in
    *[\\\$\`\"\']*)
      if [ "${value#*\'}" = "$value" ]; then
        printf "'%s'" "$value"
      else
        escaped="$(printf "%s" "$value" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/\$\$/g')"
        printf '"%s"' "$escaped"
      fi
      ;;
    *)
      printf "%s" "$value"
      ;;
  esac
}

read_existing_env() {
  local env_file="$1"
  local key="$2"
  local value=""
  if [ -f "$env_file" ]; then
    value="$(grep -E "^${key}=" "$env_file" 2>/dev/null | tail -n 1 | cut -d'=' -f2- || true)"
    case "$value" in
      \'*\')
        value="${value#\'}"
        value="${value%\'}"
        ;;
      \"*\")
        value="${value#\"}"
        value="${value%\"}"
        value="$(printf "%s" "$value" | sed -e 's/\$\$/\$/g' -e 's/\\"/"/g' -e 's/\\\\/\\/g')"
        ;;
    esac
  fi
  printf "%s" "$value"
}

copy_build_context() {
  local source_dir="$1"
  local dest_dir="$2"
  local entry
  for entry in Dockerfile .dockerignore pyproject.toml uv.lock README.md LICENSE src web; do
    if [ -e "${source_dir}/${entry}" ]; then
      cp -a "${source_dir}/${entry}" "${dest_dir}/"
    fi
  done
}

fetch_build_context() {
  local dest_dir="$1"
  local tmp_dir archive extracted
  tmp_dir="$(mktemp -d)"
  archive="${tmp_dir}/source.tar.gz"
  if ! download_file "https://github.com/${REPO}/archive/refs/heads/${BRANCH}.tar.gz" "$archive"; then
    rm -rf "$tmp_dir"
    die "Tidak dapat mengunduh kode sumber build ${REPO}@${BRANCH}. Silakan periksa koneksi internet Anda atau gunakan --tag untuk mengambil gambar yang sudah dibangun sebelumnya."
  fi
  if ! tar -xzf "$archive" -C "$tmp_dir"; then
    rm -rf "$tmp_dir"
    die "Gagal mengekstrak arsip kode sumber."
  fi
  extracted="$(find "$tmp_dir" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  if [ -z "$extracted" ] || [ ! -f "${extracted}/Dockerfile" ] || [ ! -d "${extracted}/src" ] || [ ! -d "${extracted}/web" ]; then
    rm -rf "$tmp_dir"
    die "Kode sumber yang diunduh tidak menyertakan konteks pembangunan Dockerfile/src/web."
  fi
  copy_build_context "$extracted" "$dest_dir"
  rm -rf "$tmp_dir"
}

collect_options() {
  if can_prompt; then
    printf "\n"
    info "Mulai konfigurasi interaktif Muse Connect Penyebaran server"
    INSTALL_DIR="$(read_line "Direktori instalasi" "$INSTALL_DIR")"
    HOST_PORT="$(read_line "Port host konsol web" "$HOST_PORT")"
    if [ -z "$USE_FFMPEG" ]; then
      USE_FFMPEG="$(ask_yes_no "Aktifkan dukungan transkode suara/video FFmpeg (image bertambah sekitar 100 MB)?" "false")"
    fi
    if [ -z "$USE_BROWSER" ]; then
      USE_BROWSER="$(ask_yes_no "Aktifkan kontainer browser headless muse-browser (login web Muse langsung dari komputer lain)?" "true")"
    fi
    if [ "$USE_BROWSER" = "true" ] && [ -z "$ALLOW_REMOTE_HTTP" ]; then
      ALLOW_REMOTE_HTTP="$(ask_yes_no "Izinkan login web langsung lewat HTTP di LAN tepercaya (untuk publik pilih N dan pakai reverse proxy HTTPS)?" "false")"
    fi
    if [ -z "$PROXY_URL" ]; then
      PROXY_URL="$(read_line "Alamat proksi keluar opsional (misalnya http://127.0.0.1:7890, tekan Enter bila tidak perlu)" "")"
    fi
  fi

  [ -n "$USE_FFMPEG" ] || USE_FFMPEG="false"
  [ -n "$USE_BROWSER" ] || USE_BROWSER="true"
  [ -n "$ALLOW_REMOTE_HTTP" ] || ALLOW_REMOTE_HTTP="false"
  validate_port "$HOST_PORT"

  if [ -z "$IMAGE_TAG" ]; then
    if [ "$USE_FFMPEG" = "true" ]; then
      IMAGE_TAG="latest-ffmpeg"
    else
      IMAGE_TAG="latest"
    fi
  fi

  if [ -z "$ADMIN_TOKEN" ]; then
    local existing_token=""
    existing_token="$(read_existing_env "${INSTALL_DIR}/.env" "ADMIN_TOKEN")"
    if [ -n "$existing_token" ] && [ "$existing_token" != "change-me-to-a-strong-random-token" ]; then
      ADMIN_TOKEN="$existing_token"
      info "ADMIN_TOKEN dalam berkas .env yang ada telah dipertahankan"
    else
      ADMIN_TOKEN="$(generate_token)"
    fi
  fi
}

prepare_files() {
  local script_dir=""
  if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
    script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  fi

  if [ ! -d "$INSTALL_DIR" ]; then
    mkdir -p "$INSTALL_DIR" 2>/dev/null || run_root mkdir -p "$INSTALL_DIR"
    if [ ! -w "$INSTALL_DIR" ] && [ -n "$SUDO" ]; then
      run_root chown -R "$(id -u):$(id -g)" "$INSTALL_DIR"
    fi
  fi

  local abs_install
  abs_install="$(cd "$INSTALL_DIR" && pwd)"
  INSTALL_DIR="$abs_install"

  local raw_base="https://raw.githubusercontent.com/${REPO}/${BRANCH}"
  if [ -n "$script_dir" ] && [ -f "${script_dir}/docker-compose.yml" ] && [ -f "${script_dir}/Dockerfile" ]; then
    if [ "$script_dir" != "$INSTALL_DIR" ]; then
      cp "${script_dir}/docker-compose.yml" "${INSTALL_DIR}/docker-compose.yml"
      [ -f "${script_dir}/.env.example" ] && cp "${script_dir}/.env.example" "${INSTALL_DIR}/.env.example"
      if [ "$BUILD_LOCAL" -eq 1 ]; then
        copy_build_context "$script_dir" "$INSTALL_DIR"
      fi
    fi
    ok "Berkas docker-compose.yml lokal telah disiapkan"
  else
    info "Sedang mengambil berkas penyebaran dari GitHub (${REPO}@${BRANCH})..."
    download_file "${raw_base}/docker-compose.yml" "${INSTALL_DIR}/docker-compose.yml"
    download_file "${raw_base}/.env.example" "${INSTALL_DIR}/.env.example" || true
    ok "Pengunduhan berkas penyebaran telah selesai"
  fi

  if [ "$BUILD_LOCAL" -eq 1 ]; then
    if [ ! -f "${INSTALL_DIR}/Dockerfile" ] || [ ! -d "${INSTALL_DIR}/src" ] || [ ! -d "${INSTALL_DIR}/web" ]; then
      if [ "$DRY_RUN" -eq 1 ]; then
        warn "Dry-run: Konteks build lokal tidak tersedia; kode sumber ${REPO}@${BRANCH} akan diunduh saat eksekusi resmi."
      else
        info "Dockerfile/src/web tidak ditemukan, sedang mengunduh ${REPO}@${BRANCH} kode sumber untuk proses kompilasi..."
        fetch_build_context "$INSTALL_DIR"
        ok "Pembuatan konteks telah selesai"
      fi
    fi
  fi

  if [ -f "${INSTALL_DIR}/.env" ]; then
    local backup="${INSTALL_DIR}/.env.bak.$(date +%Y%m%d%H%M%S)"
    cp "${INSTALL_DIR}/.env" "$backup"
    chmod 600 "$backup" 2>/dev/null || true
    warn "Konfigurasi asli telah dicadangkan ke ${backup}"
  fi

  local browser_mode="embedded"
  if [ "$USE_BROWSER" != "true" ]; then
    browser_mode="off"
    cat > "${INSTALL_DIR}/docker-compose.override.yml" <<'EOF'
# Generated by install.sh (--no-browser): disable headless browser container.
services:
  muse-connect:
    depends_on: !reset []
    environment:
      MUSE_BROWSER_LOGIN: "off"
  muse-browser:
    profiles: ["disabled"]
EOF
  else
    rm -f "${INSTALL_DIR}/docker-compose.override.yml"
  fi

  local proxy_enabled="false"
  [ -n "$PROXY_URL" ] && proxy_enabled="true"

  local repo_lower clean_token clean_proxy clean_tag clean_image
  repo_lower="$(printf "%s" "$REPO" | tr '[:upper:]' '[:lower:]')"
  clean_token="$(escape_env_value "$ADMIN_TOKEN")"
  clean_proxy="$(escape_env_value "$PROXY_URL")"
  clean_tag="$(escape_env_value "$IMAGE_TAG")"
  clean_image="$(escape_env_value "ghcr.io/${repo_lower}")"

  local env_file="${INSTALL_DIR}/.env"
  local tmp_env="${env_file}.tmp.$$"
  : > "$tmp_env"
  if [ -f "$env_file" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        "# Generated by Muse Connect install.sh"*|"# Generated by MuseConnect install.sh"*|"# Generated by muse2gate install.sh"*) continue ;;
      esac
      local key="${line%%=*}"
      case "$key" in
        MUSE_CONNECT_LANGUAGE|MUSE2GATE_LANGUAGE|MUSE_CONNECT_HOST|MUSE_CONNECT_PORT|MUSE_CONNECT_HOST_PORT|MUSE_CONNECT_DATA_DIR|MUSE_CONNECT_IMAGE_TAG|MUSE_CONNECT_IMAGE|INSTALL_FFMPEG|ADMIN_TOKEN|MUSE_BROWSER_LOGIN|MUSE_BROWSER_ALLOW_REMOTE_HTTP|PROXY_ENABLED|HTTP_PROXY|HTTPS_PROXY|UPDATE_CHECK_REPO)
          continue ;;
      esac
      printf '%s\n' "$line" >> "$tmp_env"
    done < "$env_file"
  fi
  cat >> "$tmp_env" <<EOF
# Generated by Muse Connect install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)
MUSE_CONNECT_HOST=0.0.0.0
MUSE_CONNECT_PORT=8080
MUSE_CONNECT_HOST_PORT=${HOST_PORT}
MUSE_CONNECT_DATA_DIR=/app/data
MUSE_CONNECT_IMAGE=${clean_image}
MUSE_CONNECT_IMAGE_TAG=${clean_tag}
INSTALL_FFMPEG=${USE_FFMPEG}

ADMIN_TOKEN=${clean_token}
MUSE_BROWSER_LOGIN=${browser_mode}
MUSE_BROWSER_ALLOW_REMOTE_HTTP=${ALLOW_REMOTE_HTTP}

PROXY_ENABLED=${proxy_enabled}
HTTP_PROXY=${clean_proxy}
HTTPS_PROXY=${clean_proxy}

UPDATE_CHECK_REPO=${REPO}
MUSE_CONNECT_LANGUAGE=id
EOF
  mv "$tmp_env" "$env_file"
  chmod 600 "$env_file"

  mkdir -p "${INSTALL_DIR}/data"
  chmod 700 "${INSTALL_DIR}/data" 2>/dev/null || true
  # Container runs as non-root UID 10001 (muse)
  if [ "$(id -u)" -eq 0 ] || [ -n "$SUDO" ]; then
    run_root chown -R 10001:10001 "${INSTALL_DIR}/data" 2>/dev/null || true
  else
    warn "root/sudo tidak terdeteksi, sehingga tidak dapat mengubah pemilik direktori data/ menjadi UID 10001. Izin direktori telah dilonggarkan agar kontainer dapat menulis ke dalamnya."
    chmod -R a+rwX "${INSTALL_DIR}/data" 2>/dev/null || true
  fi
  ok "Telah ditulis ke ${INSTALL_DIR}/.env dan direktori data telah diinisialisasi"
}

start_services() {
  cd "$INSTALL_DIR"
  if [ "$BUILD_LOCAL" -eq 1 ]; then
    info "Sedang membangun image secara lokal (INSTALL_FFMPEG=${USE_FFMPEG})..."
    "${DOCKER_CMD[@]}" compose build --build-arg "INSTALL_FFMPEG=${USE_FFMPEG}"
  else
    info "Sedang menarik image ghcr.io/$(printf "%s" "$REPO" | tr '[:upper:]' '[:lower:]'):${IMAGE_TAG} ..."
    "${DOCKER_CMD[@]}" compose pull
  fi

  info "Sedang memulai layanan Muse Connect..."
  "${DOCKER_CMD[@]}" compose up -d

  if command -v curl >/dev/null 2>&1; then
    info "Menunggu layanan siap (http://127.0.0.1:${HOST_PORT}/healthz)..."
    local i=0
    while [ "$i" -lt 45 ]; do
      if curl --noproxy '*' -fsS "http://127.0.0.1:${HOST_PORT}/healthz" >/dev/null 2>&1; then
        ok "Muse Connect Lulus pemeriksaan kesehatan"
        return 0
      fi
      sleep 1
      i=$((i + 1))
    done
    warn "Waktu tunggu telah habis. Silakan jalankan perintah `docker compose logs -f muse-connect` untuk melihat log proses startup."
  fi
}

print_summary() {
  local host_ip=""
  if command -v hostname >/dev/null 2>&1; then
    host_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  printf "\n"
  printf "%b============================================================%b\n" "${C_GREEN}${C_BOLD}" "${C_RESET}"
  printf "%bPemasangan Muse Connect telah selesai%b\n" "${C_GREEN}${C_BOLD}" "${C_RESET}"
  printf "%b============================================================%b\n" "${C_GREEN}${C_BOLD}" "${C_RESET}"
  printf "Direktori instalasi:       %s\n" "${INSTALL_DIR}"
  printf "Tag cermin:       %s (FFmpeg: %s)\n" "${IMAGE_TAG}" "${USE_FFMPEG}"
  printf "Alamat akses perangkat ini:   http://127.0.0.1:%s\n" "${HOST_PORT}"
  if [ -n "$host_ip" ]; then
    printf "Alamat jaringan lokal:     http://%s:%s\n" "${host_ip}" "${HOST_PORT}"
  fi
  printf "Token Administrator:   %s\n" "${ADMIN_TOKEN}"
  printf "\n"
  if [ "$USE_BROWSER" = "true" ]; then
    if [ "$ALLOW_REMOTE_HTTP" = "true" ]; then
      printf "Masuk melalui browser web lintas komputer: Browser tanpa antarmuka telah diaktifkan, sehingga memungkinkan jaringan lokal tepercaya HTTP untuk masuk secara langsung. \n"
    else
      printf "Masuk ke situs web dari komputer lain: Browser tanpa antarmuka telah diaktifkan; disarankan untuk mengakses melalui HTTPS proxy terbalik, atau melalui SSH port forwarding: \n"
      printf "                ssh -N -L %s:127.0.0.1:%s user@IP_server\n" "${HOST_PORT}" "${HOST_PORT}"
    fi
  else
    printf "Metode masuk akun:   Telah dinonaktifkan muse-browser, silakan gunakan impor manual di bagian “Manajemen Akun” pada konsol Cookie. \n"
  fi
  printf "\n"
  printf "Perintah pemeliharaan yang umum digunakan:\n"
  printf "  cd %s\n" "${INSTALL_DIR}"
  printf "  docker compose logs -f muse-connect\n"
  printf "  docker compose restart\n"
  printf "  docker compose pull && docker compose up -d\n"
  printf "\n"
}

main() {
  parse_args "$@"
  if [ "$(uname -s)" != "Linux" ] && [ "$DRY_RUN" -ne 1 ]; then
    warn "Sistem saat ini adalah $(uname -s), skrip ini terutama ditujukan untuk Linux server Docker Compose."
  fi
  detect_sudo
  collect_options
  if [ "$DRY_RUN" -ne 1 ]; then
    ensure_docker
  fi
  prepare_files
  if [ "$DRY_RUN" -eq 1 ]; then
    ok "Dry-run telah selesai, gambar belum diunduh dan kontainer belum dijalankan"
  else
    start_services
  fi
  print_summary
}

main "$@"
