-- ============================================================
-- Etapa 3C.7.3 — Resumen digital del turno y finalización excepcional.
--
-- Objetos:
--   1. Enum "TipoAjusteResumenDigital".
--   2. Columnas nuevas en "turnos_caja":
--        finalizado_por_id                UUID NULL      (FK -> usuarios.id)
--        finalizacion_excepcional         BOOLEAN NOT NULL DEFAULT false
--        motivo_finalizacion_excepcional  VARCHAR(255) NULL
--        monto_contado_finalizacion       DECIMAL(14,2) NULL
--   3. Tabla "turnos_caja_resumen_digital" (snapshot inmutable al cierre).
--   4. Tabla "turnos_caja_ajuste_digital" (ajustes posteriores, append-only).
--
-- El resumen digital es informativo: NO crea movimientos de caja, ventas ni
-- ingresos, y nunca entra en el efectivo esperado ni en el conteo físico.
-- `monto_contado_finalizacion` es el conteo del responsable en una finalización
-- excepcional; NO es la declaración del cajero (`monto_entregado`), que en ese
-- caso permanece nula. Todo es nullable para no alterar turnos históricos
-- (sin backfill).
--
-- Create-only: no se aplica automáticamente.
-- ============================================================

-- 1. Enum de motivos de ajuste posterior al cierre.
CREATE TYPE "TipoAjusteResumenDigital" AS ENUM ('ANULACION', 'EDICION');

-- 2. Auditoría de finalización (incluye la finalización excepcional por ADMIN/SUPERVISOR).
ALTER TABLE "turnos_caja"
    ADD COLUMN "finalizado_por_id" UUID,
    ADD COLUMN "finalizacion_excepcional" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "motivo_finalizacion_excepcional" VARCHAR(255),
    ADD COLUMN "monto_contado_finalizacion" DECIMAL(14,2);

CREATE INDEX "turnos_caja_finalizado_por_id_idx" ON "turnos_caja"("finalizado_por_id");

ALTER TABLE "turnos_caja"
    ADD CONSTRAINT "turnos_caja_finalizado_por_id_fkey"
    FOREIGN KEY ("finalizado_por_id") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Resumen digital congelado al cierre (una fila por medio de pago digital).
CREATE TABLE "turnos_caja_resumen_digital" (
    "id" UUID NOT NULL,
    "turno_caja_id" UUID NOT NULL,
    "forma_pago_id" UUID NOT NULL,
    "codigo_forma_pago" "CodigoFormaPago" NOT NULL,
    "nombre_forma_pago" VARCHAR(80) NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "operaciones" INTEGER NOT NULL DEFAULT 0,
    "fecha_cierre" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "turnos_caja_resumen_digital_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "turnos_caja_resumen_digital_turno_caja_id_forma_pago_id_key"
    ON "turnos_caja_resumen_digital"("turno_caja_id", "forma_pago_id");
CREATE INDEX "turnos_caja_resumen_digital_turno_caja_id_idx"
    ON "turnos_caja_resumen_digital"("turno_caja_id");
CREATE INDEX "turnos_caja_resumen_digital_codigo_forma_pago_idx"
    ON "turnos_caja_resumen_digital"("codigo_forma_pago");
CREATE INDEX "turnos_caja_resumen_digital_deleted_at_idx"
    ON "turnos_caja_resumen_digital"("deleted_at");

ALTER TABLE "turnos_caja_resumen_digital"
    ADD CONSTRAINT "turnos_caja_resumen_digital_turno_caja_id_fkey"
    FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Ajustes posteriores al cierre (append-only, con trazabilidad).
CREATE TABLE "turnos_caja_ajuste_digital" (
    "id" UUID NOT NULL,
    "turno_caja_id" UUID NOT NULL,
    "forma_pago_id" UUID,
    "codigo_forma_pago" "CodigoFormaPago",
    "venta_id" UUID,
    "tipo" "TipoAjusteResumenDigital" NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "motivo" VARCHAR(255),
    "usuario_id" UUID NOT NULL,
    "fecha_ajuste" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "turnos_caja_ajuste_digital_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "turnos_caja_ajuste_digital_turno_caja_id_fecha_ajuste_idx"
    ON "turnos_caja_ajuste_digital"("turno_caja_id", "fecha_ajuste");
CREATE INDEX "turnos_caja_ajuste_digital_forma_pago_id_idx"
    ON "turnos_caja_ajuste_digital"("forma_pago_id");
CREATE INDEX "turnos_caja_ajuste_digital_venta_id_idx"
    ON "turnos_caja_ajuste_digital"("venta_id");

ALTER TABLE "turnos_caja_ajuste_digital"
    ADD CONSTRAINT "turnos_caja_ajuste_digital_turno_caja_id_fkey"
    FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
