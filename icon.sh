#!/bin/zsh
set -eu
cd "${0:A:h}"
iconroot=$(mktemp -d)
swift -module-cache-path "$TMPDIR/nsdi-module-cache" Icon.swift "$iconroot"
python3 - "$iconroot" <<'PY'
import pathlib,struct,sys
def block(kind, data):
    return kind.encode() + struct.pack(">I",len(data)+8) + data
icons = {"icp4":"16x16", "ic11":"16x16@2x", "icp5":"32x32", "ic12":"32x32@2x",
         "ic07":"128x128", "ic13":"128x128@2x", "ic08":"256x256", "ic14":"256x256@2x",
         "ic09":"512x512", "ic10":"512x512@2x"}
root = pathlib.Path(sys.argv[1])
data = b"".join(block(k,(root/f"icon_{v}.png").read_bytes()) for k,v in icons.items())
pathlib.Path("NSDI.icns").write_bytes(block("icns",data))
PY
