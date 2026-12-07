const pool = require('../db/connection');
const inventario = require('../services/inventarioMedicinas');
const inventarioArticulos = require('../services/inventarioArticulos');

const ventaSelect = (conInventario) => `
  SELECT v.id, v.numero_venta, v.paciente_id, v.cliente_id, v.user_id,
         v.fecha, v.hora, v.subtotal, v.descuento, v.impuesto, v.total,
         v.metodo_pago, v.estado, v.observaciones, v.created_at, v.updated_at,
         COALESCE(c.nombre, CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno), 'Consumidor final') AS receptor_nombre,
         CASE WHEN v.paciente_id IS NOT NULL THEN 'paciente'
              WHEN v.cliente_id IS NOT NULL THEN 'cliente' ELSE 'consumidor' END AS receptor_tipo,
         COALESCE(
           json_agg(
             json_build_object(
               'id', vi.id,
               'tipo', CASE WHEN vi.medicina_id IS NOT NULL THEN 'medicina'
                            WHEN vi.articulo_id IS NOT NULL THEN 'articulo' ELSE 'general' END,
               'concepto_id', COALESCE(vi.medicina_id, vi.articulo_id),
               'concepto_nombre', COALESCE(m.nombre, a.nombre_articulo, vi.descripcion),
               'cantidad', vi.cantidad,
               'precio_unitario', vi.precio_unitario,
               'subtotal', vi.subtotal${conInventario ? `,
               'presentacion_id', vi.presentacion_id,
               'presentacion_nombre', vi.presentacion_nombre,
               'factor', vi.factor` : ''}
             ) ORDER BY vi.created_at, vi.id
           ) FILTER (WHERE vi.id IS NOT NULL),
           '[]'::json
         ) AS items
  FROM ventas v
  LEFT JOIN clientes c ON c.id = v.cliente_id
  LEFT JOIN pacientes p ON p.id = v.paciente_id
  LEFT JOIN venta_items vi ON vi.venta_id = v.id
  LEFT JOIN medicinas m ON m.id = vi.medicina_id
  LEFT JOIN codigos_articulos a ON a.id = vi.articulo_id
`;

const normalizeItems = (items) => {
  if (!Array.isArray(items) || items.length === 0) {
    const error = new Error('La venta debe incluir al menos un concepto');
    error.status = 400;
    throw error;
  }

  return items.map((item, index) => {
    const cantidad = Number(item.cantidad);
    const precioUnitario = Number(item.precio_unitario);
    const conceptoId = String(item.concepto_id || '').trim();
    if (!['articulo', 'medicina'].includes(item.tipo) || !conceptoId) {
      const error = new Error(`Concepto ${index + 1}: tipo y producto son requeridos`);
      error.status = 400;
      throw error;
    }
    if (!Number.isInteger(cantidad) || cantidad <= 0 || !Number.isFinite(precioUnitario) || precioUnitario < 0) {
      const error = new Error(`Concepto ${index + 1}: cantidad o precio no válido`);
      error.status = 400;
      throw error;
    }
    const presentacionId = item.tipo === 'medicina' && item.presentacion_id ? Number(item.presentacion_id) : null;
    if (presentacionId !== null && !Number.isInteger(presentacionId)) {
      const error = new Error(`Concepto ${index + 1}: presentación no válida`);
      error.status = 400;
      throw error;
    }
    return {
      tipo: item.tipo,
      conceptoId,
      cantidad,
      precioUnitario,
      presentacionId,
      subtotal: Number((cantidad * precioUnitario).toFixed(2))
    };
  });
};

const getNextNumeroVenta = async (client) => {
  const result = await client.query(
    `SELECT numero_venta FROM ventas WHERE numero_venta ~ '[0-9]+$'
     ORDER BY ((regexp_match(numero_venta, '([0-9]+)$'))[1])::BIGINT DESC LIMIT 1`
  );
  const parts = result.rows[0]?.numero_venta?.match(/^(.*?)(\d+)$/);
  if (!parts) return 'VTA-001';
  return `${parts[1]}${String(Number(parts[2]) + 1).padStart(parts[2].length, '0')}`;
};

// Medicinas: se descuenta la presentación vendida convertida a unidades base y queda en el kárdex.
// Artículos: se descuenta la cantidad tal cual y queda en su kárdex.
const validateAndDiscountStock = async (client, items, { req, referencia, motivo = 'Venta' }) => {
  for (const item of items) {
    if (item.tipo === 'medicina') {
      const pres = await inventario.presentacion(client, item.conceptoId, item.presentacionId);
      item.presentacion = pres;
      await inventario.mover(client, {
        medicinaId: item.conceptoId,
        cantidad: -item.cantidad * pres.factor,
        tipo: 'venta',
        presentacion: pres,
        cantidadPresentacion: item.cantidad,
        referencia,
        motivo,
        req
      });
      continue;
    }
    await inventarioArticulos.mover(client, {
      articuloId: item.conceptoId,
      cantidad: -item.cantidad,
      tipo: 'venta',
      referencia,
      motivo,
      req
    });
  }
};

