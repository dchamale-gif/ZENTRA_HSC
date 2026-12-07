// ============================================
// CONFIGURACIÓN COMPARTIDA DEL SISTEMA
// Ajustes que valen para todos los usuarios (tabla configuracion: clave / valor).
// Cualquier usuario con sesión los lee; solo quien administra usuarios los cambia.
// ============================================
const express = require('express');
const pool = require('../db/connection');
const { requireModule } = require('../middleware/auth');

const router = express.Router();

// Campos que puede pedir el registro rápido de paciente (además de nombre y primer apellido)
const CAMPOS_PACIENTE_RAPIDO = [
  'apellidoMaterno', 'telefono', 'dpi', 'codigoInterno', 'fechaNacimiento', 'genero',
  'email', 'direccion', 'municipio', 'tipoServicio', 'motivoConsulta'
];

// Claves permitidas: cómo se valida y qué vale si nunca se ha guardado
const CLAVES = {
  paciente_rapido: {
    descripcion: 'Campos del registro rápido de paciente (Agenda)',
    porDefecto: { campos: [{ clave: 'telefono', obligatorio: true }, { clave: 'dpi', obligatorio: false }] },
    validar(valor) {
      const lista = Array.isArray(valor?.campos) ? valor.campos : null;
      if (!lista) throw new Error('Formato no válido');
      const vistos = new Set();
      const campos = lista
        .filter(c => CAMPOS_PACIENTE_RAPIDO.includes(c?.clave) && !vistos.has(c.clave) && vistos.add(c.clave))
        .map(c => ({ clave: c.clave, obligatorio: c.obligatorio === true }));
      return { campos };
    }
  }
};

const leer = async (clave) => {
  const r = await pool.query('SELECT valor FROM configuracion WHERE clave = $1', [clave]);
  if (!r.rows.length || r.rows[0].valor == null) return CLAVES[clave].porDefecto;
  try {
    return CLAVES[clave].validar(JSON.parse(r.rows[0].valor));
  } catch (e) {
    return CLAVES[clave].porDefecto;
  }
};

const claveValida = (req, res, next) => {
  if (!Object.prototype.hasOwnProperty.call(CLAVES, req.params.clave)) {
    return res.status(404).json({ success: false, message: 'Ajuste no encontrado' });
  }
  next();
};

router.get('/:clave', claveValida, async (req, res) => {
  try {
    res.json({ success: true, data: await leer(req.params.clave) });
  } catch (error) {
    console.error('Error leyendo configuración:', error.message);
    res.status(500).json({ success: false, message: 'No se pudo leer la configuración' });
  }
});

// Guardar: permiso de editar usuarios y roles (la pantalla de Configuración)
router.put('/:clave', claveValida, requireModule('usuarios'), async (req, res) => {
  const { clave } = req.params;
  let valor;
  try {
    valor = CLAVES[clave].validar(req.body);
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
  const texto = JSON.stringify(valor);
  if (texto.length > 500) return res.status(400).json({ success: false, message: 'Demasiados datos' });
  try {
    await pool.query(
      `INSERT INTO configuracion (clave, valor, tipo, descripcion, updated_at)
       VALUES ($1, $2, 'json', $3, NOW())
       ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, tipo = 'json', updated_at = NOW()`,
      [clave, texto, CLAVES[clave].descripcion]
    );
    res.json({ success: true, data: valor });
  } catch (error) {
    console.error('Error guardando configuración:', error.message);
    res.status(500).json({ success: false, message: 'No se pudo guardar la configuración' });
  }
});

module.exports = router;
