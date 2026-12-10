const express = require('express');
const controller = require('../controllers/hospitalizacionesController');
const { authMiddleware, requireRole, requireModule } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

router.get('/habitaciones', (req, res) => controller.getHabitaciones(req, res));
router.get('/ingresos', (req, res) => controller.getIngresos(req, res));
// Ingresar paciente: desde Hospitalización o desde la Agenda (paciente que viene de COEX)
const ingresar = requireModule({ ver: ['hospitalizaciones', 'agenda'], editar: ['hospitalizaciones', 'agenda'] });
router.get('/preparar/:pacienteId', ingresar, (req, res) => controller.prepararIngreso(req, res));
router.post('/ingresos', ingresar, (req, res) => controller.createIngreso(req, res));
router.post('/traslados', (req, res) => controller.transferir(req, res));
router.post('/egresos', (req, res) => controller.egresar(req, res));
router.delete('/ingresos/:id', requireRole('admin'), (req, res) => controller.eliminarIngreso(req, res));

module.exports = router;