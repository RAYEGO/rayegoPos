ALTER TABLE "empresas"
  ADD COLUMN "es_demo" BOOLEAN NOT NULL DEFAULT false;

-- La plataforma reutiliza una sola empresa demo para evitar crear entornos
-- de demostración concurrentes o dispersos entre empresas.
CREATE UNIQUE INDEX "empresas_una_sola_demo_activa_key"
  ON "empresas" ("es_demo")
  WHERE "es_demo" = true AND "deleted_at" IS NULL;
