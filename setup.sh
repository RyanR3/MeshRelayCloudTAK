#!/usr/bin/env bash
#
# MeshRelay for CloudTAK: makes the two settings that the plugin needs, on the
# machine that runs CloudTAK in Docker. The plugin itself is uploaded in
# CloudTAK. With --built-in the script builds it into CloudTAK instead.
#
# Copyright (C) 2026 Ryan Fridlich
# SPDX-License-Identifier: AGPL-3.0-only
#
#   git clone --depth 1 https://github.com/RyanR3/MeshRelayCloudTAK.git
#   sudo bash MeshRelayCloudTAK/setup.sh
#
# Run it with --help for the options. It shows what it will do and asks before
# it changes anything. It can be run again at any time.

set -euo pipefail
umask 022

BUILT_FOR='14.10.0'     # the CloudTAK version the plugin was checked against
MIN_CLOUDTAK='14.10.0'
MIN_MESHRELAY='4.26.0'

PLUGIN='meshrelay'
CSP_VAR='NGINX_CSP_CONNECT_SRC'
WHOAMI='/api/console/whoami'
ORIGINS_ENV='MESHRELAY_CONSOLE_ORIGINS'
UNIT='ptt-server'
MARK='# MeshRelay setup.sh'
IGNORE_HEAD='# MeshRelay setup.sh: made from .dockerignore, and keeps the plugin folders in the build.'
OVERRIDE_HEAD='# Made by MeshRelay setup.sh. You can add your own CloudTAK settings here.'
PORTAL_MARK='Managed by TAK Portal'
INFRATAK_MARK='# TAKWERX: CloudTAK container overrides'

CT=''
CT_URL=''
MR_URL=''
YES=0
DRY=0
ALLOW_CONSOLE=0
UNINSTALL=0
REBUILD=0
BUILT_IN=0                  # 1: build the plugin into CloudTAK
TAKE_OUT=0                  # 1: remove a built-in copy
BACKUP_ROOT='/var/backups/meshrelay-cloudtak'

usage() {
    cat <<'EOF'
MeshRelay for CloudTAK setup

  sudo bash setup.sh [options]              allow CloudTAK and MeshRelay to talk
  sudo bash setup.sh --uninstall [options]  take the settings away again

The plugin itself is a file, meshrelay-<version>.tar.gz. A CloudTAK
administrator uploads it, or installs it from TAK Portal's Marketplace.

Options
  --cloudtak-dir DIR    CloudTAK's folder (found by itself when left out)
  --cloudtak-url URL    CloudTAK's address, for example https://map.example.com
  --meshrelay-url URL   MeshRelay's address, for example https://meshrelay.example.com
  --yes                 do not ask; use the addresses given or found. Does not
                        change MeshRelay: see --allow-console
  --allow-console       answer yes to the MeshRelay question: change its list of
                        allowed web apps and restart it. Only used when MeshRelay
                        runs on this machine
  --dry-run             only show what would be done
  --remove-built-in     also remove a copy that was built into CloudTAK (v1.0),
                        and build CloudTAK again without it
  --built-in            build the plugin into CloudTAK, for everyone, instead of
                        uploading it. Use this again after a CloudTAK update
  --rebuild             with --built-in: build again even when nothing changed
  --backup-dir DIR      where copies of changed files go
                        (/var/backups/meshrelay-cloudtak)
  --help                show this text
EOF
}

# ---------------------------------------------------------------- messages ---

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
ok()   { printf '  ok    %s\n' "$*"; }
note() { printf '  note  %s\n' "$*"; }
warn() { printf '  WARNING: %s\n' "$*" >&2; }
die()  { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

# ask QUESTION: yes or no, from the terminal
ask() {
    local answer=''
    printf '\n%s [y/N] ' "$1"
    read -r answer || true
    case "$answer" in y|Y|yes|YES|Yes) return 0 ;; *) return 1 ;; esac
}

# ask_value QUESTION DEFAULT: the answer goes to REPLY_VALUE
ask_value() {
    local answer=''
    if [ -n "$2" ]; then printf '%s [%s]: ' "$1" "$2"; else printf '%s: ' "$1"; fi
    read -r answer || true
    REPLY_VALUE="${answer:-$2}"
}

have() { command -v "$1" >/dev/null 2>&1; }

# ----------------------------------------------------------------- options ---

need_value() { [ "$2" -ge 2 ] && [ "${3#--}" = "$3" ] || die "$1 needs a value. See --help."; }

while [ $# -gt 0 ]; do
    case "$1" in
        --cloudtak-dir)  need_value "$1" $# "${2:-}"; CT="$2"; shift 2 ;;
        --cloudtak-url)  need_value "$1" $# "${2:-}"; CT_URL="$2"; shift 2 ;;
        --meshrelay-url) need_value "$1" $# "${2:-}"; MR_URL="$2"; shift 2 ;;
        --backup-dir)    need_value "$1" $# "${2:-}"; BACKUP_ROOT="$2"; shift 2 ;;
        --yes|-y)        YES=1; shift ;;
        --allow-console) ALLOW_CONSOLE=1; shift ;;
        --dry-run)       DRY=1; shift ;;
        --uninstall)     UNINSTALL=1; shift ;;
        --rebuild)       REBUILD=1; shift ;;
        --built-in)      BUILT_IN=1; shift ;;
        --remove-built-in) TAKE_OUT=1; shift ;;
        --help|-h)       usage; exit 0 ;;
        *)               usage >&2; die "unknown option: $1" ;;
    esac
done

if [ "$BUILT_IN" = 1 ] && [ "$TAKE_OUT" = 1 ]; then die "--built-in and --remove-built-in are opposites."; fi
if [ "$REBUILD" = 1 ] && [ "$BUILT_IN" = 0 ]; then die "--rebuild only goes with --built-in."; fi
if [ "$UNINSTALL" = 1 ]; then BUILT_IN=0; TAKE_OUT=1; fi

# --------------------------------------------- before anything: can it run ---

[ "$(uname -s)" = 'Linux' ] || die "run this on the Linux machine that runs CloudTAK in Docker, not here."

SELF="${BASH_SOURCE[0]:-}"
if [ -z "$SELF" ] || [ ! -f "$SELF" ]; then
    die "run this script from a file. Get it first:
  git clone --depth 1 https://github.com/RyanR3/MeshRelayCloudTAK.git
  sudo bash MeshRelayCloudTAK/setup.sh"
fi
HERE="$(cd "$(dirname "$SELF")" && pwd -P)"
SRC="$HERE/$PLUGIN"
[ "$BUILT_IN" = 0 ] || [ -f "$SRC/index.ts" ] || die "the $PLUGIN folder is missing next to this script ($SRC). Clone the whole repository, or unpack the whole release."
VERSION="$(sed -n 's/^  "version": "\([0-9.]*\)".*/\1/p' "$HERE/package.json" 2>/dev/null | head -n 1)" || true

[ "$(id -u)" = 0 ] || die "run it as root: sudo bash $SELF"
for tool in docker awk sed grep diff tar; do have "$tool" || die "$tool is not installed."; done
docker compose version >/dev/null 2>&1 || die "'docker compose' does not work here. Install the Docker Compose plugin."
case "$BACKUP_ROOT" in /?*) ;; *) die "--backup-dir must be a full path." ;; esac
if [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ ! -t 0 ]; then
    die "there is no terminal to ask questions on. Use --dry-run to look first, then --yes."
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/meshrelay-setup.XXXXXX")"
CHANGES="$TMP/changes"      # one line for each changed path: kind, path, copy
: > "$CHANGES"
PENDING=0                   # 1: files changed, CloudTAK not rebuilt yet
BACKUP=''

# ------------------------------------------------------------ small helpers ---

owner_of() { stat -c '%u:%g' "$1" 2>/dev/null || stat -f '%u:%g' "$1"; }
mode_of()  { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }

# ver_ge A B: A is B or later (numbers only; "v" and suffixes are ignored)
ver_ge() {
    awk -v a="$1" -v b="$2" 'BEGIN {
        sub(/^v/, "", a); sub(/^v/, "", b); sub(/[^0-9.].*$/, "", a); sub(/[^0-9.].*$/, "", b)
        n = split(a, x, "."); split(b, y, ".")
        if (n < 2) exit 1
        for (i = 1; i <= 3; i++) { if (x[i] + 0 > y[i] + 0) exit 0; if (x[i] + 0 < y[i] + 0) exit 1 }
        exit 0 }'
}

tracked() { have git && git -c 'safe.directory=*' -C "$CT" ls-files --error-unmatch -- "$1" >/dev/null 2>&1; }

in_list() { # in_list ITEM COMMA_LIST
    printf '%s' "$2" | tr ',' '\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//' | grep -Fx -- "$1" >/dev/null
}

# ---------------------------------------------------------- backups, undo ---

