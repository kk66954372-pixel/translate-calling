#!/bin/sh
# Collects the page and the files it shares with ../room-3d and ../house-plan into one folder.
set -e
cd "$(dirname "$0")"; out="$1"; mkdir -p "$out/room"
cp app.js shell.js furnish.js fresh.js info.js ../house-plan/plan.js "$out/"
cp ../room-3d/kit.js ../room-3d/materials.js ../room-3d/rooms.js "$out/room/"
sed 's#\.\./house-plan/plan\.js#plan.js#; s#"\.\./room-3d/"#"./room/"#' index.html > "$out/index.html"
