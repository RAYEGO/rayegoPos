CREATE TABLE "catalogo_productos" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(180) NOT NULL,
    "descripcion" VARCHAR(500),
    "concentracion" VARCHAR(120),
    "codigo_barras" VARCHAR(50),
    "registro_sanitario" VARCHAR(100),
    "categoria" VARCHAR(120) NOT NULL,
    "tipo_comercial" VARCHAR(120) NOT NULL,
    "principio_activo" VARCHAR(150) NOT NULL,
    "laboratorio" VARCHAR(150),
    "unidad_base_nombre" VARCHAR(80) NOT NULL,
    "unidad_base_simbolo" VARCHAR(20) NOT NULL,
    "presentaciones" JSONB NOT NULL,
    "requiere_receta" BOOLEAN NOT NULL DEFAULT false,
    "es_controlado" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "catalogo_productos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "catalogo_productos_codigo_key" ON "catalogo_productos"("codigo");
CREATE INDEX "catalogo_productos_activo_nombre_idx" ON "catalogo_productos"("activo", "nombre");
CREATE INDEX "catalogo_productos_codigo_barras_idx" ON "catalogo_productos"("codigo_barras");

ALTER TABLE "productos" ADD COLUMN "catalogo_central_id" UUID;
CREATE UNIQUE INDEX "productos_empresa_id_catalogo_central_id_key" ON "productos"("empresa_id", "catalogo_central_id");
CREATE INDEX "productos_catalogo_central_id_idx" ON "productos"("catalogo_central_id");
ALTER TABLE "productos" ADD CONSTRAINT "productos_catalogo_central_id_fkey"
  FOREIGN KEY ("catalogo_central_id") REFERENCES "catalogo_productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
