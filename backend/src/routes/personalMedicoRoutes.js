const personalMedicoController = require('../controllers/personalMedicoController');
const crearRutasPersonal = require('./personalRoutes');
const { requireModule } = require('../middleware/auth');

module.exports = crearRutasPersonal(personalMedicoController, {
  modulo: 'personal',
  extra: router => {
    router.get('/especialidades', personalMedicoController.getEspecialidades);
    // Horario de atención por día: lo configura quien maneja la Agenda o Personal
    router.put('/:id/horario', requireModule({ editar: ['agenda', 'personal'] }), personalMedicoController.setHorario);
  }
});
