// ============================================
// CÓDIGO DEL PACIENTE: COEX-0001 / INT-0001
// Un solo correlativo para todos los pacientes. El prefijo dice dónde está:
//   COEX  consulta externa (creado en la Agenda o con tipo de servicio de consulta)
//   INT   internamiento (creado para hospitalizar o con tipo de servicio Internamiento)
// Al ingresar a hospitalización, un COEX conserva su número y solo cambia a INT.
// El número no se repite entre prefijos: COEX-0015 e INT-0015 son el mismo paciente.
// Los códigos se pueden escribir a mano (pacientes que ya existían); el siguiente automático
// siempre sigue al número más alto que haya.
// Se guarda en pacientes.codigo_alternativo (el "código interno").
// ============================================

const PREFIJOS = ['COEX', 'INT'];
const PATRON = /^(COEX|INT)\s*-?\s*(\d+)$/;
const DIGITOS = 4;
// Bloqueo de la transacción mientras se calcula el siguiente número
const LLAVE = "hashtext('pacientes_codigo_correlativo')";

const formatear = (prefijo, numero) => `${prefijo}-${String(numero).padStart(DIGITOS, '0')}`;

/** { prefijo, numero } si el código tiene el formato COEX-n / INT-n; si no, null. */
const leer = (codigo) => {
  const m = PATRON.exec(String(codigo || '').trim().toUpperCase());
  return m ? { prefijo: m[1], numero: Number(m[2]) } : null;
};

/** Escrito a mano: "int 15" o "INT-15" queda "INT-0015"; otros formatos se dejan tal cual. */
const normalizar = (codigo) => {
  const c = leer(codigo);
  return c ? formatear(c.prefijo, c.numero) : String(codigo || '').trim().toUpperCase();
};

/** Siguiente código. db debe estar dentro de una transacción (BEGIN). */
const siguiente = async (db, prefijo) => {
  if (!PREFIJOS.includes(prefijo)) throw new Error(`Prefijo de código no válido: ${prefijo}`);
  await db.query(`SELECT pg_advisory_xact_lock(${LLAVE})`);
  const { rows } = await db.query(
    `SELECT COALESCE(MAX(substring(UPPER(TRIM(codigo_alternativo)) FROM '^(?:COEX|INT)-(\\d+)$')::bigint), 0) AS maximo
     FROM pacientes`
  );
  return formatear(prefijo, Number(rows[0].maximo) + 1);
};

/** Otro paciente con ese código o con el mismo número bajo el otro prefijo. */
const repetido = async (db, codigo, excluirId = null) => {
  if (!codigo) return null;
  const c = leer(codigo);
  const { rows } = await db.query(
    `SELECT id, codigo_alternativo, CONCAT_WS(' ', nombre, apellido_paterno, apellido_materno) AS nombre
     FROM pacientes
     WHERE ($2::text IS NULL OR id::text <> $2::text)
       AND (UPPER(TRIM(codigo_alternativo)) = $1
            OR ($3::bigint IS NOT NULL
                AND substring(UPPER(TRIM(codigo_alternativo)) FROM '^(?:COEX|INT)-(\\d+)$')::bigint = $3::bigint))
     LIMIT 1`,
    [codigo, excluirId == null ? null : String(excluirId), c ? c.numero : null]
  );
  return rows[0] || null;
};

/** Prefijo de un paciente nuevo: el origen explícito (Agenda = COEX, Hospitalización = INT) o su tipo de servicio. */
const prefijoPara = (body = {}) => {
  const origen = String(body.origen || '').toUpperCase();
  if (PREFIJOS.includes(origen)) return origen;
  // tipo_servicio puede traer varios separados por coma
  return String(body.tipo_servicio || '').split(',').map(t => t.trim()).includes('internamiento') ? 'INT' : 'COEX';
};

/**
 * Al ingresar a hospitalización: COEX-n pasa a INT-n; sin código recibe el siguiente INT.
 * Un código con otro formato (escrito a mano) no se toca. Devuelve el código final.
 */
const pasarAInternamiento = async (db, pacienteId) => {
  const { rows } = await db.query('SELECT codigo_alternativo FROM pacientes WHERE id = $1', [pacienteId]);
  const actual = String(rows[0]?.codigo_alternativo || '').trim();
  const c = leer(actual);
  let nuevo = null;
  if (c?.prefijo === 'COEX') nuevo = formatear('INT', c.numero);
  else if (!actual) nuevo = await siguiente(db, 'INT');
  if (!nuevo) return actual || null;
  await db.query('UPDATE pacientes SET codigo_alternativo = $1, updated_at = NOW() WHERE id = $2', [nuevo, pacienteId]);
  return nuevo;
};

module.exports = { leer, normalizar, siguiente, repetido, prefijoPara, pasarAInternamiento, formatear };
