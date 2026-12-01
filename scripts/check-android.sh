#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Checks the staged Android release files before they leave the build job:
#   <dir>/AIOMM-Android-arm64-v8a-<ver>.apk     versionCode basis*10+2, only lib/arm64-v8a, APK signature v2/v3
#   <dir>/AIOMM-Android-armeabi-v7a-<ver>.apk   versionCode basis*10+1, only lib/armeabi-v7a
#   <aab-dir>/AIOMM-PlayStore-<ver>.aab         versionCode basis*10+3 (protobuf manifest), libs of both ABIs, JAR-signed
# and that every file is signed with the certificate <cert-sha256>, versionName = <ver>, and nothing else is staged.
#
# Usage: check-android.sh <apk-dir|-> <aab-dir|-> <version> <versionCode-basis> <cert-sha256>   ("-" skips that part)
# Needs ANDROID_HOME (build-tools with apksigner and aapt2) and a JDK (keytool) in PATH.
set -euo pipefail
export LC_ALL=C
apk_dir=${1:?APK directory}
aab_dir=${2:?AAB directory or -}
ver=${3:?version}
basis=${4:?versionCode basis}
cert=$(printf '%s' "${5:?certificate SHA-256}" | tr 'A-F' 'a-f' | tr -d ':[:space:]')
[[ "$basis" =~ ^[0-9]+$ ]] || { echo "versionCode basis '$basis' is not a number" >&2; exit 1; }
: "${ANDROID_HOME:?ANDROID_HOME is not set}"
bt=$(ls -d "${ANDROID_HOME}"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)
[ -n "$bt" ] && [ -x "$bt/apksigner" ] && [ -x "$bt/aapt2" ] || { echo "No build-tools with apksigner/aapt2" >&2; exit 1; }
fail() { echo "check-android: $*" >&2; exit 1; }

n=0
[ "$apk_dir" != "-" ] && for f in "$apk_dir"/*; do
  [ -e "$f" ] || continue
  case "$(basename "$f")" in
    "AIOMM-Android-arm64-v8a-${ver}.apk") abi=arm64-v8a; code=$((basis * 10 + 2)) ;;
    "AIOMM-Android-armeabi-v7a-${ver}.apk") abi=armeabi-v7a; code=$((basis * 10 + 1)) ;;
    *) fail "unexpected file $(basename "$f") in $apk_dir" ;;
  esac
  out=$("$bt/apksigner" verify --verbose --print-certs "$f")
  grep -q '^Verified using v2 scheme (APK Signature Scheme v2): true' <<< "$out" || fail "$f: no v2 signature"
  got=$(sed -n 's/^Signer #1 certificate SHA-256 digest: //p' <<< "$out" | head -1)
  [ "$got" = "$cert" ] || fail "$f: certificate $got, expected $cert"
  badging=$("$bt/aapt2" dump badging "$f")
  grep -q "versionCode='${code}'" <<< "$badging" || fail "$f: versionCode is not ${code}"
  grep -q "versionName='${ver}'" <<< "$badging" || fail "$f: versionName is not ${ver}"
  libs=$(unzip -Z1 "$f" | sed -n 's#^lib/\([^/]*\)/.*#\1#p' | sort -u | tr '\n' ' ')
  [ "$libs" = "$abi " ] || fail "$f: native libraries for '${libs}', expected only ${abi}"
  echo "ok $(basename "$f"): versionCode ${code}, ABI ${abi}, certificate ${got}"
  n=$((n + 1))
done
[ "$apk_dir" = "-" ] || [ "$n" -eq 2 ] || fail "expected 2 APKs in $apk_dir, found $n"

if [ "$aab_dir" != "-" ]; then
  aab="$aab_dir/AIOMM-PlayStore-${ver}.aab"
  [ -f "$aab" ] || fail "missing $aab"
  m=$(find "$aab_dir" -maxdepth 1 -name '*.aab' | wc -l | tr -d ' ')
  [ "$m" -eq 1 ] || fail "expected exactly 1 AAB in $aab_dir, found $m"
  # Not -strict: Android signing certificates are self-signed, which -strict reports as an invalid chain.
  jarsigner -verify "$aab" | grep -qx 'jar verified.' || fail "$aab: jarsigner -verify failed"
  got=$(keytool -printcert -jarfile "$aab" | sed -n 's/^[[:space:]]*SHA256: //p' | head -1 | tr 'A-F' 'a-f' | tr -d ':')
  [ "$got" = "$cert" ] || fail "$aab: certificate $got, expected $cert"
  # aapt2 cannot read bundles; the bundle manifest is protobuf (aapt.pb.XmlNode): attribute name = field 2, value = 3.
  read -r got_code got_name < <(python3 -I - "$aab" <<'PY'
import sys, zipfile
def varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 0x7f) << s; s += 7
        if c < 0x80:
            return r, i
def fields(b):
    i, out = 0, []
    while i < len(b):
        k, i = varint(b, i); f, t = k >> 3, k & 7
        if t == 0: v, i = varint(b, i)
        elif t == 1: v = b[i:i + 8]; i += 8
        elif t == 5: v = b[i:i + 4]; i += 4
        elif t == 2: n, i = varint(b, i); v = b[i:i + n]; i += n
        else: raise ValueError("wire type")
        out.append((f, t, v))
    return out
def walk(b, found, depth=0):
    try:
        fs = fields(b)
    except Exception:
        return
    d = {}
    for f, t, v in fs:
        if t == 2: d.setdefault(f, v)
    if d.get(2) in (b"versionCode", b"versionName") and 3 in d:
        found.setdefault(d[2].decode(), d[3].decode(errors="replace"))
    if depth < 12:
        for f, t, v in fs:
            if t == 2 and len(v) > 1: walk(v, found, depth + 1)
found = {}
walk(zipfile.ZipFile(sys.argv[1]).read("base/manifest/AndroidManifest.xml"), found)
print(found.get("versionCode", "-"), found.get("versionName", "-"))
PY
)
  code_aab=$((basis * 10 + 3))
  [ "$got_code" = "$code_aab" ] || fail "$aab: versionCode is $got_code, expected ${code_aab}"
  [ "$got_name" = "$ver" ] || fail "$aab: versionName is $got_name, expected ${ver}"
  libs=$(unzip -Z1 "$aab" | sed -n 's#^base/lib/\([^/]*\)/.*#\1#p' | sort -u | tr '\n' ' ')
  [ "$libs" = "arm64-v8a armeabi-v7a " ] || fail "$aab: native libraries for '${libs}', expected arm64-v8a armeabi-v7a"
  echo "ok $(basename "$aab"): versionCode ${code_aab}, ABIs ${libs}certificate ${got}"
fi
