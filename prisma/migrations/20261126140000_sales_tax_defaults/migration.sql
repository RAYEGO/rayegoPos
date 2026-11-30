ALTER TABLE "empresas"
  ADD COLUMN "afectacion_igv_ventas_por_defecto" "public"."AfectacionIgv" NOT NULL DEFAULT 'EXONERADO';

ALTER TABLE "detalle_venta"
  ADD COLUMN "afectacion_igv" "public"."AfectacionIgv" NOT NULL DEFAULT 'EXONERADO';
