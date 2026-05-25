#!/bin/bash

# Script para aplicar migraciones en producción con manejo de baseline

echo "🔄 Applying database migrations..."

# Función para esperar con reintentos
wait_for_db() {
  local max_attempts=10
  local attempt=1
  local wait_time=3
  
  echo "⏳ Waiting for database to be ready..."
  
  while [ $attempt -le $max_attempts ]; do
    # Intentar conectar usando prisma migrate status (más ligero que migrate deploy)
    if npx prisma migrate status > /dev/null 2>&1; then
      echo "✅ Database is ready!"
      return 0
    fi
    
    # Si el error es de conexión, esperar y reintentar
    if [ $attempt -lt $max_attempts ]; then
      echo "   Attempt $attempt/$max_attempts: Database not ready, waiting ${wait_time}s..."
      sleep $wait_time
      attempt=$((attempt + 1))
      wait_time=$((wait_time + 1)) # Incrementar tiempo de espera progresivamente
    else
      break
    fi
  done
  
  echo "⚠️  Database connection timeout after $max_attempts attempts"
  return 1
}

# Esperar a que la base de datos esté lista
DB_READY=false
if ! wait_for_db; then
  echo "⚠️  Could not connect to database during initial wait."
  echo "⚠️  Will attempt to apply migrations anyway (database might be ready now)..."
  DB_READY=false
else
  DB_READY=true
fi

# Intentar aplicar migraciones y capturar output
echo "🔄 Attempting to apply migrations..."
MIGRATE_OUTPUT=$(npx prisma migrate deploy 2>&1)
MIGRATE_EXIT_CODE=$?

# Si falla por conexión y no esperamos antes, intentar una vez más después de un breve delay
if [ $MIGRATE_EXIT_CODE -ne 0 ] && [ "$DB_READY" = false ]; then
  echo "⏳ Migration failed, waiting 5 seconds and retrying..."
  sleep 5
  MIGRATE_OUTPUT=$(npx prisma migrate deploy 2>&1)
  MIGRATE_EXIT_CODE=$?
fi

# Si tiene éxito, ejecutar seed y salir
if [ $MIGRATE_EXIT_CODE -eq 0 ]; then
  echo "$MIGRATE_OUTPUT"
  echo "✅ Migrations applied successfully!"
  
  # Ejecutar seed después de las migraciones
  echo ""
  echo "🌱 Running database seeds..."
  npx ts-node scripts/seed-all.ts
  
  if [ $? -eq 0 ]; then
    echo "✅ Seeding completed successfully!"
  else
    echo "⚠️  Seeding had errors, but continuing..."
  fi
  
  exit 0
fi

