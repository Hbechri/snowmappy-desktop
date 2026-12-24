"""Check the Windows setup file without running it (`npm run installer` in app/ builds it).

  python checks/installer_check.py [--built target/app]

The setup file is an NSIS installer: a small program, then everything it installs packed as
one LZMA stream. The stream is unpacked here in memory, nothing is installed:
  programs   the app and the MCP server are inside, byte for byte the files in the build folder
             (but for three letters in the app that say how it was packaged: Tauri writes
             them into the copy it packs)
  script     the script the setup file was made from installs for the current user (no
             administrator), puts the server next to the app, and removes both on uninstall
  PROJ       PROJ's library and database are inside and go to the proj folder next to the programs
  setup      the setup window to hand out (SnowMapPy_<version>_setup.exe, app/setup) carries that
             installer byte for byte
Exit 0 only if everything passes.
"""
import argparse
import lzma
import sys
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--built", default=str(Path(__file__).resolve().parent.parent / "target/app"), help="the folder the installer was built in")
built = Path(ap.parse_args().built)
programs = ["snowmappy-app.exe", "snowmappy-mcp.exe"]
failed = []


def step(name: str, problems: list, note: str) -> None:
    print(f"{name}: {'FAIL ' + '; '.join(problems) if problems else f'PASS ({note})'}")
    failed.extend(problems)


[setup] = (built / "bundle/nsis").glob("*-setup.exe")
packed = setup.read_bytes()
start = packed.index(b"\xef\xbe\xad\xdeNullsoftInst") + 24  # NSIS's mark and two lengths, then the stream
lc_lp_pb, dictionary = packed[start], int.from_bytes(packed[start + 1:start + 5], "little")
stream = lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA1, "lc": lc_lp_pb % 9, "lp": lc_lp_pb // 9 % 5, "pb": lc_lp_pb // 45, "dict_size": dictionary}])
inside = stream.decompress(packed[start + 5:])
assert stream.eof, "the packed stream stops short"
step("programs", [f"{name} is not inside as built" for name in programs if (built / name).read_bytes().replace(b"BUNDLE_TYPE_VAR_UNK", b"BUNDLE_TYPE_VAR_NSS") not in inside],
     f"{setup.name}, {len(packed) / 1e6:.1f} MB, unpacks to {len(inside) / 1e6:.1f} MB with " + " and ".join(f"{name} ({(built / name).stat().st_size / 1e6:.1f} MB)" for name in programs))

script = (built / "nsis/x64/installer.nsi").read_text(encoding="utf-8", errors="replace")
wanted = {
    "installs for the current user": '!define INSTALLMODE "currentUser"',
    "the app is the main program": '!define MAINBINARYNAME "snowmappy-app"',
    "the server is installed next to it": 'File /a "/oname=snowmappy-mcp.exe"',
    "the app is removed on uninstall": 'Delete "$INSTDIR\\${MAINBINARYNAME}.exe"',
    "the server is removed on uninstall": 'Delete "$INSTDIR\\snowmappy-mcp.exe"',
    "the folder is removed only if empty": '\n  RMDir "$INSTDIR"\n',
    "the licence is installed beside the app": '"/oname=LICENSE.txt"',
    "the open-source licences are installed beside it": '"/oname=THIRD-PARTY-NOTICES.txt"',
    # the app writes this value while a run is kept up to date
    "the start with Windows is removed on uninstall": 'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${PRODUCTNAME}"',
    "under the name the app writes": '!define PRODUCTNAME "SnowMapPy"',
}
step("script", [f"not in the script: {what}" for what, text in wanted.items() if text not in script], "current user only, the server next to the app, both removed on uninstall with the start with Windows, nothing else deleted from the folder, the licences beside them")

# PROJ, for region files in other coordinate systems: its library and database inside, as fetched
# (by the engine's fetch_proj.py), and installed under proj\ next to the programs
proj = built.parent / "proj"
files = [next((proj / "bin").glob("proj_9*.dll")), proj / "share/proj.db"]
problems = [f"{f.name} is not inside as fetched" for f in files if f.read_bytes() not in inside]
problems += [f"not installed under proj: {f.name}" for f in files if "\\".join(["proj", f.parent.name, f.name]) not in script]
step("PROJ", problems, f"{len(list(proj.rglob('*.*')))} files from {proj}, among them " + " and ".join(f"{f.name} ({f.stat().st_size / 1e6:.1f} MB)" for f in files))

# the setup window carries the installer above as it is, and runs it without its pages
[window] = (built / "bundle").glob("SnowMapPy_*_setup.exe")
step("setup", [] if packed in window.read_bytes() else [f"{setup.name} is not inside {window.name} as built"],
     f"{window.name}, {window.stat().st_size / 1e6:.1f} MB, carries {setup.name}")
sys.exit(1 if failed else 0)
