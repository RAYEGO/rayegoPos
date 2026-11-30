ALTER TABLE "empresas"
  ALTER COLUMN "afectacion_igv_ventas_por_defecto" SET DEFAULT 'GRAVADO';

ALTER TABLE "detalle_venta"
  ALTER COLUMN "afectacion_igv" SET DEFAULT 'GRAVADO';
