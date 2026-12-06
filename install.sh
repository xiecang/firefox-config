#!/usr/bin/env bash
# =============================================================================
# Firefox-Config One-Click Installer (macOS / Linux)
# Supports both local checkout (`./install.sh`) and remote curl-pipe execution:
#   curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash
# =============================================================================
set -euo pipefail

REPO_OWNER="xiecang"
REPO_NAME="firefox-config"
BRANCH="${FIREFOX_CONFIG_BRANCH:-master}"

PROFILE_ARG=""
PROFILE_NAME="default-release"
PROGRAM_DIR_ARG=""
SKIP_PROGRAM=0
WITH_ADDONS=0
NO_RESTART=0
DRY_RUN=0

TMP_ROOT=""
cleanup() {
  if [[ -n "$TMP_ROOT" && -d "$TMP_ROOT" ]]; then
    rm -rf "$TMP_ROOT"
  fi
}
trap cleanup EXIT

log()  { printf '[firefox-config] %s\n' "$*"; }
warn() { printf '[firefox-config] WARN: %s\n' "$*" >&2; }
die()  { printf '[firefox-config] ERROR: %s\n' "$*" >&2; exit 1; }

print_help() {
  cat <<'EOF'
Firefox-Config One-Click Installer (macOS / Linux)

Usage:
  ./install.sh [options]
  curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash -s -- [options]

Options:
  --profile <dir>        Target Firefox profile directory (default: auto-discover via profiles.ini).
  --profile-name <name>  Profile name/suffix for auto-discovery (default: default-release).
  --program-dir <dir>    Firefox application resources directory for fx-autoconfig (default: auto-detect).
  --skip-program         Skip deploying program/config.js & program/defaults/ (profile-only update).
  --with-addons          Download recommended signed XPIs (Sidebery, ATBC, Multi-Account Containers) from AMO.
  --no-restart           Do not quit or relaunch Firefox automatically.
  --branch <ref>         Git branch/ref when downloading remotely (default: master).
  --dry-run              Preview all planned actions without modifying files or processes.
  -h, --help             Show this help message.

Examples:
  ./install.sh --dry-run
  ./install.sh
  ./install.sh --with-addons
  ./install.sh --profile "/path/to/profile" --skip-program --no-restart
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --profile)
        [[ $# -ge 2 ]] || die "--profile requires a path argument"
        PROFILE_ARG="$2"
        shift 2
        ;;
      --profile-name)
        [[ $# -ge 2 ]] || die "--profile-name requires a name argument"
        PROFILE_NAME="$2"
        shift 2
        ;;
      --program-dir)
        [[ $# -ge 2 ]] || die "--program-dir requires a path argument"
        PROGRAM_DIR_ARG="$2"
        shift 2
        ;;
      --skip-program)
        SKIP_PROGRAM=1
        shift
        ;;
      --with-addons)
        WITH_ADDONS=1
        shift
        ;;
      --no-restart)
        NO_RESTART=1
        shift
        ;;
      --branch)
        [[ $# -ge 2 ]] || die "--branch requires a ref argument"
        BRANCH="$2"
        shift 2
        ;;
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      -h|--help)
        print_help
        exit 0
        ;;
      *)
        die "Unknown option: $1 (run with --help for usage)"
        ;;
    esac
  done
}

detect_os() {
  case "$(uname -s)" in
    Darwin) printf 'darwin' ;;
    Linux)  printf 'linux' ;;
    *)      die "Unsupported OS: $(uname -s). On Windows, run install.ps1 in PowerShell." ;;
  esac
}

get_firefox_base_dir() {
  local os_name="$1"
  if [[ "$os_name" == "darwin" ]]; then
    printf '%s/Library/Application Support/Firefox' "$HOME"
  else
    printf '%s/.mozilla/firefox' "$HOME"
  fi
}

detect_program_dir() {
  local os_name="$1"
  if [[ -n "$PROGRAM_DIR_ARG" ]]; then
    printf '%s' "$PROGRAM_DIR_ARG"
    return 0
  fi
  if [[ "$os_name" == "darwin" ]]; then
    if [[ -d "/Applications/Firefox.app/Contents/Resources" ]]; then
      printf '%s' "/Applications/Firefox.app/Contents/Resources"
      return 0
    fi
    if [[ -d "$HOME/Applications/Firefox.app/Contents/Resources" ]]; then
      printf '%s' "$HOME/Applications/Firefox.app/Contents/Resources"
      return 0
    fi
  else
    local cand
    for cand in /usr/lib/firefox /usr/lib64/firefox /opt/firefox; do
      if [[ -d "$cand" ]]; then
        printf '%s' "$cand"
        return 0
      fi
    done
  fi
  return 1
}

