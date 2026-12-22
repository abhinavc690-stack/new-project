#!/bin/sh
# Copies only the public website files into the folder given as $1.
set -e
out="${1:?usage: sh build.sh <folder>}"
mkdir -p "$out"
cp index.html styles.css app.js voice.js avatar-check.js config.js actions.js moves.js pwa.js sw.js manifest.webmanifest icon-*.png "$out"/
# Optional avatar and animation files.
if [ -f avatar.glb ]; then cp avatar.glb "$out"/; fi
if [ -d animations ]; then cp -r animations "$out"/; fi
# Lets the Android app open this site full screen.
mkdir -p "$out/.well-known"
echo '[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"com.abhinav.talkinghead","sha256_cert_fingerprints":["62:D8:66:67:07:21:CE:B3:66:3D:84:BE:1E:87:4E:BF:C2:F1:F6:8B:32:9B:DB:CE:77:73:35:E4:A2:BB:36:C9"]}}]' > "$out/.well-known/assetlinks.json"
