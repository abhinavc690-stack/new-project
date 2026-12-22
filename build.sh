#!/bin/sh
# Copies only the public website files into the folder given as $1.
set -e
out="${1:?usage: sh build.sh <folder>}"
mkdir -p "$out"
cp index.html styles.css app.js voice.js avatar-check.js config.js "$out"/
