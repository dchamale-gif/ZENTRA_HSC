// ============================================
// CONTROLADOR DE CITAS Y AGENDA
// ============================================

const db = require('../db/connection');
const { generateId } = require('../utils/helpers');

// Nombre y especialidad del doctor: primero el personal médico ligado a la cita,
// luego el usuario que la registró (citas antiguas).
// Especialidad de la cita: la que se eligió al agendar (si ya corrió migrate:agenda-especialidades) o la del médico
const doctorJoins = (conEspecialidad) => `
    LEFT JOIN personal_medico pm ON hc.personal_medico_id = pm.id
    LEFT JOIN especialidades_medicas em ON em.id = ${conEspecialidad ? 'COALESCE(hc.especialidad_id, pm.especialidad_id)' : 'pm.especialidad_id'}
    LEFT JOIN users u ON hc.doctor_id = u.id
`;

// ¿Ya corrió npm run migrate:agenda-especialidades (cancelar con motivo, especialidad de la cita)?
let agendaLista = false;
const migracionAgenda = async () => {
    if (!agendaLista) {
        const r = await db.query(`SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'historia_clinica' AND column_name = 'motivo_cancelacion'`);
        agendaLista = r.rows.length > 0;
    }
    return agendaLista;
};

const nombreUsuario = (req) => `${req.user?.nombre || ''} ${req.user?.apellido || ''}`.trim() || req.user?.email || '';
const ESTADOS_CANCELABLES = ['pendiente', 'confirmada', 'activo'];
const DOCTOR_NOMBRE = `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', pm.nombre, pm.apellido_paterno, pm.apellido_materno)), ''), u.nombre)`;

// ¿Ya corrió la migración de salida y cobro (npm run migrate:cita-cobro)? Se consulta hasta que esté.
let cobroListo = false;
const migracionCobro = async () => {
    if (!cobroListo) {
        const r = await db.query(`SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'historia_clinica' AND column_name = 'venta_id'`);
        cobroListo = r.rows.length > 0;
    }
    return cobroListo;
};

// ¿Ya corrió npm run migrate:ingreso-hospitalario (hospitalizaciones.cita_id)? Se consulta hasta que esté.
let ingresoListo = false;
const migracionIngreso = async () => {
    if (!ingresoListo) {
        const r = await db.query(`SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'hospitalizaciones' AND column_name = 'cita_id'`);
        ingresoListo = r.rows.length > 0;
    }
    return ingresoListo;
};

const aEnteroOpcional = (valor) => {
    if (valor === undefined || valor === null || valor === '') return null;
    const numero = Number(valor);
    return Number.isInteger(numero) && numero > 0 ? numero : NaN;
};

