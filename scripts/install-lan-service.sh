#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
host=${1:?Pass the private IPv4 address of the POS server}
[[ $host =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)[0-9.]+$ ]]
openssl verify -verify_ip "$host" -CAfile .pos-tls/local-ca.crt .pos-tls/server.crt
test -r .pos-tls/server.key
unit=myownresto-https.service
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$dir"
cat > "$dir/$unit" <<UNIT
[Unit]
Description=MyOwnResto private Wi-Fi HTTPS
StartLimitIntervalSec=0

[Service]
WorkingDirectory=$PWD
ExecStart="$(command -v node)" build/lan.mjs --https --reuse-build $host
Restart=always
RestartSec=5
NoNewPrivileges=true
UMask=0077

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable "$unit"
systemctl --user restart "$unit"
