#!/usr/bin/env bash
# github-publish/interne-pfade.sh – blockiert interne Dateien in öffentlichen Repos (Forgejo-Repos sind öffentlich).
# Konzepte, Entwürfe, Audits, Testberichte, Store-/Website-Material, interne Anleitungen und KI-Dateien gehören nur ins
# private Repo Konzepte. Aufgerufen von secrets-scan.sh (pre-push-Hook und CI-Job secrets-scan), Kopie je Repo in
# .githooks/ und .forgejo/github-publish/.
#
#   interne-pfade.sh historie <bereich|--all> <git-dir>   Pfade, die im Bereich angelegt/geändert werden
#   interne-pfade.sh baum <dir>                           Pfade im Dateibaum (git ls-files, sonst find)
#
# Regeln: allgemeine Muster unten (keine Dateinamen aus Konzepte) + optional eine private Liste genauer Pfade
#   (INTERNE_PFADE_LISTE, Standard ~/Documents/AI/REPOS/Konzepte/interne-pfade.txt; gibt es nur auf dem Mac).
# Exit: 0 = sauber, 2 = interne Pfade gefunden, 1 = Aufruffehler.
# Notausgang (nur wenn ein Treffer nachweislich öffentlich ist): INTERNE_PFADE_UEBERSPRINGEN=1.
set -euo pipefail
AUFRUF="Aufruf: interne-pfade.sh historie <bereich|--all> <git-dir> | baum <dir>"
if [ "${INTERNE_PFADE_UEBERSPRINGEN:-}" = 1 ]; then echo "WARNUNG: Prüfung auf interne Pfade übersprungen." >&2; exit 0; fi
W=$(mktemp "${TMPDIR:-/tmp}/intpfad.XXXXXX"); trap 'rm -f "$W"' EXIT
case "${1:-}" in
  historie)
    [ $# -eq 3 ] || { echo "$AUFRUF" >&2; exit 1; }
    if [ "$2" = --all ]; then ARGS=(--all); else read -r -a ARGS <<< "$2"; fi
    git --git-dir="$3" log --format= --name-only --no-renames --diff-filter=AMC "${ARGS[@]}" > "$W" ;;
  baum)
    [ $# -eq 2 ] && [ -d "$2" ] || { echo "$AUFRUF" >&2; exit 1; }
    git -C "$2" ls-files > "$W" 2>/dev/null || (cd "$2" && find . -path ./.git -prune -o -type f -print | sed 's#^\./##') > "$W" ;;
  *) echo "$AUFRUF" >&2; exit 1 ;;
esac
LISTE=${INTERNE_PFADE_LISTE:-$HOME/Documents/AI/REPOS/Konzepte/interne-pfade.txt}
python3 -I - "$W" "$LISTE" <<'PY'
import os, re, sys
pfade = sorted({l.strip() for l in open(sys.argv[1], encoding="utf-8", errors="replace") if l.strip()})
regeln = [
    (r"(^|/)[^/]*(konzept|entwurf|entwuerfe|audit|uebergabe|übergabe|pruefbericht|prüfbericht|werbe|masterprompt)[^/]*$", "Konzept/Entwurf/Audit/Übergabe"),
    (r"^docs/(play-?store|play-?console|store-?eintrag|intern|internal)/|(^|/)konzepte/", "Store-Material/interner Ordner"),
    (r"(^|/)[^/]*play[_-]?console[^/]*$", "Play-Console-Anleitung"),
    (r"(^|/)(signing|google-play|release-checkliste)\.md$", "interne Anleitung"),
    (r"^docs/[^/]*(optimierung|erkennungstest|testbericht|bericht)[^/]*\.md$", "Testbericht/Analyse"),
    (r"^docs/[^/]+-20\d\d-\d\d(-\d\d)?\.md$", "datierter Bericht in docs/"),
    (r"(^|/)(claude|agents|gemini|copilot-instructions)\.md$", "KI-Datei"),
    (r"(^|/)(\.claude|\.cursor|\.aider[^/]*|\.codex|\.gemini)(/|$)|(^|/)\.cursorrules$", "KI-Datei"),
]
genau = set()
if os.path.isfile(sys.argv[2]):
    genau = {l.strip() for l in open(sys.argv[2], encoding="utf-8") if l.strip() and not l.startswith("#")}
treffer = []
for p in pfade:
    if p in genau:
        treffer.append((p, "private Liste (Konzepte)")); continue
    for rx, grund in regeln:
        if re.search(rx, p, re.I):
            treffer.append((p, grund)); break
if treffer:
    print("::error::Interne Dateien gehören nur ins private Repo Konzepte – die Forgejo-Repos sind öffentlich:", file=sys.stderr)
    for p, g in treffer:
        print(f"  {p}  ({g})", file=sys.stderr)
    print("So beheben: Datei nach ~/Documents/AI/REPOS/Konzepte/<Repo>/ verschieben, Commit(s) ohne sie neu schreiben"
          " (git commit --amend / git rebase -i), dann erneut pushen.", file=sys.stderr)
    sys.exit(2)
PY
