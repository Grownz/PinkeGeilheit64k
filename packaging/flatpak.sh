#!/bin/sh
# Builds build/PinkeGeilheit64k.flatpak (SteamOS / Steam Deck and other Linux). Needs flatpak and, from Flathub:
#   org.freedesktop.Platform//25.08 org.freedesktop.Sdk//25.08
set -e
cd "$(dirname "$0")/.."
ID=io.github.grownz.PinkeGeilheit64k
W=$(mktemp -d)
mkdir -p "$W/src" build
cp -r src pack.py packaging "$W/src/"
sed -i 's/\r$//' "$W"/src/pack.py "$W"/src/src/*.[ch] "$W"/src/src/*.glsl "$W"/src/src/*.frag "$W"/src/packaging/*.desktop
flatpak build-init "$W/app" $ID org.freedesktop.Sdk org.freedesktop.Platform 25.08
# compiled inside the SDK, so the binary matches the runtime it will run on
flatpak build --filesystem="$W" "$W/app" sh -c "cd '$W/src' && mkdir -p /app/bin && python3 pack.py && \
 gcc -Os -ffast-math -s -fno-asynchronous-unwind-tables -fno-plt -Wl,--gc-sections -Wl,-z,noseparate-code -Wl,--build-id=none src/main_linux.c -o /app/bin/demo -lX11 -lGL -lasound -lpthread && \
 install -Dm644 packaging/$ID.desktop /app/share/applications/$ID.desktop && \
 install -Dm644 packaging/icon.png /app/share/icons/hicolor/256x256/apps/$ID.png"
echo "demo: $(stat -c%s "$W/app/files/bin/demo") bytes (limit 65536)"
flatpak build-finish "$W/app" --command=demo --socket=x11 --socket=pulseaudio --device=dri --share=ipc
flatpak build-export "$W/repo" "$W/app"
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo "$W/repo" build/PinkeGeilheit64k.flatpak $ID
ls -l build/PinkeGeilheit64k.flatpak
rm -rf "$W"
