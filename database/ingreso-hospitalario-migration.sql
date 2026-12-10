-- ============================================
-- INGRESO HOSPITALARIO
-- Cada hospitalización queda amarrada a:
--   historia_id         la historia clínica del ingreso (y por ella sus órdenes médicas,
--                       notas de enfermería, evolución y signos vitales)
--   medico_tratante_id  el médico responsable (Personal médico)
--   cita_id             la cita de la Agenda (COEX) de la que viene, si viene de una
-- ============================================

ALTER TABLE hospitalizaciones
    ADD COLUMN IF NOT EXISTS historia_id INTEGER REFERENCES historias_clinicas(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS medico_tratante_id INTEGER REFERENCES personal_medico(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS cita_id VARCHAR(50) REFERENCES historia_clinica(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_hospitalizaciones_historia ON hospitalizaciones(historia_id);
CREATE INDEX IF NOT EXISTS idx_hospitalizaciones_cita ON hospitalizaciones(cita_id);

-- Hospitalizaciones que ya existían: la activa se liga a la historia abierta del paciente;
-- la de alta, a la historia de ingreso o reingreso abierta durante su estancia
UPDATE hospitalizaciones h
SET historia_id = hc.id
FROM historias_clinicas hc
WHERE h.historia_id IS NULL AND h.estado = 'activa'
  AND hc.paciente_id = h.paciente_id AND hc.estado = 'abierta';

UPDATE hospitalizaciones h
SET historia_id = (
    SELECT hc.id FROM historias_clinicas hc
    WHERE hc.paciente_id = h.paciente_id AND hc.tipo IN ('ingreso', 'reingreso')
      AND hc.fecha BETWEEN h.fecha_entrada AND COALESCE(h.fecha_salida, CURRENT_DATE)
    ORDER BY hc.fecha, hc.id LIMIT 1
)
WHERE h.historia_id IS NULL;

-- La historia de consulta que quedó ligada a una hospitalización pasa a ser de ingreso
UPDATE historias_clinicas hc
SET tipo = 'ingreso', updated_at = NOW()
WHERE hc.tipo = 'consulta'
  AND EXISTS (SELECT 1 FROM hospitalizaciones h WHERE h.historia_id = hc.id);
