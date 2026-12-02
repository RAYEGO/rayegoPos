BEGIN;

CREATE TABLE "fondos" (
  "id" UUID NOT NULL,
  "empresa_id" UUID NOT NULL,
  "sucursal_id" UUID,
  "codigo" VARCHAR(50) NOT NULL,
  "nombre" VARCHAR(180) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fondos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fondos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "fondos_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "fondos_scope_check" CHECK (
    ("sucursal_id" IS NULL AND "codigo" = 'GENERAL') OR
    ("sucursal_id" IS NOT NULL AND "codigo" = "sucursal_id"::text)
  )
);
CREATE UNIQUE INDEX "fondos_sucursal_id_key" ON "fondos"("sucursal_id");
CREATE UNIQUE INDEX "fondos_empresa_id_codigo_key" ON "fondos"("empresa_id", "codigo");

CREATE TABLE "saldos_fondo" (
  "fondo_id" UUID NOT NULL,
  "forma_pago_id" UUID NOT NULL,
  "saldo" DECIMAL(14,2) NOT NULL DEFAULT 0,
  CONSTRAINT "saldos_fondo_pkey" PRIMARY KEY ("fondo_id", "forma_pago_id"),
  CONSTRAINT "saldos_fondo_nonnegative" CHECK ("saldo" >= 0),
  CONSTRAINT "saldos_fondo_fondo_id_fkey" FOREIGN KEY ("fondo_id") REFERENCES "fondos"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "saldos_fondo_forma_pago_id_fkey" FOREIGN KEY ("forma_pago_id") REFERENCES "formas_pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "operaciones_fondo" (
  "id" UUID NOT NULL,
  "empresa_id" UUID NOT NULL,
  "idempotency_key" UUID NOT NULL,
  "firma" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "operaciones_fondo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operaciones_fondo_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "operaciones_fondo_idempotency_key_key" ON "operaciones_fondo"("idempotency_key");
CREATE INDEX "operaciones_fondo_empresa_id_idx" ON "operaciones_fondo"("empresa_id");

ALTER TABLE "compra_pagos" ADD COLUMN "fondo_id" UUID, ADD COLUMN "idempotency_key" UUID;
ALTER TABLE "compra_pagos" ADD CONSTRAINT "compra_pagos_fondo_id_fkey" FOREIGN KEY ("fondo_id") REFERENCES "fondos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "compra_pagos_idempotency_key_key" ON "compra_pagos"("idempotency_key");

CREATE TABLE "movimientos_fondo" (
  "id" UUID NOT NULL,
  "fondo_id" UUID NOT NULL,
  "forma_pago_id" UUID NOT NULL,
  "operacion_id" UUID,
  "compra_pago_id" UUID,
  "usuario_id" UUID NOT NULL,
  "tipo" VARCHAR(20) NOT NULL,
  "monto" DECIMAL(14,2) NOT NULL,
  "saldo_despues" DECIMAL(14,2) NOT NULL,
  "concepto" VARCHAR(255) NOT NULL,
  "referencia" VARCHAR(120),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "movimientos_fondo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "movimientos_fondo_type_check" CHECK ("tipo" IN ('INGRESO', 'EGRESO')),
  CONSTRAINT "movimientos_fondo_amount_check" CHECK ("monto" > 0 AND "saldo_despues" >= 0),
  CONSTRAINT "movimientos_fondo_fondo_id_fkey" FOREIGN KEY ("fondo_id") REFERENCES "fondos"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movimientos_fondo_forma_pago_id_fkey" FOREIGN KEY ("forma_pago_id") REFERENCES "formas_pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movimientos_fondo_operacion_id_fkey" FOREIGN KEY ("operacion_id") REFERENCES "operaciones_fondo"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "movimientos_fondo_compra_pago_id_fkey" FOREIGN KEY ("compra_pago_id") REFERENCES "compra_pagos"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "movimientos_fondo_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "movimientos_fondo_compra_pago_id_key" ON "movimientos_fondo"("compra_pago_id");
CREATE INDEX "movimientos_fondo_fondo_id_created_at_idx" ON "movimientos_fondo"("fondo_id", "created_at");

COMMIT;
