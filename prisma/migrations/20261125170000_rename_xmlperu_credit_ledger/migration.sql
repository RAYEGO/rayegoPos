DO $$
BEGIN
    IF to_regclass('public.xmlperu_credito_movimientos') IS NULL
       AND to_regclass('public.xmlperu_credit_movimientos') IS NOT NULL THEN
        ALTER TABLE "public"."xmlperu_credit_movimientos"
            RENAME TO "xmlperu_credito_movimientos";
    END IF;
END $$;
