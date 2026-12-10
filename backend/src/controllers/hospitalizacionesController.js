const db = require('../db/connection');
const { generateId } = require('../utils/helpers');

const { nombreUsuario } = require('../services/historiaSincronizada');
const codigosPaciente = require('../services/codigoPaciente');

const TIPOS_INGRESO = ['ingreso', 'reingreso', 'emergencia'];
const MIGRACION_PENDIENTE = 'Falta preparar la base de datos del ingreso hospitalario (npm run migrate:ingreso-hospitalario).';

// ¿Ya corrió npm run migrate:ingreso-hospitalario? Se revisa hasta que esté.
let ingresoListo = false;
const migracionIngreso = async () => {
    if (!ingresoListo) {
        const r = await db.query(`SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'hospitalizaciones' AND column_name = 'historia_id'`);
        ingresoListo = r.rows.length > 0;
    }
    return ingresoListo;
};

const HISTORIA_DE_OTRO_INGRESO = 'La historia clínica del ingreso anterior sigue abierta. El médico debe cerrarla antes de un nuevo ingreso.';

const errorConEstado = (message, status = 400) => Object.assign(new Error(message), { status });

const NOMBRE_PACIENTE = `TRIM(CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno))`;
const NOMBRE_MEDICO = `NULLIF(TRIM(CONCAT_WS(' ', pm.nombre, pm.apellido_paterno, pm.apellido_materno)), '')`;

function mapHospitalizacion(row) {
    return {
        id: row.id,
        pacienteId: row.paciente_id,
        paciente: row.paciente_completo || (row.paciente_nombre
            ? `${row.paciente_nombre} ${row.apellido_paterno || ''}`.trim()
            : null),
        pacienteDpi: row.paciente_dpi || '',
        pacienteCodigo: row.paciente_codigo || '',
        habitacion: row.habitacion_id,
        habitacionNumero: row.habitacion_numero ?? null,
        habitacionTipo: row.habitacion_tipo || '',
        cama: row.cama_id,
        camaNumero: row.numero_cama ?? null,
        fechaIngreso: row.fecha_entrada,
        horaIngreso: row.hora_entrada,
        fechaAlta: row.fecha_salida,
        horaAlta: row.hora_salida,
        motivo: row.motivo || '',
        diagnostico: row.diagnostico || '',
        observaciones: row.observaciones || '',
        estado: row.estado,
        medicoTratanteId: row.medico_tratante_id ?? null,
        medico: row.medico_tratante || row.doctor_nombre || 'Sin asignar',
        registradoPor: row.doctor_nombre || '',
        historiaId: row.historia_id ?? null,
        historiaEstado: row.historia_estado || null,
        historiaTipo: row.historia_tipo || null,
        citaId: row.cita_id ?? null,
        traslados: row.traslados || []
    };
}

// Listado de hospitalizaciones con paciente, cama, médico tratante e historia clínica
const consultaIngresos = async (conIngreso, where = '', values = []) => {
    const result = await db.query(`
        SELECT h.*, c.habitacion_id, c.numero_cama, hab.numero AS habitacion_numero, hab.tipo AS habitacion_tipo,
            p.nombre AS paciente_nombre, p.apellido_paterno, ${NOMBRE_PACIENTE} AS paciente_completo,
            p.dpi AS paciente_dpi, p.codigo_alternativo AS paciente_codigo,
            TRIM(CONCAT_WS(' ', u.nombre, u.apellido)) AS doctor_nombre,
            ${conIngreso ? `${NOMBRE_MEDICO} AS medico_tratante, hc.estado AS historia_estado, hc.tipo AS historia_tipo,` : ''}
            COALESCE((
                SELECT json_agg(json_build_object(
                    'fecha', t.fecha_traslado, 'hora', t.hora_traslado,
                    'desde', t.cama_origen_id, 'hacia', t.cama_destino_id,
                    'razon', t.razon
                ) ORDER BY t.created_at)
                FROM traslados_camas t WHERE t.hospitalizacion_id = h.id
            ), '[]') AS traslados
        FROM hospitalizaciones h
        LEFT JOIN camas c ON c.id = h.cama_id
        LEFT JOIN habitaciones hab ON hab.id = c.habitacion_id
        JOIN pacientes p ON p.id = h.paciente_id
        LEFT JOIN users u ON u.id = h.doctor_id
        ${conIngreso ? `LEFT JOIN personal_medico pm ON pm.id = h.medico_tratante_id
        LEFT JOIN historias_clinicas hc ON hc.id = h.historia_id` : ''}
        ${where}
        ORDER BY h.fecha_entrada DESC, h.hora_entrada DESC
        LIMIT 500
    `, values);
    return result.rows.map(mapHospitalizacion);
};