# Si falla, verificar el tipo de error
if echo "$MIGRATE_OUTPUT" | grep -q "P3005\|not empty"; then
  echo "⚠️  Database is not empty. Attempting to baseline existing migrations..."
  
  # Obtener lista de migraciones del directorio
  MIGRATIONS_DIR="prisma/migrations"
  
  if [ -d "$MIGRATIONS_DIR" ]; then
    # Obtener todas las migraciones y ordenarlas
    MIGRATIONS=($(ls -1 "$MIGRATIONS_DIR" | grep -E '^[0-9]' | sort))
    
    # Marcar todas excepto la última como aplicadas (la última es la nueva)
    if [ ${#MIGRATIONS[@]} -gt 1 ]; then
      for i in $(seq 0 $((${#MIGRATIONS[@]} - 2))); do
        migration_name="${MIGRATIONS[$i]}"
        echo "📝 Marking migration $migration_name as applied..."
        npx prisma migrate resolve --applied "$migration_name" 2>/dev/null || echo "   (Migration $migration_name may already be marked)"
      done
    fi
    
    # Resolver cualquier migración fallida antes de reintentar
    echo "🔧 Resolving any failed migrations..."
    for migration_folder in "$MIGRATIONS_DIR"/*/; do
      if [ -d "$migration_folder" ]; then
        migration_name=$(basename "$migration_folder")
        # Intentar resolver migraciones fallidas
        npx prisma migrate resolve --rolled-back "$migration_name" 2>/dev/null || true
      fi
    done
    
    # Intentar aplicar migraciones nuevamente (solo las nuevas)
    echo "🔄 Retrying migration deployment for new migrations..."
    if npx prisma migrate deploy; then
      echo "✅ Migrations applied successfully!"
      
      # Ejecutar seed después de las migraciones
      echo ""
      echo "🌱 Running database seeds..."
      npx ts-node scripts/seed-all.ts
      
      if [ $? -eq 0 ]; then
        echo "✅ Seeding completed successfully!"
      else
        echo "⚠️  Seeding had errors, but continuing..."
      fi
      
      exit 0
    fi
  fi
fi

# Si falla con P3018 o P3009 (migración fallida), resolver la migración que Prisma reporta (no la última del folder)
if echo "$MIGRATE_OUTPUT" | grep -q "P3018\|P3009\|failed to apply\|found failed migrations"; then
  echo "⚠️  A migration failed. Attempting to resolve..."

  FAILED_MIGRATION=$(echo "$MIGRATE_OUTPUT" | sed -n 's/.*The `\([^`]*\)`.*/\1/p' | head -1)
  if [ -z "$FAILED_MIGRATION" ]; then
    FAILED_MIGRATION=$(echo "$MIGRATE_OUTPUT" | sed -n 's/^Migration name: \(.*\)/\1/p' | head -1)
  fi

  if [ -z "$FAILED_MIGRATION" ]; then
    MIGRATIONS_DIR="prisma/migrations"
    if [ -d "$MIGRATIONS_DIR" ]; then
      FAILED_MIGRATION=$(ls -1 "$MIGRATIONS_DIR" | grep -E '^[0-9]' | sort | tail -1)
    fi
  fi

  if [ -n "$FAILED_MIGRATION" ]; then
    echo "🔧 Resolving failed migration: $FAILED_MIGRATION"

    COMBINED_OUTPUT="$MIGRATE_OUTPUT"
    if echo "$COMBINED_OUTPUT" | grep -qi "already exists\|relation.*already exists\|42P07"; then
      echo "   Objects already exist, marking as applied..."
      npx prisma migrate resolve --applied "$FAILED_MIGRATION" 2>/dev/null || true
    else
      echo "   Marking as rolled-back so it can be re-applied..."
      npx prisma migrate resolve --rolled-back "$FAILED_MIGRATION" 2>/dev/null || true
    fi
  fi

  echo "🔄 Retrying migration deployment..."
  RETRY_OUTPUT=$(npx prisma migrate deploy 2>&1)
  RETRY_EXIT_CODE=$?

  if [ $RETRY_EXIT_CODE -eq 0 ]; then
    echo "$RETRY_OUTPUT"
    echo "✅ Migrations applied successfully!"
    echo ""
    echo "🌱 Running database seeds..."
    npx ts-node scripts/seed-all.ts
    exit 0
  fi

  if echo "$RETRY_OUTPUT" | grep -qi "already exists\|relation.*already exists\|42P07"; then
    FAILED_RETRY=$(echo "$RETRY_OUTPUT" | sed -n 's/.*The `\([^`]*\)`.*/\1/p' | head -1)
    if [ -z "$FAILED_RETRY" ]; then
      FAILED_RETRY=$(echo "$RETRY_OUTPUT" | sed -n 's/^Migration name: \(.*\)/\1/p' | head -1)
    fi
    if [ -z "$FAILED_RETRY" ] && [ -n "$FAILED_MIGRATION" ]; then
      FAILED_RETRY="$FAILED_MIGRATION"
    fi
    if [ -n "$FAILED_RETRY" ]; then
      npx prisma migrate resolve --applied "$FAILED_RETRY" 2>/dev/null || true
      npx prisma migrate deploy 2>&1 && echo "✅ Migrations applied after resolve --applied" && exit 0
    fi
  fi

  echo "❌ Migration still failed after resolution attempt:"
  echo "$RETRY_OUTPUT"
fi

# Si aún falla, verificar si es un error de conexión
if echo "$MIGRATE_OUTPUT" | grep -q "P1001\|Can't reach database\|connection\|ECONNREFUSED"; then
  echo "⚠️  Database connection error detected."
  echo "⚠️  This might be a temporary issue. The server will start anyway."
  echo "⚠️  You can run migrations manually later with: npx prisma migrate deploy"
  echo ""
  echo "Error details:"
  echo "$MIGRATE_OUTPUT"
  exit 0  # Salir con éxito para que el servidor pueda iniciar
fi

# Si aún falla, mostrar el error
echo "❌ Migration failed:"
echo "$MIGRATE_OUTPUT"
exit 1