// Devuelve al inventario lo que la venta había descontado (al editarla o eliminarla)
const restoreStock = async (client, ventaId, { req, motivo }) => {
  const conInventario = await inventario.disponible();
  const venta = await client.query('SELECT numero_venta FROM ventas WHERE id = $1', [ventaId]);
  const result = await client.query(
    `SELECT medicina_id, articulo_id, cantidad${conInventario ? ', factor, presentacion_nombre' : ''}
     FROM venta_items WHERE venta_id = $1 FOR UPDATE`,
    [ventaId]
  );
  for (const item of result.rows) {
    if (item.medicina_id) {
      const factor = Number(item.factor) || 1;
      await inventario.mover(client, {
        medicinaId: item.medicina_id,
        cantidad: item.cantidad * factor,
        tipo: 'devolucion_venta',
        presentacion: { nombre: item.presentacion_nombre, factor },
        cantidadPresentacion: item.cantidad,
        referencia: venta.rows[0]?.numero_venta,
        motivo,
        req
      });
    } else if (item.articulo_id) {
      await inventarioArticulos.mover(client, {
        articuloId: item.articulo_id,
        cantidad: item.cantidad,
        tipo: 'devolucion_venta',
        referencia: venta.rows[0]?.numero_venta,
        motivo,
        req
      });
    }
  }
};

