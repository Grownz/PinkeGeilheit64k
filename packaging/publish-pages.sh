#!/bin/sh
# Replaces the gh-pages branch with build/pages (from flatpak.sh): one commit, so old builds don't pile up.
# Run where git can push, e.g. Git Bash on Windows. An argument names another build/pages folder.
set -e
cd "$(dirname "$0")/.."
pages=${1:-build/pages}
[ -f "$pages/repo/summary.sig" ] || { echo "$pages has no signed repository; run flatpak.sh first"; exit 1; }
url=$(git remote get-url origin)
name=$(git config user.name)
mail=$(git config user.email)
cd "$pages"
rm -rf .git
git init -q -b gh-pages
git -c core.autocrlf=false add -A
git -c user.name="$name" -c user.email="$mail" commit -qm "Flatpak repository"
git push -f "$url" gh-pages
rm -rf .git
