#!/bin/sh
# Builds Fable as one file that runs on most distros:  sh desktop/appimage/build.sh [folder]
# It holds the Electron in desktop/node_modules, so run "npm install" in desktop first.
set -eu
desk="$(cd "$(dirname "$0")/.." && pwd)"; out="$(cd "${1:-$desk/appimage}" && pwd)"
id=io.github.trapperflamingo.fable; arch=x86_64
version="$(sed -n "s/.*VERSION = '\([0-9.]*\)'.*/\1/p" "$desk/../fable/js/core/version.js")"
electron="$desk/node_modules/electron"
[ -x "$electron/dist/electron" ] || node "$electron/install.js"

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
app="$work/Fable.AppDir"; lib="$app/usr/lib/fable-studio"
mkdir -p "$lib" "$app/usr/share/licenses/fable-studio"
cp -r "$electron/dist/." "$lib/"
mv "$lib/electron" "$lib/fable-studio"
rm -f "$lib/chrome-sandbox" "$lib/resources/default_app.asar" # the first only works when installed by root

code="$lib/resources/app"; mkdir -p "$code"
cp -r "$desk/main.js" "$desk/preload.js" "$desk/package.json" "$desk/lib" "$desk/../fable" "$code/"
rm "$code/fable/sw.js" # only for the web
cp "$desk"/../fable/LICENSE.txt "$desk"/../fable/LICENSE-EXCEPTIONS.txt "$desk"/../fable/THIRD-PARTY-NOTICES.txt "$app/usr/share/licenses/fable-studio/"

install -m755 "$desk/appimage/AppRun" "$app/AppRun"
install -Dm644 "$desk/linux/$id.desktop" "$app/usr/share/applications/$id.desktop"
install -Dm644 "$desk/linux/$id.xml" "$app/usr/share/mime/packages/$id.xml"
install -Dm644 "$desk/linux/$id.metainfo.xml" "$app/usr/share/metainfo/$id.appdata.xml"
for size in 192 512; do install -Dm644 "$desk/../fable/icons/icon-$size.png" "$app/usr/share/icons/hicolor/${size}x$size/apps/$id.png"; done
cp "$desk/linux/$id.desktop" "$app/"; cp "$desk/../fable/icons/icon-512.png" "$app/$id.png"; ln -s "$id.png" "$app/.DirIcon"
chmod -R u+rwX,go+rX,go-w "$app"

# The tool is a fixed version, checked. The runtime, which starts the finished file, is only offered as the latest.
base=https://github.com/AppImage
curl -fsSL -o "$work/tool" "$base/appimagetool/releases/download/1.9.1/appimagetool-$arch.AppImage"
echo "ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0  $work/tool" | sha256sum -c - >/dev/null
curl -fsSL -o "$work/runtime" "$base/type2-runtime/releases/download/continuous/runtime-$arch"
echo "Runtime: $(sha256sum "$work/runtime" | cut -d' ' -f1)"
chmod +x "$work/tool"
file="$out/Fable-$version-$arch.AppImage"
# Tells Gear Lever, AppImageUpdate and the like where to find the next one. With the .zsync file
# beside it in a release, they fetch only what changed.
find="gh-releases-zsync|trapperflamingo|fable|latest|Fable-*-$arch.AppImage.zsync"
command -v zsyncmake >/dev/null || { echo "Install zsync first: it makes the update file."; exit 1; }
cd "$out"
ARCH=$arch APPIMAGE_EXTRACT_AND_RUN=1 "$work/tool" --no-appstream --runtime-file "$work/runtime" --updateinformation "$find" "$app" "$file"
[ -s "$file.zsync" ] || { echo "The update file wasn't made."; exit 1; }
[ "$("$file" --appimage-updateinformation)" = "$find" ] || { echo "The update address isn't in the AppImage."; exit 1; }
echo "Made $file"