class AppointmentsController {
    /**
     * Obtener agenda con filtros opcionales
     */
    async getAllAppointments(req, res) {
        try {
            const { desde, hasta, doctor_id, personal_medico_id, estado, paciente_id } = req.query;
            const values = [];
            const conditions = ["hc.estado <> 'eliminada'"];

            const addCondition = (condition, value) => {
                values.push(value);
                conditions.push(condition.replace('?', `$${values.length}`));
            };

            if (desde) addCondition('hc.fecha >= ?', desde);
            if (hasta) addCondition('hc.fecha <= ?', hasta);
            if (doctor_id) addCondition('hc.doctor_id = ?', doctor_id);
            if (personal_medico_id) addCondition('hc.personal_medico_id = ?', personal_medico_id);
            if (estado) addCondition('LOWER(hc.estado) = LOWER(?)', estado);
            // Historial de citas en la ficha del paciente
            if (paciente_id) addCondition('hc.paciente_id = ?', paciente_id);

            // Salida y cobro de la consulta (si ya corrió su migración)
            const cobro = await migracionCobro();
            // Ingreso a hospitalización hecho desde la cita (si ya corrió su migración)
            const ingreso = await migracionIngreso();
            const agenda = await migracionAgenda();
            const result = await db.query(`
                SELECT hc.id, hc.paciente_id, hc.doctor_id, hc.personal_medico_id, hc.fecha, hc.hora,
                    hc.diagnostico, hc.tratamiento, hc.observaciones, hc.estado,
                    ${cobro ? 'hc.fecha_salida, hc.venta_id, v.numero_venta, v.total AS venta_total,' : ''}
                    ${ingreso ? 'hosp.id AS hospitalizacion_id, hosp.estado AS hospitalizacion_estado, hosp.cama_id AS hospitalizacion_cama,' : ''}
                    ${agenda ? 'hc.motivo_cancelacion, hc.cancelada_en, hc.cancelada_por,' : ''}
                    p.nombre AS paciente_nombre, p.apellido_paterno,
                    p.telefono, p.email, ${DOCTOR_NOMBRE} AS doctor_nombre,
                    em.nombre AS especialidad, em.id AS especialidad_id
                FROM historia_clinica hc
                JOIN pacientes p ON hc.paciente_id = p.id
                ${doctorJoins(agenda)}
                ${cobro ? 'LEFT JOIN ventas v ON v.id = hc.venta_id' : ''}
                ${ingreso ? `LEFT JOIN LATERAL (SELECT id, estado, cama_id FROM hospitalizaciones
                    WHERE cita_id = hc.id ORDER BY fecha_entrada DESC LIMIT 1) hosp ON true` : ''}
                WHERE ${conditions.join(' AND ')}
                ORDER BY hc.fecha ASC, hc.hora ASC
                LIMIT 500
            `, values);

            res.json({ success: true, data: result.rows });
        } catch (error) {
            console.error('Error en getAllAppointments:', error);
            res.status(500).json({ success: false, message: 'Error al obtener la agenda', error: error.message });
        }
    }

    /**
     * Obtener citas del día
     */
    async getTodayAppointments(req, res) {
        try {
            const agenda = await migracionAgenda();
            const query = `
                SELECT 
                    hc.id,
                    hc.paciente_id,
                    p.nombre as paciente_nombre,
                    p.apellido_paterno,
                    hc.doctor_id,
                    hc.personal_medico_id,
                    ${DOCTOR_NOMBRE} as doctor_nombre,
                    em.nombre AS especialidad,
                    hc.fecha,
                    hc.hora,
                    hc.diagnostico,
                    hc.observaciones,
                    hc.estado
                FROM historia_clinica hc
                JOIN pacientes p ON hc.paciente_id = p.id
                ${doctorJoins(agenda)}
                WHERE DATE(hc.fecha) = CURRENT_DATE
                    AND LOWER(hc.estado) NOT IN ('cancelada', 'eliminada')
                ORDER BY hc.hora ASC
            `;

            const result = await db.query(query);
            
            res.json({
                success: true,
                data: result.rows.map(cita => ({
                    id: cita.id,
                    pacienteId: cita.paciente_id,
                    pacienteNombre: `${cita.paciente_nombre} ${cita.apellido_paterno}`,
                    doctorId: cita.doctor_id,
                    personalMedicoId: cita.personal_medico_id,
                    doctorNombre: cita.doctor_nombre,
                    especialidad: cita.especialidad,
                    fecha: cita.fecha,
                    hora: cita.hora,
                    diagnostico: cita.diagnostico,
                    observaciones: cita.observaciones,
                    estado: cita.estado
                }))
            });
        } catch (error) {
            console.error('Error en getTodayAppointments:', error);
            res.status(500).json({
                success: false,
                message: 'Error al obtener citas',
                error: error.message
            });
        }
    }