backup_start() {
    [ -z "$BACKUP" ] || return 0
    local stamp; stamp="$(date +%Y%m%d-%H%M%S)"
    BACKUP="$BACKUP_ROOT/$stamp"
    while [ -e "$BACKUP" ]; do BACKUP="$BACKUP_ROOT/$stamp.$$"; stamp="$stamp.1"; done
    mkdir -p "$BACKUP_ROOT"
    mkdir "$BACKUP"
    chmod 700 "$BACKUP"     # may hold settings with secrets
}

# save PATH: keeps a copy, or notes that there was nothing
save() {
    backup_start
    local copy="$BACKUP$1"
    if [ -e "$1" ]; then
        mkdir -p "$(dirname "$copy")"
        cp -Rp "$1" "$copy"
        printf 'changed\t%s\t%s\n' "$1" "$copy" >> "$CHANGES"
    else
        printf 'new\t%s\t\n' "$1" >> "$CHANGES"
    fi
}

plugin_dir_guard() { # only ever remove <CloudTAK>/app/plugins/meshrelay
    [ -n "$CT" ] && [ -f "$CT/api/nginx.conf.js" ] && [ "$1" = "$CT/app/plugins/$PLUGIN" ] && [ ! -L "$1" ] ||
        die "refusing to remove $1"
}

# put_back: undo the changes to CloudTAK's folder
put_back() {
    local kind path copy
    while IFS="$(printf '\t')" read -r kind path copy; do
        [ -n "$path" ] || continue
        if [ -d "$path" ]; then
            plugin_dir_guard "$path"
            rm -rf -- "$path"
        elif [ "$kind" = new ]; then
            rm -f -- "$path"
        fi
        if [ "$kind" = changed ]; then
            if [ -d "$copy" ]; then cp -Rp "$copy" "$path"
            else cp -p "$copy" "$path"; fi
        fi
    done < "$CHANGES"
    : > "$CHANGES"
    PENDING=0
}

finish() {
    local code=$?
    trap - EXIT
    if [ "$PENDING" = 1 ]; then
        say ''
        say "Stopped before CloudTAK was rebuilt. Putting its files back as they were."
        put_back || warn "could not put everything back. The copies are in $BACKUP"
        say "The running CloudTAK was not touched."
    fi
    case "$TMP" in */meshrelay-setup.??????) rm -rf -- "$TMP" ;; esac
    exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# -------------------------------------------------------- finding CloudTAK ---

is_cloudtak() { [ -f "$1/api/nginx.conf.js" ] && [ -d "$1/app/plugins" ] && [ -f "$1/Dockerfile" ]; }

api_containers() { docker ps -aq --filter 'label=com.docker.compose.service=api' 2>/dev/null || true; }

label() { docker inspect -f "{{ index .Config.Labels \"com.docker.compose.$2\" }}" "$1" 2>/dev/null || true; }

find_cloudtak() {
    local found="$TMP/found" id dir
    if [ -n "$CT" ]; then
        [ -d "$CT" ] || die "there is no folder $CT"
        CT="$(cd "$CT" && pwd -P)"
        is_cloudtak "$CT" || die "$CT is not a CloudTAK source folder (no app/plugins, api/nginx.conf.js or Dockerfile)."
        return 0
    fi
    : > "$found"
    for id in $(api_containers); do
        dir="$(label "$id" project.working_dir)"
        if [ -n "$dir" ] && [ -d "$dir" ] && is_cloudtak "$dir"; then (cd "$dir" && pwd -P) >> "$found"; fi
    done
    if [ ! -s "$found" ]; then
        for dir in /home/takwerx/CloudTAK /root/CloudTAK "${SUDO_USER:+/home/$SUDO_USER/CloudTAK}"; do
            if [ -n "$dir" ] && is_cloudtak "$dir"; then (cd "$dir" && pwd -P) >> "$found"; fi
        done
    fi
    sort -u "$found" > "$found.u"
    case "$(grep -c . "$found.u" || true)" in
        0) die "CloudTAK was not found on this machine. If it is here, give its folder: --cloudtak-dir DIR
This script supports CloudTAK built from its source folder with Docker Compose." ;;
        1) CT="$(cat "$found.u")" ;;
        *) die "there is more than one CloudTAK here. Choose one with --cloudtak-dir:
$(sed 's/^/  /' "$found.u")" ;;
    esac
}

env_value() { # env_value NAME: from CloudTAK's .env
    [ -f "$CT/.env" ] || return 0
    sed -n "s/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}$1=//p" "$CT/.env" | tail -n 1 |
        sed 's/[[:space:]]*$//; s/^"\(.*\)"$/\1/; s/^'\''\(.*\)'\''$/\1/'
}

# ----------------------------------------------------------- Docker Compose ---

PROJECT=''
API_ID=''
dc() { (cd "$CT" && if [ -n "$PROJECT" ]; then docker compose -p "$PROJECT" "$@"; else docker compose "$@"; fi) </dev/null; }

find_project() {
    local id dir
    for id in $(api_containers); do
        dir="$(label "$id" project.working_dir)"
        [ -n "$dir" ] && [ -d "$dir" ] || continue
        if [ "$(cd "$dir" && pwd -P)" = "$CT" ]; then
            PROJECT="$(label "$id" project)"
            API_ID="$id"
        fi
    done
}

