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

echo "Photos will be saved to: $DESTINATION"
previous=""
incomplete=0
while true; do
  "$BINARY" "$DESTINATION" 2>>"$ROOT/tmp/rescue-stderr.log"
  code=$?
  case "$code" in
    0)
      echo "DONE: all photos are on the Mac"
      exit 0
      ;;
    2) message="Waiting for the phone..." ;;
    3) message="The phone is connected but not sharing files: unlock it and choose File transfer" ;;
    4) message="The phone disappeared, waiting for it to come back..." ;;
    5)
      incomplete=$((incomplete + 1))
      if [ "$incomplete" -ge "$MAX_INCOMPLETE_PASSES" ]; then
        echo "Stopped: some files could not be copied, see the details above"
        exit 1
      fi
      message="Retrying the files that failed..."
      ;;
    *) message="Program interrupted (exit code $code), retrying..." ;;
  esac
  if [ "$message" != "$previous" ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $message"
    previous="$message"
  fi
  sleep 1
done
