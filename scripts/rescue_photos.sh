#!/bin/bash
# Wait for the phone and keep copying photos across restarts until all are saved.
# Read-only for the phone: nothing is deleted or changed there.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DESTINATION="${1:-$ROOT/rescued-photos}"
BINARY="$ROOT/tmp/mtp_rescue"
SOURCE="$ROOT/scripts/mtp_rescue.c"
MAX_INCOMPLETE_PASSES=3

mkdir -p "$ROOT/tmp" "$DESTINATION"
if [ ! -x "$BINARY" ] || [ "$SOURCE" -nt "$BINARY" ]; then
  # shellcheck disable=SC2046
  clang -O2 -Wall -o "$BINARY" "$SOURCE" $(pkg-config --cflags --libs libmtp) || exit 1
fi

echo "Zdjęcia trafią do: $DESTINATION"
previous=""
incomplete=0
while true; do
  "$BINARY" "$DESTINATION" 2>>"$ROOT/tmp/rescue-stderr.log"
  code=$?
  case "$code" in
    0)
      echo "GOTOWE: wszystkie zdjęcia są na Macu"
      exit 0
      ;;
    2) message="Czekam na telefon..." ;;
    3) message="Telefon jest, ale nie udostępnia plików: odblokuj go i wybierz Przesyłanie plików" ;;
    4) message="Telefon zniknął, czekam aż wróci..." ;;
    5)
      incomplete=$((incomplete + 1))
      if [ "$incomplete" -ge "$MAX_INCOMPLETE_PASSES" ]; then
        echo "Koniec: część plików nie dała się skopiować, szczegóły powyżej"
        exit 1
      fi
      message="Ponawiam pliki z błędami..."
      ;;
    *) message="Program przerwany (kod $code), ponawiam..." ;;
  esac
  if [ "$message" != "$previous" ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $message"
    previous="$message"
  fi
  sleep 1
done