# Which files "docker compose" loads in CloudTAK's folder, one full path a line.
list_compose_files() {
    local list f base=''
    list="$(env_value COMPOSE_FILE)"
    if [ -n "$list" ]; then
        printf '%s\n' "$list" | tr ':' '\n' | while IFS= read -r f; do
            [ -n "$f" ] || continue
            case "$f" in /*) printf '%s\n' "$f" ;; *) printf '%s\n' "$CT/${f#./}" ;; esac
        done
        return 0
    fi
    for f in compose.yaml compose.yml docker-compose.yml docker-compose.yaml; do
        if [ -f "$CT/$f" ]; then base="$f"; break; fi
    done
    [ -n "$base" ] || return 0
    printf '%s\n' "$CT/$base"
    for f in compose.override.yml compose.override.yaml docker-compose.override.yml docker-compose.override.yaml; do
        if [ -f "$CT/$f" ]; then printf '%s\n' "$CT/$f"; break; fi
    done
}

real_path() { (cd "$(dirname "$1")" 2>/dev/null && printf '%s/%s\n' "$(pwd -P)" "$(basename "$1")") || printf '%s\n' "$1"; }

# config_with LIST OUT: what Compose makes of these files. Holds secrets, so it
# only ever goes to the temporary folder.
config_with() {
    local f
    set --  "$1" "$2"
    local list="$1" out="$2"
    set --
    while IFS= read -r f; do set -- "$@" -f "$f"; done < "$list"
    (umask 077; dc --project-directory "$CT" "$@" config > "$out" 2> "$out.err")
}

# The value of the CSP variable of the api service in Compose's own output.
csp_in() {
    awk -v var="$CSP_VAR" '
        /^[^ ]/ { top = $0 }
        /^  [^ ]/ { svc = $0 }
        top == "services:" && svc == "  api:" && index($0, "      " var ":") == 1 {
            v = substr($0, length(var) + 8); sub(/^ +/, "", v)
            q = substr(v, 1, 1)
            if (q == "\"" || q == "\047") v = substr(v, 2, length(v) - 2)
            if (q == "\047") gsub(/\047\047/, "\047", v)
            print v; exit }' "$1"
}

api_key_in() { # api_key_in FILE KEY: a direct key of the api service
    awk -v key="$2" '
        /^[^ ]/ { top = $0 } /^  [^ ]/ { svc = $0 }
        top == "services:" && svc == "  api:" && index($0, "    " key ":") == 1 {
            v = substr($0, length(key) + 6); sub(/^ +/, "", v); gsub(/^"|"$/, "", v); print v; found = 1; exit }
        END { exit !found }' "$1"
}

# csp_edit add|drop|cut IN OUT ADDRESS FULL
#   add   put ADDRESS in the variable of the api service. FULL is the whole
#         value to write when this file does not set the variable yet.
#   drop  take away the lines this script added
#   cut   take ADDRESS out of the value and leave the rest. When
#         nothing is left, the variable goes too
# Exit 3: the file is written in a way this cannot edit safely.
csp_edit() {
    awk -v mode="$1" -v src="$4" -v full="$5" -v var="$CSP_VAR" -v mark="$MARK" '
        function indent(s) { match(s, /^ */); return RLENGTH }
        function pad(n,  s) { s = ""; while (length(s) < n) s = s " "; return s }
        function blank(s) { return s ~ /^[ \t]*(#.*)?$/ }
        function bare(s, key) { return s ~ ("^ *" key ":[ \t]*(#.*)?$") }
        function give_up() { bad = 1; exit 3 }
        # first line inside the block that starts at line i, 0 when it is empty
        function first_child(i, list_ok,  j, d) {
            d = indent(line[i])
            for (j = i + 1; j <= n; j++) {
                if (blank(line[j])) continue
                if (indent(line[j]) > d) return j
                if (list_ok && indent(line[j]) == d && line[j] ~ /^ *- /) return j
                return 0
            }
            return 0
        }
        function child(i, key,  j, c, d) {
            c = first_child(i, 0); if (!c) return 0
            d = indent(line[c])
            for (j = c; j <= n; j++) {
                if (blank(line[j])) continue
                if (indent(line[j]) < d) return 0
                if (indent(line[j]) == d && line[j] ~ ("^ *\"?" key "\"?:")) return j
            }
            return 0
        }
        # Take line i out, and the keys above it that hold nothing else then. A
        # variable left empty would hide what an earlier compose file sets.
        function take_out(i,  j, p, d) {
            gone[i] = 1
            for (;;) {
                d = indent(line[i]); p = 0
                for (j = i - 1; j >= 1 && !p; j--) {
                    if (blank(line[j]) || (j in gone)) continue
                    if (indent(line[j]) < d || (indent(line[j]) == d && line[i] ~ /^ *- / && line[j] !~ /^ *- /)) p = j
                }
                if (!p || line[p] !~ /^ *"?[A-Za-z0-9_.-]+"?:[ \t]*(#.*)?$/) return
                for (j = p + 1; j <= n; j++) {
                    if (blank(line[j]) || (j in gone)) continue
                    if (indent(line[j]) > indent(line[p]) || (indent(line[j]) == indent(line[p]) && line[j] ~ /^ *- /)) return
                    break
                }
                if (indent(line[p]) == 0) { sub(/:/, ": {}", line[p]); return }
                gone[p] = 1; i = p
            }
        }
        function after(i, text) { extra[i] = extra[i] text "\n" }
        function change(v,  k, p, out, had) {
            k = split(v, p, ","); out = ""; had = 0
            for (i = 1; i <= k; i++) {
                gsub(/^[ \t]+|[ \t]+$/, "", p[i])
                if (p[i] == "") continue
                if (p[i] == src) { had = 1; if (mode == "cut") continue }
                out = out (out == "" ? "" : ",") p[i]
            }
            if (mode == "add" && !had) out = out (out == "" ? "" : ",") src
            return out
        }
        { sub(/\r$/, ""); line[++n] = $0; if ($0 ~ /^ *\t/) tabs = 1 }
        END {
            if (bad) exit 3
            if (mode == "drop") {
                for (i = 1; i <= n; i++) {
                    if (substr(line[i], length(line[i]) - length(mark) + 1) != mark) { print line[i]; continue }
                    if (index(line[i], "# was {}")) print "services: {}"
                }
                exit 0
            }
            if (tabs) give_up()
            at = 0
            for (i = 1; i <= n; i++) if (!blank(line[i]) && index(line[i], var)) { if (at) give_up(); at = i }
            if (at) {
                s = line[at]; tail = ""; list = 0
                if (match(s, "^ *\"?" var "\"?:[ \t]*")) head = substr(s, 1, RLENGTH)
                else if (match(s, "^ *- *[\"\047]?" var "=")) { list = 1; head = substr(s, 1, RLENGTH) }
                else give_up()
                v = substr(s, RLENGTH + 1); q = ""
                if (list) { c = substr(head, length(head) - length(var) - 1, 1); if (c == "\"" || c == "\047") q = c }
                else { c = substr(v, 1, 1); if (c == "\"" || c == "\047") { q = c; v = substr(v, 2) } }
                if (q != "") {
                    e = index(v, q); if (!e) give_up()
                    tail = substr(v, e + 1); v = substr(v, 1, e - 1)
                    if (tail !~ /^[ \t]*(#.*)?$/) give_up()
                } else {
                    if (match(v, /[ \t]+#.*$/)) { tail = substr(v, RSTART); v = substr(v, 1, RSTART - 1) }
                    sub(/[ \t]+$/, "", v)
                }
                if (v ~ /^[|>&*!{[]/ && !list) give_up()
                j = first_child(at, 0); if (j) give_up()
                v = change(v)
                if (v ~ /["\\]/) give_up()
                if (mode == "cut" && v == "") take_out(at)
                else if (list) { sub(/- .*$/, "- ", head); line[at] = head "\"" var "=" v "\"" tail }
                else line[at] = head "\"" v "\"" tail
                for (i = 1; i <= n; i++) if (!(i in gone)) print line[i]
                exit 0
            }
            if (mode == "cut") { for (i = 1; i <= n; i++) print line[i]; exit 0 }

            set = var ": \"" full "\"  " mark
            sv = 0
            for (i = 1; i <= n; i++) if (line[i] ~ /^"?services"?:/) { if (sv) give_up(); sv = i }
            if (!sv || line[sv] ~ /^services:[ \t]*\{[ \t]*\}[ \t]*(#.*)?$/) {
                body = "services:  " (sv ? "# was {} " : "") mark "\n  api:  " mark "\n    environment:  " mark "\n      " set
                for (i = 1; i <= n; i++) print (i == sv ? body : line[i])
                if (!sv) print body
                exit 0
            }
            if (!bare(line[sv], "services")) give_up()
            c = first_child(sv, 0)
            d = c ? indent(line[c]) : 2
            api = child(sv, "api")
            if (!api) after(sv, pad(d) "api:  " mark "\n" pad(d + 2) "environment:  " mark "\n" pad(d + 4) set)
            else {
                if (!bare(line[api], "api")) give_up()
                c = first_child(api, 0)
                d2 = c ? indent(line[c]) : d + 2
                en = child(api, "environment")
                if (!en) after(api, pad(d2) "environment:  " mark "\n" pad(d2 + 2) set)
                else {
                    if (!bare(line[en], "environment")) give_up()
                    c = first_child(en, 1)
                    if (c && line[c] ~ /^ *- /) after(en, pad(indent(line[c])) "- \"" var "=" full "\"  " mark)
                    else after(en, pad(c ? indent(line[c]) : d2 + 2) set)
                }
            }
            for (i = 1; i <= n; i++) { print line[i]; if (i in extra) printf "%s", extra[i] }
        }' "$2" > "$3"
}

# --------------------------------------------------------------- addresses ---

# check_url NAME URL: leaves the cleaned address in REPLY_VALUE
check_url() {
    local u host
    u="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]' | sed 's/[[:space:]]//g; s,/$,,')"
    case "$u" in
        https://*) ;;
        '') REPLY_VALUE=''; URL_ERROR="the $1 address is missing"; return 1 ;;
        *) URL_ERROR="the $1 address must start with https:// (got \"$2\"). Browsers allow the microphone and the sign-in only over HTTPS"; return 1 ;;
    esac
    if ! printf '%s\n' "$u" | grep -Eq '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$'; then
        URL_ERROR="the $1 address must be only https:// and the host name, with nothing after it (got \"$2\")"; return 1
    fi
    host="${u#https://}"; host="${host%%:*}"
    case "$host" in *.*) ;; *) URL_ERROR="the $1 address needs a full host name, like map.example.com"; return 1 ;; esac
    if printf '%s\n' "$host" | grep -Eq '^[0-9.]+$'; then
        URL_ERROR="the $1 address must be a host name, not an IP address"; return 1
    fi
    REPLY_VALUE="${u%:443}"
}

host_of() { local h="${1#https://}"; printf '%s\n' "${h%%:*}"; }

# The part of a host name that someone registered: example.com, example.co.uk.
registered_domain() {
    printf '%s\n' "$1" | awk -F. '{
        two = $(NF-1) "." $NF; want = 2
        if (length($NF) == 2 && $(NF-1) ~ /^(co|com|net|org|gov|ac|edu|mil|go|gob|gouv|gub|govt|or|ne)$/) want = 3
        if (two ~ /^(duckdns\.org|ddns\.net|hopto\.org|zapto\.org|dyndns\.org|github\.io)$/) want = 3
        if (NF < want) { print $0; exit }
        out = $NF; for (i = NF - 1; i > NF - want; i--) out = $i "." out
        print out }'
}

same_domain() { [ "$(registered_domain "$(host_of "$1")")" = "$(registered_domain "$(host_of "$2")")" ]; }

get_addresses() {
    local guess_ct guess_mr='' s csp="$1"
    guess_ct="${CT_URL:-$(env_value API_URL)}"
    URL_ERROR=''
    while :; do
        if [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ -z "$CT_URL" ]; then
            ask_value 'CloudTAK address, as in the browser' "$guess_ct"; guess_ct="$REPLY_VALUE"
        fi
        if check_url CloudTAK "$guess_ct"; then CT_URL="$REPLY_VALUE"; break; fi
        [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ -z "$CT_URL" ] && [ -t 0 ] || die "$URL_ERROR. Give it with --cloudtak-url."
        say "  $URL_ERROR"; guess_ct=''
        [ -n "$REPLY_VALUE" ] || die "no address given."
    done

    # A MeshRelay address that is allowed already is the best guess.
    for s in $(printf '%s' "$csp" | tr ',' ' '); do
        case "$s" in wss://*meshrelay*) [ -n "$guess_mr" ] || guess_mr="https://${s#wss://}" ;; esac
    done
    if [ -z "$guess_mr" ]; then
        s="$(host_of "$CT_URL")"
        [ "$s" = "$(registered_domain "$s")" ] || s="${s#*.}"
        guess_mr="https://meshrelay.$s"
    fi
    if [ -n "$MR_URL" ]; then guess_mr="$MR_URL"; fi
    while :; do
        if [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ -z "$MR_URL" ]; then
            ask_value 'MeshRelay address, as in the browser' "$guess_mr"; guess_mr="$REPLY_VALUE"
        fi
        if check_url MeshRelay "$guess_mr"; then
            if same_domain "$CT_URL" "$REPLY_VALUE"; then MR_URL="$REPLY_VALUE"; break; fi
            URL_ERROR="$(host_of "$CT_URL") and $(host_of "$REPLY_VALUE") are not under the same registered domain. A browser does not send MeshRelay's sign-in cookie to a page on another domain, so the plugin could never sign in. Give both a name under one domain, like map.example.com and meshrelay.example.com"
        fi
        [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ -z "$MR_URL" ] && [ -t 0 ] || die "$URL_ERROR. Give it with --meshrelay-url."
        say "  $URL_ERROR"; guess_mr=''
        [ -n "$REPLY_VALUE" ] || die "no address given."
    done
    WSS="wss://${MR_URL#https://}"
}

# --------------------------------------------------------- MeshRelay server ---

MR_LOCAL=0; MR_VERSION=''; MR_CONFIG=''; MR_ENV=''; MR_ENV_SET=0; MR_TOOL=''

unit_prop() { systemctl show "$UNIT" -p "$1" 2>/dev/null | sed -n "s/^$1=//p" | head -n 1; }

find_meshrelay() {
    local exe dir arg pid env
    have systemctl || return 0
    [ "$(unit_prop LoadState)" = loaded ] || return 0
    MR_LOCAL=1
    # systemd writes: { path=/opt/x ; argv[]=/opt/x -config /etc/y ; ...
    exe="$(unit_prop ExecStart)"
    arg="$(printf '%s\n' "$exe" | sed -n 's/.*argv\[\]=\(.*\) ; ignore_errors.*/\1/p')"
    exe="$(printf '%s\n' "$exe" | sed -n 's/^{ path=\([^ ;]*\) .*/\1/p')"
    dir="$(unit_prop WorkingDirectory)"
    MR_CONFIG="$(printf '%s\n' "$arg" | sed -n 's/.* -\{1,2\}config[= ]\([^ ]*\).*/\1/p')"
    MR_CONFIG="${MR_CONFIG:-config.json}"
    case "$MR_CONFIG" in /*) ;; *) MR_CONFIG="${dir%/}/$MR_CONFIG" ;; esac

    # The version it said when it last started, else what is in the program.
    if have journalctl; then
        MR_VERSION="$(journalctl -u "$UNIT" -o cat --no-pager -g 'MeshRelay Server .* Starting' -n 1 2>/dev/null |
            sed -n 's/.*=== MeshRelay Server \(.*\) Starting ===.*/\1/p' | tail -n 1)" || MR_VERSION=''
    fi
    if printf '%s\n' "$MR_VERSION" | grep -Eq '^v?[0-9]+\.[0-9]+\.[0-9]+'; then
        ver_ge "$MR_VERSION" "$MIN_MESHRELAY" || MR_OLD=1
    elif [ -n "$exe" ] && [ -f "$exe" ]; then
        grep -aqF "$ORIGINS_ENV" "$exe" && grep -aqF 'api/recordings/[A-Za-z0-9-]+/audio' "$exe" || MR_OLD=1
    fi

    # Its environment is used instead of the file. Only this one name is kept.
    env=''
    pid="$(unit_prop MainPID)"
    case "$pid" in ''|0|*[!0-9]*) ;; *)
        if [ -r "/proc/$pid/environ" ]; then
            env="$(tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | sed -n "s/^$ORIGINS_ENV=//p" | tail -n 1)" || env=''
        fi ;;
    esac
    if [ -z "$env" ]; then
        env="$(unit_prop Environment | tr ' ' '\n' | sed 's/^"//; s/"$//' | sed -n "s/^$ORIGINS_ENV=//p" | tail -n 1)"
    fi
    if [ -n "$env" ]; then MR_ENV_SET=1; MR_ENV="$env"; fi

    if have python3; then MR_TOOL=python3; elif have jq; then MR_TOOL=jq; fi
}

# origins list|add|remove: reads config.json; add and remove write the new file
# to stdout. Nothing else of the file is ever shown.
origins() {
    if [ "$MR_TOOL" = python3 ]; then
        python3 -I -c '
import json, sys
mode, path, origin = sys.argv[1:4]
try:
    with open(path, encoding="utf-8") as f:
        c = json.load(f)
except (OSError, ValueError):
    sys.exit(4)
have = c.get("console_origins") if isinstance(c, dict) else 0
if have is None:
    have = []
if not isinstance(have, list) or not all(isinstance(x, str) for x in have):
    sys.exit(4)
if mode == "list":
    print("\n".join(have))
    sys.exit(0)
have = [x for x in have if x != origin]
if mode == "add":
    if len(have) >= 8:
        sys.exit(5)
    have.append(origin)
if have:
    c["console_origins"] = have
else:
    c.pop("console_origins", None)
print(json.dumps(c, indent=2, ensure_ascii=False))
' "$1" "$MR_CONFIG" "$CT_URL" 2>/dev/null
    else
        case "$1" in
            list) jq -er '(.console_origins // []) | if type == "array" then . else error("x") end | .[], ""' "$MR_CONFIG" 2>/dev/null || return 4 ;;
            add)  [ "$(jq '(.console_origins // []) | length' "$MR_CONFIG" 2>/dev/null)" -lt 8 ] 2>/dev/null || return 5
                  jq --arg o "$CT_URL" '.console_origins = ((.console_origins // []) - [$o] + [$o])' "$MR_CONFIG" 2>/dev/null || return 4 ;;
            remove) jq --arg o "$CT_URL" '.console_origins = ((.console_origins // []) - [$o]) | if .console_origins == [] then del(.console_origins) else . end' "$MR_CONFIG" 2>/dev/null || return 4 ;;
        esac
    fi
}

manual_meshrelay() {
    say "  On the MeshRelay server (v$MIN_MESHRELAY or later), in config.json:"
    say "      \"console_origins\": [\"$CT_URL\"]"
    say "  or in its environment, which is used instead of the file when it is set:"
    say "      $ORIGINS_ENV=$CT_URL"
    say "  Then restart MeshRelay. Radio traffic stops for a few seconds."
}

console_warning() {
    say ''
    say "  MeshRelay must allow $CT_URL to use its console."
    say "  CloudTAK, and every plugin installed in it, can then act as the MeshRelay"
    say "  dispatcher who is signed in to that browser, including talking on the radio."
    say "  Only allow an address that you control."
}

# What the MeshRelay part comes to: MR_DO is one of
#   none      nothing to do           elsewhere  runs on another machine
#   file      change config.json      restart    the file is right, not loaded yet
#   env       set in the environment, by hand    manual  cannot edit it safely
plan_meshrelay() {
    local list code=0
    MR_DO=elsewhere; MR_WHY=''
    [ "$MR_LOCAL" = 1 ] || return 0
    if [ "$MR_ENV_SET" = 1 ]; then
        if in_list "$CT_URL" "$MR_ENV"; then MR_DO=env_has; else MR_DO=env_lacks; fi
        return 0
    fi
    MR_DO=manual
    if [ -L "$MR_CONFIG" ] || [ ! -f "$MR_CONFIG" ]; then MR_WHY="$MR_CONFIG is not a plain file"; return 0; fi
    [ -n "$MR_TOOL" ] || { MR_WHY='neither python3 nor jq is installed'; return 0; }
    list="$(origins list)" || { MR_WHY="$MR_CONFIG could not be read as expected"; return 0; }
    if printf '%s\n' "$list" | grep -Fxq -- "$CT_URL"; then
        MR_DO=file_has
        [ "$UNINSTALL" = 1 ] || ! live_origin_missing || MR_DO=restart
        return 0
    fi
    if [ "$UNINSTALL" = 0 ]; then
        origins add > /dev/null || code=$?
        if [ "$code" = 5 ]; then MR_WHY='its list already holds eight addresses, which is the most it takes'; return 0; fi
    fi
    MR_DO=file_lacks
}

# local_headers: the answer of the MeshRelay on this machine, to CloudTAK's address
local_headers() {
    local port scheme
    have curl || return 1
    port="$(sed -n 's/.*"web_port"[[:space:]]*:[[:space:]]*\([0-9]\{1,5\}\).*/\1/p' "$MR_CONFIG" 2>/dev/null | head -n 1)"
    for scheme in http https; do
        if curl -sk --max-time 5 -o /dev/null -D - -H "Origin: $CT_URL" "$scheme://127.0.0.1:${port:-8080}$WHOAMI" 2>/dev/null |
            tr -d '\r' > "$TMP/local.h" && grep -Eq '^HTTP/[0-9.]+ (200|401)' "$TMP/local.h"; then return 0; fi
    done
    return 1
}

allows_us() { grep -iq "^access-control-allow-origin: *$CT_URL\$" "$1"; }

live_origin_missing() { local_headers && ! allows_us "$TMP/local.h"; }

wait_meshrelay() {
    local i=0
    while [ "$i" -lt 30 ]; do
        if [ "$(systemctl is-active "$UNIT" 2>/dev/null || true)" = active ] && { ! have curl || local_headers; }; then return 0; fi
        sleep 1; i=$((i + 1))
    done
    return 1
}

# change_meshrelay add|remove|restart. MeshRelay can write config.json itself
# while it runs, so it is stopped for the change.
change_meshrelay() {
    local new=''
    if [ "$1" != restart ]; then
        # Prepared and checked first, so that MeshRelay is down for a moment only.
        origins "$1" > /dev/null || { warn "$MR_CONFIG could not be changed. MeshRelay was left alone."; return 1; }
        backup_start
        mkdir -p "$BACKUP$(dirname "$MR_CONFIG")"
    fi
    say "  Restarting MeshRelay. Radio traffic stops for a few seconds."
    if [ "$1" = restart ]; then
        systemctl restart "$UNIT" || true
    else
        systemctl stop "$UNIT" || { warn "MeshRelay could not be stopped. Nothing was changed there."; systemctl start "$UNIT" || true; return 1; }
        if cp -p "$MR_CONFIG" "$BACKUP$MR_CONFIG" &&
            new="$(mktemp "$(dirname "$MR_CONFIG")/.config.json.XXXXXX")" &&
            origins "$1" > "$new" && [ -s "$new" ] &&
            chown "$(owner_of "$MR_CONFIG")" "$new" && chmod "$(mode_of "$MR_CONFIG")" "$new" &&
            mv -f "$new" "$MR_CONFIG"; then
            MR_CHANGED="$MR_CONFIG"
        else
            [ -z "$new" ] || rm -f -- "$new"
            warn "$MR_CONFIG could not be changed. It is as it was."
        fi
        systemctl start "$UNIT" || true
    fi
    if wait_meshrelay; then
        [ "$1" = restart ] || [ -n "$MR_CHANGED" ] || return 1
        ok "MeshRelay runs again"
        return 0
    fi
    warn "MeshRelay did not answer within 30 seconds after its restart."
    if [ -n "$MR_CHANGED" ]; then
        systemctl stop "$UNIT" || true
        cp -p "$BACKUP$MR_CONFIG" "$MR_CONFIG"
        systemctl start "$UNIT" || true
        MR_CHANGED=''
        warn "its config.json was put back and it was started again. Look at: journalctl -u $UNIT -n 50"
    else
        warn "look at: journalctl -u $UNIT -n 50"
    fi
    return 1
}
MR_CHANGED=''

# ==================================================================== plan ===

say "MeshRelay for CloudTAK${VERSION:+ v$VERSION}: $([ "$UNINSTALL" = 1 ] && echo remove || { [ "$BUILT_IN" = 1 ] && echo 'build into CloudTAK' || echo 'settings'; })"

find_cloudtak
find_project
CT_VERSION="$(sed -n 's/^[[:space:]]*"version": *"\([^"]*\)".*/\1/p' "$CT/api/package.json" 2>/dev/null | head -n 1)" || true

step "CloudTAK"
ok "folder   $CT"
ok "version  ${CT_VERSION:-not found}"
if [ "$UNINSTALL" = 0 ]; then
    [ -n "$CT_VERSION" ] || die "could not read CloudTAK's version from $CT/api/package.json."
    ver_ge "$CT_VERSION" "$MIN_CLOUDTAK" || die "this CloudTAK is $CT_VERSION. The plugin needs $MIN_CLOUDTAK or later. Update CloudTAK first."
    [ "$BUILT_IN" = 0 ] || [ "$CT_VERSION" = "$BUILT_FOR" ] || warn "the plugin was checked with CloudTAK $BUILT_FOR, not $CT_VERSION. If it does not build, your running CloudTAK stays as it is."
fi

RUN_VERSION=''; RUNNING_IMAGE=''
if [ -n "$API_ID" ]; then
    RUNNING_IMAGE="$(docker inspect -f '{{.Image}}' "$API_ID" 2>/dev/null || true)"
    RUN_VERSION="$(docker exec "$API_ID" cat /home/etl/api/package.json 2>/dev/null </dev/null |
        sed -n 's/^[[:space:]]*"version": *"\([^"]*\)".*/\1/p' | head -n 1)" || true
    if [ -n "$RUN_VERSION" ] && [ -n "$CT_VERSION" ] && [ "$RUN_VERSION" != "$CT_VERSION" ]; then
        warn "CloudTAK $RUN_VERSION is running, but its folder holds $CT_VERSION. If CloudTAK is built now, that also updates it. Consider doing that first, on its own, after a backup."
    fi
else
    note "CloudTAK's api container was not found."
fi

FILES="$TMP/files"
list_compose_files > "$FILES"
[ -s "$FILES" ] || die "no compose file in $CT."
while IFS= read -r f; do [ -f "$f" ] || die "CloudTAK's compose file $f is missing (see COMPOSE_FILE in $CT/.env)."; done < "$FILES"

if [ -n "$API_ID" ]; then
    # Files it was started with that a plain "docker compose" would leave out
    while IFS= read -r f; do real_path "$f"; done < "$FILES" > "$FILES.real"
    label "$API_ID" project.config_files | tr ',' '\n' | while IFS= read -r f; do
        [ -n "$f" ] && [ -f "$f" ] || continue
        real_path "$f" | grep -Fxvf "$FILES.real" || true
    done > "$FILES.more"
    if [ -s "$FILES.more" ]; then
        die "CloudTAK was started with a compose file that 'docker compose' does not load by itself in $CT:
$(sed 's/^/  /' "$FILES.more")
Starting it without that file would drop its settings. List every file in .env, for example
  COMPOSE_FILE=docker-compose.yml:$(basename "$(head -n 1 "$FILES.more")")
then run this script again."
    fi
fi

BEFORE="$TMP/before.yml"
config_with "$FILES" "$BEFORE" || { sed 's/^/  /' "$BEFORE.err" | head -n 5 >&2; die "'docker compose config' fails in $CT. Nothing was changed. Repair that first."; }
[ "$BUILT_IN" = 0 ] || api_key_in "$BEFORE" build >/dev/null || die "CloudTAK's compose file does not build the api service here (it uses a ready-made image), so a plugin cannot be built in."
IMAGE="$(api_key_in "$BEFORE" image || true)"
IMAGE="${IMAGE:-${PROJECT:-$(sed -n 's/^name: *"\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$BEFORE" | head -n 1)}-api}"
ROLLBACK_IMAGE="${IMAGE%%@*}"
case "${ROLLBACK_IMAGE##*/}" in *:*) ROLLBACK_IMAGE="${ROLLBACK_IMAGE%:*}" ;; esac
ROLLBACK_IMAGE="$ROLLBACK_IMAGE:before-meshrelay"
CSP_NOW="$(csp_in "$BEFORE")"

step "Addresses"
get_addresses "$CSP_NOW"
ok "CloudTAK   $CT_URL"
ok "MeshRelay  $MR_URL"

MR_OLD=0
find_meshrelay
if [ "$MR_OLD" = 1 ] && [ "$UNINSTALL" = 0 ]; then
    die "the MeshRelay on this machine is ${MR_VERSION:-too old}. The plugin needs v$MIN_MESHRELAY or later. Update MeshRelay first. Nothing was changed."
fi
plan_meshrelay

# --- the plugin's files

DEST="$CT/app/plugins/$PLUGIN"
[ ! -L "$DEST" ] || die "$DEST is a symbolic link. Docker does not follow it. Remove the link and run this again."
PLUGIN_DO=none
if [ "$TAKE_OUT" = 1 ]; then
    [ ! -e "$DEST" ] || PLUGIN_DO=remove
elif [ "$BUILT_IN" = 1 ]; then
    if [ ! -e "$DEST" ]; then PLUGIN_DO=add
    elif ! diff -r -x '._*' -x .DS_Store "$SRC" "$DEST" >/dev/null 2>&1 || [ -n "$(find "$DEST" -name '._*' | head -n 1)" ]; then PLUGIN_DO=replace; fi
fi

# --- Dockerfile.dockerignore

IGNORE="$CT/Dockerfile.dockerignore"
# leaves_out FILE: the plugin's folder is not part of the build
leaves_out() {
    awk '{ sub(/\r$/, ""); gsub(/^[ \t]+|[ \t]+$/, ""); sub(/^\//, "") }
        /^app\/plugins(\/|\/\*|\/\*\*|\/meshrelay\/?|\/meshrelay\/\*\*)?$/ { out = 1 }
        /^!app\/plugins(\/|\/\*|\/\*\*|\/meshrelay\/?|\/meshrelay\/\*\*)?$/ { out = 0 }
        END { exit !out }' "$1"
}
ignore_text() {
    printf '%s\n' "$IGNORE_HEAD"
    cat "$CT/.dockerignore"
    printf '\n!app/plugins/*\napp/plugins/*/**/node_modules/\n!app/plugins/%s\n' "$PLUGIN"
}
IGNORE_DO=none
if [ -f "$IGNORE" ]; then
    FIRST="$(head -n 1 "$IGNORE" | tr -d '\r')"
    if [ "$TAKE_OUT" = 1 ]; then
        if [ "$FIRST" = "$IGNORE_HEAD" ]; then
            # Other plugins need it as much as this one did.
            if [ -z "$(find "$CT/app/plugins" -mindepth 1 -maxdepth 1 -type d ! -name "$PLUGIN" | head -n 1)" ]; then IGNORE_DO=remove
            else note "Dockerfile.dockerignore stays, because the other plugins in app/plugins need it"; fi
        elif grep -q "$MARK\$" "$IGNORE"; then IGNORE_DO=cut; fi
    elif [ "$BUILT_IN" = 0 ]; then :
    elif [ "$FIRST" = "$IGNORE_HEAD" ] && [ -f "$CT/.dockerignore" ]; then
        ignore_text > "$TMP/ignore"
        cmp -s "$TMP/ignore" "$IGNORE" || IGNORE_DO=write
    elif leaves_out "$IGNORE"; then IGNORE_DO=append; fi
elif [ "$BUILT_IN" = 1 ] && [ -f "$CT/.dockerignore" ] && leaves_out "$CT/.dockerignore"; then
    IGNORE_DO=write
fi
if [ "$IGNORE_DO" != none ] && tracked Dockerfile.dockerignore; then
    die "Dockerfile.dockerignore belongs to CloudTAK's own files here, and changing those can stop its updates. Add '!app/plugins/$PLUGIN' at its end yourself, then run this again."
fi

# --- the security policy (CSP)

CSP_DO=none; CSP_FILE=''; CSP_NEW="$TMP/csp.new"; CSP_DELETE=0
PORTAL_OVERLAY=''; PORTAL_WHO=''; PORTAL_WHY=''
while IFS= read -r f; do
    if [ "$(basename "$f")" = docker-compose.marketplace.yml ]; then PORTAL_OVERLAY="$f"; fi
done < "$FILES"
if [ -n "$PORTAL_OVERLAY" ]; then
    PORTAL_WHO=" (TAK Portal's docker-compose.marketplace.yml)"
    PORTAL_WHY='TAK Portal writes docker-compose.marketplace.yml itself. '
fi

manual_csp() {
    say "The api service needs this value, in the compose file that is loaded last:"
    say "  $CSP_VAR: \"${CSP_NOW:+$CSP_NOW,}$WSS\""
}

# The file for the administrator's own settings, among the files that are loaded
choose_csp_file() {
    local f auto=''
    while IFS= read -r f; do
        case "$(basename "$f")" in
            docker-compose.custom.yml) CSP_FILE="$f"; return 0 ;;
            *override.y*ml) auto="$f" ;;
        esac
    done < "$FILES"
    if [ -n "$auto" ]; then
        if grep -qF "$PORTAL_MARK" "$auto"; then return 1; fi
        if grep -qF "$INFRATAK_MARK" "$auto"; then
            die "infra-TAK writes $(basename "$auto") itself, and there is no docker-compose.custom.yml for your own settings yet. Update infra-TAK, open its console once so that it makes that file, and run this again."
        fi
        CSP_FILE="$auto"; return 0
    fi
    [ -z "$(env_value COMPOSE_FILE)" ] || return 1
    case "$(basename "$(head -n 1 "$FILES")")" in
        docker-compose.*) CSP_FILE="$CT/docker-compose.override.yml" ;;
        *) CSP_FILE="$CT/compose.override.yml" ;;
    esac
}

