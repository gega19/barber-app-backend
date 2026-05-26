#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL_FILE="$SCRIPT_DIR/repair-production-schema.sql"

echo "🔧 Applying idempotent schema repair..."

if [ ! -f "$SQL_FILE" ]; then
  echo "❌ Missing $SQL_FILE"
  exit 1
fi

npx prisma db execute --file "$SQL_FILE" --schema prisma/schema.prisma
echo "✅ Schema repair completed."
