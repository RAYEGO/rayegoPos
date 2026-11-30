ALTER TABLE "configuracion_plataforma"
    ADD COLUMN "id" UUID;

UPDATE "configuracion_plataforma"
SET "id" = gen_random_uuid()
WHERE "id" IS NULL;

ALTER TABLE "configuracion_plataforma"
    ALTER COLUMN "id" SET DEFAULT gen_random_uuid(),
    ALTER COLUMN "id" SET NOT NULL;

ALTER TABLE "configuracion_plataforma"
    DROP CONSTRAINT "configuracion_plataforma_pkey",
    ADD CONSTRAINT "configuracion_plataforma_pkey" PRIMARY KEY ("id");

CREATE UNIQUE INDEX "configuracion_plataforma_clave_key" ON "configuracion_plataforma"("clave");
