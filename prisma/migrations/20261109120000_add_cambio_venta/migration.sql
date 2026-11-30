-- ============================================================
-- Cambio de productos vinculado a una venta emitida.
--
-- Objetos:
--   1. Valor nuevo del enum "OrigenMovimientoInventario": 'CAMBIO_PRODUCTO'.
--   2. Enums "EstadoCambioVenta", "TipoDiferenciaCambio" y "TipoLineaCambio".
--   3. Tabla "cambios_venta" (cabecera del cambio, NO edita la venta original).
--   4. Tabla "cambios_venta_linea" (lo que sale/entra en el cambio).
--
-- El cambio es una operación SEPARADA: la venta original, sus pagos, importes
-- e inventario permanecen intactos. La liquidación pendiente solo registra el
-- reembolso de la diferencia y no anula ni revierte la venta original.
--
-- Create-only: no se aplica automáticamente. Todo es aditivo; no se elimina ni
-- reescribe ningún objeto previo y no hay backfill (no toca datos históricos).
-- ============================================================

-- 1. Origen del movimiento de inventario para las líneas de un cambio.
ALTER TYPE "OrigenMovimientoInventario" ADD VALUE 'CAMBIO_PRODUCTO';

-- 2. Enums del cambio de productos.
CREATE TYPE "EstadoCambioVenta" AS ENUM ('COMPLETADO', 'PENDIENTE_REEMBOLSO', 'LIQUIDADO');
CREATE TYPE "TipoDiferenciaCambio" AS ENUM ('SIN_DIFERENCIA', 'COBRO_DIFERENCIA', 'REEMBOLSO_PENDIENTE');
CREATE TYPE "TipoLineaCambio" AS ENUM ('DEVUELTO', 'ENTREGADO');

-- 3. Cabecera del cambio de productos.
CREATE TABLE "cambios_venta" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "venta_original_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "turno_caja_id" UUID,
    "apertura_caja_id" UUID,
    "estado" "EstadoCambioVenta" NOT NULL DEFAULT 'COMPLETADO',
    "tipo_diferencia" "TipoDiferenciaCambio" NOT NULL DEFAULT 'SIN_DIFERENCIA',
    "total_devuelto" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_entregado" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "monto_diferencia" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "motivo" VARCHAR(255) NOT NULL,
    "observaciones" VARCHAR(255),
    "canal_autorizacion" VARCHAR(60),
    "liquidado_por_id" UUID,
    "fecha_liquidacion" TIMESTAMP(3),
    "forma_pago_liquidacion_id" UUID,
    "idempotency_key" VARCHAR(120),
    "idempotency_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "created_by" UUID,
    "updated_by" UUID,
    CONSTRAINT "cambios_venta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cambios_venta_codigo_key" ON "cambios_venta"("codigo");
CREATE UNIQUE INDEX "cambios_venta_idempotency_key_key" ON "cambios_venta"("idempotency_key");
CREATE INDEX "cambios_venta_venta_original_id_idx" ON "cambios_venta"("venta_original_id");
CREATE INDEX "cambios_venta_sucursal_id_created_at_idx" ON "cambios_venta"("sucursal_id", "created_at");
CREATE INDEX "cambios_venta_usuario_id_created_at_idx" ON "cambios_venta"("usuario_id", "created_at");
CREATE INDEX "cambios_venta_estado_idx" ON "cambios_venta"("estado");
CREATE INDEX "cambios_venta_liquidado_por_id_idx" ON "cambios_venta"("liquidado_por_id");
CREATE INDEX "cambios_venta_deleted_at_idx" ON "cambios_venta"("deleted_at");

ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_venta_original_id_fkey"
    FOREIGN KEY ("venta_original_id") REFERENCES "ventas"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_sucursal_id_fkey"
    FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_usuario_id_fkey"
    FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_turno_caja_id_fkey"
    FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_apertura_caja_id_fkey"
    FOREIGN KEY ("apertura_caja_id") REFERENCES "apertura_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_liquidado_por_id_fkey"
    FOREIGN KEY ("liquidado_por_id") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_forma_pago_liquidacion_id_fkey"
    FOREIGN KEY ("forma_pago_liquidacion_id") REFERENCES "formas_pago"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta"
    ADD CONSTRAINT "cambios_venta_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Líneas del cambio (productos que salen/entran).
CREATE TABLE "cambios_venta_linea" (
    "id" UUID NOT NULL,
    "cambio_venta_id" UUID NOT NULL,
    "tipo" "TipoLineaCambio" NOT NULL,
    "detalle_venta_id" UUID,
    "producto_id" UUID,
    "lote_id" UUID,
    "descripcion" VARCHAR(255),
    "cantidad" INTEGER NOT NULL,
    "precio_unitario" DECIMAL(14,6) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "created_by" UUID,
    "updated_by" UUID,
    CONSTRAINT "cambios_venta_linea_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cambios_venta_linea_cambio_venta_id_idx" ON "cambios_venta_linea"("cambio_venta_id");
CREATE INDEX "cambios_venta_linea_detalle_venta_id_idx" ON "cambios_venta_linea"("detalle_venta_id");
CREATE INDEX "cambios_venta_linea_producto_id_idx" ON "cambios_venta_linea"("producto_id");
CREATE INDEX "cambios_venta_linea_lote_id_idx" ON "cambios_venta_linea"("lote_id");
CREATE INDEX "cambios_venta_linea_deleted_at_idx" ON "cambios_venta_linea"("deleted_at");

ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_cambio_venta_id_fkey"
    FOREIGN KEY ("cambio_venta_id") REFERENCES "cambios_venta"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_detalle_venta_id_fkey"
    FOREIGN KEY ("detalle_venta_id") REFERENCES "detalle_venta"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_producto_id_fkey"
    FOREIGN KEY ("producto_id") REFERENCES "productos"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_lote_id_fkey"
    FOREIGN KEY ("lote_id") REFERENCES "lotes"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cambios_venta_linea"
    ADD CONSTRAINT "cambios_venta_linea_updated_by_fkey"
    FOREIGN KEY ("updated_by") REFERENCES "usuarios"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
