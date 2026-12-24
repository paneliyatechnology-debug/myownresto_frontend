#!/bin/bash
set -euo pipefail
umask 077
ip=${1:?Enter the private IPv4 address of the POS computer}
node -e "if (!require('net').isIPv4(process.argv[1]) || !/^(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)/.test(process.argv[1])) process.exit(1)" "$ip"
mkdir .pos-tls
cd .pos-tls
tmp=$(mktemp -d)
trap 'rm -f "$tmp/issuer.key" "$tmp/leaf.csr" "$tmp/leaf.ext"; rmdir "$tmp"' EXIT
openssl req -new -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -sha256 -days 366 \
  -keyout "$tmp/issuer.key" -out local-ca.crt -subj "/CN=MyOwnResto WiFi $ip" \
  -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign'
openssl req -new -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -keyout server.key \
  -out "$tmp/leaf.csr" -subj "/CN=$ip"
printf 'subjectAltName=IP:%s\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' "$ip" > "$tmp/leaf.ext"
openssl x509 -req -in "$tmp/leaf.csr" -CA local-ca.crt -CAkey "$tmp/issuer.key" \
  -set_serial "0x$(openssl rand -hex 16)" -days 365 -sha256 -extfile "$tmp/leaf.ext" -out server.crt
openssl verify -verify_ip "$ip" -CAfile local-ca.crt server.crt
openssl x509 -in local-ca.crt -noout -fingerprint -sha256