# try_csp: what Compose makes of CSP_NEW in the place of CSP_FILE. Everything
# but the one variable must stay the same.
try_csp() {
    local f seen=0
    : > "$TMP/files.new"
    while IFS= read -r f; do
        if [ "$f" = "$CSP_FILE" ]; then
            seen=1
            [ "$CSP_DELETE" = 1 ] || printf '%s\n' "$CSP_NEW" >> "$TMP/files.new"
        else printf '%s\n' "$f" >> "$TMP/files.new"; fi
    done < "$FILES"
    [ "$seen" = 1 ] || printf '%s\n' "$CSP_NEW" >> "$TMP/files.new"
    config_with "$TMP/files.new" "$TMP/after.yml" || return 1
    same_but_csp "$BEFORE" "$TMP/after.yml" || return 1
    CSP_AFTER="$(csp_in "$TMP/after.yml")"
}

# An "environment:" with nothing in it is the same as none
same_but_csp() {
    local f
    for f in "$1" "$2"; do
        grep -v "^      $CSP_VAR:" "$f" | awk '
            held != "" { if ($0 ~ /^      /) print held; held = "" }
            /^    environment:( \{\}| null)?$/ { held = "    environment:"; next }
            { print }' > "$f.cmp"
    done
    cmp -s "$1.cmp" "$2.cmp"
}

