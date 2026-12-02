-- ============================================================
-- Etapa 3 de Ventas — Vínculo directo de la venta con el turno y la apertura.
--
-- Objetivo: que cada venta quede atribuida directamente al turno y a la
-- apertura en que se emitió, sin depender de `movimientos_caja`. Esto cubre
-- también las ventas a crédito SIN pagos, que hoy no generan ningún
-- `MovimientoCaja` y por tanto no eran atribuibles a un turno.
--
-- Objetos:
--   1. Columnas nuevas en "ventas" (nullable, aditivas):
--        turno_caja_id    UUID NULL  (FK -> turnos_caja.id)
--        apertura_caja_id UUID NULL  (FK -> apertura_caja.id)
--   2. Índices sobre ambas columnas.
--   3. Claves foráneas (ON DELETE SET NULL: las referencias de atribución no
--      deben impedir borrar el turno/apertura ni arrastrar la venta).
--   4. Backfill histórico CONSERVADOR: solo cuando la evidencia es inequívoca.
--
-- Estas columnas son referencias de atribución, NO nuevos registros contables:
-- no duplican importes ni movimientos. Los cálculos de efectivo esperado y el
-- resumen digital siguen leyendo `movimientos_caja`.
--
-- Create-only: NO se aplica automáticamente.
-- ============================================================

-- 1. Columnas aditivas nullable (no alteran ventas históricas).
ALTER TABLE "ventas"
    ADD COLUMN "turno_caja_id" UUID,
    ADD COLUMN "apertura_caja_id" UUID;

-- 2. Índices para reportar por turno / apertura.
CREATE INDEX "ventas_turno_caja_id_idx" ON "ventas"("turno_caja_id");
CREATE INDEX "ventas_apertura_caja_id_idx" ON "ventas"("apertura_caja_id");

-- 3. Claves foráneas.
ALTER TABLE "ventas"
    ADD CONSTRAINT "ventas_turno_caja_id_fkey"
    FOREIGN KEY ("turno_caja_id") REFERENCES "turnos_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ventas"
    ADD CONSTRAINT "ventas_apertura_caja_id_fkey"
    FOREIGN KEY ("apertura_caja_id") REFERENCES "apertura_caja"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Backfill histórico conservador.
--
-- Se derivan los IDs ÚNICAMENTE a partir de los movimientos de caja asociados a
-- los pagos de la venta (`venta_pagos` -> `movimientos_caja`) y SOLO cuando la
-- evidencia es COMPLETA, UNÍVOCA y COHERENTE:
--
--   a) la venta tiene al menos un movimiento asociado;
--   b) TODOS los movimientos asociados tienen `turno_caja_id` y
--      `apertura_caja_id` NO nulos. Un único movimiento sin alguno de los dos
--      IDs invalida la atribución: NO se ignoran en silencio (evita que
--      `COUNT(DISTINCT ...) = 1` "cuele" una pareja cuando en otro movimiento
--      falta evidencia);
--   c) todos apuntan a la MISMA pareja turno/apertura
--      (`COUNT(DISTINCT ...) = 1`, calculado sobre TODOS los movimientos, de
--      modo que ningún NULL puede colarse);
--   d) la pareja es coherente: el turno existe (no está eliminado) y su
--      `apertura_caja_id` coincide con la apertura registrada en el movimiento.
--
-- Si falta evidencia (ventas a crédito sin pagos, registros previos sin
-- `turno_caja_id`), si algún movimiento carece de IDs, si hay asociaciones
-- contradictorias o la pareja es incoherente, las columnas históricas quedan en
-- NULL. NO se inventa ni se elige un valor "más probable".
UPDATE "ventas" AS v
SET "turno_caja_id" = e.turno_unico,
    "apertura_caja_id" = e.apertura_unica
