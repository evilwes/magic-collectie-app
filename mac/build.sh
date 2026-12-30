#!/bin/bash
# Magic Collectie.app lokaal bouwen op een Apple Silicon Mac (macOS 13+).
# Vereist alleen de Command Line Tools (swiftc + python3), geen Xcode.
# Werkt in de repo-map waar main.swift, Info.plist en web/ naast elkaar staan.
set -euo pipefail
cd "$(dirname "$0")"
VERSIE=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" Info.plist)

echo "App bouwen..."
rm -rf "Magic Collectie.app"
mkdir -p "Magic Collectie.app/Contents/MacOS" "Magic Collectie.app/Contents/Resources"
swiftc -O -target arm64-apple-macos13.0 main.swift \
  -o "Magic Collectie.app/Contents/MacOS/MagicCollectie" \
  -framework AppKit -framework WebKit
cp Info.plist "Magic Collectie.app/Contents/Info.plist"
cp -R web "Magic Collectie.app/Contents/Resources/web"
rm -rf "Magic Collectie.app/Contents/Resources/web/data" \
       "Magic Collectie.app/Contents/Resources/web/__pycache__"
# Iconen reizen als base64-tekst mee in de repo; hier weer PNG van maken.
for b64 in "Magic Collectie.app/Contents/Resources/web/icons/"*.png.b64; do
  [ -e "$b64" ] || continue
  base64 -D -i "$b64" -o "${b64%.b64}"
  rm -f "$b64"
done

base64 -D -i icon.png.b64 -o /tmp/magic-icon.png
rm -rf /tmp/MagicAppIcon.iconset
mkdir -p /tmp/MagicAppIcon.iconset
for size in 16 32 64 128 256 512; do
  sips -z $size $size /tmp/magic-icon.png --out /tmp/MagicAppIcon.iconset/icon_${size}x${size}.png >/dev/null
  double=$((size * 2))
  sips -z $double $double /tmp/magic-icon.png --out /tmp/MagicAppIcon.iconset/icon_${size}x${size}@2x.png >/dev/null
done
iconutil -c icns /tmp/MagicAppIcon.iconset -o "Magic Collectie.app/Contents/Resources/AppIcon.icns"
codesign --force --deep --sign - "Magic Collectie.app"

echo "DMG maken..."
rm -rf dmg-src "MagicCollectie-${VERSIE}-macos-arm64.dmg"
mkdir -p dmg-src
cp -R "Magic Collectie.app" dmg-src/
ln -s /Applications dmg-src/Applications
hdiutil create -volname "Magic Collectie" -srcfolder dmg-src -ov -format UDZO \
  "MagicCollectie-${VERSIE}-macos-arm64.dmg"
echo "Klaar: Magic Collectie.app en MagicCollectie-${VERSIE}-macos-arm64.dmg staan in deze map."