# keeps_rest: every source of CSP_NOW except ours is still in CSP_AFTER
keeps_rest() {
    local s
    printf '%s' "$CSP_NOW" | tr ',' '\n' > "$TMP/sources"; printf '\n' >> "$TMP/sources"
    while IFS= read -r s; do
        s="$(printf '%s' "$s" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
        if [ -z "$s" ] || [ "$s" = "$WSS" ]; then continue; fi
        in_list "$s" "$CSP_AFTER" || return 1
    done < "$TMP/sources"
}

if [ "$UNINSTALL" = 0 ] && ! in_list "$WSS" "$CSP_NOW"; then
    if ! choose_csp_file; then
        manual_csp
        die "there is no compose file for your own settings that this script may change.
Nothing was changed. ${PORTAL_WHY}Make docker-compose.custom.yml in $CT with
  services: {}
in it, name it as the last file of COMPOSE_FILE in $CT/.env, for example
  COMPOSE_FILE=$(sed "s,^$CT/,," "$FILES" | grep -v '^docker-compose.override.yml$' | paste -sd: -):docker-compose.custom.yml
and run this script again."
    fi
    if tracked "${CSP_FILE#"$CT"/}"; then die "$CSP_FILE belongs to CloudTAK's own files here, and changing those can stop its updates."; fi
    [ ! -L "$CSP_FILE" ] || die "$CSP_FILE is a symbolic link. This script does not write through it."
    if [ -f "$CSP_FILE" ]; then cp "$CSP_FILE" "$TMP/csp.in"; else printf '%s\n' "$OVERRIDE_HEAD" > "$TMP/csp.in"; fi
    CSP_AFTER=''
    if ! csp_edit add "$TMP/csp.in" "$CSP_NEW" "$WSS" "${CSP_NOW:+$CSP_NOW,}$WSS" || ! try_csp; then
        manual_csp
        die "$CSP_FILE is written in a way this script cannot change safely. Set the value there yourself, then run this again. Nothing was changed."
    fi
    if ! in_list "$WSS" "$CSP_AFTER" || ! keeps_rest; then
        manual_csp
        die "another compose file, loaded after $(basename "$CSP_FILE"), sets the same variable$PORTAL_WHO. Only the last one counts.