FROM (
    SELECT
        vp."venta_id"                          AS venta_id,
        COUNT(*)                               AS movimientos_asociados,
        -- Movimientos a los que les falta turno y/o apertura.
        COUNT(*) FILTER (
            WHERE mc."turno_caja_id" IS NULL
               OR mc."apertura_caja_id" IS NULL
        )                                      AS movimientos_sin_ids,
        COUNT(DISTINCT mc."turno_caja_id")     AS turnos_distintos,
        COUNT(DISTINCT mc."apertura_caja_id")  AS aperturas_distintas,
        -- Pareja inexistente (turno borrado o inexistente) o incoherente
        -- (turno que no pertenece a la apertura del movimiento).
        COUNT(*) FILTER (
            WHERE tc."id" IS NULL
               OR tc."apertura_caja_id" IS DISTINCT FROM mc."apertura_caja_id"
        )                                      AS pareja_incoherente,
        -- Nota: PostgreSQL NO define min()/max() para el tipo uuid (error 42883).
        -- La unicidad ya queda garantizada por el WHERE externo
        -- (COUNT(DISTINCT ...) = 1), por lo que basta con proyectar el único
        -- valor presente: se agrega como text y se devuelve a uuid.
        MIN(mc."turno_caja_id"::text)::uuid    AS turno_unico,
        MIN(mc."apertura_caja_id"::text)::uuid AS apertura_unica
    FROM "venta_pagos" AS vp
    JOIN "movimientos_caja" AS mc
        ON mc."venta_pago_id" = vp."id"
    LEFT JOIN "turnos_caja" AS tc
        ON tc."id" = mc."turno_caja_id"
       AND tc."deleted_at" IS NULL
    WHERE vp."deleted_at" IS NULL
      AND mc."deleted_at" IS NULL
    GROUP BY vp."venta_id"
) AS e
WHERE e.venta_id = v."id"
  AND v."turno_caja_id" IS NULL
  AND e.movimientos_asociados > 0
  AND e.movimientos_sin_ids = 0
  AND e.turnos_distintos = 1
  AND e.aperturas_distintas = 1
  AND e.pareja_incoherente = 0;

-- ============================================================
-- Diagnóstico de casos SIN ATRIBUCIÓN (NO EJECUTAR en esta etapa).
--
-- Consultas de solo lectura para cuantificar, antes/después del backfill,
-- cuántas ventas quedan sin vínculo directo. Se dejan preparadas como
-- comentario para no ejecutar nada contra ninguna base de datos.
--
-- (a) Total de ventas sin turno (incluye históricas previas a esta migración):
-- SELECT COUNT(*) AS ventas_sin_turno
-- FROM "ventas"
-- WHERE "turno_caja_id" IS NULL AND "deleted_at" IS NULL;
--
-- (b) Ventas SIN ningún movimiento asociado (sin evidencia):
-- SELECT COUNT(*) AS ventas_sin_evidencia
-- FROM "ventas" v
-- WHERE v."turno_caja_id" IS NULL
--   AND v."deleted_at" IS NULL
--   AND NOT EXISTS (
--       SELECT 1
--       FROM "venta_pagos" vp
--       JOIN "movimientos_caja" mc ON mc."venta_pago_id" = vp."id"
--       WHERE vp."venta_id" = v."id"
--         AND vp."deleted_at" IS NULL
--         AND mc."deleted_at" IS NULL
--   );
--
-- (c) Ventas CON movimientos asociados que NO permiten una atribución
--     inequívoca (les falta algún ID, hay contradicción o la pareja es
--     incoherente) y por tanto quedan en NULL. Es el complemento exacto del
--     backfill: si esta cifra + (b) = (a), no quedó ninguna venta atribuible.
-- SELECT COUNT(*) AS ventas_sin_atribucion
-- FROM (
--     SELECT vp."venta_id"
--     FROM "venta_pagos" vp
--     JOIN "movimientos_caja" mc ON mc."venta_pago_id" = vp."id"
--     LEFT JOIN "turnos_caja" tc
--         ON tc."id" = mc."turno_caja_id" AND tc."deleted_at" IS NULL
--     WHERE vp."deleted_at" IS NULL
--       AND mc."deleted_at" IS NULL
--     GROUP BY vp."venta_id"
--     HAVING COUNT(*) FILTER (
--                WHERE mc."turno_caja_id" IS NULL
--                   OR mc."apertura_caja_id" IS NULL
--            ) > 0
--         OR COUNT(DISTINCT mc."turno_caja_id") > 1
--         OR COUNT(DISTINCT mc."apertura_caja_id") > 1
--         OR COUNT(*) FILTER (
--                WHERE tc."id" IS NULL
--                   OR tc."apertura_caja_id" IS DISTINCT FROM mc."apertura_caja_id"
--            ) > 0
-- ) AS c;
-- ============================================================
