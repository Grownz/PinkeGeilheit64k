#!/bin/sh
# Builds build/PinkeGeilheit64k.flatpak (SteamOS / Steam Deck and other Linux). Needs flatpak and, from Flathub:
#   org.freedesktop.Platform//25.08 org.freedesktop.Sdk//25.08
# With the signing key in $PINKE_GPG (default ~/.pinke-flatpak-gpg) it also writes build/pages, the signed
# repository installed copies update from; packaging/publish-pages.sh puts that online.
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

KEYS=${PINKE_GPG:-$HOME/.pinke-flatpak-gpg}
URL=${PINKE_URL:-https://grownz.github.io/PinkeGeilheit64k}
RUNTIMES=https://dl.flathub.org/repo/flathub.flatpakrepo
SIGN= BUNDLE=
if [ -d "$KEYS" ]; then
 FPR=$(gpg --homedir "$KEYS" --list-secret-keys --with-colons | awk -F: '/^fpr/{print $10; exit}')
 SIGN="--gpg-homedir=$KEYS --gpg-sign=$FPR"
 gpg --homedir "$KEYS" --export "$FPR" > "$W/key.gpg"
 BUNDLE="--repo-url=$URL/repo/ --gpg-keys=$W/key.gpg"
else
 echo "no signing key in $KEYS: the bundle will not update itself, and build/pages is not written"
fi
flatpak build-export $SIGN "$W/repo" "$W/app"
flatpak build-bundle $BUNDLE --runtime-repo=$RUNTIMES "$W/repo" build/PinkeGeilheit64k.flatpak $ID
ls -l build/PinkeGeilheit64k.flatpak

rm -rf build/pages
if [ -n "$SIGN" ]; then
 flatpak build-update-repo $SIGN "$W/repo"
 mkdir -p build/pages
 cp -r "$W/repo" build/pages/repo
 touch build/pages/.nojekyll # or GitHub Pages drops files
 cat > build/pages/PinkeGeilheit64k.flatpakref <<EOF
[Flatpak Ref]
Title=Pinke Geilheit
Name=$ID
Branch=master
Url=$URL/repo/
SuggestRemoteName=pinkegeilheit
RuntimeRepo=$RUNTIMES
IsRuntime=false
GPGKey=$(base64 -w0 "$W/key.gpg")
EOF
 echo '<!doctype html><meta charset="utf-8"><title>Pinke Geilheit</title><p><a href="PinkeGeilheit64k.flatpakref">Install Pinke Geilheit (Flatpak)</a></p><p><a href="https://github.com/Grownz/PinkeGeilheit64k">Source and releases</a></p>' > build/pages/index.html
fi
rm -rf "$W"
