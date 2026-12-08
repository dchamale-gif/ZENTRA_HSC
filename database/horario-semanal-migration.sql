-- ============================================
-- HORARIO DE ATENCIÓN POR DÍA (Agenda)
-- Cada médico puede atender en horas distintas según el día y en más de un turno:
--   {"lunes": [{"inicio": "07:00", "fin": "15:00"}],
--    "miercoles": [{"inicio": "14:00", "fin": "17:00"}], ...}
-- Mientras sea NULL la agenda usa horario_inicio/horario_fin en los dias_disponibles.
-- Al guardar el horario por día se actualizan también esas columnas con el resumen
-- (días con turno, hora más temprana y más tardía) para las pantallas que solo las leen.
-- ============================================

ALTER TABLE personal_medico ADD COLUMN IF NOT EXISTS horario_semanal JSONB;

COMMENT ON COLUMN personal_medico.horario_semanal IS
  'Turnos por día de la semana: {"lunes":[{"inicio":"HH:MM","fin":"HH:MM"}],...}. NULL = mismo horario todos los días laborales';
