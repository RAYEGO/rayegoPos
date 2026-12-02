-- Remove legacy global unique indexes left behind by the original schema.
-- Tenant-scoped unique indexes were added by 20260727000002_add_empresa_scope_masters.
DROP INDEX IF EXISTS "categorias_nombre_key";
DROP INDEX IF EXISTS "categorias_codigo_key";
DROP INDEX IF EXISTS "laboratorios_nombre_key";
DROP INDEX IF EXISTS "presentaciones_nombre_key";
DROP INDEX IF EXISTS "unidades_medida_codigo_key";
DROP INDEX IF EXISTS "unidades_medida_nombre_key";
DROP INDEX IF EXISTS "unidades_medida_simbolo_key";
DROP INDEX IF EXISTS "principios_activos_nombre_key";
DROP INDEX IF EXISTS "productos_sku_key";
DROP INDEX IF EXISTS "productos_codigo_interno_key";
DROP INDEX IF EXISTS "productos_codigo_barras_key";
