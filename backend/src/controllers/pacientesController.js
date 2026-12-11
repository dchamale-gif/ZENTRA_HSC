const pool = require('../db/connection');
const codigosPaciente = require('../services/codigoPaciente');

// ¿pacientes.id tiene valor por defecto (secuencia)? Se consulta una vez.
let idConSecuencia = null;
const idAutomatico = async () => {
  if (idConSecuencia === null) {
    const r = await pool.query(
      `SELECT column_default IS NOT NULL AS hay FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'pacientes' AND column_name = 'id'`);
    idConSecuencia = Boolean(r.rows[0]?.hay);
  }
  return idConSecuencia;
};

// Código interno del hospital. Se guarda en codigo_alternativo, donde ya quedaron los números
// de expediente importados del Excel. undefined = el formulario no lo manda (no se toca); '' = se borra.
const codigoInterno = (body) => {
  if (!Object.prototype.hasOwnProperty.call(body, 'codigo_alternativo')) return undefined;
  return codigosPaciente.normalizar(String(body.codigo_alternativo ?? '')).slice(0, 50);
};

// Otro paciente con el mismo código, o con el mismo número COEX/INT (sirve para buscar, no puede repetirse)
const codigoRepetido = (codigo, excluirId = null, db = pool) => codigosPaciente.repetido(db, codigo, excluirId);
const avisoCodigo = (codigo, otro) => {
  const quien = otro.nombre || `el paciente ${otro.id}`;
  const suyo = String(otro.codigo_alternativo || '').trim().toUpperCase();
  return suyo && suyo !== codigo
    ? `El número de ${codigo} ya lo tiene ${quien} (${suyo})`
    : `El código interno ${codigo} ya lo tiene ${quien}`;
};

// Internamiento: si es reingreso y su fecha. Sin el dato (formularios viejos) no se toca nada.
const reingreso = (body) => {
  if (body.es_reingreso === undefined || body.es_reingreso === null) return { esReingreso: null, fechaReingreso: null };
  const esReingreso = body.es_reingreso === true || body.es_reingreso === 'true';
  const fecha = String(body.fecha_reingreso || '').slice(0, 10);
  return { esReingreso, fechaReingreso: esReingreso && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null };
};

// OBTENER todos los pacientes
const getPacientes = async (req, res) => {
  try {
    console.log('📋 Intentando obtener pacientes...');
    const result = await pool.query(
      `SELECT id, nombre, apellido_paterno, apellido_materno, edad, genero, 
              telefono, email, estado, created_at, updated_at,
              dpi, tipo_servicio, clasificacion, segmento_coex, 
              nacionalidad, grado_academico, estado_civil, profesion, ocupacion, tiene_hijos,
              fecha_nacimiento, foto, notas, direccion, colonia, zona, municipio, departamento,
              is_cliente, fecha_registro, fecha_primer_consulta, motivo_consulta, referencia,
              es_reingreso, to_char(fecha_reingreso, 'YYYY-MM-DD') AS fecha_reingreso, codigo_alternativo
       FROM pacientes 
       WHERE estado = 'activo'
       ORDER BY apellido_paterno, nombre`
    );

    console.log(`✅ ${result.rows.length} pacientes obtenidos`);
    res.status(200).json({
      total: result.rows.length,
      pacientes: result.rows
    });
  } catch (error) {
    console.error('❌ Error en getPacientes:', error.message);
    console.error('Detalles:', error);
    res.status(500).json({ 
      error: 'Error obteniendo pacientes',
      details: error.message
    });
  }
};

// OBTENER paciente por ID
const getPacienteById = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT id, nombre, apellido_paterno, apellido_materno, edad, 
              fecha_nacimiento, genero, dpi, telefono, email, 
              direccion, colonia, zona, municipio, departamento,
              estado_civil, profesion, ocupacion, nacionalidad, grado_academico,
              tipo_servicio, clasificacion, segmento_coex, foto, notas,
              tiene_hijos, fecha_primer_consulta, motivo_consulta, referencia,
              es_reingreso, to_char(fecha_reingreso, 'YYYY-MM-DD') AS fecha_reingreso, codigo_alternativo,
              estado, created_at, updated_at
       FROM pacientes 
       WHERE id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Paciente no encontrado' });
    }

    res.status(200).json({
      paciente: result.rows[0]
    });
  } catch (error) {
    console.error('Error en getPacienteById:', error);
    res.status(500).json({ error: 'Error obteniendo paciente' });
  }
};