Nothing was changed. Name your own file last in COMPOSE_FILE in $CT/.env, for example
  COMPOSE_FILE=$(sed "s,^$CT/,," "$FILES" | grep -Fxv "$(basename "$CSP_FILE")" | paste -sd: -):$(basename "$CSP_FILE")
and run this script again."
    fi
    CSP_DO=write
elif [ "$UNINSTALL" = 1 ] && in_list "$WSS" "$CSP_NOW"; then
    if choose_csp_file && [ -f "$CSP_FILE" ] && [ ! -L "$CSP_FILE" ] && ! tracked "${CSP_FILE#"$CT"/}"; then
        done_it=0
        if grep -q "$MARK\$" "$CSP_FILE"; then
            csp_edit drop "$CSP_FILE" "$CSP_NEW" '' ''
            if [ "$(head -n 1 "$CSP_FILE")" = "$OVERRIDE_HEAD" ] && ! grep -Evq '^[[:space:]]*(#.*)?$|^services: \{\}$' "$CSP_NEW"; then CSP_DELETE=1; fi
            if try_csp && ! in_list "$WSS" "$CSP_AFTER" && keeps_rest; then done_it=1; else CSP_DELETE=0; fi
        fi
        if [ "$done_it" = 0 ] && csp_edit cut "$CSP_FILE" "$CSP_NEW" "$WSS" '' &&
            try_csp && ! in_list "$WSS" "$CSP_AFTER" && keeps_rest; then done_it=1; fi
        [ "$done_it" = 0 ] || CSP_DO=remove
    fi
    if [ "$CSP_DO" = none ]; then
        warn "$WSS is in $CSP_VAR, but not in a place this script may change. It does no harm. To take it away, remove it from CloudTAK's compose settings yourself."
    fi
