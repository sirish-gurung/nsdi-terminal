#!/bin/zsh
set -eu
cd "${0:A:h}"
appdir="NSDI Terminal.app/Contents"
mkdir -p "$appdir/MacOS" "$appdir/Resources/UI"
swiftc -module-cache-path "$TMPDIR/nsdi-module-cache" Sources/*.swift -o "$appdir/MacOS/NSDITerminal"
mkdir -p "$appdir/Resources/Shell"
cp Shell/zshenv "$appdir/Resources/Shell/.zshenv"
cp Info.plist "$appdir/"
dest="$appdir/Resources/UI"
cp UI/*.{png,js,css,html} "$dest/"
cp node_modules/@xterm/xterm/{lib/xterm.js,css/xterm.css} node_modules/@xterm/addon-fit/lib/addon-fit.js "$dest/"
for lib in xterm addon-fit; do
    cp "node_modules/@xterm/$lib/LICENSE" "$dest/$lib-LICENSE"
done
for face in silkscreen pixelify-sans; do
    cp "node_modules/@fontsource/$face/LICENSE" "$dest/$face-LICENSE"
done
cp node_modules/@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2 "$dest/labels.woff2"
cp node_modules/@fontsource/pixelify-sans/files/pixelify-sans-latin-600-normal.woff2 "$dest/pixel.woff2"
cp NSDI.icns "$appdir/Resources/"
codesign --force --sign - "NSDI Terminal.app"
