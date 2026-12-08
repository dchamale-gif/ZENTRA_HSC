// ============================================
// HORARIO DE ATENCIÓN POR DÍA
// { lunes: [{ inicio: '07:00', fin: '15:00' }], miercoles: [{ inicio: '14:00', fin: '17:00' }], ... }
// Solo se guardan los días que tienen turnos; cada día admite varios turnos sin traslape.
// ============================================

const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const NOMBRES = {
  lunes: 'lunes', martes: 'martes', miercoles: 'miércoles', jueves: 'jueves',
  viernes: 'viernes', sabado: 'sábado', domingo: 'domingo'
};
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_TURNOS = 4;

const errorHorario = (message) => Object.assign(new Error(message), { status: 400 });

/** Devuelve el horario limpio y ordenado o lanza un error 400 con el motivo. */
const normalizar = (horario) => {
  if (!horario || typeof horario !== 'object' || Array.isArray(horario)) throw errorHorario('El horario no es válido');
  const extra = Object.keys(horario).find(dia => !DIAS.includes(dia));
  if (extra) throw errorHorario(`Día no válido en el horario: ${extra}`);

  const limpio = {};
  DIAS.forEach(dia => {
    const turnos = horario[dia];
    if (turnos === undefined || turnos === null) return;
    if (!Array.isArray(turnos)) throw errorHorario(`Los turnos del ${NOMBRES[dia]} no son válidos`);
    if (turnos.length > MAX_TURNOS) throw errorHorario(`El ${NOMBRES[dia]} admite hasta ${MAX_TURNOS} turnos`);

    const lista = turnos.map(t => ({ inicio: String(t?.inicio || '').slice(0, 5), fin: String(t?.fin || '').slice(0, 5) }));
    lista.forEach(t => {
      if (!HORA.test(t.inicio) || !HORA.test(t.fin)) throw errorHorario(`Revise las horas del ${NOMBRES[dia]}`);
      if (t.fin <= t.inicio) throw errorHorario(`El ${NOMBRES[dia]}: la hora de fin (${t.fin}) debe ser posterior a la de inicio (${t.inicio})`);
    });
    lista.sort((a, b) => a.inicio.localeCompare(b.inicio));
    lista.forEach((t, i) => {
      if (i > 0 && t.inicio < lista[i - 1].fin) {
        throw errorHorario(`El ${NOMBRES[dia]}: los turnos ${lista[i - 1].inicio}–${lista[i - 1].fin} y ${t.inicio}–${t.fin} se traslapan`);
      }
    });
    if (lista.length) limpio[dia] = lista;
  });

  if (!Object.keys(limpio).length) throw errorHorario('Indique al menos un día con horario de atención');
  return limpio;
};

/** Días con turno, hora más temprana y más tardía: lo que guardan dias_disponibles y horario_inicio/fin. */
const resumen = (horario) => {
  const dias = DIAS.filter(dia => horario[dia]?.length);
  const turnos = dias.flatMap(dia => horario[dia]);
  return {
    dias,
    inicio: turnos.reduce((min, t) => (t.inicio < min ? t.inicio : min), '23:59'),
    fin: turnos.reduce((max, t) => (t.fin > max ? t.fin : max), '00:00')
  };
};

module.exports = { DIAS, normalizar, resumen };