fi

BUILD=0
if [ "$PLUGIN_DO" != none ] || [ "$IGNORE_DO" != none ] || [ "$REBUILD" = 1 ]; then BUILD=1; fi
# Files in place, but the running CloudTAK was built without them
has_plugin() { grep -q . "$TMP/bundle"; }
if [ "$BUILD" = 0 ] && [ "$BUILT_IN" = 1 ] && [ -n "$API_ID" ]; then
    docker exec "$API_ID" grep -rlF "$WHOAMI" /home/etl/app/dist/assets > "$TMP/bundle" 2>/dev/null </dev/null || true
    has_plugin || BUILD=1
elif [ -z "$API_ID" ] && [ "$BUILT_IN" = 1 ]; then BUILD=1; fi
CT_CHANGE=0
if [ "$BUILD" = 1 ] || [ "$CSP_DO" != none ]; then CT_CHANGE=1; fi

# --- show it

step "What this will do"
n=0
will() { n=$((n + 1)); printf '  %d. %s\n' "$n" "$*"; }
case "$PLUGIN_DO" in
    add)     will "Copy the plugin to $DEST" ;;
    replace) will "Replace the plugin in $DEST (a copy of the old one is kept)" ;;
    remove)  will "Remove $DEST (a copy is kept)" ;;
    none)    [ "$BUILT_IN" = 0 ] || ok "The plugin's files are up to date" ;;
esac
case "$IGNORE_DO" in
    write)  will "Write $IGNORE, so that Docker takes the plugin into the build. CloudTAK's own .dockerignore stays as it is" ;;
    append) will "Add the plugin to $IGNORE" ;;
    cut)    will "Take the plugin out of $IGNORE" ;;
    remove) will "Remove $IGNORE, which this script made" ;;
    none)   [ "$BUILT_IN" = 0 ] || ok "Docker takes the plugin into the build" ;;
esac
case "$CSP_DO" in
    write)  will "Allow the connection to $WSS in $CSP_FILE ($CSP_VAR${CSP_NOW:+, next to: $CSP_NOW})" ;;
    remove) will "Take $WSS out of $CSP_FILE" ;;
    none)   if [ "$UNINSTALL" = 0 ]; then ok "CloudTAK allows the connection to $WSS already"; fi ;;
esac
if [ "$BUILD" = 1 ]; then
    will "Build CloudTAK's api image. This takes several minutes. CloudTAK keeps running meanwhile"
fi
if [ "$CT_CHANGE" = 1 ]; then will "Start CloudTAK's api container again. The map is away for about a minute"; fi
if [ "$UNINSTALL" = 0 ]; then
    case "$MR_DO" in
        file_lacks) will "MeshRelay on this machine${MR_VERSION:+ ($MR_VERSION)}: add $CT_URL to console_origins in $MR_CONFIG and restart it. This is asked separately" ;;
        restart)    will "MeshRelay on this machine${MR_VERSION:+ ($MR_VERSION)}: restart it, because $CT_URL is in its config.json but not loaded yet. This is asked separately" ;;
        file_has)   ok "MeshRelay on this machine${MR_VERSION:+ ($MR_VERSION)} allows $CT_URL already (config.json)" ;;
        env_has)    ok "MeshRelay on this machine${MR_VERSION:+ ($MR_VERSION)} allows $CT_URL already ($ORIGINS_ENV in its service settings)" ;;
        env_lacks)  note "MeshRelay on this machine takes its list from $ORIGINS_ENV in its service settings, and $CT_URL is not in it. That is for you to change, see the end" ;;
        manual)     note "MeshRelay is on this machine, but this script will not change it: $MR_WHY. See the end" ;;
        elsewhere)  note "MeshRelay was not found on this machine. What to do there is shown at the end" ;;
    esac
else
    case "$MR_DO" in
        file_has)  will "MeshRelay on this machine: take $CT_URL out of console_origins in $MR_CONFIG and restart it. This is asked separately" ;;
        env_has)   note "MeshRelay allows $CT_URL through $ORIGINS_ENV in its service settings. That is for you to take away, see the end" ;;
        elsewhere|manual) note "Take $CT_URL out of console_origins on the MeshRelay server yourself" ;;
    esac
fi
[ "$n" -gt 0 ] || say "  Nothing to change."
if [ "$BUILT_IN" = 0 ] && [ "$TAKE_OUT" = 0 ] && [ -e "$DEST" ]; then
    note "a copy of the plugin is built into this CloudTAK ($DEST). Use only one: upload the new one, then run this script with --remove-built-in"
fi

if [ "$DRY" = 1 ]; then say ''; say "Dry run: nothing was changed."; exit 0; fi

if [ "$n" -gt 0 ] && [ "$CT_CHANGE" = 1 ] && [ "$YES" = 0 ]; then
    ask "Go ahead?" || { say "Nothing was changed."; exit 0; }
fi

# Asked before the long build, so that nobody has to wait for the question.
MR_GO=0
case "$UNINSTALL:$MR_DO" in
    0:file_lacks|0:restart)
        console_warning
        if [ "$ALLOW_CONSOLE" = 1 ]; then MR_GO=1; say "  Allowed with --allow-console."
        elif [ "$YES" = 1 ]; then say "  Not done: --yes does not answer this. Use --allow-console as well, or do it by hand."
        elif ask "Allow it, and restart MeshRelay? Live transmissions drop for a few seconds."; then MR_GO=1; fi ;;
    1:file_has)
        if [ "$ALLOW_CONSOLE" = 1 ]; then MR_GO=1
        elif [ "$YES" = 1 ]; then note "MeshRelay is left alone: --yes does not answer this. Use --allow-console as well."
        elif ask "Take CloudTAK off MeshRelay's list, and restart MeshRelay? Live transmissions drop for a few seconds."; then MR_GO=1; fi ;;
esac

# ================================================================== change ===

put_file() { # put_file NEW TARGET: same owner and mode as before, or as the folder
    local own mode=644
    if [ -e "$2" ]; then own="$(owner_of "$2")"; mode="$(mode_of "$2")"; else own="$(owner_of "$(dirname "$2")")"; fi
    save "$2"
    cat "$1" > "$2"
    chown "$own" "$2"
    chmod "$mode" "$2"
}

if [ "$CT_CHANGE" = 1 ]; then
    step "CloudTAK's files"
    PENDING=1
    case "$PLUGIN_DO" in
        add|replace)
            # Copied next to the plugins folder first, so that a full disk stops here
            NEW="$(mktemp -d "$CT/app/.meshrelay-new.XXXXXX")"
            if ! (cd "$SRC" && tar --exclude='._*' --exclude=.DS_Store -cf - .) | (cd "$NEW" && tar -xf -); then
                case "$NEW" in "$CT"/app/.meshrelay-new.??????) rm -rf -- "$NEW" ;; esac
                die "the plugin could not be copied."
            fi
            chmod 755 "$NEW"
            chown -R "$(owner_of "$CT/app/plugins")" "$NEW"
            save "$DEST"
            if [ -e "$DEST" ]; then plugin_dir_guard "$DEST"; rm -rf -- "$DEST"; fi
            mv "$NEW" "$DEST"
            ok "plugin copied" ;;
        remove)
            save "$DEST"; plugin_dir_guard "$DEST"; rm -rf -- "$DEST"
            ok "plugin removed" ;;
    esac
    case "$IGNORE_DO" in
        write)  ignore_text > "$TMP/ignore"; put_file "$TMP/ignore" "$IGNORE"; ok "Dockerfile.dockerignore written" ;;
        append) { cat "$IGNORE"; printf '\n%s\n!app/plugins/%s\n' "$MARK" "$PLUGIN"; } > "$TMP/ignore"
                put_file "$TMP/ignore" "$IGNORE"; ok "Dockerfile.dockerignore changed" ;;
        cut)    awk -v m="$MARK" '$0 == m { skip = 1; next } skip { skip = 0; if ($0 == "!app/plugins/meshrelay") next } { print }' "$IGNORE" > "$TMP/ignore"
                put_file "$TMP/ignore" "$IGNORE"; ok "Dockerfile.dockerignore changed" ;;
        remove) save "$IGNORE"; rm -f -- "$IGNORE"; ok "Dockerfile.dockerignore removed" ;;
    esac
    if [ "$CSP_DO" != none ]; then
        if [ "$CSP_DELETE" = 1 ]; then save "$CSP_FILE"; rm -f -- "$CSP_FILE"; else put_file "$CSP_NEW" "$CSP_FILE"; fi
        list_compose_files > "$TMP/files.now"
        config_with "$TMP/files.now" "$TMP/after.yml" && same_but_csp "$BEFORE" "$TMP/after.yml" ||
            die "'docker compose config' does not give the expected result after the change."
        ok "$(basename "$CSP_FILE") changed, and Compose accepts it"
    fi
