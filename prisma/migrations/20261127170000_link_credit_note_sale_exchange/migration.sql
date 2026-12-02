-- Relaciona una nota por devolucion total con el registro operativo que
-- contiene el reembolso de caja y la cuarentena de inventario.
ALTER TABLE "xmlperu_notas_credito"
  ADD COLUMN "cambio_venta_id" UUID;

CREATE UNIQUE INDEX "xmlperu_notas_credito_cambio_venta_id_key"
  ON "xmlperu_notas_credito"("cambio_venta_id");

ALTER TABLE "xmlperu_notas_credito"
  ADD CONSTRAINT "xmlperu_notas_credito_cambio_venta_id_fkey"
  FOREIGN KEY ("cambio_venta_id") REFERENCES "cambios_venta"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
