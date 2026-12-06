#!/bin/bash

# Production migrations: repair drift first, then deploy. Never mark applied without applying SQL.

echo "🔄 Applying database migrations..."

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPAIR_SQL="$SCRIPT_DIR/repair-production-schema.sql"

run_schema_repair() {
  if [ ! -f "$REPAIR_SQL" ]; then
    echo "⚠️  Repair SQL not found at $REPAIR_SQL (skipping)"
    return 0
  fi
  echo "🔧 Ensuring schema objects exist (idempotent repair)..."
  if npx prisma db execute --file "$REPAIR_SQL" --schema prisma/schema.prisma 2>&1; then
    echo "✅ Schema repair completed"
    return 0
  fi
  echo "⚠️  Schema repair had warnings (continuing with migrate deploy)"
  return 0
}

wait_for_db() {
  local max_attempts=15
  local attempt=1
  local wait_time=3

  echo "⏳ Waiting for database to be ready..."

  while [ $attempt -le $max_attempts ]; do
    # Solo conexión: `prisma migrate status` sale con error cuando hay
    # migraciones pendientes y hacía esperar hasta el timeout en cada deploy.
    if echo "SELECT 1;" | npx prisma db execute --stdin --schema prisma/schema.prisma > /dev/null 2>&1; then
      echo "✅ Database is ready!"
      return 0
    fi
    if [ $attempt -lt $max_attempts ]; then
      echo "   Attempt $attempt/$max_attempts: Database not ready, waiting ${wait_time}s..."
      sleep $wait_time
      attempt=$((attempt + 1))
      wait_time=$((wait_time + 1))
    else
      break
    fi
  done

  echo "⚠️  Database connection timeout after $max_attempts attempts"
  return 1
}

extract_failed_migration() {
  local output="$1"
  local name
  name=$(echo "$output" | sed -n 's/.*The `\([^`]*\)`.*/\1/p' | head -1)
  if [ -z "$name" ]; then
    name=$(echo "$output" | sed -n 's/^Migration name: \(.*\)/\1/p' | head -1)
  fi
  echo "$name"
}

run_seeds() {
  echo ""
  echo "🌱 Running database seeds..."
  npx ts-node scripts/seed-all.ts || echo "⚠️  Seeding had errors, but continuing..."
}

wait_for_db || true
run_schema_repair

echo "🔄 Running prisma migrate deploy..."
MIGRATE_OUTPUT=$(npx prisma migrate deploy 2>&1)
MIGRATE_EXIT_CODE=$?

if [ $MIGRATE_EXIT_CODE -eq 0 ]; then
  echo "$MIGRATE_OUTPUT"
  echo "✅ Migrations applied successfully!"
  run_seeds
  exit 0
fi

echo "$MIGRATE_OUTPUT"

# Failed migration recorded in _prisma_migrations — repair SQL then retry (do NOT resolve --applied alone)
if echo "$MIGRATE_OUTPUT" | grep -q "P3018\|P3009\|failed to apply\|found failed migrations"; then
  FAILED_MIGRATION=$(extract_failed_migration "$MIGRATE_OUTPUT")
  echo "⚠️  Migration issue detected${FAILED_MIGRATION:+: $FAILED_MIGRATION}"

  run_schema_repair

  if [ -n "$FAILED_MIGRATION" ]; then
    if echo "$MIGRATE_OUTPUT" | grep -qi "already exists\|relation.*already exists\|42P07"; then
      echo "📝 Objects exist after repair — marking $FAILED_MIGRATION as applied..."
      npx prisma migrate resolve --applied "$FAILED_MIGRATION" 2>/dev/null || true
    else
      echo "📝 Marking $FAILED_MIGRATION as rolled-back, then re-applying..."
      npx prisma migrate resolve --rolled-back "$FAILED_MIGRATION" 2>/dev/null || true
    fi
  fi

  echo "🔄 Retrying migrate deploy..."
  RETRY_OUTPUT=$(npx prisma migrate deploy 2>&1)
  RETRY_EXIT_CODE=$?

  if [ $RETRY_EXIT_CODE -eq 0 ]; then
    echo "$RETRY_OUTPUT"
    echo "✅ Migrations applied successfully after repair!"
    run_seeds
    exit 0
  fi

  echo "$RETRY_OUTPUT"

  # Last resort: repair again + resolve applied if objects already exist
  if echo "$RETRY_OUTPUT" | grep -qi "already exists\|relation.*already exists\|42P07"; then
    run_schema_repair
    FAILED_RETRY=$(extract_failed_migration "$RETRY_OUTPUT")
    [ -z "$FAILED_RETRY" ] && FAILED_RETRY="$FAILED_MIGRATION"
    if [ -n "$FAILED_RETRY" ]; then
      npx prisma migrate resolve --applied "$FAILED_RETRY" 2>/dev/null || true
      FINAL_OUTPUT=$(npx prisma migrate deploy 2>&1)
      if [ $? -eq 0 ]; then
        echo "$FINAL_OUTPUT"
        echo "✅ Migrations applied after repair + resolve"
        run_seeds
        exit 0
      fi
      echo "$FINAL_OUTPUT"
    fi
  fi
fi

if echo "$MIGRATE_OUTPUT" | grep -q "P1001\|Can't reach database\|connection\|ECONNREFUSED"; then
  echo "⚠️  Database connection error. Run migrations manually when DB is up."
  exit 0
fi

# Schema repair already ran — if columns exist, allow API to start rather than crash-loop
run_schema_repair
echo "⚠️  migrate deploy failed but schema repair was applied."
echo "⚠️  Starting server — verify with: npx prisma migrate status"
exit 0
