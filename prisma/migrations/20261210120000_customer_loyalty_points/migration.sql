ALTER TABLE "clientes"
ADD COLUMN "participa_fidelizacion" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "TipoMovimientoPuntosFidelidad" AS ENUM ('GANADOS', 'REVERSO', 'CANJE', 'AJUSTE');

CREATE TABLE "puntos_fidelidad_movimientos" (
  "id" UUID NOT NULL,
  "empresa_id" UUID NOT NULL,
  "sucursal_id" UUID NOT NULL,
  "cliente_id" UUID NOT NULL,
  "venta_id" UUID,
  "usuario_id" UUID NOT NULL,
  "tipo" "TipoMovimientoPuntosFidelidad" NOT NULL,
  "puntos" INTEGER NOT NULL,
  "referencia" VARCHAR(160),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "puntos_fidelidad_movimientos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "puntos_fidelidad_movimientos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "puntos_fidelidad_movimientos_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursales"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "puntos_fidelidad_movimientos_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "puntos_fidelidad_movimientos_venta_id_fkey" FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "puntos_fidelidad_movimientos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "puntos_fidelidad_movimientos_venta_id_tipo_key" ON "puntos_fidelidad_movimientos"("venta_id", "tipo");
CREATE INDEX "puntos_fidelidad_movimientos_cliente_id_created_at_idx" ON "puntos_fidelidad_movimientos"("cliente_id", "created_at");
CREATE INDEX "puntos_fidelidad_movimientos_empresa_id_sucursal_id_created_at_idx" ON "puntos_fidelidad_movimientos"("empresa_id", "sucursal_id", "created_at");
