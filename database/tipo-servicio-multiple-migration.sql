-- Tipo de servicio del paciente: puede tener varios a la vez, separados por coma
-- (p. ej. "consulta_psiquiatria,consulta_psicologia"). Se amplía la columna para que quepan todos.
ALTER TABLE pacientes ALTER COLUMN tipo_servicio TYPE VARCHAR(200);