    /**
     * Obtener citas del doctor actual
     */
    async getMyAppointments(req, res) {
        try {
            const doctor_id = req.user.id;
            
            const query = `
                SELECT 
                    hc.id,
                    hc.paciente_id,
                    p.nombre as paciente_nombre,
                    p.apellido_paterno,
                    p.telefono,
                    hc.fecha,
                    hc.hora,
                    hc.diagnostico,
                    hc.observaciones,
                    hc.estado
                FROM historia_clinica hc
                JOIN pacientes p ON hc.paciente_id = p.id
                WHERE hc.doctor_id = $1
                    AND hc.fecha >= CURRENT_DATE
                    AND LOWER(hc.estado) NOT IN ('cancelada', 'eliminada')
                ORDER BY hc.fecha ASC, hc.hora ASC
                LIMIT 50
            `;

            const result = await db.query(query, [doctor_id]);
            
            res.json({
                success: true,
                data: result.rows.map(cita => ({
                    id: cita.id,
                    pacienteId: cita.paciente_id,
                    pacienteNombre: `${cita.paciente_nombre} ${cita.apellido_paterno}`,
                    telefonoPaciente: cita.telefono,
                    fecha: cita.fecha,
                    hora: cita.hora,
                    diagnostico: cita.diagnostico,
                    observaciones: cita.observaciones,
                    estado: cita.estado
                }))
            });
        } catch (error) {
            console.error('Error en getMyAppointments:', error);
            res.status(500).json({
                success: false,
                message: 'Error al obtener mis citas',
                error: error.message
            });
        }
    }

    /**
     * Obtener citas del paciente
     */
    async getPatientAppointments(req, res) {
        try {
            const { paciente_id } = req.params;
            
            const query = `
                SELECT 
                    id,
                    paciente_id,
                    doctor_id,
                    (SELECT nombre FROM users WHERE id = doctor_id) as doctor_nombre,
                    fecha,
                    hora,
                    diagnostico,
                    tratamiento,
                    observaciones,
                    estado
                FROM historia_clinica
                WHERE paciente_id = $1
                ORDER BY fecha DESC
                LIMIT 100
            `;

            const result = await db.query(query, [paciente_id]);
            
            res.json({
                success: true,
                data: result.rows.map(cita => ({
                    id: cita.id,
                    doctorId: cita.doctor_id,
                    doctorNombre: cita.doctor_nombre,
                    fecha: cita.fecha,
                    hora: cita.hora,
                    diagnostico: cita.diagnostico,
                    tratamiento: cita.tratamiento,
                    observaciones: cita.observaciones,
                    estado: cita.estado
                }))
            });
        } catch (error) {
            console.error('Error en getPatientAppointments:', error);
            res.status(500).json({
                success: false,
                message: 'Error al obtener citas del paciente',
                error: error.message
            });
        }
    }

    /**
     * Crear nueva cita
     */
    async createAppointment(req, res) {
        try {
            const { paciente_id, fecha, hora, diagnostico, tratamiento, observaciones } = req.body;
            const personal_medico_id = aEnteroOpcional(req.body.personal_medico_id);
            // doctor_id referencia a users; si no viene, se registra el usuario que agenda
            const doctor_id = aEnteroOpcional(req.body.doctor_id) || req.user?.id || null;

            if (!paciente_id || (!personal_medico_id && !doctor_id) || !fecha || !hora) {
                return res.status(400).json({
                    success: false,
                    message: 'Paciente, doctor, fecha y hora son obligatorios'
                });
            }
            if (Number.isNaN(personal_medico_id)) {
                return res.status(400).json({ success: false, message: 'El doctor seleccionado no es válido' });
            }

            const conflict = await db.query(`
                SELECT id FROM historia_clinica
                WHERE ${personal_medico_id ? 'personal_medico_id' : 'doctor_id'} = $1 AND fecha = $2 AND hora = $3
                    AND LOWER(estado) NOT IN ('cancelada', 'eliminada')
                LIMIT 1
            `, [personal_medico_id || doctor_id, fecha, hora]);

            if (conflict.rows.length > 0) {
                return res.status(409).json({ success: false, message: 'El horario ya está reservado para este doctor' });
            }

            const especialidad_id = aEnteroOpcional(req.body.especialidad_id);
            if (Number.isNaN(especialidad_id)) {
                return res.status(400).json({ success: false, message: 'La especialidad no es válida' });
            }
            const agenda = await migracionAgenda();
            const cita_id = generateId('CIT');
            
            const query = `
                INSERT INTO historia_clinica (
                    id, paciente_id, doctor_id, personal_medico_id, fecha, hora,
                    diagnostico, tratamiento, observaciones, estado${agenda ? ', especialidad_id' : ''}
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pendiente'${agenda ? ', $10' : ''})
                RETURNING *
            `;

            const result = await db.query(query, [
                cita_id, paciente_id, doctor_id, personal_medico_id, fecha, hora,
                diagnostico, tratamiento, observaciones, ...(agenda ? [especialidad_id] : [])
            ]);

            res.status(201).json({
                success: true,
                message: 'Cita creada exitosamente',
                data: result.rows[0]
            });
        } catch (error) {
            console.error('Error en createAppointment:', error);
            res.status(500).json({
                success: false,
                message: 'Error al crear cita',
                error: error.message
            });
        }
    }

