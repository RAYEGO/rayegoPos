CREATE TABLE "planes_suscripcion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(100) NOT NULL,
    "descripcion" VARCHAR(500),
    "precio_mensual" DECIMAL(10,2) NOT NULL,
    "max_sucursales" INTEGER NOT NULL,
    "max_usuarios" INTEGER NOT NULL,
    "max_cajas" INTEGER NOT NULL,
    "precio_sucursal_adicional" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "creado_por_id" UUID,
    "updated_by_id" UUID,
    CONSTRAINT "planes_suscripcion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "planes_suscripcion_limites_check" CHECK ("max_sucursales" > 0 AND "max_usuarios" > 0 AND "max_cajas" > 0),
    CONSTRAINT "planes_suscripcion_precios_check" CHECK ("precio_mensual" >= 0 AND "precio_sucursal_adicional" >= 0)
);

CREATE UNIQUE INDEX "planes_suscripcion_codigo_key" ON "planes_suscripcion"("codigo");
CREATE INDEX "planes_suscripcion_activo_nombre_idx" ON "planes_suscripcion"("activo", "nombre");

ALTER TABLE "empresas" ADD COLUMN "plan_suscripcion_id" UUID;
ALTER TABLE "empresas" ADD CONSTRAINT "empresas_plan_suscripcion_id_fkey" FOREIGN KEY ("plan_suscripcion_id") REFERENCES "planes_suscripcion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "empresas_plan_suscripcion_id_idx" ON "empresas"("plan_suscripcion_id");
