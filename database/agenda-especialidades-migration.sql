-- ============================================
-- AGENDA: CANCELAR CON MOTIVO Y ESPECIALIDADES
-- - Las citas se cancelan con un motivo ("Paciente no vino"...), no se borran.
-- - Cada cita guarda la especialidad en que se atiende (el médico puede tener dos).
-- - Personal médico: segunda especialidad.
-- - Conceptos (Códigos de artículos) ligados a una especialidad: al cobrar una consulta
--   se sugiere el concepto de la especialidad de la cita.
-- ============================================

ALTER TABLE historia_clinica
    ADD COLUMN IF NOT EXISTS motivo_cancelacion TEXT,
    ADD COLUMN IF NOT EXISTS cancelada_en TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cancelada_por VARCHAR(150),
    ADD COLUMN IF NOT EXISTS especialidad_id INTEGER REFERENCES especialidades_medicas(id) ON DELETE SET NULL;

ALTER TABLE personal_medico
    ADD COLUMN IF NOT EXISTS especialidad_secundaria_id INTEGER REFERENCES especialidades_medicas(id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'codigos_articulos' AND column_name = 'especialidad_id') THEN
        ALTER TABLE codigos_articulos
            ADD COLUMN especialidad_id INTEGER REFERENCES especialidades_medicas(id) ON DELETE SET NULL;
        -- Solo la primera vez: los servicios de psicología y psiquiatría quedan en su especialidad
        UPDATE codigos_articulos
        SET especialidad_id = (SELECT id FROM especialidades_medicas WHERE nombre ILIKE 'psicolog%' ORDER BY id LIMIT 1)
        WHERE UPPER(categoria) = 'SERVICIOS' AND UPPER(subfamilia) IN ('PSICOLOGÍA', 'PSICOLOGIA');
        UPDATE codigos_articulos
        SET especialidad_id = (SELECT id FROM especialidades_medicas WHERE nombre ILIKE 'psiquiatr_a' ORDER BY id LIMIT 1)
        WHERE UPPER(categoria) = 'SERVICIOS' AND UPPER(subfamilia) IN ('PSIQUIATRÍA', 'PSIQUIATRIA');
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_codigos_articulos_especialidad ON codigos_articulos(especialidad_id);
