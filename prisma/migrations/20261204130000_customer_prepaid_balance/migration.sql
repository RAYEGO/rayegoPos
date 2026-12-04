ALTER TYPE "CodigoFormaPago" ADD VALUE IF NOT EXISTS 'SALDO_CLIENTE';

ALTER TABLE "clientes"
ADD COLUMN "saldo_prepago" DECIMAL(14,2) NOT NULL DEFAULT 0;

CREATE TYPE "TipoMovimientoSaldoPrepago" AS ENUM ('RECARGA', 'CONSUMO', 'DEVOLUCION', 'AJUSTE');

CREATE TABLE "saldo_prepago_movimientos" (
  "id" UUID NOT NULL,
  "cliente_id" UUID NOT NULL,
  "sucursal_id" UUID NOT NULL,
  "empresa_id" UUID NOT NULL,
  "forma_pago_id" UUID,
  "venta_id" UUID,
  "usuario_id" UUID NOT NULL,
  "tipo" "TipoMovimientoSaldoPrepago" NOT NULL,
  "monto" DECIMAL(14,2) NOT NULL,
  "saldo_despues" DECIMAL(14,2) NOT NULL,
  "referencia" VARCHAR(120),
  "observaciones" VARCHAR(255),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "saldo_prepago_movimientos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saldo_prepago_movimientos_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "saldo_prepago_movimientos_venta_id_fkey" FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "saldo_prepago_movimientos_forma_pago_id_fkey" FOREIGN KEY ("forma_pago_id") REFERENCES "formas_pago"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "saldo_prepago_movimientos_cliente_id_created_at_idx" ON "saldo_prepago_movimientos"("cliente_id", "created_at");
CREATE INDEX "saldo_prepago_movimientos_empresa_id_sucursal_id_created_at_idx" ON "saldo_prepago_movimientos"("empresa_id", "sucursal_id", "created_at");
