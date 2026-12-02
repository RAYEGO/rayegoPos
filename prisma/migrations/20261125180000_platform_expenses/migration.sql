CREATE TABLE "gastos_plataforma" (
    "id" UUID NOT NULL,
    "proveedor" VARCHAR(40) NOT NULL,
    "nombre_servicio" VARCHAR(100),
    "concepto" VARCHAR(200) NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "moneda" VARCHAR(3) NOT NULL DEFAULT 'PEN',
    "fecha" DATE NOT NULL,
    "periodo" VARCHAR(7),
    "frecuencia" VARCHAR(20) NOT NULL DEFAULT 'UNICO',
    "referencia" VARCHAR(120),
    "observacion" VARCHAR(500),
    "creado_por_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gastos_plataforma_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gastos_plataforma_fecha_proveedor_idx" ON "gastos_plataforma"("fecha", "proveedor");
CREATE INDEX "gastos_plataforma_periodo_proveedor_idx" ON "gastos_plataforma"("periodo", "proveedor");