# Parse profiles.ini matching deploy.mjs priority:
# 1) Exact Name == PROFILE_NAME or Path ending with .<PROFILE_NAME>
# 2) [Install*] Default=<Path>
# 3) Profile with Default=1
parse_profiles_ini() {
  local ini_file="$1"
  local base_dir="$2"
  local wanted="$3"

  awk -v base="$base_dir" -v wanted="$wanted" '
    function trim(s) { gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", s); return s }
    function flush_section() {
      if (sec ~ /^Install/ && cur_default != "") {
        install_defaults[cur_default] = 1
      } else if (sec ~ /^Profile/ && cur_path != "") {
        idx++
        p_name[idx] = cur_name
        p_path[idx] = cur_path
        p_rel[idx]  = (cur_rel == "" ? "1" : cur_rel)
        p_def[idx]  = cur_default
      }
      cur_name = ""; cur_path = ""; cur_rel = ""; cur_default = ""
    }
    function resolve_path(p, rel) {
      if (rel == "0") return p
      return base "/" p
    }
    BEGIN { sec = ""; idx = 0 }
    {
      line = trim($0)
      if (line == "" || line ~ /^[#;]/) next
      if (line ~ /^\[.*\]$/) {
        flush_section()
        sec = substr(line, 2, length(line) - 2)
        next
      }
      eq = index(line, "=")
      if (eq > 0) {
        k = trim(substr(line, 1, eq - 1))
        v = trim(substr(line, eq + 1))
        if (k == "Name") cur_name = v
        else if (k == "Path") cur_path = v
        else if (k == "IsRelative") cur_rel = v
        else if (k == "Default") cur_default = v
      }
    }
    END {
      flush_section()
      suffix = "." wanted
      # Pass 1: exact name or suffix match
      for (i = 1; i <= idx; i++) {
        p = p_path[i]
        if (p_name[i] == wanted || (length(p) >= length(suffix) && substr(p, length(p) - length(suffix) + 1) == suffix)) {
          print resolve_path(p, p_rel[i])
          exit
        }
      }
      # Pass 2: Install* default or Default=1
      for (i = 1; i <= idx; i++) {
        if (p_def[i] == "1" || (p_path[i] in install_defaults)) {
          print resolve_path(p_path[i], p_rel[i])
          exit
        }
      }
    }
  ' "$ini_file"
}

discover_profile() {
  local os_name="$1"
  if [[ -n "$PROFILE_ARG" ]]; then
    printf '%s' "$PROFILE_ARG"
    return 0
  fi

  local base_dir
  base_dir="$(get_firefox_base_dir "$os_name")"
  local ini_file="$base_dir/profiles.ini"

  if [[ -f "$ini_file" ]]; then
    local found=""
    found="$(parse_profiles_ini "$ini_file" "$base_dir" "$PROFILE_NAME" || true)"
    if [[ -n "$found" && -d "$found" ]]; then
      printf '%s' "$found"
      return 0
    fi
  fi

  local profiles_dir="$base_dir/Profiles"
  if [[ -d "$profiles_dir" ]]; then
    local entry
    for entry in "$profiles_dir"/*; do
      [[ -d "$entry" ]] || continue
      local bn
      bn="$(basename "$entry")"
      if [[ "$bn" == "$PROFILE_NAME" || "$bn" == *".$PROFILE_NAME" ]]; then
        printf '%s' "$entry"
        return 0
      fi
    done
  fi

  die "Could not auto-discover Firefox profile \"$PROFILE_NAME\" under $base_dir. Pass --profile \"<path>\" explicitly (check about:profiles)."
}

resolve_startup_cache_dir() {
  local os_name="$1"
  local profile_dir="$2"
  local folder
  folder="$(basename "$profile_dir")"
  if [[ "$os_name" == "darwin" ]]; then
    local mac_parent="$HOME/Library/Caches/Firefox/Profiles/$folder"
    if [[ -d "$mac_parent" ]]; then
      printf '%s/startupCache' "$mac_parent"
      return 0
    fi
  fi
  printf '%s/startupCache' "$profile_dir"
}

resolve_source_dir() {
  local script_path="${BASH_SOURCE[0]:-}"
  if [[ -n "$script_path" && -f "$script_path" ]]; then
    local local_dir
    local_dir="$(cd "$(dirname "$script_path")" && pwd)"
    if [[ -f "$local_dir/user.js" && -f "$local_dir/chrome/userChrome.css" && -f "$local_dir/program/config.js" ]]; then
      printf '%s' "$local_dir"
      return 0
    fi
  fi

  local tarball_url="https://github.com/${REPO_OWNER}/${REPO_NAME}/archive/refs/heads/${BRANCH}.tar.gz"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] download $tarball_url" >&2
    printf '%s' "__REMOTE_SOURCE__"
    return 0
  fi

  command -v curl >/dev/null 2>&1 || die "curl is required for remote installation."
  command -v tar  >/dev/null 2>&1 || die "tar is required for remote installation."

  TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/firefox-config-install-XXXXXX")"
  log "Downloading ${REPO_OWNER}/${REPO_NAME} (${BRANCH})..." >&2
  curl -fsSL "$tarball_url" | tar -xz -C "$TMP_ROOT"

  local extracted=""
  extracted="$(find "$TMP_ROOT" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [[ -n "$extracted" && -f "$extracted/user.js" ]] || die "Downloaded archive is missing expected repository files."
  printf '%s' "$extracted"
}

is_firefox_running() {
  local os_name="$1"
  if [[ "$os_name" == "darwin" ]]; then
    pgrep -x firefox >/dev/null 2>&1
  else
    pgrep -x firefox >/dev/null 2>&1 || pgrep -x firefox-bin >/dev/null 2>&1
  fi
}

quit_firefox_gracefully() {
  local os_name="$1"
  if ! is_firefox_running "$os_name"; then
    log "Firefox is not currently running."
    return 1
  fi
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] gracefully quit running Firefox"
    return 0
  fi
  log "Requesting Firefox to quit gracefully..."
  if [[ "$os_name" == "darwin" ]]; then
    osascript -e 'tell application "Firefox" to quit' >/dev/null 2>&1 || true
  else
    pkill -TERM -x firefox >/dev/null 2>&1 || true
  fi
  local i
  for i in $(seq 1 30); do
    if ! is_firefox_running "$os_name"; then
      log "Firefox exited cleanly."
      return 0
    fi
    sleep 0.5
  done
  die "Firefox did not exit within 15 seconds. Please close Firefox manually and re-run."
}

launch_firefox() {
  local os_name="$1"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] launch Firefox"
    return 0
  fi
  log "Launching Firefox..."
  if [[ "$os_name" == "darwin" ]]; then
    open -a Firefox
  else
    nohup firefox >/dev/null 2>&1 </dev/null &
  fi
}

backup_if_exists() {
  local target="$1"
  local stamp="$2"
  if [[ -e "$target" || -L "$target" ]]; then
    local backup="${target}.backup-${stamp}"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      log "[dry-run] backup $target -> $backup"
    else
      mv "$target" "$backup"
      log "Backed up $target -> $backup"
    fi
  fi
}

install_program_files() {
  local src_dir="$1"
  local program_dir="$2"
  local cfg_src="$src_dir/program/config.js"
  local pref_src="$src_dir/program/defaults/pref/config-prefs.js"
  local cfg_dst="$program_dir/config.js"
  local pref_dst="$program_dir/defaults/pref/config-prefs.js"

  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] copy program/config.js -> $cfg_dst"
    log "[dry-run] copy program/defaults/pref/config-prefs.js -> $pref_dst"
    return 0
  fi

  if [[ -w "$program_dir" ]] && ([[ ! -e "$program_dir/defaults/pref" ]] || [[ -w "$program_dir/defaults/pref" ]]); then
    mkdir -p "$program_dir/defaults/pref"
    cp "$cfg_src" "$cfg_dst"
    cp "$pref_src" "$pref_dst"
    log "Installed fx-autoconfig loader -> $program_dir"
    return 0
  fi

  if [[ -t 0 ]] && command -v sudo >/dev/null 2>&1; then
    log "Elevated permissions needed to write into $program_dir (invoking sudo)..."
    sudo mkdir -p "$program_dir/defaults/pref"
    sudo cp "$cfg_src" "$cfg_dst"
    sudo cp "$pref_src" "$pref_dst"
    log "Installed fx-autoconfig loader -> $program_dir"
    return 0
  fi

  warn "No write permission for $program_dir in non-interactive shell. Run manually to enable fx-autoconfig:"
  printf '  sudo mkdir -p "%s/defaults/pref"\n' "$program_dir" >&2
  printf '  sudo cp "<repo>/program/config.js" "%s"\n' "$cfg_dst" >&2
  printf '  sudo cp "<repo>/program/defaults/pref/config-prefs.js" "%s"\n' "$pref_dst" >&2
}

install_recommended_addons() {
  local profile_dir="$1"
  local ext_dir="$profile_dir/extensions"

  local addons=(
    "Sidebery|sidebery|{3c078156-979c-498b-8990-85f7987dd929}.xpi"
    "Adaptive Tab Bar Colour|adaptive-tab-bar-colour|ATBC@EasonWong.xpi"
    "Firefox Multi-Account Containers|multi-account-containers|@testpilot-containers.xpi"
  )

  if [[ "$DRY_RUN" -eq 1 ]]; then
    local item name slug xpi
    for item in "${addons[@]}"; do
      IFS='|' read -r name slug xpi <<< "$item"
      log "[dry-run] download $name -> $ext_dir/$xpi"
    done
    return 0
  fi

  command -v curl >/dev/null 2>&1 || die "curl is required for --with-addons."
  mkdir -p "$ext_dir"

  local item name slug xpi dst url
  for item in "${addons[@]}"; do
    IFS='|' read -r name slug xpi <<< "$item"
    dst="$ext_dir/$xpi"
    if [[ -f "$dst" ]]; then
      log "Add-on already present, skipping: $name ($xpi)"
      continue
    fi
    url="https://addons.mozilla.org/firefox/downloads/latest/${slug}/latest.xpi"
    log "Downloading $name from Mozilla Add-ons..."
    curl -fsSL "$url" -o "$dst"
  done
}

main() {
  parse_args "$@"

  local os_name
  os_name="$(detect_os)"

  local src_dir
  src_dir="$(resolve_source_dir)"

  local profile_dir
  profile_dir="$(discover_profile "$os_name")"
  [[ -d "$profile_dir" ]] || die "Profile directory does not exist: $profile_dir"

  if [[ "$src_dir" != "__REMOTE_SOURCE__" ]]; then
    local abs_src abs_prof
    abs_src="$(cd "$src_dir" && pwd)"
    abs_prof="$(cd "$profile_dir" && pwd)"
    [[ "$abs_src" != "$abs_prof" ]] || die "Refusing to deploy into the repository root itself."
  fi

  if [[ "$DRY_RUN" -eq 0 && ! -w "$profile_dir" ]]; then
    die "No write permission for $profile_dir. On macOS, run this installer in Terminal.app or grant Full Disk Access."
  fi

  log "Target profile: $profile_dir"

  local was_running=0
  if [[ "$NO_RESTART" -eq 0 ]]; then
    if quit_firefox_gracefully "$os_name"; then
      was_running=1
    fi
  fi

  local stamp
  stamp="$(date +%Y%m%d-%H%M%S)"

  # 1. Deploy chrome/ (always copy mode; macOS content sandbox blocks symlinks for userContent.css)
  backup_if_exists "$profile_dir/chrome" "$stamp"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] copy chrome/ -> $profile_dir/chrome"
  else
    cp -R "$src_dir/chrome" "$profile_dir/chrome"
    log "Copied chrome/ -> $profile_dir/chrome"
  fi

  # 2. Deploy user.js
  backup_if_exists "$profile_dir/user.js" "$stamp"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] copy user.js -> $profile_dir/user.js"
  else
    cp "$src_dir/user.js" "$profile_dir/user.js"
    log "Copied user.js -> $profile_dir/user.js"
  fi

  # 3. Deploy program/ (fx-autoconfig loader)
  if [[ "$SKIP_PROGRAM" -eq 0 ]]; then
    local program_dir=""
    if program_dir="$(detect_program_dir "$os_name")"; then
      install_program_files "$src_dir" "$program_dir"
    else
      warn "Could not auto-detect Firefox application directory. Pass --program-dir \"<path>\" to install fx-autoconfig."
    fi
  else
    log "Skipping program/ deployment (--skip-program)."
  fi

  # 4. Optional companion add-ons
  if [[ "$WITH_ADDONS" -eq 1 ]]; then
    install_recommended_addons "$profile_dir"
  fi

  # 5. Clear startupCache so updated CSS/JS/loader take effect immediately
  local cache_dir
  cache_dir="$(resolve_startup_cache_dir "$os_name" "$profile_dir")"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    log "[dry-run] clear startupCache $cache_dir"
  elif [[ -d "$cache_dir" ]]; then
    rm -rf "$cache_dir"
    log "Cleared startupCache: $cache_dir"
  else
    log "No startupCache found at $cache_dir (skipped)."
  fi

  # 6. Relaunch Firefox
  if [[ "$NO_RESTART" -eq 0 && "$was_running" -eq 1 ]]; then
    launch_firefox "$os_name"
  fi

  cat <<EOF

[firefox-config] Installation complete!
Next steps:
  1. Open Firefox (if not auto-restarted).
  2. Install/enable Sidebery (recommended) and optionally ATBC:
     - Sidebery: https://addons.mozilla.org/firefox/addon/sidebery/
     - ATBC (optional): https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/
  3. Import presets from extensions/ (see extensions/README.md):
     - Sidebery Settings -> Help -> Import data -> extensions/sidebery/sidebery-config.json
     - ATBC Settings (optional) -> Import settings -> extensions/atbc/atbc_pref.json
  4. Press Alt+S (or click the pin icon in the sidebar header) anytime to toggle Sidebery auto-hide.
EOF
}

main "$@"
