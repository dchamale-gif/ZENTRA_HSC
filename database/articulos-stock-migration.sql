-- ============================================
-- MANEJO DE EXISTENCIA POR CONCEPTO (Códigos de artículos)
-- Idempotente: se puede ejecutar varias veces.
--   maneja_inventario = true  -> ventas, compras y ajustes mueven su existencia (kárdex)
--   maneja_inventario = false -> se cobra o se compra sin existencia (consultas, informes, servicios…)
-- Solo la primera vez (al crear la columna) los conceptos de la sección SERVICIOS quedan sin existencia;
-- después cada concepto se cambia en su ficha y volver a correr esto no toca lo que se haya elegido.
-- ============================================
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'codigos_articulos' AND column_name = 'maneja_inventario'
    ) THEN
        ALTER TABLE codigos_articulos ADD COLUMN maneja_inventario BOOLEAN NOT NULL DEFAULT true;
        UPDATE codigos_articulos SET maneja_inventario = false WHERE UPPER(TRIM(categoria)) = 'SERVICIOS';
    END IF;
END $$;

COMMIT;

SELECT maneja_inventario, COUNT(*) AS conceptos FROM codigos_articulos GROUP BY maneja_inventario;