const insertItems = async (client, ventaId, items) => {
  const conInventario = await inventario.disponible();
  for (const item of items) {
    const itemId = `VI-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const valores = [itemId, ventaId, item.tipo === 'medicina' ? item.conceptoId : null,
      item.tipo === 'articulo' ? item.conceptoId : null, item.cantidad,
      item.precioUnitario, item.subtotal];
    if (conInventario) {
      await client.query(
        `INSERT INTO venta_items
         (id, venta_id, medicina_id, articulo_id, cantidad, precio_unitario, subtotal, presentacion_id, presentacion_nombre, factor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [...valores, item.presentacion?.id ?? null, item.presentacion?.nombre ?? null, item.presentacion?.factor || 1]
      );
    } else {
      await client.query(
        `INSERT INTO venta_items
         (id, venta_id, medicina_id, articulo_id, cantidad, precio_unitario, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        valores
      );
    }
  }
};

const getVentas = async (req, res) => {
  try {
    const result = await pool.query(
      `${ventaSelect(await inventario.disponible())} GROUP BY v.id, c.nombre, p.nombre, p.apellido_paterno, p.apellido_materno
       ORDER BY v.fecha DESC, v.created_at DESC`
    );
    res.status(200).json({ success: true, total: result.rows.length, ventas: result.rows });
  } catch (error) {
    console.error('Error en getVentas:', error);
    res.status(500).json({ error: 'Error obteniendo ventas' });
  }
};

const getReceptores = async (req, res) => {
  try {
    const [clientesResult, pacientesResult] = await Promise.all([
      pool.query('SELECT id, nombre, nit, telefono FROM clientes WHERE activo = true ORDER BY nombre'),
      pool.query(`SELECT id, CONCAT_WS(' ', nombre, apellido_paterno, apellido_materno) AS nombre,
                         dpi AS nit, telefono
                  FROM pacientes WHERE estado = 'activo'
                  ORDER BY apellido_paterno, nombre`)
    ]);
    const receptores = [
      ...pacientesResult.rows.map(row => ({ ...row, tipo: 'paciente' })),
      ...clientesResult.rows.map(row => ({ ...row, tipo: 'cliente' }))
    ];
    res.status(200).json({ success: true, total: receptores.length, receptores });
  } catch (error) {
    console.error('Error en getReceptores:', error);
    res.status(500).json({ error: 'Error obteniendo receptores' });
  }
};

const ligarCita = async (client, citaId, ventaId, pacienteId) => {
  const columna = await client.query(`SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'historia_clinica' AND column_name = 'venta_id'`);
  if (!columna.rows.length) return; // sin la migración de cobro (npm run migrate:cita-cobro) la venta queda suelta
  const r = await client.query(
    `UPDATE historia_clinica
     SET venta_id = $1, estado = 'atendida', fecha_salida = COALESCE(fecha_salida, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
     WHERE id = $2 AND venta_id IS NULL AND LOWER(estado) NOT IN ('cancelada', 'eliminada')
       AND ($3::text IS NULL OR paciente_id::text = $3::text)
     RETURNING id`,
    [ventaId, String(citaId), pacienteId == null || pacienteId === '' ? null : String(pacienteId)]
  );
  if (!r.rows.length) {
    const error = new Error('Esta cita ya fue cobrada, está cancelada o es de otro paciente');
    error.status = 409;
    throw error;
  }
};

const createVenta = async (req, res) => {
  let client;
  try {
    const { paciente_id, cliente_id, fecha, metodo_pago = 'efectivo', observaciones } = req.body;
    if (!fecha) return res.status(400).json({ error: 'Fecha es requerida' });
    if (paciente_id && cliente_id) return res.status(400).json({ error: 'Selecciona paciente o cliente, no ambos' });
    const items = normalizeItems(req.body.items);
    const subtotal = Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));

    client = await pool.connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ventas_numero_correlativo'))");
    const numeroVenta = await getNextNumeroVenta(client);
    await validateAndDiscountStock(client, items, { req, referencia: numeroVenta });
    const ventaId = `VTA-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const result = await client.query(
      `INSERT INTO ventas
       (id, numero_venta, paciente_id, cliente_id, user_id, fecha, hora, subtotal,
        descuento, impuesto, total, metodo_pago, estado, observaciones)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIME, $7, 0, 0, $7, $8, 'completada', $9)
       RETURNING *`,
      [ventaId, numeroVenta, paciente_id || null, cliente_id || null, req.user.id,
        fecha, subtotal, metodo_pago, observaciones || null]
    );
    await insertItems(client, ventaId, items);
    // Cobro de una consulta de la Agenda: la cita queda atendida y ligada a esta venta (una sola vez)
    if (req.body.cita_id) await ligarCita(client, req.body.cita_id, ventaId, paciente_id);
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Venta creada exitosamente', venta: result.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Error en createVenta:', error);
    res.status(error.status || (error.code === '23503' ? 400 : 500)).json({ error: error.message || 'Error creando venta' });
  } finally {
    if (client) client.release();
  }
};

const updateVenta = async (req, res) => {
  let client;
  try {
    const { paciente_id, cliente_id, fecha, metodo_pago = 'efectivo', observaciones } = req.body;
    if (!fecha) return res.status(400).json({ error: 'Fecha es requerida' });
    if (paciente_id && cliente_id) return res.status(400).json({ error: 'Selecciona paciente o cliente, no ambos' });
    const items = normalizeItems(req.body.items);
    const subtotal = Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));

    client = await pool.connect();
    await client.query('BEGIN');
    const existing = await client.query('SELECT id, numero_venta FROM ventas WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (existing.rows.length === 0) {
      const error = new Error('Venta no encontrada');
      error.status = 404;
      throw error;
    }
    await restoreStock(client, req.params.id, { req, motivo: 'Venta editada: se devuelve lo vendido antes' });
    await validateAndDiscountStock(client, items, { req, referencia: existing.rows[0].numero_venta, motivo: 'Venta editada' });
    const result = await client.query(
      `UPDATE ventas SET paciente_id = $1, cliente_id = $2, fecha = $3, subtotal = $4,
       descuento = 0, impuesto = 0, total = $4, metodo_pago = $5, observaciones = $6,
       updated_at = NOW() WHERE id = $7 RETURNING *`,
      [paciente_id || null, cliente_id || null, fecha, subtotal, metodo_pago,
        observaciones || null, req.params.id]
    );
    await client.query('DELETE FROM venta_items WHERE venta_id = $1', [req.params.id]);
    await insertItems(client, req.params.id, items);
    await client.query('COMMIT');
    res.status(200).json({ success: true, message: 'Venta actualizada exitosamente', venta: result.rows[0] });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Error en updateVenta:', error);
    res.status(error.status || (error.code === '23503' ? 400 : 500)).json({ error: error.message || 'Error actualizando venta' });
  } finally {
    if (client) client.release();
  }
};

const deleteVenta = async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const existing = await client.query('SELECT id FROM ventas WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (existing.rows.length === 0) {
      const error = new Error('Venta no encontrada');
      error.status = 404;
      throw error;
    }
    await restoreStock(client, req.params.id, { req, motivo: 'Venta eliminada' });
    await client.query('DELETE FROM ventas WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.status(200).json({ success: true, message: 'Venta eliminada e inventario restituido' });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Error en deleteVenta:', error);
    res.status(error.status || 500).json({ error: error.message || 'Error eliminando venta' });
  } finally {
    if (client) client.release();
  }
};

module.exports = { getVentas, getReceptores, createVenta, updateVenta, deleteVenta };