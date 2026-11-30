-- ============================================================
-- Etapa 3C.7.3 (regla 6) — Importe contado/validado por ADMIN/SUPERVISOR.
--
-- Objetos:
--   1 columna nueva: turnos_caja.monto_validado (DECIMAL(14,2), nullable)
--
-- Se conserva por separado de las declaraciones del cajero saliente
-- (`monto_entregado`) y del entrante (`monto_recibido`): la validación NO
-- sobrescribe ninguna declaración previa. Nullable para no alterar turnos
-- históricos que nunca capturaron un importe validado (sin backfill).
--
-- Create-only: no se aplica automáticamente.
-- ============================================================

ALTER TABLE "turnos_caja"
    ADD COLUMN "monto_validado" DECIMAL(14,2);
