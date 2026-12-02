CREATE TABLE "configuracion_plataforma" (
    "clave" VARCHAR(100) NOT NULL,
    "valor" VARCHAR(500),
    "actualizado_por_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "configuracion_plataforma_pkey" PRIMARY KEY ("clave")
);
