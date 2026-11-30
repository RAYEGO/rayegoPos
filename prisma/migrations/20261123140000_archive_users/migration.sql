ALTER TABLE "usuarios"
ADD COLUMN "archived_at" TIMESTAMP(3);

CREATE INDEX "usuarios_archived_at_idx" ON "usuarios"("archived_at");