    /**
     * Actualizar cita
     */
    async updateAppointment(req, res) {
        try {
            const { id } = req.params;
            const { paciente_id, fecha, hora, diagnostico, tratamiento, observaciones, estado } = req.body;
            const doctor_id = aEnteroOpcional(req.body.doctor_id);
            const personal_medico_id = aEnteroOpcional(req.body.personal_medico_id);
            const especialidad_id = aEnteroOpcional(req.body.especialidad_id);
            if (Number.isNaN(doctor_id) || Number.isNaN(personal_medico_id) || Number.isNaN(especialidad_id)) {
                return res.status(400).json({ success: false, message: 'El doctor seleccionado no es válido' });
            }
            const agenda = await migracionAgenda();
            // Cancelar pide motivo: va por POST /:id/cancelar
            if (agenda && ['cancelada', 'eliminada'].includes(String(estado || '').toLowerCase())) {
                return res.status(400).json({ success: false, message: 'Para cancelar la cita indique el motivo' });
            }

            const currentResult = await db.query('SELECT * FROM historia_clinica WHERE id = $1', [id]);
            if (currentResult.rows.length === 0) {
                return res.status(404).json({ success: false, message: 'Cita no encontrada' });
            }

            const current = currentResult.rows[0];
            const nextPersonal = personal_medico_id || current.personal_medico_id;
            const nextDoctor = doctor_id || current.doctor_id;
            const nextDate = fecha || current.fecha;
            const nextTime = hora || current.hora;
            const conflict = await db.query(`
                SELECT id FROM historia_clinica
                WHERE ${nextPersonal ? 'personal_medico_id' : 'doctor_id'} = $1 AND fecha = $2 AND hora = $3 AND id <> $4
                    AND LOWER(estado) NOT IN ('cancelada', 'eliminada')
                LIMIT 1
            `, [nextPersonal || nextDoctor, nextDate, nextTime, id]);

            if (conflict.rows.length > 0) {
                return res.status(409).json({ success: false, message: 'El horario ya está reservado para este doctor' });
            }

            const query = `
                UPDATE historia_clinica
                SET paciente_id = COALESCE($1, paciente_id),
                    doctor_id = COALESCE($2, doctor_id),
                    fecha = COALESCE($3, fecha),
                    hora = COALESCE($4, hora),
                    diagnostico = COALESCE($5, diagnostico),
                    tratamiento = COALESCE($6, tratamiento),
                    observaciones = COALESCE($7, observaciones),
                    estado = COALESCE($8, estado),
                    personal_medico_id = COALESCE($9, personal_medico_id),
                    ${agenda ? 'especialidad_id = COALESCE($11, especialidad_id),' : ''}
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $10
                RETURNING *
            `;

            const result = await db.query(query, [
                paciente_id, doctor_id, fecha, hora,
                diagnostico, tratamiento, observaciones, estado, personal_medico_id, id,
                ...(agenda ? [especialidad_id] : [])
            ]);

            res.json({
                success: true,
                message: 'Cita actualizada exitosamente',
                data: result.rows[0]
            });
        } catch (error) {
            console.error('Error en updateAppointment:', error);
            res.status(500).json({
                success: false,
                message: 'Error al actualizar cita',
                error: error.message
            });
        }
    }

