CREATE TABLE "xmlperu_credit_movimientos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tipo" VARCHAR(20) NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "costo" DECIMAL(12,2),
    "referencia" VARCHAR(120),
    "observacion" VARCHAR(500),
    "fuente" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "empresa_id" UUID,
    "sucursal_id" UUID,
    "creado_por_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "xmlperu_credit_movimientos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "xmlperu_credit_movimientos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "xmlperu_credit_movimientos_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "xmlperu_credit_movimientos_cantidad_check" CHECK ("cantidad" > 0),
    CONSTRAINT "xmlperu_credit_movimientos_tipo_check" CHECK ("tipo" IN ('RECARGA', 'CONSUMO')),
    CONSTRAINT "xmlperu_credit_movimientos_scope_check" CHECK (("tipo" = 'RECARGA' AND "empresa_id" IS NULL AND "sucursal_id" IS NULL) OR ("tipo" = 'CONSUMO' AND "empresa_id" IS NOT NULL AND "sucursal_id" IS NOT NULL))
);

CREATE INDEX "xmlperu_credit_movimientos_created_at_idx" ON "xmlperu_credit_movimientos"("created_at");
CREATE INDEX "xmlperu_credit_movimientos_empresa_id_sucursal_id_created_at_idx" ON "xmlperu_credit_movimientos"("empresa_id", "sucursal_id", "created_at");
CREATE INDEX "xmlperu_credit_movimientos_tipo_created_at_idx" ON "xmlperu_credit_movimientos"("tipo", "created_at");
