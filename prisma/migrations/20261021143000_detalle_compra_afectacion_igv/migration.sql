-- CreateEnum
CREATE TYPE "public"."AfectacionIgv" AS ENUM ('GRAVADO', 'EXONERADO');

-- AlterTable
-- Afectación tributaria del IGV por línea de compra.
-- Es un concepto independiente de la tasa (porcentaje_impuesto): una línea marcada
-- como EXONERADO siempre tributa 0, aunque su tasa configurada sea mayor a 0.
-- Las nuevas líneas parten de EXONERADO como valor por defecto.
ALTER TABLE "public"."detalle_compra"
ADD COLUMN "afectacion_igv" "public"."AfectacionIgv" NOT NULL DEFAULT 'EXONERADO';
