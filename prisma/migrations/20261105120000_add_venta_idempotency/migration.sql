-- ============================================================
-- Etapa 4 de Ventas — Idempotencia de emisión.
--
-- Objetivo: que un doble clic, un timeout o un reintento de red NO creen dos
-- ventas, dos pagos, dos movimientos de caja, dos descuentos de inventario ni
-- dos correlativos para la MISMA intención de venta.
--
-- Objetos (aditivos):
--   1. `idempotency_key`         VARCHAR(120) NULL: clave aleatoria generada
--      por el cliente por INTENTO de emisión, reutilizada en cada reintento.
--   2. `idempotency_fingerprint` VARCHAR(64) NULL: huella SHA-256 (hex) del
--      payload normalizado, para detectar reutilización de la misma clave con
--      datos distintos.
--   3. Índice único sobre `idempotency_key`.
--
-- Anti-backfill: NO se rellena ningún valor histórico. Las ventas previas
-- quedan con ambas columnas en NULL; PostgreSQL admite múltiples NULL en un
-- índice único, por lo que los históricos no colisionan entre sí.
--
-- Create-only: NO se aplica automáticamente.
-- ============================================================

-- 1. Columnas aditivas nullable.
ALTER TABLE "ventas"
    ADD COLUMN "idempotency_key" VARCHAR(120),
    ADD COLUMN "idempotency_fingerprint" VARCHAR(64);

-- 2. Restricción única: una clave de idempotencia solo puede existir una vez.
--    (Varios NULL conviven sin problema en PostgreSQL.)
CREATE UNIQUE INDEX "ventas_idempotency_key_key" ON "ventas"("idempotency_key");