class HospitalizacionesController {
    async getHabitaciones(req, res) {
        try {
            const result = await db.query(`
                SELECT h.id, h.numero, h.piso, h.tipo, h.activo,
                    COALESCE(json_agg(json_build_object(
                        'id', c.id, 'numero', c.numero_cama, 'estado', c.estado
                    ) ORDER BY c.numero_cama) FILTER (WHERE c.id IS NOT NULL), '[]') AS camas
                FROM habitaciones h
                LEFT JOIN camas c ON c.habitacion_id = h.id
                WHERE h.activo = true
                GROUP BY h.id
                ORDER BY h.orden, h.id
            `);
            res.json({ success: true, data: result.rows });
        } catch (error) {
            console.error('Error obteniendo habitaciones:', error);
            res.status(500).json({ success: false, message: 'Error al obtener habitaciones', error: error.message });
        }
    }

    async getIngresos(req, res) {
        try {
            const values = [];
            const conditions = [];
            if (req.query.estado) {
                values.push(req.query.estado);
                conditions.push(`h.estado = $${values.length}`);
            }
            if (req.query.paciente_id) {
                values.push(String(req.query.paciente_id));
                conditions.push(`h.paciente_id::text = $${values.length}`);
            }
            const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
            res.json({ success: true, data: await consultaIngresos(await migracionIngreso(), where, values) });
        } catch (error) {
            console.error('Error obteniendo hospitalizaciones:', error);
            res.status(500).json({ success: false, message: 'Error al obtener hospitalizaciones', error: error.message });
        }
    }

    // GET /preparar/:pacienteId - Lo que necesita el formulario de ingreso: camas libres, médicos,
    // historia abierta del paciente, si ya está hospitalizado y el tipo sugerido (ingreso o reingreso)
    async prepararIngreso(req, res) {
        try {
            if (!(await migracionIngreso())) throw errorConEstado(MIGRACION_PENDIENTE, 503);
            const pacienteId = String(req.params.pacienteId);
            const paciente = await db.query(`SELECT p.id, ${NOMBRE_PACIENTE} AS nombre FROM pacientes p WHERE p.id::text = $1`, [pacienteId]);
            if (!paciente.rowCount) throw errorConEstado('Paciente no encontrado', 404);
            const id = paciente.rows[0].id;

            const [activa, historia, previos, camas, medicos] = await Promise.all([
                db.query(`SELECT h.id, h.cama_id, c.numero_cama, hab.numero AS habitacion_numero
                          FROM hospitalizaciones h LEFT JOIN camas c ON c.id = h.cama_id
                          LEFT JOIN habitaciones hab ON hab.id = c.habitacion_id
                          WHERE h.paciente_id = $1 AND h.estado = 'activa' LIMIT 1`, [id]),
                db.query(`SELECT hc.id, hc.tipo, to_char(hc.fecha, 'YYYY-MM-DD') AS fecha, hc.medico_nombre,
                                 EXISTS (SELECT 1 FROM hospitalizaciones x WHERE x.historia_id = hc.id) AS de_otro_ingreso
                          FROM historias_clinicas hc WHERE hc.paciente_id = $1 AND hc.estado = 'abierta'`, [id]),
                db.query(`SELECT (SELECT COUNT(*) FROM hospitalizaciones WHERE paciente_id = $1)
                               + (SELECT COUNT(*) FROM historias_clinicas WHERE paciente_id = $1
                                  AND tipo IN ('ingreso', 'reingreso') AND estado = 'cerrada') AS total`, [id]),
                db.query(`SELECT c.id, c.numero_cama, hab.id AS habitacion_id, hab.numero AS habitacion_numero, hab.tipo AS habitacion_tipo
                          FROM camas c JOIN habitaciones hab ON hab.id = c.habitacion_id
                          WHERE c.estado = 'libre' AND hab.activo = true
                          ORDER BY hab.orden, hab.id, c.numero_cama`),
                db.query(`SELECT pm.id, ${NOMBRE_MEDICO} AS nombre, em.nombre AS especialidad, pm.user_id
                          FROM personal_medico pm LEFT JOIN especialidades_medicas em ON em.id = pm.especialidad_id
                          WHERE pm.estado = 'activo' ORDER BY pm.nombre, pm.apellido_paterno`)
            ]);
            res.json({
                success: true,
                data: {
                    paciente: paciente.rows[0],
                    hospitalizacion_activa: activa.rows[0] || null,
                    historia_abierta: historia.rows[0] || null,
                    tipo_sugerido: Number(previos.rows[0].total) > 0 ? 'reingreso' : 'ingreso',
                    camas: camas.rows,
                    medicos: medicos.rows
                }
            });
        } catch (error) {
            if (error.status) return res.status(error.status).json({ success: false, message: error.message });
            console.error('Error preparando ingreso:', error);
            res.status(500).json({ success: false, message: 'No se pudo preparar el ingreso', error: error.message });
        }
    }

