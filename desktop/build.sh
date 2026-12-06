#!/bin/sh
set -eu

project="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
app="${1:?Pass the target .app path.}"
contents="$app/Contents"
runtime="$contents/Resources/runtime"

mkdir -p "$contents/MacOS" "$runtime/src" "$runtime/web"
cp "$project/desktop/Info.plist" "$contents/Info.plist"
cp "$project/package.json" "$project/LICENSE" "$runtime/"
cp "$project"/src/*.js "$runtime/src/"
cp "$project"/web/* "$runtime/web/"

clang -fobjc-arc -mmacosx-version-min=13.0 -framework Cocoa -framework WebKit \
    "$project/desktop/Main.m" -o "$contents/MacOS/LocalHarness"
icon_tmp="$(mktemp -d)"
trap 'rm -rf "$icon_tmp"' EXIT
mkdir "$icon_tmp/KestrelFrame.iconset"
clang -fobjc-arc -framework Cocoa "$project/desktop/Icon.m" -o "$icon_tmp/draw-icon"
"$icon_tmp/draw-icon" "$icon_tmp/source.png"
for size in 16 32 128 256 512; do
    double=$((size * 2))
    sips -z "$size" "$size" "$icon_tmp/source.png" --out "$icon_tmp/KestrelFrame.iconset/icon_${size}x${size}.png" >/dev/null
    sips -z "$double" "$double" "$icon_tmp/source.png" --out "$icon_tmp/KestrelFrame.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icon_tmp/KestrelFrame.iconset" -o "$contents/Resources/KestrelFrame.icns"
codesign --force --sign - "$app"
