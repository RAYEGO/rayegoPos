CREATE TYPE "EstadoGestionLoteVencido" AS ENUM ('RETIRADO', 'DEVUELTO', 'DESTRUIDO');

CREATE TABLE "gestiones_lotes_vencidos" (
    "id" UUID NOT NULL,
    "lote_id" UUID NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "estado" "EstadoGestionLoteVencido" NOT NULL DEFAULT 'RETIRADO',
    "motivo_retiro" VARCHAR(255) NOT NULL,
    "constancia" VARCHAR(255),
    "retirado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto_at" TIMESTAMP(3),
    "retirado_por_id" UUID NOT NULL,
    "resuelto_por_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "gestiones_lotes_vencidos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gestiones_lotes_vencidos_lote_id_estado_idx" ON "gestiones_lotes_vencidos"("lote_id", "estado");
CREATE INDEX "gestiones_lotes_vencidos_retirado_at_idx" ON "gestiones_lotes_vencidos"("retirado_at");

ALTER TABLE "gestiones_lotes_vencidos" ADD CONSTRAINT "gestiones_lotes_vencidos_lote_id_fkey" FOREIGN KEY ("lote_id") REFERENCES "lotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gestiones_lotes_vencidos" ADD CONSTRAINT "gestiones_lotes_vencidos_retirado_por_id_fkey" FOREIGN KEY ("retirado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gestiones_lotes_vencidos" ADD CONSTRAINT "gestiones_lotes_vencidos_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
