#!/bin/sh
# Copies only the public website files into the folder given as $1.
set -e
out="${1:?usage: sh build.sh <folder>}"
mkdir -p "$out"
cp index.html styles.css app.js voice.js avatar-check.js config.js actions.js pwa.js sw.js manifest.webmanifest icon-*.png "$out"/
# Optional avatar and animation files.
if [ -f avatar.glb ]; then cp avatar.glb "$out"/; fi
if [ -d animations ]; then cp -r animations "$out"/; fi
