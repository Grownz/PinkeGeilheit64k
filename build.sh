#!/bin/sh
# needs: gcc python3 libx11-dev libgl-dev libasound2-dev
set -e
cd "$(dirname "$0")"
python3 pack.py
gcc -Os -ffast-math -s -fno-asynchronous-unwind-tables -fno-plt -Wl,--gc-sections -Wl,-z,noseparate-code -Wl,--build-id=none src/main_linux.c -o demo -lX11 -lGL -lasound -lpthread
echo "demo: $(stat -c%s demo) bytes (limit 65536)"
