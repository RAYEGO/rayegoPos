CREATE TABLE "xmlperu_notas_credito" (
  "id" UUID NOT NULL,
  "venta_id" UUID NOT NULL,
  "serie" VARCHAR(20) NOT NULL,
  "numero" VARCHAR(30) NOT NULL,
  "codigo_motivo" VARCHAR(2) NOT NULL,
  "descripcion_motivo" VARCHAR(250) NOT NULL,
  "estado" VARCHAR(32) NOT NULL DEFAULT 'PENDIENTE_FIRMA',
  "xmlperu_external_id" UUID,
  "xmlperu_environment" VARCHAR(20),
  "xmlperu_filename" VARCHAR(160),
  "xmlperu_hash" VARCHAR(128),
  "xmlperu_xml" TEXT,
  "mensaje" TEXT,
  "respuesta" JSONB,
  "emitido_at" TIMESTAMP(3),
  "created_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "xmlperu_notas_credito_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "xmlperu_notas_credito_venta_id_fkey" FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "xmlperu_notas_credito_external_id_key" ON "xmlperu_notas_credito"("xmlperu_external_id");
CREATE UNIQUE INDEX "xmlperu_notas_credito_venta_id_serie_numero_key" ON "xmlperu_notas_credito"("venta_id", "serie", "numero");
CREATE INDEX "xmlperu_notas_credito_venta_id_created_at_idx" ON "xmlperu_notas_credito"("venta_id", "created_at");
CREATE INDEX "xmlperu_notas_credito_estado_created_at_idx" ON "xmlperu_notas_credito"("estado", "created_at");

ALTER TABLE "xmlperu_credito_movimientos" ADD COLUMN "nota_credito_id" UUID;
CREATE UNIQUE INDEX "xmlperu_credito_movimientos_nota_credito_id_key" ON "xmlperu_credito_movimientos"("nota_credito_id");
ALTER TABLE "xmlperu_credito_movimientos"
  ADD CONSTRAINT "xmlperu_credito_movimientos_nota_credito_id_fkey"
  FOREIGN KEY ("nota_credito_id") REFERENCES "xmlperu_notas_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
