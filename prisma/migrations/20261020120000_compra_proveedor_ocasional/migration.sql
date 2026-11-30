-- CreateEnum
CREATE TYPE "public"."OrigenProveedorCompra" AS ENUM ('REGISTRADO', 'OCASIONAL');

-- AlterTable
-- Datos de proveedor como snapshot histórico (compra rápida u ocasional)
ALTER TABLE "public"."compras"
ADD COLUMN "proveedor_nombre" VARCHAR(200),
ADD COLUMN "proveedor_tipo_documento" "public"."TipoDocumentoIdentidad",
ADD COLUMN "proveedor_numero_documento" VARCHAR(20),
ADD COLUMN "origen_proveedor" "public"."OrigenProveedorCompra" NOT NULL DEFAULT 'REGISTRADO';

-- AlterTable: la relación con el padrón de proveedores pasa a ser opcional
ALTER TABLE "public"."compras"
ALTER COLUMN "proveedor_id" DROP NOT NULL;

-- DropForeignKey / AddForeignKey
-- La relación ahora es opcional: al eliminar el proveedor se conserva la compra
-- con su snapshot histórico (ON DELETE SET NULL), en lugar de RESTRICT.
ALTER TABLE "public"."compras"
DROP CONSTRAINT "compras_proveedor_id_fkey";

ALTER TABLE "public"."compras"
ADD CONSTRAINT "compras_proveedor_id_fkey"
FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
