-- ============================================
-- SALIDA Y COBRO DE LA CITA (Agenda)
-- Idempotente: se puede ejecutar varias veces.
--   fecha_salida: cuándo se le dio salida al paciente (la cita queda "atendida")
--   venta_id:     la venta con que se cobró la consulta (una sola por cita)
-- Las citas viven en historia_clinica (tabla de la agenda).
-- ============================================
BEGIN;

ALTER TABLE historia_clinica ADD COLUMN IF NOT EXISTS fecha_salida TIMESTAMP;
ALTER TABLE historia_clinica ADD COLUMN IF NOT EXISTS venta_id VARCHAR(50);

-- Si se elimina la venta, la cita vuelve a quedar por cobrar
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'historia_clinica_venta_id_fkey') THEN
        ALTER TABLE historia_clinica
            ADD CONSTRAINT historia_clinica_venta_id_fkey
            FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE SET NULL;
    END IF;
END $$;

-- Una venta cobra una sola cita
CREATE UNIQUE INDEX IF NOT EXISTS idx_historia_clinica_venta_id
    ON historia_clinica (venta_id) WHERE venta_id IS NOT NULL;

COMMIT;