    /**
     * Dar salida al paciente: la cita queda atendida (y lista para cobrar)
     */
    async darSalida(req, res) {
        try {
            const cobro = await migracionCobro();
            const result = await db.query(`
                UPDATE historia_clinica
                SET estado = 'atendida',
                    ${cobro ? 'fecha_salida = COALESCE(fecha_salida, CURRENT_TIMESTAMP),' : ''}
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND LOWER(estado) NOT IN ('cancelada', 'eliminada')
                RETURNING id, estado${cobro ? ', fecha_salida, venta_id' : ''}
            `, [req.params.id]);
            if (result.rows.length === 0) {
                return res.status(404).json({ success: false, message: 'La cita no existe o está cancelada' });
            }
            res.json({ success: true, message: 'Salida registrada', data: result.rows[0] });
        } catch (error) {
            console.error('Error en darSalida:', error);
            res.status(500).json({ success: false, message: 'Error al dar salida', error: error.message });
        }
    }

    /**
     * Cancelar con motivo ("Paciente no vino", "Reprogramada"...). La cita no se borra:
     * queda cancelada con quién y cuándo. Una cita ya atendida no se cancela.
     */
    async cancelarCita(req, res) {
        try {
            if (!(await migracionAgenda())) {
                return res.status(503).json({ success: false, message: 'Falta preparar la base de datos de la agenda (npm run migrate:agenda-especialidades).' });
            }
            const motivo = String(req.body.motivo || '').trim().slice(0, 500);
            if (!motivo) return res.status(400).json({ success: false, message: 'Indique el motivo de la cancelación' });

            const result = await db.query(`
                UPDATE historia_clinica
                SET estado = 'cancelada', motivo_cancelacion = $2, cancelada_en = CURRENT_TIMESTAMP,
                    cancelada_por = $3, updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND LOWER(estado) = ANY($4::text[])
                RETURNING id, estado, motivo_cancelacion, cancelada_en, cancelada_por
            `, [req.params.id, motivo, nombreUsuario(req), ESTADOS_CANCELABLES]);
            if (!result.rowCount) {
                const actual = await db.query('SELECT estado FROM historia_clinica WHERE id = $1', [req.params.id]);
                if (!actual.rowCount) return res.status(404).json({ success: false, message: 'Cita no encontrada' });
                const estado = String(actual.rows[0].estado).toLowerCase();
                return res.status(409).json({
                    success: false,
                    message: estado === 'cancelada' ? 'La cita ya estaba cancelada' : 'La cita ya fue atendida; no se puede cancelar'
                });
            }
            res.json({ success: true, message: 'Cita cancelada', data: result.rows[0] });
        } catch (error) {
            console.error('Error en cancelarCita:', error);
            res.status(500).json({ success: false, message: 'Error al cancelar la cita', error: error.message });
        }
    }

    /**
     * Eliminar una cita sin borrar su trazabilidad
     */
    async deleteAppointment(req, res) {
        try {
            const result = await db.query(`
                UPDATE historia_clinica
                SET estado = 'eliminada', updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND estado <> 'eliminada'
                RETURNING id
            `, [req.params.id]);

            if (result.rows.length === 0) {
                return res.status(404).json({ success: false, message: 'Cita no encontrada' });
            }

            res.json({ success: true, message: 'Cita eliminada exitosamente' });
        } catch (error) {
            console.error('Error en deleteAppointment:', error);
            res.status(500).json({ success: false, message: 'Error al eliminar cita', error: error.message });
        }
    }
}

module.exports = new AppointmentsController();
