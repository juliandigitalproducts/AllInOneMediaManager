#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Signs the unsigned release outputs of `tauri android build --apk --aab` OUTSIDE Gradle (AIO-R5: the build itself
# never sees a key). Used by the release workflow and by local test builds with a throwaway keystore.
#   APKs (*-release-unsigned.apk): zipalign (16 KB pages, only if needed) + apksigner (v2/v3), then apksigner verify.
#   AAB  (*.aab):                  jarsigner (bundles are JAR-signed), then jarsigner -verify.
# The certificate SHA-256 of every signed file is printed; with EXPECTED_CERT_SHA256 set it must match.
#
# Usage: sign-android.sh <apk-dir|-> <aab-dir|-> <out-dir>   ("-" skips that part; at least one must be given)
# Env:   AIOMM_KEYSTORE_FILE, AIOMM_KEYSTORE_PASSWORD, AIOMM_KEY_ALIAS, AIOMM_KEY_PASSWORD (optional, PKCS12: same as
#        the store password), ANDROID_HOME, optional EXPECTED_CERT_SHA256 (64 hex digits, lower or upper case).
# Passwords reach apksigner/jarsigner only as env: references, never on the command line.
set -euo pipefail
export LC_ALL=C

apk_dir=${1:?APK directory}
aab_dir=${2:?AAB directory or -}
out=${3:?output directory}

: "${ANDROID_HOME:?ANDROID_HOME is not set}"
: "${AIOMM_KEYSTORE_FILE:?AIOMM_KEYSTORE_FILE is not set}"
: "${AIOMM_KEYSTORE_PASSWORD:?AIOMM_KEYSTORE_PASSWORD is not set}"
: "${AIOMM_KEY_ALIAS:?AIOMM_KEY_ALIAS is not set}"
if [ -z "${AIOMM_KEY_PASSWORD:-}" ]; then
  export AIOMM_KEY_PASSWORD="${AIOMM_KEYSTORE_PASSWORD}"
fi
[ -f "${AIOMM_KEYSTORE_FILE}" ] || { echo "Keystore not found: ${AIOMM_KEYSTORE_FILE}" >&2; exit 1; }

bt=$(ls -d "${ANDROID_HOME}"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)
[ -n "${bt}" ] && [ -x "${bt}/apksigner" ] && [ -x "${bt}/zipalign" ] \
  || { echo "No Android build-tools with apksigner/zipalign below ${ANDROID_HOME}/build-tools" >&2; exit 1; }
command -v jarsigner > /dev/null || { echo "jarsigner (JDK) not found in PATH" >&2; exit 1; }
expected=$(printf '%s' "${EXPECTED_CERT_SHA256:-}" | tr 'A-F' 'a-f' | tr -d ':[:space:]')

work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT
mkdir -p "${out}"

check_cert() {
  local file="$1" digest="$2"
  [ -n "${digest}" ] || { echo "No certificate digest found for ${file}" >&2; exit 1; }
  echo "certificate SHA-256 $(basename "${file}"): ${digest}"
  if [ -n "${expected}" ] && [ "${digest}" != "${expected}" ]; then
    echo "Certificate of ${file} does not match EXPECTED_CERT_SHA256" >&2
    exit 1
  fi
}

[ "${apk_dir}" != "-" ] || [ "${aab_dir}" != "-" ] || { echo "Nothing to sign" >&2; exit 1; }
if [ "${apk_dir}" != "-" ]; then
n=0
while IFS= read -r -d '' apk; do
  name=$(basename "${apk}" -unsigned.apk).apk
  # AGP already aligns (uncompressed .so on 16 KB pages); realign only if that check fails.
  if "${bt}/zipalign" -c -P 16 4 "${apk}" > /dev/null; then
    cp "${apk}" "${work}/${name}"
  else
    "${bt}/zipalign" -f -P 16 4 "${apk}" "${work}/${name}"
  fi
  "${bt}/apksigner" sign --ks "${AIOMM_KEYSTORE_FILE}" --ks-key-alias "${AIOMM_KEY_ALIAS}" \
    --ks-pass env:AIOMM_KEYSTORE_PASSWORD --key-pass env:AIOMM_KEY_PASSWORD \
    --out "${out}/${name}" "${work}/${name}"
  rm -f "${out}/${name}.idsig"
  digest=$("${bt}/apksigner" verify --print-certs "${out}/${name}" \
    | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | head -1)
  check_cert "${out}/${name}" "${digest}"
  n=$((n + 1))
done < <(find "${apk_dir}" -type f -name '*-release-unsigned.apk' -print0)
[ "${n}" -gt 0 ] || { echo "No unsigned release APKs below ${apk_dir}" >&2; exit 1; }
echo "signed ${n} APK(s)"
fi

if [ "${aab_dir}" != "-" ]; then
  m=0
  while IFS= read -r -d '' aab; do
    name=$(basename "${aab}")
    cp "${aab}" "${out}/${name}"
    jarsigner -keystore "${AIOMM_KEYSTORE_FILE}" -storepass:env AIOMM_KEYSTORE_PASSWORD \
      -keypass:env AIOMM_KEY_PASSWORD -digestalg SHA-256 "${out}/${name}" "${AIOMM_KEY_ALIAS}" > /dev/null
    # Not -strict: Android signing certificates are self-signed, which -strict reports as an invalid chain.
    jarsigner -verify "${out}/${name}" | grep -qx 'jar verified.' \
      || { echo "jarsigner -verify failed for ${name}" >&2; exit 1; }
    digest=$(keytool -printcert -jarfile "${out}/${name}" \
      | sed -n 's/^[[:space:]]*SHA256: //p' | head -1 | tr 'A-F' 'a-f' | tr -d ':')
    check_cert "${out}/${name}" "${digest}"
    m=$((m + 1))
  done < <(find "${aab_dir}" -type f -name '*.aab' -print0)
  [ "${m}" -gt 0 ] || { echo "No AAB below ${aab_dir}" >&2; exit 1; }
  echo "signed ${m} AAB(s)"
fi
