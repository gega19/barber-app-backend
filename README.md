# Barber App Backend

Backend del proyecto Barber App usando Node.js, TypeScript, Express y Prisma.

## 🏗️ Arquitectura

El proyecto sigue **Clean Architecture** y está organizado en las siguientes capas:

```
src/
├── config/       # Configuración (app, env, prisma)
├── controllers/  # Controladores de las rutas
├── middleware/   # Middleware (auth, error handling)
├── models/       # Modelos de dominio (si se necesitan)
├── routes/       # Definición de rutas
├── services/     # Lógica de negocio
├── types/        # TypeScript types
├── utils/        # Utilidades (jwt, hash, etc)
└── validators/   # Validadores con class-validator
```

## 🚀 Inicio Rápido

### Prerrequisitos

- Node.js 18+
- npm o yarn

### Instalación

1. Instalar dependencias:
```bash
npm install
```

2. Generar Prisma Client y crear la base de datos:
```bash
npm run prisma:generate
npm run prisma:migrate
```

3. Iniciar servidor de desarrollo:
```bash
npm run dev
```

El servidor estará disponible en `http://localhost:3000`

## 📚 Scripts Disponibles

- `npm run dev` - Inicia el servidor en modo desarrollo con nodemon
- `npm run build` - Compila TypeScript a JavaScript
- `npm run start` - Ejecuta el servidor compilado
- `npm run prisma:generate` - Genera el Prisma Client
- `npm run prisma:migrate` - Ejecuta migraciones de base de datos
- `npm run prisma:studio` - Abre Prisma Studio para ver/editar la BD

## 🔧 Configuración

Las variables de entorno se configuran en el archivo `.env`:

```env
# Server
NODE_ENV=development
PORT=3000

# Database (SQLite para desarrollo)
DATABASE_URL=file:./dev.db

# JWT
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=24h
JWT_REFRESH_SECRET=your-refresh-secret
JWT_REFRESH_EXPIRES_IN=7d

# CORS
CORS_ORIGIN=http://localhost:3000

# Security
BCRYPT_ROUNDS=10
```

## 🗄️ Base de Datos

El proyecto usa **SQLite** con **Prisma ORM** para desarrollo.

**Nota**: SQLite es perfecto para desarrollo local. Para producción, se recomienda usar PostgreSQL o MySQL.

### Modelos Principales

- **User**: Usuarios del sistema (clientes, barberos, admin)
- **Barber**: Información de los barberos
- **Appointment**: Citas/Reservas
- **RefreshToken**: Tokens de refresh para JWT

### Migraciones

Para crear una nueva migración después de modificar el schema:

```bash
npm run prisma:migrate -- --name nombre_migracion
```

Para ver la base de datos visualmente:

```bash
npm run prisma:studio
```

## 🔐 Autenticación

El módulo de auth incluye:

- `/api/auth/register` - Registro de usuarios
- `/api/auth/login` - Inicio de sesión
- `/api/auth/logout` - Cerrar sesión
- `/api/auth/refresh-token` - Renovar token
- `/api/auth/me` - Obtener usuario actual

### Usuario de Prueba

Ya existe un usuario de prueba en la base de datos:
- Email: `test@test.com`
- Password: `Test123`

## 🛠️ Tecnologías

- **Node.js** - Runtime
- **TypeScript** - Lenguaje
- **Express** - Framework web
- **Prisma** - ORM
- **SQLite** - Base de datos (desarrollo)
- **JWT** - Autenticación
- **bcrypt** - Hash de contraseñas
- **class-validator** - Validación
- **Helmet** - Seguridad
- **CORS** - CORS
- **Morgan** - Logging HTTP
- **Compression** - Compresión de respuestas

## 🔧 Solución de Problemas

### El servidor no inicia

- Verifica que las variables de entorno en `.env` estén correctas
- Asegúrate de que el Prisma Client esté generado: `npm run prisma:generate`
- Verifica que exista el archivo `dev.db` en la carpeta backend

### Error de base de datos

Si hay problemas con la base de datos:

```bash
# Eliminar la base de datos y recrearla
rm dev.db
npm run prisma:migrate
```

## 📝 Notas

⚠️ **IMPORTANTE**: Este proyecto está en desarrollo. La configuración de producción requerirá:

- Variables de entorno seguras
- HTTPS
- Rate limiting
- Validación de inputs más estricta
- Logging robusto
- Monitoreo y alertas
- Base de datos de producción (PostgreSQL/MySQL)

## 🎯 Estado del Proyecto

✅ Backend completamente funcional con:
- Clean Architecture
- Autenticación JWT completa
- Validaciones con class-validator
- Manejo de errores robusto
- SQLite con Prisma ORM para desarrollo
- TypeScript estricto
- Base de datos lista para usar

## Verificación local del recorrido de reservas

Con PostgreSQL local configurado en `.env`, ejecuta `npx prisma migrate deploy` y levanta la API con `npm run dev`. En otra terminal, `npm run test:booking:local` verifica reservas de invitado y usuario, métodos de pago por barbero, servicios, horarios, cancelaciones y concurrencia. El script solo acepta API y base de datos locales; crea sus propios registros temporales y los elimina al terminar.

La migración `20261108143000_release_cancelled_slots` conserva el historial de citas canceladas y protege la unicidad de turnos activos mediante un índice parcial de PostgreSQL. Este índice se mantiene en SQL; usa las migraciones versionadas para desplegarlo.

El dashboard del backoffice consulta `/api/stats/dashboard`. Los importes son estimaciones con los precios actuales de los servicios, separados por moneda; no representan cobros verificados.

## Fase 3: recurrencia y agenda

La migración `20261108170000_retention_and_rescheduling` añade preferencias privadas por cliente/barbero, imagen de referencia de cada visita e historial de reprogramaciones.

- `GET/PUT /api/retention/preferences/:barberId`: preferencias y frecuencia opcional de 7 a 90 días.
- `GET /api/retention/preferences`: barberos con preferencias o visitas del usuario autenticado; `?search=nombre` permite buscar otros barberos sin acceder a preferencias ajenas.
- `GET /api/retention/home`: última visita completada y recordatorios vencidos sin una nueva cita futura.
- `PUT /api/appointments/:id/reschedule`: cliente propietario, barbero propietario o administrador; misma cita y datos de pago, horario futuro disponible, historial y recordatorios de cita reiniciados. Las reservas canceladas, completadas o pasadas no se reprograman.
- `GET /api/retention/agenda/:barberId?date=YYYY-MM-DD`: agenda y huecos del barbero, con control de propietario o administrador y fechas en la zona de la barbería.

Los recordatorios de próximo corte son voluntarios. Se programan tras una visita completada y se mantienen visibles dentro de la app. El envío push utiliza el Firebase existente, requiere configuración y tokens del dispositivo, y solo marca entregado cuando al menos un token confirma el envío.

Con la API local levantada, `npm run test:retention:local` comprueba propiedad, concurrencia, conservación de la cita original, preferencias privadas y recordatorios.

## Pagos del seed de desarrollo

`npm run seed:dev` incluye la asignación de pagos a sus 15 cuentas `barbero1@barber.com` a `barbero15@barber.com`. Para completar una base existente sin volver a crear perfiles, ejecutar `npm run seed:dev:payments`: añade efectivo, transferencia y, en Venezuela, pago móvil solo a las cuentas de prueba sin opciones previas. Respeta opciones existentes, incluso deshabilitadas, y no duplica al repetirlo. Solo admite una base PostgreSQL local fuera de producción. Las instrucciones de transferencia/pago móvil son de demostración, sin cuentas bancarias inventadas.
