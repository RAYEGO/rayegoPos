-- Backfill de compatibilidad histórica de la afectación del IGV.
-- Antes de la migración 20261021143000_detalle_compra_afectacion_igv la afectación
-- tributaria se derivaba de la tasa: porcentaje_impuesto > 0 equivalía a GRAVADO.
-- El valor por defecto de la nueva columna es EXONERADO, por lo que sin este ajuste
-- las líneas históricas gravadas quedarían reclasificadas como exoneradas.
UPDATE "public"."detalle_compra"
SET "afectacion_igv" = 'GRAVADO'
WHERE "porcentaje_impuesto" > 0;
