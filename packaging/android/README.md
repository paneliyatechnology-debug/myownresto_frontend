# MyOwnResto Android

Run `npm run package:android` from the frontend root with JDK 21, Android SDK 36, build tools 36.0.0 and Gradle 9.5.0 (set GRADLE_BIN if needed). The signed APK appears in public/downloads and dist/downloads. Increment versionCode before distributing an update. Use the original signing key for upgrades.

Keep pos.p12, password and Android Firebase google-services.json for com.myownresto.mobile outside the repo in ~/.config/myownresto/android or POS_SIGNING_DIR. The Firebase Admin credential belongs only on the server. Deploy the matching backend with Android delivery scope enabled.

ANDROID_POS_URL defaults to DESKTOP_BACKEND_URL. Use an HTTPS origin without a path. For a private IPv4 address, supply ANDROID_POS_CA and ANDROID_POS_CERT (defaults .pos-tls/local-ca.crt and DESKTOP_SERVER_CERT). The APK trusts this CA only for that host and pins the server public key. Rebuild for changes to the address, CA or server key. Keep the origin stable for offline storage. Sync pending bills before changing origin, uninstalling or clearing app data.

Sign in online, allow notifications and load the menu once. Keep the session signed in. Offline bills sync when the app is open and the POS server becomes reachable. Native FCM notifications need Google Play services and internet. Launch again after an Android force-stop. If the token changes while closed, the app reconciles it on next launch.
