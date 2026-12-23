#!/usr/bin/env bash
# Pull a MongoDB backup from EC2 to the local ./backups directory.
#
# Usage:
#   ./scripts/pull_ec2_backup.sh --host <user@ec2-ip> --key <path/to/key.pem> [--remote-dir <path/to/backend>] [--remote-file <remote/backup.zip>] [--out-dir <local_dir>] [--restore]
#   ./scripts/pull_ec2_backup.sh --local-file <path/to/backup.zip|backup.gz> --restore
#
# Examples:
#   # 1. Dump MongoDB on EC2, zip it, download locally, and clean up remote temp file:
#   ./scripts/pull_ec2_backup.sh --host ec2-user@3.7.50.32 --key ~/Downloads/vec-key.pem --remote-dir ~/English_Examination_Platform/backend
#
#   # 2. Download an already-created backup file from EC2:
#   ./scripts/pull_ec2_backup.sh --host ec2-user@3.7.50.32 --key ~/Downloads/vec-key.pem --remote-file /root/English_Examination_Platform/backend/backup_English_Exam_Platform_20261222.zip

set -euo pipefail

HOST=""
KEY=""
REMOTE_DIR="~/English_Examination_Platform/backend"
REMOTE_FILE=""
LOCAL_FILE_ARG=""
OUT_DIR="./backups"
RESTORE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --key) KEY="$2"; shift 2 ;;
    --remote-dir) REMOTE_DIR="$2"; shift 2 ;;
    --remote-file) REMOTE_FILE="$2"; shift 2 ;;
    --local-file) LOCAL_FILE_ARG="$2"; shift 2 ;;
    --out-dir) OUT_DIR="$2"; shift 2 ;;
    --restore) RESTORE=true; shift ;;
    -h|--help)
      sed -n '2,15p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1"
      exit 1
      ;;
  esac
done

restore_local() {
  local archive="$1"
  if [[ ! -f "$archive" ]]; then
    echo "Backup file not found: $archive"
    exit 1
  fi
  set -a && source .env && set +a
  echo "Restoring $archive into local MongoDB ($DB_NAME)..."
  if [[ "$archive" == *.zip ]]; then
    local tmp_extract
    tmp_extract="$(mktemp -d)"
    unzip -q "$archive" -d "$tmp_extract"
    local dump_db_dir
    dump_db_dir="$(find "$tmp_extract" -type d -name "$DB_NAME" | head -n 1)"
    if [[ -z "$dump_db_dir" ]]; then
      echo "Could not find $DB_NAME folder inside $archive"
      rm -rf "$tmp_extract"
      exit 1
    fi
    mongorestore --uri="$MONGO_URI" --db="$DB_NAME" --drop "$dump_db_dir"
    rm -rf "$tmp_extract"
  elif [[ "$archive" == *.gz ]]; then
    mongorestore --uri="$MONGO_URI" --archive="$archive" --gzip --drop
  else
    echo "Unsupported archive format: $archive (expected .zip or .gz)"
    exit 1
  fi
  echo "Local MongoDB restore complete!"
}

if [[ -n "$LOCAL_FILE_ARG" ]]; then
  restore_local "$LOCAL_FILE_ARG"
  exit 0
fi

if [[ -z "$HOST" || -z "$KEY" ]]; then
  echo "Usage: $0 --host <user@ec2-ip> --key <path/to/key.pem> [--remote-dir <backend_dir>] [--remote-file <path>] [--out-dir <local_dir>] [--restore]"
  echo "   or: $0 --local-file <path/to/backup.zip|backup.gz> --restore"
  exit 1
fi

if [[ ! -f "$KEY" ]]; then
  echo "SSH key not found: $KEY"
  exit 1
fi

mkdir -p "$OUT_DIR"
SSH_OPTS=(-i "$KEY" -o StrictHostKeyChecking=accept-new)

if [[ -n "$REMOTE_FILE" ]]; then
  echo "Downloading existing backup $REMOTE_FILE from $HOST..."
  scp "${SSH_OPTS[@]}" "$HOST:$REMOTE_FILE" "$OUT_DIR/"
  LOCAL_FILE="$OUT_DIR/$(basename "$REMOTE_FILE")"
  echo "Saved to $LOCAL_FILE"
  if [[ "$RESTORE" == true ]]; then
    restore_local "$LOCAL_FILE"
  fi
  exit 0
fi

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
REMOTE_TMP="/tmp/mongo_backup_${TIMESTAMP}"

echo "Creating MongoDB backup on $HOST (using $REMOTE_DIR/.env)..."
CREATED_ARCHIVE=$(ssh "${SSH_OPTS[@]}" "$HOST" bash -s -- "$REMOTE_DIR" "$REMOTE_TMP" <<'EOF'
set -euo pipefail
RDIR="$1"
RTMP="$2"
cd "$RDIR"
set -a && source .env && set +a
if command -v zip >/dev/null 2>&1; then
  mongodump --uri="$MONGO_URI" --db="$DB_NAME" --out="$RTMP" >/dev/null
  (cd /tmp && zip -rq "${RTMP}.zip" "$(basename "$RTMP")")
  rm -rf "$RTMP"
  echo "${RTMP}.zip"
else
  mongodump --uri="$MONGO_URI" --db="$DB_NAME" --archive="${RTMP}.gz" --gzip >/dev/null
  echo "${RTMP}.gz"
fi
EOF
)

LOCAL_FILE="$OUT_DIR/$(basename "$CREATED_ARCHIVE")"
echo "Downloading $CREATED_ARCHIVE to $LOCAL_FILE..."
scp "${SSH_OPTS[@]}" "$HOST:$CREATED_ARCHIVE" "$LOCAL_FILE"

echo "Cleaning up temporary file on EC2..."
ssh "${SSH_OPTS[@]}" "$HOST" "rm -f '$CREATED_ARCHIVE'"

echo "Backup complete: $LOCAL_FILE"
if [[ "$RESTORE" == true ]]; then
  restore_local "$LOCAL_FILE"
fi