    // POST /ingresos { paciente_id, cama_id, medico_tratante_id, tipo, motivo, diagnostico, observaciones, cita_id }
    // En una sola transacción: ocupa la cama, liga la historia clínica abierta del paciente (la de la
    // consulta de COEX pasa a ser la de ingreso) o abre una nueva, y si viene de una cita la deja atendida.
    async createIngreso(req, res) {
        const client = await db.connect();
        let enTransaccion = false;
        try {
            if (!(await migracionIngreso())) throw errorConEstado(MIGRACION_PENDIENTE, 503);
            const b = req.body;
            const pacienteId = String(b.paciente_id ?? b.pacienteId ?? '').trim();
            const camaId = String(b.cama_id ?? b.cama ?? '').trim();
            const medicoId = Number(b.medico_tratante_id ?? b.medicoTratanteId);
            const tipo = TIPOS_INGRESO.includes(b.tipo) ? b.tipo : 'ingreso';
            const motivo = String(b.motivo || '').trim();
            const diagnostico = String(b.diagnostico || '').trim();
            const observaciones = String(b.observaciones || '').trim();
            const citaId = String(b.cita_id ?? b.citaId ?? '').trim() || null;

            if (!pacienteId || !camaId) throw errorConEstado('Paciente y cama son obligatorios');
            if (!Number.isInteger(medicoId) || medicoId <= 0) throw errorConEstado('Elija el médico tratante');
            if (!motivo) throw errorConEstado('Escriba el motivo de ingreso');

            await client.query('BEGIN');
            enTransaccion = true;
            const paciente = await client.query('SELECT id FROM pacientes WHERE id::text = $1 FOR UPDATE', [pacienteId]);
            if (!paciente.rowCount) throw errorConEstado('Paciente no encontrado', 404);
            const pid = paciente.rows[0].id;

            const bed = await client.query('SELECT * FROM camas WHERE id = $1 FOR UPDATE', [camaId]);
            if (!bed.rowCount) throw errorConEstado('Cama no encontrada', 404);
            if (bed.rows[0].estado !== 'libre') throw errorConEstado('La cama seleccionada ya no está disponible', 409);

            const active = await client.query("SELECT id FROM hospitalizaciones WHERE paciente_id = $1 AND estado = 'activa' LIMIT 1", [pid]);
            if (active.rowCount) throw errorConEstado('El paciente ya tiene una hospitalización activa', 409);

            const medico = await client.query(
                `SELECT pm.id, pm.user_id, ${NOMBRE_MEDICO} AS nombre FROM personal_medico pm WHERE pm.id = $1`, [medicoId]);
            if (!medico.rowCount) throw errorConEstado('El médico tratante no existe');
            const autor = nombreUsuario(req);

            // Historia clínica del ingreso
            let historiaId;
            let historiaAccion;
            const abierta = await client.query(
                "SELECT id FROM historias_clinicas WHERE paciente_id = $1 AND estado = 'abierta' FOR UPDATE", [pid]);
            if (abierta.rowCount) {
                historiaId = abierta.rows[0].id;
                // La historia de una estancia anterior no se mezcla con el nuevo ingreso
                const previa = await client.query('SELECT 1 FROM hospitalizaciones WHERE historia_id = $1 LIMIT 1', [historiaId]);
                if (previa.rowCount) throw errorConEstado(HISTORIA_DE_OTRO_INGRESO, 409);
                historiaAccion = 'ligada';
                await client.query(
                    `UPDATE historias_clinicas
                     SET tipo = CASE WHEN tipo IN ('consulta', 'control') THEN $2 ELSE tipo END,
                         motivo_consulta = CASE WHEN motivo_consulta = '' THEN $3 ELSE motivo_consulta END,
                         impresion_clinica = CASE WHEN impresion_clinica = '' THEN $4 ELSE impresion_clinica END,
                         actualizado_por_nombre = $5, updated_at = NOW()
                     WHERE id = $1`,
                    [historiaId, tipo, motivo, diagnostico, autor]
                );
            } else {
                historiaAccion = 'abierta';
                const nueva = await client.query(
                    `INSERT INTO historias_clinicas (paciente_id, tipo, fecha, medico_id, medico_nombre, actualizado_por_nombre,
                                                     motivo_consulta, impresion_clinica, datos_generales)
                     VALUES ($1, $2, CURRENT_DATE, $3, $4, $5, $6, $7,
                       COALESCE((SELECT datos_generales FROM historias_clinicas WHERE paciente_id = $1
                                 ORDER BY fecha DESC, id DESC LIMIT 1), '{}'::jsonb))
                     RETURNING id`,
                    [pid, tipo, medico.rows[0].user_id, medico.rows[0].nombre || autor, autor, motivo, diagnostico]
                );
                historiaId = nueva.rows[0].id;
            }

            // Cita de COEX de la que viene: queda atendida (su consulta se puede cobrar aparte)
            if (citaId) {
                const cobro = await client.query(`SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'historia_clinica' AND column_name = 'fecha_salida'`);
                const cita = await client.query(
                    `UPDATE historia_clinica SET estado = 'atendida'${cobro.rowCount ? ', fecha_salida = COALESCE(fecha_salida, NOW())' : ''}
                     WHERE id = $1 AND paciente_id = $2 AND LOWER(estado) NOT IN ('cancelada', 'eliminada')
                     RETURNING id`,
                    [citaId, pid]
                );
                if (!cita.rowCount) throw errorConEstado('La cita no es de este paciente o está cancelada', 409);
            }

            const id = generateId('HOSP');
            const usuarioId = Number.isInteger(Number(req.user?.id)) ? Number(req.user.id) : null;
            await client.query(`
                INSERT INTO hospitalizaciones (
                    id, paciente_id, doctor_id, cama_id, fecha_entrada, hora_entrada,
                    motivo, diagnostico, estado, observaciones, historia_id, medico_tratante_id, cita_id
                ) VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_TIME, $5, $6, 'activa', $7, $8, $9, $10)
            `, [id, pid, usuarioId, camaId, motivo, diagnostico || null, observaciones || null,
                historiaId, medicoId, citaId]);
            await client.query("UPDATE camas SET estado = 'ocupada', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [camaId]);
            // Código del paciente: COEX-n pasa a INT-n (conserva su número); sin código recibe el siguiente INT
            const codigo = await codigosPaciente.pasarAInternamiento(client, pid);
            await client.query('COMMIT');
            enTransaccion = false;

            const [data] = await consultaIngresos(true, 'WHERE h.id = $1', [id]);
            res.status(201).json({
                success: true,
                message: 'Paciente ingresado',
                data,
                historia: { id: historiaId, accion: historiaAccion },
                codigo
            });
        } catch (error) {
            if (enTransaccion) await client.query('ROLLBACK').catch(() => {});
            if (error.status) return res.status(error.status).json({ success: false, message: error.message });
            if (error.code === '23505') {
                return res.status(409).json({ success: false, message: 'El paciente ya tiene una historia clínica abierta o una hospitalización activa' });
            }
            console.error('Error registrando ingreso:', error);
            res.status(500).json({ success: false, message: 'Error al registrar el ingreso', error: error.message });
        } finally {
            client.release();
        }
    }

    async transferir(req, res) {
        const client = await db.connect();
        try {
            const { hospitalizacionId, hospitalizacion_id, camaDestino, cama_destino_id, razon } = req.body;
            const admissionId = hospitalizacionId || hospitalizacion_id;
            const destinationId = camaDestino || cama_destino_id;
            if (!admissionId || !destinationId) {
                return res.status(400).json({ success: false, message: 'Hospitalización y cama destino son obligatorias' });
            }

            await client.query('BEGIN');
            const admission = await client.query("SELECT * FROM hospitalizaciones WHERE id = $1 AND estado = 'activa' FOR UPDATE", [admissionId]);
            if (admission.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, message: 'Hospitalización activa no encontrada' });
            }
            const currentBedId = admission.rows[0].cama_id;
            const beds = await client.query('SELECT * FROM camas WHERE id = ANY($1::varchar[]) ORDER BY id FOR UPDATE', [[currentBedId, destinationId]]);
            const destination = beds.rows.find(item => item.id === destinationId);
            if (!destination) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, message: 'Cama destino no encontrada' });
            }
            if (destination.estado !== 'libre') {
                await client.query('ROLLBACK');
                return res.status(409).json({ success: false, message: 'La cama destino ya no está disponible' });
            }

            await client.query("UPDATE camas SET estado = 'libre', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [currentBedId]);
            await client.query("UPDATE camas SET estado = 'ocupada', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [destinationId]);
            await client.query('UPDATE hospitalizaciones SET cama_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [destinationId, admissionId]);
            await client.query(`
                INSERT INTO traslados_camas (
                    id, hospitalizacion_id, cama_origen_id, cama_destino_id,
                    fecha_traslado, hora_traslado, razon
                ) VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_TIME, $5)
            `, [generateId('TRAS'), admissionId, currentBedId, destinationId, razon || null]);
            await client.query('COMMIT');

            res.json({ success: true, message: 'Traslado registrado' });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error registrando traslado:', error);
            res.status(500).json({ success: false, message: 'Error al registrar el traslado', error: error.message });
        } finally {
            client.release();
        }
    }

    async egresar(req, res) {
        const client = await db.connect();
        try {
            const admissionId = req.body.hospitalizacionId || req.body.hospitalizacion_id;
            if (!admissionId) {
                return res.status(400).json({ success: false, message: 'La hospitalización es obligatoria' });
            }

            await client.query('BEGIN');
            const admission = await client.query("SELECT * FROM hospitalizaciones WHERE id = $1 AND estado = 'activa' FOR UPDATE", [admissionId]);
            if (admission.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, message: 'Hospitalización activa no encontrada' });
            }
            await client.query(`
                UPDATE hospitalizaciones
                SET estado = 'alta', fecha_salida = COALESCE($1::date, CURRENT_DATE),
                    hora_salida = CURRENT_TIME,
                    observaciones = CONCAT_WS(E'\n', observaciones, NULLIF($2, '')),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $3
            `, [req.body.fechaAlta || null, req.body.notasAlta || '', admissionId]);
            await client.query("UPDATE camas SET estado = 'libre', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [admission.rows[0].cama_id]);
            await client.query('COMMIT');
            // Aviso si la historia clínica del ingreso sigue abierta (el médico la cierra con el egreso)
            let historiaAbierta = null;
            if (admission.rows[0].historia_id) {
                const hc = await db.query("SELECT id FROM historias_clinicas WHERE id = $1 AND estado = 'abierta'", [admission.rows[0].historia_id]);
                historiaAbierta = hc.rows[0]?.id || null;
            }
            res.json({ success: true, message: 'Alta registrada', historia_abierta: historiaAbierta });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error registrando alta:', error);
            res.status(500).json({ success: false, message: 'Error al registrar el alta', error: error.message });
        } finally {
            client.release();
        }
    }

    // Solo administrador: borra el ingreso (y sus traslados) y libera la cama si seguía ocupada
    async eliminarIngreso(req, res) {
        const client = await db.connect();
        try {
            await client.query('BEGIN');
            const result = await client.query('DELETE FROM hospitalizaciones WHERE id = $1 RETURNING cama_id, estado', [req.params.id]);
            if (result.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ success: false, message: 'Hospitalización no encontrada' });
            }
            const { cama_id: camaId, estado } = result.rows[0];
            if (estado === 'activa' && camaId) {
                await client.query("UPDATE camas SET estado = 'libre', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [camaId]);
            }
            await client.query('COMMIT');
            res.json({ success: true, message: 'Hospitalización eliminada' });
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error eliminando hospitalización:', error);
            res.status(500).json({ success: false, message: 'Error al eliminar la hospitalización', error: error.message });
        } finally {
            client.release();
        }
    }
}

module.exports = new HospitalizacionesController();