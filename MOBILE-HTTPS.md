# MyOwnResto on private Wi-Fi

Run the backend on port 3005. Use a stable LAN address for the POS computer.
For the initial local setup, run `bash scripts/lan-cert.sh 192.168.1.112` once, replacing the IP with the actual address. Skip generation when .pos-tls already exists. The script discards the issuer signing key and refuses to replace existing files.

Start or restart the compiled mobile site with `npm run lan:https -- 192.168.1.112`. The frontend uses port 5443 and proxies API and WebSocket traffic to the local backend. Rebuild by restarting that command after frontend changes. Keep the PC running. Do not forward this preview service to the public internet.

Transfer only .pos-tls/local-ca.crt directly from the POS computer to trusted devices. Never transfer server.key or the backend .env. The CA is trusted device-wide. Remove it when retiring the setup. To inspect the fingerprint, run `openssl x509 -in .pos-tls/local-ca.crt -noout -sha256 -fingerprint`. For a different IP or an expired certificate, retire the previous CA on each device, move the old .pos-tls directory to private storage outside the project and generate a new pair.

- Android users can search Settings for Install a certificate, then choose CA certificate. Open the HTTPS address in Chrome and verify no security warning appears.
- On iOS 16.4 or later, install the profile and enable full trust in Certificate Trust Settings. In Safari, use Share → Add to Home Screen and launch from the new icon. Apple Push requires the backend VAPID_SUBJECT to be a real mailto: contact or public HTTPS URL. Keep the existing VAPID key pair.
- Sign in on the HTTPS address and choose Bell → Enable device alerts → Allow. Repeat per device. Closing a tab keeps the session. Signing out stops alerts. Keep network connectivity and notification permissions on.
- To verify, close the owner tab, create a QA order and send a KOT from a waiter account at the same outlet. Verify both numbers in the device notification center. An eligible kitchen account should get only the KOT.

### Linux user service

With the backend running and the original certificate in place, run
`bash scripts/install-lan-service.sh 192.168.1.112` once. This starts the HTTPS
listener at user login and retries after an exit or while waiting for Wi-Fi.
It reuses the compiled LAN build when available. Do not start a second listener.
To deploy frontend changes, run `VITE_API_URL='' npx vite build --outDir node_modules/.cache/pos-lan`
then `systemctl --user restart myownresto-https`. Check logs with
`journalctl --user -u myownresto-https`. Disable with
`systemctl --user disable --now myownresto-https`. The API on 3005 is a separate process.
The standalone Android APK includes its own host-specific trust configuration.