fi

undo_image() {
    [ -n "$RUNNING_IMAGE" ] || return 0
    docker tag "$RUNNING_IMAGE" "$IMAGE" >/dev/null 2>&1 || true
}

if [ "$BUILD" = 1 ]; then
    step "Building CloudTAK (several minutes)"
    if [ -n "$RUNNING_IMAGE" ]; then
        docker tag "$RUNNING_IMAGE" "$ROLLBACK_IMAGE" || die "the running image could not be kept for a way back."
        ok "the running image is kept as $ROLLBACK_IMAGE"
    fi
    export DOCKER_BUILDKIT=1
    if ! dc build api; then
        undo_image
        die "CloudTAK did not build. See the messages above."
    fi
    if [ "$BUILT_IN" = 1 ]; then
        docker run --rm --entrypoint grep "$IMAGE" -rlF "$WHOAMI" /home/etl/app/dist/assets > "$TMP/bundle" 2>/dev/null </dev/null || true
        if ! has_plugin; then
            undo_image
            die "CloudTAK was built, but the plugin is not in it. Docker may have left its folder out: check $IGNORE."
        fi
        ok "the new image contains the plugin"
    fi
fi
# From here the files belong to the image that is about to run.
PENDING=0

way_back() {
    [ -n "$RUNNING_IMAGE" ] && [ "$BUILD" = 1 ] || return 0
    say "  To go back to the CloudTAK of before:"
    say "      docker tag $ROLLBACK_IMAGE $IMAGE"
    say "      cd $CT && docker compose${PROJECT:+ -p $PROJECT} up -d --no-deps api"
}

ui_address() {
    local a
    a="$(dc port api 5000 2>/dev/null | head -n 1)" || true
    a="$(printf '%s' "$a" | sed 's/^0\.0\.0\.0:/127.0.0.1:/; s/^\[::\]:/127.0.0.1:/')"
    printf 'http://%s/' "${a:-127.0.0.1:5000}"
}

if [ "$CT_CHANGE" = 1 ]; then
    step "Starting CloudTAK"
    if ! dc up -d --no-deps api; then
        warn "the api container did not start."; way_back; exit 1
    fi
    if have curl; then
        UI="$(ui_address)"; i=0; up=0
        while [ "$i" -lt 60 ]; do
            if [ "$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$UI" 2>/dev/null || true)" = 200 ]; then up=1; break; fi
            sleep 3; i=$((i + 1))
        done
        if [ "$up" = 0 ]; then
            warn "CloudTAK's web page did not answer within three minutes. Look at: cd $CT && docker compose logs --tail 50 api"
            way_back; exit 1
        fi
        ok "CloudTAK's web page answers"
    fi
fi

if [ "$MR_GO" = 1 ]; then
    step "MeshRelay"
    if [ "$UNINSTALL" = 1 ]; then change_meshrelay remove || MR_GO=0
    elif [ "$MR_DO" = restart ]; then change_meshrelay restart || MR_GO=0
    else change_meshrelay add || MR_GO=0; fi
fi

# =================================================================== check ===

READY=1
if [ "$UNINSTALL" = 0 ]; then
    step "Checks"
    if have curl; then
        if curl -s --max-time 10 -o /dev/null -D - "$(ui_address)" 2>/dev/null | tr -d '\r' |
            grep -i '^content-security-policy:' | tr ' ;' '\n\n' | grep -Fx -- "$WSS" >/dev/null; then
            ok "CloudTAK allows the connection to $WSS"
        else
            READY=0; warn "$WSS is not in the security policy that CloudTAK sends."
        fi
        MR_HERE=0
        if [ "$MR_LOCAL" = 1 ] && local_headers; then
            MR_HERE=1
            if allows_us "$TMP/local.h"; then ok "MeshRelay on this machine allows $CT_URL"
            else READY=0; note "MeshRelay on this machine does not allow $CT_URL yet"; fi
        fi
        curl -s --max-time 10 -o /dev/null -D - -H "Origin: $CT_URL" "$MR_URL$WHOAMI" 2>/dev/null | tr -d '\r' > "$TMP/public.h" || true
        CODE="$(sed -n 's/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' "$TMP/public.h" | tail -n 1)"
        if allows_us "$TMP/public.h"; then
            ok "$MR_URL answers and allows $CT_URL (HTTP $CODE; 401 is normal without a sign-in)"
        else
            case "$CODE" in
                301|302|303|307|308) ok "$MR_URL answers with its single sign-on page (HTTP $CODE). That is fine: the plugin signs in through it" ;;
                404) READY=0; warn "$MR_URL does not know $WHOAMI. MeshRelay must be v$MIN_MESHRELAY or later." ;;
                '')  if [ "$MR_HERE" = 1 ]; then note "MeshRelay answers on this machine, but not as $MR_URL. That is normal behind many routers; check that address in a browser"
                     else note "$MR_URL could not be reached from this machine. That can be normal inside a network; check it in a browser"; fi ;;
                *)   if [ "$MR_LOCAL" = 0 ]; then READY=0; fi
                     note "$MR_URL answers (HTTP $CODE), but does not say that it allows $CT_URL" ;;
            esac
        fi
    else
        note "curl is not installed, so the addresses were not checked"
    fi
fi

if [ -s "$CHANGES" ] || [ -n "$MR_CHANGED" ]; then
    step "Changed files"
    while IFS="$(printf '\t')" read -r kind path copy; do
        if [ "$kind" = new ]; then say "  $path (new)"; else say "  $path"; say "      before: $copy"; fi
    done < "$CHANGES"
    if [ -n "$MR_CHANGED" ]; then say "  $MR_CHANGED"; say "      before: $BACKUP$MR_CHANGED"; fi
    way_back
fi

if [ "$UNINSTALL" = 1 ]; then
    if [ "$MR_DO" = env_has ] || { [ "$MR_DO" = file_has ] && [ "$MR_GO" = 0 ]; }; then
        step "Still to do on the MeshRelay server"
        say "  Take $CT_URL out of $([ "$MR_DO" = env_has ] && echo "$ORIGINS_ENV (find it with: systemctl cat $UNIT)" || echo "console_origins in $MR_CONFIG") and restart MeshRelay."
    fi
    step "Done"
    say "  The settings are gone$([ "$PLUGIN_DO" = remove ] && echo ', and so is the copy that was built in' || true)."
    say "  If the plugin was uploaded, a CloudTAK administrator deletes it under Admin, Plugins."
    exit 0
fi

case "$MR_DO" in
    elsewhere|manual) step "Still to do on the MeshRelay server, if it is not done yet"; console_warning; say ''; manual_meshrelay ;;
    env_lacks)
        step "Still to do on the MeshRelay server"; console_warning; say ''
        say "  Its list comes from its service settings. Find the line with: systemctl cat $UNIT"
        say "  Add the address to it, separated by a comma:"
        say "      $ORIGINS_ENV=$MR_ENV,$CT_URL"
        say "  Then: systemctl daemon-reload && systemctl restart $UNIT"
        say "  Radio traffic stops for a few seconds." ;;
    file_lacks|restart) if [ "$MR_GO" = 0 ]; then step "Still to do on the MeshRelay server"; manual_meshrelay; fi ;;
esac

step "$([ "$READY" = 1 ] && echo 'Done' || echo 'Not finished: something is still to do (see above)')"
if [ "$BUILT_IN" = 0 ]; then
    say "  If you have not done so: a CloudTAK administrator uploads"
    say "  meshrelay-<version>.tar.gz under Admin, Plugins. Each dispatcher then loads"
    say "  it once per device under Settings, Plugins."
fi
say "  For dispatchers: reload $CT_URL, open MeshRelay in the menu, check the"
say "  address ($MR_URL), press Go on duty and sign in."
if [ -n "$PORTAL_OVERLAY" ]; then
    say "  TAK Portal also manages plugins here. If MeshRelay stops connecting after you"
    say "  change a plugin there, run this script again."
fi