// CREAR paciente
const createPaciente = async (req, res) => {
  try {
    const { nombre, apellido_paterno, apellido_materno, edad, fecha_nacimiento,
            genero, dpi, telefono, email, direccion, colonia, zona, 
            municipio, departamento, nacionalidad, estado_civil, profesion, ocupacion, grado_academico, tiene_hijos,
            clasificacion, segmento_coex, is_cliente, tipo_servicio, foto, notas,
            fecha_primer_consulta, motivo_consulta, referencia } = req.body;
    const { esReingreso, fechaReingreso } = reingreso(req.body);
    const codigo = codigoInterno(req.body);

    // Validar campos requeridos
    if (!nombre || !apellido_paterno) {
      return res.status(400).json({ error: 'Nombre y apellido paterno son requeridos' });
    }
    const otroConCodigo = await codigoRepetido(codigo);
    if (otroConCodigo) return res.status(409).json({ error: avisoCodigo(codigo, otroConCodigo) });

    // Verificar que DPI sea único (si se proporciona)
    if (dpi) {
      const existing = await pool.query(
        'SELECT id FROM pacientes WHERE dpi = $1',
        [dpi]
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'El DPI ya está registrado' });
      }
    }

    // Calcular edad si se proporciona fecha_nacimiento
    let edadCalculada = edad;
    if (fecha_nacimiento && !edad) {
      const birthDate = new Date(fecha_nacimiento);
      const today = new Date();
      edadCalculada = Math.floor((today - birthDate) / (365.25 * 24 * 60 * 60 * 1000));
    }

    // Columna y valor juntos: así nunca quedan más columnas que valores
    const fechaONulo = (valor) => (/^\d{4}-\d{2}-\d{2}/.test(String(valor || '')) ? String(valor).slice(0, 10) : null);
    const campos = [
      ['nombre', nombre], ['apellido_paterno', apellido_paterno], ['apellido_materno', apellido_materno || null],
      ['edad', edadCalculada || null], ['fecha_nacimiento', fechaONulo(fecha_nacimiento), 'date'],
      ['genero', genero || null], ['dpi', dpi || null], ['telefono', telefono || null], ['email', email || null],
      ['direccion', direccion || null], ['colonia', colonia || null], ['zona', zona || null],
      ['municipio', municipio || null], ['departamento', departamento || null], ['nacionalidad', nacionalidad || null],
      ['estado_civil', estado_civil || null], ['profesion', profesion || null], ['ocupacion', ocupacion || null],
      ['grado_academico', grado_academico || null], ['tiene_hijos', tiene_hijos ?? null],
      ['clasificacion', clasificacion || null], ['segmento_coex', segmento_coex || null], ['is_cliente', is_cliente || false],
      ['tipo_servicio', tipo_servicio || null], ['foto', foto || null], ['notas', notas || null],
      ['fecha_primer_consulta', fechaONulo(fecha_primer_consulta), 'date'], ['motivo_consulta', motivo_consulta || null],
      ['referencia', referencia || null],
      ['es_reingreso', esReingreso === true], ['fecha_reingreso', esReingreso ? fechaReingreso : null, 'date'],
      ['codigo_alternativo', codigo || null]
    ];
    // El ID lo pone la base si la columna tiene secuencia (producción: número); si no, se genera uno de texto
    if (!(await idAutomatico())) campos.unshift(['id', `PAC_${Date.now()}_${Math.floor(Math.random() * 1000)}`]);

    // Sin código escrito: el siguiente del correlativo, COEX o INT según de dónde se crea el paciente
    const client = await pool.connect();
    let result;
    try {
      await client.query('BEGIN');
      if (!codigo) {
        campos.find(([c]) => c === 'codigo_alternativo')[1] = await codigosPaciente.siguiente(client, codigosPaciente.prefijoPara(req.body));
      }
      result = await client.query(
        `INSERT INTO pacientes (${campos.map(([c]) => c).join(', ')}, estado, created_at, updated_at)
         VALUES (${campos.map(([, , tipo], i) => `$${i + 1}${tipo ? `::${tipo}` : ''}`).join(', ')}, 'activo', NOW(), NOW())
         RETURNING *`,
        campos.map(([, valor]) => valor)
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    res.status(201).json({
      message: 'Paciente creado exitosamente',
      paciente: result.rows[0]
    });
  } catch (error) {
    console.error('Error en createPaciente:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    });
    
    // Retornar error más específico
    const errorMsg = error.detail || error.message || 'Error creando paciente';
    const statusCode = error.code === '23505' ? 409 : 500; // 409 para duplicados
    
    res.status(statusCode).json({ 
      error: errorMsg,
      code: error.code
    });
  }
};

// ACTUALIZAR paciente
const updatePaciente = async (req, res) => {
  const { id } = req.params;
  let client = null;

  try {
    const { nombre, apellido_paterno, apellido_materno, edad, fecha_nacimiento,
            genero, dpi, telefono, email, direccion, colonia, zona, 
            municipio, departamento, nacionalidad, estado_civil, profesion, ocupacion, grado_academico, tiene_hijos,
            clasificacion, segmento_coex, is_cliente, tipo_servicio, foto, notas,
            fecha_primer_consulta, motivo_consulta, referencia } = req.body;
    const { esReingreso, fechaReingreso } = reingreso(req.body);
    const codigo = codigoInterno(req.body);

    console.log('\n✅ updatePaciente() iniciado para ID:', id);

    // Verificar que el paciente existe
    const existing = await pool.query('SELECT id, codigo_alternativo, tipo_servicio FROM pacientes WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Paciente no encontrado' });
    }
    // Solo se revisa si cambió: un código viejo que ya venía repetido no impide guardar otros datos del paciente
    const codigoAnterior = codigoInterno({ codigo_alternativo: existing.rows[0].codigo_alternativo });
    const otroConCodigo = codigo && codigo !== codigoAnterior ? await codigoRepetido(codigo, id) : null;
    if (otroConCodigo) return res.status(409).json({ error: avisoCodigo(codigo, otroConCodigo) });

    // Calcular edad si se proporciona fecha_nacimiento
    let edadCalculada = edad;
    if (fecha_nacimiento && !edad) {
      const birthDate = new Date(fecha_nacimiento);
      const today = new Date();
      edadCalculada = Math.floor((today - birthDate) / (365.25 * 24 * 60 * 60 * 1000));
    }

    // Código vacío = automático. Si ya tenía un COEX/INT se conserva (borrarlo no gasta un número nuevo);
    // si no tenía o era uno escrito a mano, recibe el siguiente: INT si está hospitalizado, si no según su servicio.
    client = await pool.connect();
    await client.query('BEGIN');
    let codigoFinal = codigo;
    if (codigo === '') {
      if (codigosPaciente.leer(codigoAnterior)) {
        codigoFinal = codigoAnterior;
      } else {
        const hosp = await client.query(
          "SELECT 1 FROM hospitalizaciones WHERE paciente_id::text = $1::text AND estado = 'activa' LIMIT 1", [id]);
        const prefijo = hosp.rowCount ? 'INT' : codigosPaciente.prefijoPara({
          tipo_servicio: tipo_servicio ?? existing.rows[0].tipo_servicio
        });
        codigoFinal = await codigosPaciente.siguiente(client, prefijo);
      }
    }

    const result = await client.query(
      `UPDATE pacientes
       SET nombre = COALESCE($2, nombre),
           apellido_paterno = COALESCE($3, apellido_paterno),
           apellido_materno = COALESCE($4, apellido_materno),
           edad = COALESCE($5, edad),
           fecha_nacimiento = COALESCE(CASE WHEN $6::text != '' THEN $6::date ELSE NULL END, fecha_nacimiento),
           genero = COALESCE($7, genero),
           dpi = COALESCE($8, dpi),
           telefono = COALESCE($9, telefono),
           email = COALESCE($10, email),
           direccion = COALESCE($11, direccion),
           colonia = COALESCE($12, colonia),
           zona = COALESCE($13, zona),
           municipio = COALESCE($14, municipio),
           departamento = COALESCE($15, departamento),
           nacionalidad = COALESCE($16, nacionalidad),
           estado_civil = COALESCE($17, estado_civil),
           profesion = COALESCE($18, profesion),
           ocupacion = COALESCE($19, ocupacion),
           grado_academico = COALESCE($20, grado_academico),
           tiene_hijos = COALESCE($21, tiene_hijos),
           clasificacion = COALESCE($22, clasificacion),
           segmento_coex = COALESCE($23, segmento_coex),
           is_cliente = COALESCE($24, is_cliente),
           tipo_servicio = COALESCE($25, tipo_servicio),
           foto = COALESCE($26, foto),
           notas = COALESCE($27, notas),
           fecha_primer_consulta = COALESCE(CASE WHEN $28::text != '' THEN $28::date ELSE NULL END, fecha_primer_consulta),
           motivo_consulta = COALESCE($29, motivo_consulta),
           referencia = COALESCE($30, referencia),
           es_reingreso = COALESCE($31::boolean, es_reingreso),
           fecha_reingreso = CASE WHEN $31::boolean IS NULL THEN fecha_reingreso WHEN $31::boolean THEN $32::date ELSE NULL END,
           codigo_alternativo = CASE WHEN $33::text IS NULL THEN codigo_alternativo ELSE NULLIF($33::text, '') END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, nombre, apellido_paterno, apellido_materno, edadCalculada, 
       fecha_nacimiento, genero, dpi, telefono, email, direccion, colonia, 
       zona, municipio, departamento, nacionalidad, estado_civil, profesion, ocupacion, grado_academico, tiene_hijos,
       clasificacion, segmento_coex, is_cliente, tipo_servicio, foto, notas, fecha_primer_consulta, motivo_consulta, referencia,
       esReingreso, fechaReingreso, codigoFinal === undefined ? null : codigoFinal]
    );
    await client.query('COMMIT');

    console.log('✅ Paciente actualizado:', id);
    res.status(200).json({
      message: 'Paciente actualizado exitosamente',
      paciente: result.rows[0]
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('Error en updatePaciente:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      pacienteId: id
    });
    
    const errorMsg = error.detail || error.message || 'Error actualizando paciente';
    const statusCode = error.code === '23505' ? 409 : 500;
    
    res.status(statusCode).json({ 
      error: errorMsg,
      code: error.code
    });
  } finally {
    if (client) client.release();
  }
};

// ELIMINAR paciente (soft delete)
const deletePaciente = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      'UPDATE pacientes SET estado = $1, updated_at = NOW() WHERE id = $2 RETURNING id, nombre, apellido_paterno',
      ['inactivo', id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Paciente no encontrado' });
    }

    res.status(200).json({
      message: 'Paciente eliminado exitosamente',
      paciente: result.rows[0]
    });
  } catch (error) {
    console.error('Error en deletePaciente:', error);
    res.status(500).json({ error: 'Error eliminando paciente' });
  }
};

// Tablas con datos de la ficha además de pacientes (pestañas Lugar de trabajo, Emergencia, Familiares y Responsable)
const TABLAS_FICHA = {
  empresas: 'empresas',
  contactos_emergencia: 'contactos_emergencia',
  datos_familia: 'datos_familia',
  responsables: 'responsables_paciente'
};

// EXPORTAR: todo lo de la ficha de todos los pacientes (activos e inactivos), sin la fotografía.
// Solo administrador. Una tabla que aún no exista en esta instalación se devuelve vacía.
const exportarPacientes = async (req, res) => {
  try {
    // row_to_json conserva el orden de las columnas de la tabla
    const pacientes = await pool.query(
      'SELECT row_to_json(p) AS fila FROM pacientes p ORDER BY p.apellido_paterno, p.nombre'
    );
    const relacionadas = {};
    for (const [clave, tabla] of Object.entries(TABLAS_FICHA)) {
      const existe = await pool.query('SELECT to_regclass($1) IS NOT NULL AS existe', [`public.${tabla}`]);
      relacionadas[clave] = existe.rows[0].existe
        ? (await pool.query(`SELECT row_to_json(t) AS fila FROM ${tabla} t ORDER BY t.paciente_id`)).rows.map(r => r.fila)
        : [];
    }
    const filas = pacientes.rows.map(({ fila: { foto, ...paciente } }) => paciente);
    res.status(200).json({ pacientes: filas, ...relacionadas });
  } catch (error) {
    console.error('Error en exportarPacientes:', error);
    res.status(500).json({ error: 'Error exportando pacientes' });
  }
};

module.exports = {
  exportarPacientes,
  getPacientes,
  getPacienteById,
  createPaciente,
  updatePaciente,
  deletePaciente
};
