ALTER TABLE "ventas"
  ADD COLUMN "xmlperu_estado" VARCHAR(32),
  ADD COLUMN "xmlperu_external_id" UUID,
  ADD COLUMN "xmlperu_environment" VARCHAR(20),
  ADD COLUMN "xmlperu_filename" VARCHAR(160),
  ADD COLUMN "xmlperu_hash" VARCHAR(128),
  ADD COLUMN "xmlperu_xml" TEXT,
  ADD COLUMN "xmlperu_mensaje" TEXT,
  ADD COLUMN "xmlperu_respuesta" JSONB,
  ADD COLUMN "xmlperu_emitido_at" TIMESTAMP(3);

CREATE INDEX "ventas_xmlperu_estado_created_at_idx"
  ON "ventas"("xmlperu_estado", "created_at");

ALTER TABLE "sucursales"
  ADD COLUMN "departamento" VARCHAR(80),
  ADD COLUMN "provincia" VARCHAR(80),
  ADD COLUMN "distrito" VARCHAR(80),
  ADD COLUMN "codigo_local_sunat" VARCHAR(4) NOT NULL DEFAULT '0000';

ALTER TABLE "xmlperu_credito_movimientos"
  ALTER COLUMN "cantidad" TYPE DECIMAL(12,4) USING "cantidad"::DECIMAL(12,4),
  ADD COLUMN "venta_id" UUID;

CREATE UNIQUE INDEX "xmlperu_credito_movimientos_venta_id_key"
  ON "xmlperu_credito_movimientos"("venta_id");

ALTER TABLE "xmlperu_credito_movimientos"
  ADD CONSTRAINT "xmlperu_credito_movimientos_venta_id_fkey"
  FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
