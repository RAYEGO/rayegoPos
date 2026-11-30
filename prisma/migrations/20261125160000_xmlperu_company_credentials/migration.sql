CREATE TABLE "xmlperu_credenciales" (
    "empresa_id" UUID NOT NULL,
    "token_cifrado" TEXT NOT NULL,
    "token_iv" VARCHAR(32) NOT NULL,
    "token_auth_tag" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "actualizado_por_id" UUID,
    CONSTRAINT "xmlperu_credenciales_pkey" PRIMARY KEY ("empresa_id"),
    CONSTRAINT "xmlperu_credenciales_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
