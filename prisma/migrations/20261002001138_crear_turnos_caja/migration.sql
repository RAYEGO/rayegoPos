-- ============================================================
-- Migracion limpia TurnoCaja (create-only, no aplicada).
--
-- Objetos creados:
--   1 enum:          EstadoTurnoCaja
--   1 tabla:         turnos_caja
--   6 indices:       5 turnos_caja + 1 movimientos_caja_turno_caja_id_idx
--   5 FK totales:    4 en turnos_caja (apertura, usuario, validadoPor, turnoAnterior)
--                    1 en movimientos_caja (turno_caja_id -> turnos_caja.id)
--   1 columna nueva: movimientos_caja.turno_caja_id (nullable, sin backfill)
--
-- Excluye todo drift ajeno: EstadoCompra, FKs ST/Compras, DROP DEFAULTs,
--   usuarios.empresa_id, indices de ordenes_servicio_pagos.
-- ============================================================

-- 1. Enum TurnoCaja
CREATE TYPE "EstadoTurnoCaja" AS ENUM (
    'ACTIVO',
    'FINALIZADO',
    'PENDIENTE_VALIDACION',
    'ANULADO'
);

-- 2. Columna nullable en movimientos_caja (compatible con historico; sin backfill)
ALTER TABLE "movimientos_caja"
    ADD COLUMN "turno_caja_id" UUID;

-- 3. Tabla turnos_caja + PK (16 columnas; incluye validacion diferida y columna para relevo)
CREATE TABLE "turnos_caja" (
    "id"                 UUID              NOT NULL,
    "apertura_caja_id"   UUID              NOT NULL,
    "usuario_id"         UUID              NOT NULL,
    "turno_anterior_id"  UUID,
    "fecha_inicio"       TIMESTAMP(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_fin"          TIMESTAMP(3),
    "estado"             "EstadoTurnoCaja" NOT NULL DEFAULT 'ACTIVO',
    "monto_recibido"     DECIMAL(14,2),
    "monto_entregado"    DECIMAL(14,2),
    "diferencia_relevo"  DECIMAL(14,2),
    "observaciones"      VARCHAR(255),
    "validado_por_id"    UUID,
    "fecha_validacion"   TIMESTAMP(3),
    "created_at"         TIMESTAMP(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"         TIMESTAMP(3)      NOT NULL,
    "deleted_at"         TIMESTAMP(3),

    CONSTRAINT "turnos_caja_pkey" PRIMARY KEY ("id")
);

-- 4. Indices de turnos_caja (5, segun @@index del modelo)
CREATE INDEX "turnos_caja_apertura_caja_id_estado_idx"
    ON "turnos_caja"("apertura_caja_id", "estado");

CREATE INDEX "turnos_caja_usuario_id_fecha_inicio_idx"
    ON "turnos_caja"("usuario_id", "fecha_inicio");

CREATE INDEX "turnos_caja_turno_anterior_id_idx"
    ON "turnos_caja"("turno_anterior_id");

CREATE INDEX "turnos_caja_fecha_inicio_fecha_fin_idx"
    ON "turnos_caja"("fecha_inicio", "fecha_fin");

CREATE INDEX "turnos_caja_deleted_at_idx"
    ON "turnos_caja"("deleted_at");

-- 5. Indice sobre MovimientoCaja.turnoCajaId
CREATE INDEX "movimientos_caja_turno_caja_id_idx"
    ON "movimientos_caja"("turno_caja_id");

-- 6. 4 FK en turnos_caja (apertura_caja, usuario, validadoPor, turnoAnterior)
ALTER TABLE "turnos_caja"
    ADD CONSTRAINT "turnos_caja_apertura_caja_id_fkey"
    FOREIGN KEY ("apertura_caja_id") REFERENCES "apertura_caja"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "turnos_caja"
    ADD CONSTRAINT "turnos_caja_usuario_id_fkey"
    FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "turnos_caja"
    ADD CONSTRAINT "turnos_caja_validado_por_id_fkey"
    FOREIGN KEY ("validado_por_id") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "turnos_caja"
    ADD CONSTRAINT "turnos_caja_turno_anterior_id_fkey"
    FOREIGN KEY ("turno_anterior_id") REFERENCES "turnos_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 7. 1 FK en movimientos_caja (5ª FK total del submódulo)
ALTER TABLE "movimientos_caja"
    ADD CONSTRAINT "movimientos_caja_turno_caja_id_fkey"
    FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
