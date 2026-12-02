-- A stock lot can be replenished by multiple purchase receptions.
-- Each movement keeps its own purchase line and reception, without replacing the lot's original link.
ALTER TABLE "movimientos_inventario" ADD COLUMN "compra_recepcion_id" UUID;
CREATE INDEX "movimientos_inventario_compra_recepcion_id_idx" ON "movimientos_inventario"("compra_recepcion_id");
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_compra_recepcion_id_fkey"
  FOREIGN KEY ("compra_recepcion_id") REFERENCES "compra_recepciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve the known reception for historic purchase movements. No quantities or money are changed.
UPDATE "movimientos_inventario" m
SET "compra_recepcion_id" = l."compra_recepcion_id"
FROM "lotes" l
WHERE m."lote_id" = l."id" AND m."detalle_compra_id" = l."detalle_compra_id"
  AND m."origen" = 'COMPRA' AND l."compra_recepcion_id" IS NOT NULL;
