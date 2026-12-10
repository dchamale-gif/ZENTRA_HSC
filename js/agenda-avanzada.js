// ============================================
// MÓDULO DE AGENDA AVANZADA CON RESTRICCIONES
// ============================================

const AgendaAvanzadaModule = {
    state: {
        citas: [],
        doctores: [],
        especialidades: [],
        bloqueoPersonal: [], // Vacaciones, permisos, etc.
        horariosDoctores: {}, // { doctorId: { lunes: ['08:00-17:00'], ... } }
        restriccionesDoctor: {}, // { doctorId: { duracionCita: 30, maxPacientePorDia: 8, ... } }
        condicionesDoctor: [], // Condiciones médicas, especialidades secundarias
        horariosDisponibles: {}, // Cache de horas disponibles por doctor/fecha
        currentDate: new Date(),
        selectedDate: null,
        filterDoctor: '',
        filterSpecialty: '',
        filterEstado: '',
        busqueda: '',
        busquedaPacienteCampo: 'todo'
    },

    DIAS_SEMANA: ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'],
    DIAS_ORDEN: ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'],
    DIA_NOMBRE: { lunes: 'Lunes', martes: 'Martes', miercoles: 'Miércoles', jueves: 'Jueves', viernes: 'Viernes', sabado: 'Sábado', domingo: 'Domingo' },
    DIA_PLURAL: { lunes: 'lunes', martes: 'martes', miercoles: 'miércoles', jueves: 'jueves', viernes: 'viernes', sabado: 'sábados', domingo: 'domingos' },
    DIA_CORTO: { lunes: 'Lun', martes: 'Mar', miercoles: 'Mié', jueves: 'Jue', viernes: 'Vie', sabado: 'Sáb', domingo: 'Dom' },

    // Colores asignados a cada doctor según su posición
    PALETA_DOCTORES: [
        ['#0f766e', '#e6f4f2'], ['#1d4ed8', '#e8efff'], ['#b45309', '#fff4e5'],
        ['#7c3aed', '#f1eafe'], ['#be123c', '#fdeaf0'], ['#0e7490', '#e6f3f7'],
        ['#15803d', '#e8f5ec'], ['#9333ea', '#f5ebfe'], ['#c2410c', '#fdeee6']
    ],

    // 'YYYY-MM-DD' como fecha local (new Date('YYYY-MM-DD') usa UTC y en
    // Guatemala, UTC-6, cae en el día anterior)
    parseFechaLocal(dateStr) {
        const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
        return new Date(y, m - 1, d);
    },

    diaSemana(dateStr) {
        return this.DIAS_SEMANA[this.parseFechaLocal(dateStr).getDay()];
    },

    fechaISO(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    },

    escapeHTML(valor) {
        return String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    getApiBase() {
        const apiHost = (authManager?.apiBaseUrl || 'http://178.128.72.110:3011').replace(/\/$/, '');
        return apiHost.endsWith('/api') ? apiHost : `${apiHost}/api`;
    },

    getDoctor(doctorId) {
        return this.state.doctores.find(d => String(d.id) === String(doctorId));
    },

    // ========== HORARIO DE ATENCIÓN ==========
    // horariosLaborales: { lunes: [{ inicio: '07:00', fin: '15:00' }], miercoles: [...], martes: [] ... }

    aMinutos(hora) {
        const [h, m] = String(hora).split(':').map(Number);
        return h * 60 + m;
    },

    aHora(minutos) {
        return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
    },

    turnosDelDia(doctor, dateStr) {
        return doctor?.horariosLaborales?.[this.diaSemana(dateStr)] || [];
    },

    textoTurnos(turnos) {
        return turnos.map(t => `${t.inicio}–${t.fin}`).join(' y ');
    },

    // "Lun 07:00–15:00 · Mié, Jue 14:00–17:00": días con el mismo horario van juntos
    textoHorario(horarios) {
        const grupos = [];
        this.DIAS_ORDEN.forEach(dia => {
            const turnos = horarios?.[dia] || [];
            if (!turnos.length) return;
            const texto = this.textoTurnos(turnos);
            const grupo = grupos.find(g => g.texto === texto);
            if (grupo) grupo.dias.push(dia);
            else grupos.push({ texto, dias: [dia] });
        });
        return grupos.map(g => `${g.dias.map(d => this.DIA_CORTO[d]).join(', ')} ${g.texto}`).join(' · ') || 'Sin horario de atención';
    },

    // Inicializar
    init() {
        this.setupEventListeners();
        this.loadData();
        this.loadFilters();
        this.renderCalendar();
        console.log('✓ Módulo de Agenda Avanzada inicializado');
    },

    // Event listeners
    setupEventListeners() {
        const newAppointmentBtn = document.getElementById('addAppointmentBtn');
        if (newAppointmentBtn) {
            newAppointmentBtn.addEventListener('click', () => this.openAppointmentModal());
        }

        const prevMonthBtn = document.getElementById('prevMonthBtn');
        if (prevMonthBtn) {
            prevMonthBtn.addEventListener('click', () => this.previousMonth());
        }

        const nextMonthBtn = document.getElementById('nextMonthBtn');
        if (nextMonthBtn) {
            nextMonthBtn.addEventListener('click', () => this.nextMonth());
        }
        
        // Búsqueda de pacientes en modal
        const patientSearch = document.getElementById('patientSearch');
        if (patientSearch) {
            patientSearch.addEventListener('input', (e) => this.handlePatientSearch(e.target.value));
            patientSearch.addEventListener('blur', () => {
                setTimeout(() => {
                    const suggestions = document.getElementById('patientSuggestions');
                    if (suggestions) suggestions.style.display = 'none';
                }, 200);
            });
        }
        
        // Botón crear paciente rápido
        const createPatientBtn = document.getElementById('createPatientQuickBtn');
        if (createPatientBtn) {
            createPatientBtn.addEventListener('click', () => this.createPatientQuick());
        }

        const doctorFilter = document.getElementById('doctorFilter');
        if (doctorFilter) {
            doctorFilter.addEventListener('change', (e) => {
                this.state.filterDoctor = e.target.value;
                this.aplicarFiltros();
            });
        }

        const specialtyFilter = document.getElementById('specialtyFilter');
        if (specialtyFilter) {
            specialtyFilter.addEventListener('change', (e) => {
                this.state.filterSpecialty = e.target.value;
                this.loadDoctorFilter();
                this.aplicarFiltros();
            });
        }

        document.getElementById('estadoCitaFilter')?.addEventListener('change', (e) => {
            this.state.filterEstado = e.target.value;
            this.aplicarFiltros();
        });

        document.getElementById('agendaBusqueda')?.addEventListener('input', (e) => {
            this.state.busqueda = e.target.value;
            this.aplicarFiltros();
        });

        document.getElementById('agendaLimpiarFiltros')?.addEventListener('click', () => this.limpiarFiltros());

        document.getElementById('patientSearchField')?.addEventListener('change', (e) => {
            this.state.busquedaPacienteCampo = e.target.value;
            const term = document.getElementById('patientSearch')?.value || '';
            if (term.trim()) this.handlePatientSearch(term);
        });

        // Cuando cambia la especialidad en el formulario, actualizar doctores
        const appointmentSpecialty = document.getElementById('appointmentSpecialty');
        if (appointmentSpecialty) {
            appointmentSpecialty.addEventListener('change', () => {
                this.updateDoctorsBySpecialty();
            });
        }

        // Cuando cambia el doctor, actualizar horas disponibles
        const appointmentDoctor = document.getElementById('appointmentDoctor');
        if (appointmentDoctor) {
            appointmentDoctor.addEventListener('change', () => {
                this.syncSpecialtyFromDoctor();
                this.updateAvailableHours();
            });
        }

        // Cuando cambia la fecha, actualizar horas disponibles
        const appointmentDate = document.getElementById('appointmentDate');
        if (appointmentDate) {
            appointmentDate.addEventListener('change', () => {
                this.updateAvailableHours();
            });
        }
    },

    // Cargar datos iniciales
    loadData() {
        const savedBloqueos = localStorage.getItem('agendaBloqueos');
        const savedRestricciones = localStorage.getItem('agendaRestricciones');
        const savedCitas = localStorage.getItem('agendaCitas');

        if (savedBloqueos) this.state.bloqueoPersonal = JSON.parse(savedBloqueos);
        if (savedRestricciones) this.state.restriccionesDoctor = JSON.parse(savedRestricciones);
        if (savedCitas) this.state.citas = JSON.parse(savedCitas);

        // Doctores y especialidades salen del módulo Personal Médico
        this.loadDoctoresDesdeStorage();
        this.initDefaultRestricciones();
        this.loadDoctoresReales().then(() => this.loadCitasFromAPI());
    },

    // Convierte un registro de Personal Médico al formato que usa la agenda
    mapPersonalADoctor(personal, index) {
        const [color, bgColor] = this.PALETA_DOCTORES[index % this.PALETA_DOCTORES.length];
        const dias = personal.dias_disponibles ?? personal.diasDisponibles ?? [];
        const inicio = String(personal.horario_inicio ?? personal.horarioInicio ?? '08:00').slice(0, 5);
        const fin = String(personal.horario_fin ?? personal.horarioFin ?? '16:00').slice(0, 5);
        // Horario por día (Agenda > Administración); sin él, el mismo horario todos los días laborales
        const semanal = personal.horario_semanal ?? personal.horarioSemanal ?? null;
        const horariosLaborales = {};
        this.DIAS_SEMANA.forEach(dia => {
            horariosLaborales[dia] = semanal
                ? (Array.isArray(semanal[dia]) ? semanal[dia] : [])
                    .map(t => ({ inicio: String(t.inicio).slice(0, 5), fin: String(t.fin).slice(0, 5) }))
                : (dias.includes(dia) ? [{ inicio, fin }] : []);
        });

        const nombre = [personal.nombre, personal.apellido_paterno ?? personal.apellidoPaterno, personal.apellido_materno ?? personal.apellidoMaterno]
            .filter(Boolean).join(' ');

        return {
            id: String(personal.id),
            nombre,
            especialidad: personal.especialidad || '',
            especialidadId: Number(personal.especialidad_id ?? personal.especialidadId) || 0,
            // Principal y, si tiene, la segunda especialidad
            especialidades: [
                { id: Number(personal.especialidad_id ?? personal.especialidadId) || 0, nombre: personal.especialidad || '' },
                { id: Number(personal.especialidad_secundaria_id ?? personal.especialidadSecundariaId) || 0, nombre: personal.especialidad_secundaria ?? personal.especialidadSecundaria ?? '' }
            ].filter(e => e.id),
            numeroColegiado: personal.numero_colegiado ?? personal.numeroColegiado ?? '',
            email: personal.email || '',
            telefono: personal.telefono || '',
            estado: personal.estado || 'activo',
            color,
            bgColor,
            horariosLaborales,
            horarioPorDia: Boolean(semanal),
            horarioTexto: this.textoHorario(horariosLaborales)
        };
    },

    setDoctores(personal, especialidades = []) {
        this.state.doctores = personal.map((p, i) => this.mapPersonalADoctor(p, i));

        const porId = new Map();
        especialidades.forEach(e => porId.set(Number(e.id), e.nombre));
        // Incluir especialidades de los doctores aunque el catálogo no cargue
        this.state.doctores.forEach(d => {
            d.especialidades.forEach(e => {
                if (!porId.has(e.id)) porId.set(e.id, e.nombre);
            });
        });
        this.state.especialidades = [...porId.entries()]
            .map(([id, nombre]) => ({ id, nombre }))
            .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

        this.initDefaultRestricciones();
        this.loadFilters();
        this.renderCalendar();
    },

    // Respaldo: lo último que guardó el módulo Personal Médico en este navegador
    loadDoctoresDesdeStorage() {
        try {
            const personal = JSON.parse(localStorage.getItem('personalMedico') || '[]');
            this.setDoctores(Array.isArray(personal) ? personal : []);
        } catch (error) {
            this.setDoctores([]);
        }
    },

    async loadDoctoresReales() {
        const token = authManager?.getToken?.();
        if (!token) return;

        try {
            const headers = { Authorization: `Bearer ${token}` };
            const [personalRes, especialidadesRes] = await Promise.all([
                fetch(`${this.getApiBase()}/personal-medico`, { headers }),
                fetch(`${this.getApiBase()}/personal-medico/especialidades`, { headers })
            ]);
            if (!personalRes.ok) throw new Error(`Personal médico respondió ${personalRes.status}`);

            const personalData = await personalRes.json();
            const especialidadesData = especialidadesRes.ok ? await especialidadesRes.json() : {};
            this.setDoctores(personalData.personal || [], especialidadesData.especialidades || []);
        } catch (error) {
            console.warn('No se pudo cargar el personal médico; se usa el respaldo local:', error);
        }
    },

    // Cargar citas desde API
    async loadCitasFromAPI() {
        const token = authManager?.getToken?.();
        const apiHost = authManager?.apiBaseUrl || 'http://178.128.72.110:3011';
        const apiBase = apiHost.endsWith('/api') ? apiHost : `${apiHost}/api`;

        if (!token) {
            console.warn('No hay token, se conserva la agenda local');
            return;
        }

        try {
            const response = await fetch(`${apiBase}/appointments`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const result = await response.json();
            if (!response.ok || !result.success || !Array.isArray(result.data)) {
                throw new Error(result.error || result.message || 'Respuesta inválida de la API');
            }

            const localById = new Map(this.state.citas.map(cita => [String(cita.id), cita]));
            this.state.citas = result.data.map(cita => this.mapCitaFromAPI(cita, localById.get(String(cita.id))));
            this.saveCitasToStorage();
            this.renderCalendar();
        } catch (error) {
            console.warn('No se pudo cargar la agenda desde la API; se conserva el respaldo local:', error);
        }
    },

    mapCitaFromAPI(cita, local = {}) {
        const personalId = cita.personal_medico_id ?? cita.personalMedicoId;
        const userDoctorId = cita.doctor_id ?? cita.doctorId;
        // Citas antiguas (sin personal médico) quedan ligadas al usuario que las registró
        const doctorId = personalId ? String(personalId) : (userDoctorId ? `user-${userDoctorId}` : (local.doctorId || ''));
        const doctor = this.getDoctor(doctorId);
        const rawStatus = String(cita.estado || 'pendiente').toLowerCase();
        const statuses = {
            pendiente: 'Pendiente',
            confirmada: 'Confirmada',
            activo: 'Confirmada',
            cancelada: 'Cancelada',
            atendida: 'Atendida'
        };
        const status = statuses[rawStatus] || 'Pendiente';

        return {
            ...local,
            id: cita.id,
            pacienteId: cita.paciente_id || cita.pacienteId,
            paciente: cita.paciente_nombre
                ? `${cita.paciente_nombre} ${cita.apellido_paterno || ''}`.trim()
                : (cita.pacienteNombre || local.paciente || 'Paciente'),
            email: cita.email || local.email || '',
            telefono: cita.telefono || local.telefono || '',
            doctorId,
            doctorNombre: cita.doctor_nombre || cita.doctorNombre || doctor?.nombre || local.doctorNombre,
            doctorColor: doctor?.color || local.doctorColor,
            doctorBgColor: doctor?.bgColor || local.doctorBgColor,
            especialidad: cita.especialidad || doctor?.especialidad || local.especialidad || 'Sin especialidad',
            especialidadId: Number(cita.especialidad_id) || doctor?.especialidadId || local.especialidadId || 0,
            fecha: String(cita.fecha).slice(0, 10),
            hora: String(cita.hora).slice(0, 5),
            condiciones: cita.diagnostico || local.condiciones || '',
            notas: cita.observaciones || local.notas || '',
            estado: status,
            confirmada: status === 'Confirmada',
            // Salida y cobro de la consulta
            fechaSalida: cita.fecha_salida || null,
            ventaId: cita.venta_id || null,
            ventaNumero: cita.numero_venta || null,
            ventaTotal: cita.venta_total != null ? Number(cita.venta_total) : null,
            // Ingreso a hospitalización hecho desde esta cita
            hospitalizacionId: cita.hospitalizacion_id || null,
            hospitalizacionEstado: cita.hospitalizacion_estado || null,
            // Cancelación con motivo
            motivoCancelacion: cita.motivo_cancelacion || null,
            canceladaEn: cita.cancelada_en || null,
            canceladaPor: cita.cancelada_por || null
        };
    },

    // Inicializar restricciones por defecto
    initDefaultRestricciones() {
        this.state.doctores.forEach(doc => {
            if (!this.state.restriccionesDoctor[doc.id]) {
                this.state.restriccionesDoctor[doc.id] = {
                    duracionCitaMinutos: 30,
                    maxPacientesPorDia: 8,
                    tiempoEntreRecitasMinutos: 10,
                    permitirTraslapoPaciente: false,
                    diasAnticipacionMínima: 0
                };
            }
        });
    },

    // Opciones de doctor agrupadas por especialidad
    doctorOptionsHTML(doctores) {
        const grupos = new Map();
        doctores.forEach(d => {
            const clave = d.especialidad || 'Sin especialidad';
            if (!grupos.has(clave)) grupos.set(clave, []);
            grupos.get(clave).push(d);
        });
        return [...grupos.entries()]
            .sort(([a], [b]) => a.localeCompare(b, 'es'))
            .map(([especialidad, lista]) => `<optgroup label="${this.escapeHTML(especialidad)}">${
                lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
                    .map(d => `<option value="${this.escapeHTML(d.id)}">${this.escapeHTML(d.nombre)}</option>`).join('')
            }</optgroup>`).join('');
    },

    doctoresActivos(especialidadId = '') {
        return this.state.doctores.filter(d =>
            d.estado === 'activo' && (!especialidadId || this.tieneEspecialidad(d, especialidadId))
        );
    },

    tieneEspecialidad(doctor, especialidadId) {
        return (doctor?.especialidades || []).some(e => String(e.id) === String(especialidadId));
    },

    textoEspecialidades(doctor) {
        return (doctor?.especialidades || []).map(e => e.nombre).filter(Boolean).join(' / ') || doctor?.especialidad || '';
    },

    // Especialidad en que se atiende la cita: la elegida si el doctor la tiene; si no, la principal del doctor
    especialidadDeCita(doctor, elegida) {
        if (elegida && this.tieneEspecialidad(doctor, elegida)) return Number(elegida);
        return doctor?.especialidadId || Number(elegida) || 0;
    },

    loadDoctorFilter() {
        const doctorSelect = document.getElementById('doctorFilter');
        if (!doctorSelect) return;
        const doctores = this.doctoresActivos(this.state.filterSpecialty);
        doctorSelect.innerHTML = `<option value="">Todos los doctores (${doctores.length})</option>` + this.doctorOptionsHTML(doctores);
        if (doctores.some(d => d.id === this.state.filterDoctor)) {
            doctorSelect.value = this.state.filterDoctor;
        } else {
            this.state.filterDoctor = '';
        }
    },

    // Cargar filtros
    loadFilters() {
        const especialidadesOptions = this.state.especialidades
            .map(e => `<option value="${e.id}">${this.escapeHTML(e.nombre)}</option>`).join('');

        const specialtySelect = document.getElementById('specialtyFilter');
        if (specialtySelect) {
            specialtySelect.innerHTML = '<option value="">Todas las especialidades</option>' + especialidadesOptions;
            specialtySelect.value = this.state.filterSpecialty;
        }
        this.loadDoctorFilter();

        const appointmentSpecialty = document.getElementById('appointmentSpecialty');
        if (appointmentSpecialty) {
            const actual = appointmentSpecialty.value;
            appointmentSpecialty.innerHTML = '<option value="">Todas las especialidades</option>' + especialidadesOptions;
            appointmentSpecialty.value = actual;
        }
        this.updateDoctorsBySpecialty();
    },

    // Lista de doctores del formulario, filtrada por especialidad si se eligió una
    updateDoctorsBySpecialty() {
        const specialtySelect = document.getElementById('appointmentSpecialty');
        const doctorSelect = document.getElementById('appointmentDoctor');
        if (!specialtySelect || !doctorSelect) return;

        const actual = doctorSelect.value;
        const doctores = this.doctoresActivos(specialtySelect.value);

        if (this.state.doctores.length === 0) {
            doctorSelect.innerHTML = '<option value="">No hay personal médico registrado</option>';
        } else if (doctores.length === 0) {
            doctorSelect.innerHTML = '<option value="">No hay doctores activos en esta especialidad</option>';
        } else {
            doctorSelect.innerHTML = `<option value="">Selecciona doctor (${doctores.length})...</option>` + this.doctorOptionsHTML(doctores);
        }

        doctorSelect.value = doctores.some(d => d.id === actual) ? actual : '';
        this.renderDoctorInfo();
        this.updateAvailableHours();
    },

    // Al elegir doctor, mostrar su especialidad y horario
    syncSpecialtyFromDoctor() {
        const doctor = this.getDoctor(document.getElementById('appointmentDoctor')?.value);
        const specialtySelect = document.getElementById('appointmentSpecialty');
        // Si la especialidad elegida no es del doctor (o no hay y el doctor tiene dos), queda su principal
        if (doctor && specialtySelect && !this.tieneEspecialidad(doctor, specialtySelect.value)
            && (specialtySelect.value || doctor.especialidades.length > 1)) {
            specialtySelect.value = String(doctor.especialidadId);
        }
        this.renderDoctorInfo();
    },

    renderDoctorInfo() {
        const info = document.getElementById('appointmentDoctorInfo');
        if (!info) return;
        const doctor = this.getDoctor(document.getElementById('appointmentDoctor')?.value);
        if (!doctor) {
            info.innerHTML = this.state.doctores.length === 0
                ? 'Registra doctores en <a href="#" onclick="event.preventDefault(); AgendaAvanzadaModule.irAPersonalMedico()">Personal Médico</a> para poder agendar.'
                : '';
            return;
        }
        info.innerHTML = `<i class="fas fa-stethoscope" aria-hidden="true"></i> ${this.escapeHTML(this.textoEspecialidades(doctor) || 'Sin especialidad')}
            · <i class="fas fa-clock" aria-hidden="true"></i> ${this.escapeHTML(doctor.horarioTexto)}
            ${doctor.numeroColegiado ? `· Col. ${this.escapeHTML(doctor.numeroColegiado)}` : ''}`;
    },

    irAPersonalMedico() {
        document.querySelectorAll('#appointmentModal, #agendaManagementModal, #doctorModal').forEach(m => { m.style.display = 'none'; });
        navigateToPage('personal');
    },

    // Actualizar horas disponibles
    updateAvailableHours() {
        const doctorSelect = document.getElementById('appointmentDoctor');
        const dateInput = document.getElementById('appointmentDate');
        const hoursSelect = document.getElementById('appointmentTime');

        if (!doctorSelect || !dateInput || !hoursSelect) return;

        const doctorId = doctorSelect.value;
        const dateStr = dateInput.value;

        if (!doctorId || !dateStr) {
            hoursSelect.innerHTML = '<option value="">Selecciona doctor y fecha...</option>';
            return;
        }

        const editingId = document.getElementById('appointmentModal')?.dataset.editingAppointmentId;
        const availableHours = this.getAvailableHours(doctorId, dateStr, editingId);
        const actual = hoursSelect.value;

        if (availableHours.length === 0) {
            const doctor = this.getDoctor(doctorId);
            const motivo = doctor && !this.turnosDelDia(doctor, dateStr).length
                ? `No atiende los ${this.DIA_PLURAL[this.diaSemana(dateStr)]}`
                : 'No hay horas disponibles';
            hoursSelect.innerHTML = `<option value="">${motivo}</option>`;
            return;
        }

        hoursSelect.innerHTML = '<option value="">Selecciona hora...</option>' + availableHours
            .map(hour => `<option value="${hour}">${hour}</option>`)
            .join('');
        if (availableHours.includes(actual)) hoursSelect.value = actual;
    },

    // Obtener horas disponibles para un doctor en una fecha
    getAvailableHours(doctorId, dateStr, excludedAppointmentId = null) {
        const doctor = this.getDoctor(doctorId);
        if (!doctor) return [];

        // Turnos de ese día de la semana (vacío si no atiende)
        const turnos = this.turnosDelDia(doctor, dateStr);
        if (!turnos.length) return [];

        // Verificar si hay bloqueo de personal
        const enBloqueo = this.state.bloqueoPersonal.some(bloqueo =>
            String(bloqueo.doctorId) === String(doctorId) &&
            this.isFechaEnRango(dateStr, bloqueo.fechaInicio, bloqueo.fechaFin)
        );

        if (enBloqueo) {
            return [];
        }

        const restricciones = this.state.restriccionesDoctor[doctorId];
        const duracion = restricciones?.duracionCitaMinutos || 30;

        // Horas de cada turno, sin las que ya tienen cita
        const horas = [];
        turnos.forEach(turno => {
            for (let minuto = this.aMinutos(turno.inicio); minuto < this.aMinutos(turno.fin); minuto += duracion) {
                const timeStr = this.aHora(minuto);
                const citaExistente = this.state.citas.some(cita =>
                    String(cita.id) !== String(excludedAppointmentId) &&
                    String(cita.doctorId) === String(doctorId) &&
                    cita.fecha === dateStr &&
                    cita.hora === timeStr &&
                    cita.estado !== 'Cancelada'
                );
                if (!citaExistente) horas.push(timeStr);
            }
        });

        return horas;
    },

    // Verificar si una fecha está en un rango
    isFechaEnRango(fecha, fechaInicio, fechaFin) {
        const f = this.parseFechaLocal(fecha);
        const fi = this.parseFechaLocal(fechaInicio);
        const ff = this.parseFechaLocal(fechaFin);
        return f >= fi && f <= ff;
    },

    // Renderizar calendario
    renderCalendar() {
        const year = this.state.currentDate.getFullYear();
        const month = this.state.currentDate.getMonth();

        const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                           'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        const monthYearEl = document.getElementById('currentMonthYear');
        if (monthYearEl) {
            monthYearEl.textContent = `${monthNames[month]} ${year}`;
        }

        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const daysInPrevMonth = new Date(year, month, 0).getDate();

        const calendarDays = document.getElementById('calendarDays');
        if (!calendarDays) return;
        calendarDays.innerHTML = '';

        // Días del mes anterior
        for (let i = (firstDay === 0 ? 6 : firstDay - 1); i > 0; i--) {
            const day = daysInPrevMonth - i + 1;
            const dayDiv = document.createElement('div');
            dayDiv.className = 'calendar-day other-month';
            dayDiv.textContent = day;
            calendarDays.appendChild(dayDiv);
        }

        // Días del mes actual
        const today = new Date();
        for (let day = 1; day <= daysInMonth; day++) {
            const date = new Date(year, month, day);
            const dateStr = this.fechaISO(date);
            const dayDiv = document.createElement('div');
            dayDiv.className = 'calendar-day current-month';

            if (date.toDateString() === today.toDateString()) {
                dayDiv.classList.add('today');
            }

            if (this.state.selectedDate === dateStr) {
                dayDiv.classList.add('selected');
            }

            const appointments = this.getAppointmentsForDate(dateStr);
            if (appointments.length > 0) {
                dayDiv.classList.add('has-appointments');
            }

            dayDiv.innerHTML = `
                <div class="day-number">${day}</div>
                ${appointments.length > 0 ? `<div class="appointment-indicator">${appointments.length}</div>` : ''}
            `;

            dayDiv.addEventListener('click', () => {
                this.state.selectedDate = dateStr;
                this.renderCalendar();
                this.displayAppointmentsForDate(dateStr);
            });

            calendarDays.appendChild(dayDiv);
        }

        // Días del próximo mes
        const remainingDays = 42 - (calendarDays.children.length);
        for (let day = 1; day <= remainingDays; day++) {
            const dayDiv = document.createElement('div');
            dayDiv.className = 'calendar-day other-month';
            dayDiv.textContent = day;
            calendarDays.appendChild(dayDiv);
        }
    },

    // Obtener citas para una fecha
    normalizarTexto(valor) {
        return String(valor ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    },

    // Aplica doctor, especialidad, estado y búsqueda de paciente
    citaCoincideFiltros(cita) {
        const { filterDoctor, filterSpecialty, filterEstado, busqueda } = this.state;
        if (filterDoctor && String(cita.doctorId) !== String(filterDoctor)) return false;
        if (filterSpecialty) {
            const especialidadId = cita.especialidadId || this.getDoctor(cita.doctorId)?.especialidadId;
            if (String(especialidadId) !== String(filterSpecialty)) return false;
        }
        if (filterEstado) {
            if (cita.estado !== filterEstado) return false;
        } else if (cita.estado === 'Cancelada') {
            return false;
        }
        if (busqueda.trim()) {
            const termino = this.normalizarTexto(busqueda.trim());
            const paciente = this.getPacienteDeCita(cita);
            const texto = this.normalizarTexto([
                cita.paciente, cita.telefono, cita.email, cita.condiciones,
                paciente?.dpi, paciente?.telefono
            ].join(' '));
            if (!texto.includes(termino)) return false;
        }
        return true;
    },

    getPacienteDeCita(cita) {
        const pacientes = (typeof PacientesModule !== 'undefined' && PacientesModule.state?.pacientes) || [];
        return pacientes.find(p => String(p.id) === String(cita.pacienteId));
    },

    getAppointmentsForDate(dateStr) {
        return this.state.citas.filter(cita => cita.fecha === dateStr && this.citaCoincideFiltros(cita));
    },

    hayFiltrosActivos() {
        const { filterDoctor, filterSpecialty, filterEstado, busqueda } = this.state;
        return Boolean(filterDoctor || filterSpecialty || filterEstado || busqueda.trim());
    },

    aplicarFiltros() {
        this.renderCalendar();
        if (this.state.selectedDate) this.displayAppointmentsForDate(this.state.selectedDate);
        this.renderResultadosBusqueda();
    },

    limpiarFiltros() {
        Object.assign(this.state, { filterDoctor: '', filterSpecialty: '', filterEstado: '', busqueda: '' });
        ['agendaBusqueda', 'specialtyFilter', 'estadoCitaFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        this.loadDoctorFilter();
        this.aplicarFiltros();
    },

    // Lista de citas que coinciden con los filtros (próximas primero)
    renderResultadosBusqueda() {
        const panel = document.getElementById('agendaResultados');
        const limpiar = document.getElementById('agendaLimpiarFiltros');
        if (limpiar) limpiar.hidden = !this.hayFiltrosActivos();
        if (!panel) return;

        if (!this.hayFiltrosActivos()) {
            panel.hidden = true;
            panel.innerHTML = '';
            return;
        }

        const hoy = this.fechaISO(new Date());
        const citas = this.state.citas.filter(c => this.citaCoincideFiltros(c));
        const proximas = citas.filter(c => c.fecha >= hoy).sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
        const pasadas = citas.filter(c => c.fecha < hoy).sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
        const lista = [...proximas, ...pasadas].slice(0, 30);

        panel.hidden = false;
        if (lista.length === 0) {
            panel.innerHTML = '<p class="agenda-resultados-vacio">No hay citas con estos filtros.</p>';
            return;
        }

        panel.innerHTML = `
            <p class="agenda-resultados-titulo">${citas.length} cita${citas.length === 1 ? '' : 's'} encontrada${citas.length === 1 ? '' : 's'}${citas.length > lista.length ? ` · mostrando ${lista.length}` : ''}</p>
            <ul class="agenda-resultados-lista">
                ${lista.map(c => {
                    const doctor = this.getDoctor(c.doctorId);
                    return `<li><button type="button" class="agenda-resultado ${c.fecha < hoy ? 'pasada' : ''}" onclick="AgendaAvanzadaModule.irAFecha('${c.fecha}')">
                        <span class="agenda-resultado-fecha">${formatFecha(c.fecha, { weekday: 'short', day: '2-digit', month: 'short' })} · ${this.escapeHTML(c.hora)}</span>
                        <span class="agenda-resultado-paciente">${this.escapeHTML(c.paciente)}</span>
                        <span class="agenda-resultado-doctor" style="color: ${doctor?.color || 'inherit'}">${this.escapeHTML(doctor?.nombre || c.doctorNombre || 'Doctor')}</span>
                        <span class="agenda-estado agenda-estado-${String(c.estado).toLowerCase()}">${this.escapeHTML(c.estado)}</span>
                    </button></li>`;
                }).join('')}
            </ul>`;
    },

    irAFecha(dateStr) {
        const fecha = this.parseFechaLocal(dateStr);
        this.state.currentDate = new Date(fecha.getFullYear(), fecha.getMonth(), 1);
        this.state.selectedDate = dateStr;
        this.renderCalendar();
        this.displayAppointmentsForDate(dateStr);
        document.getElementById('selectedDayAppointments')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },

    // Mostrar citas del día seleccionado
    displayAppointmentsForDate(dateStr) {
        const appointments = this.getAppointmentsForDate(dateStr);
        const container = document.getElementById('selectedDayAppointments');

        if (!container) return;

        if (appointments.length === 0) {
            container.innerHTML = '<p class="empty-message">No hay citas para este día</p>';
            return;
        }

        container.innerHTML = `
            <div class="date-header">${this.parseFechaLocal(dateStr).toLocaleDateString('es-GT', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            })}</div>
            ${appointments
                .sort((a, b) => a.hora.localeCompare(b.hora))
                .map(apt => {
                    const doctor = this.getDoctor(apt.doctorId);
                    const specialty = this.state.especialidades.find(e => e.id == (apt.especialidadId || doctor?.especialidadId));
                    const doctorColor = doctor?.color || '#666';
                    const doctorBgColor = doctor?.bgColor || '#f0f0f0';
                    const specialtyColor = specialty?.color || '#666';
                    const specialtyBgColor = specialty?.bgColor || '#f0f0f0';
                    
                    return `
                        <div class="appointment-card" style="border-left: 4px solid ${doctorColor}; background: linear-gradient(to right, ${doctorBgColor}, white);">
                            <div class="appointment-time" style="color: ${doctorColor}; font-weight: bold;">
                                <i class="fas fa-clock"></i> ${apt.hora}
                            </div>
                            <div class="appointment-details">
                                <p class="patient-name"><strong>${apt.paciente}</strong></p>
                                <p class="doctor-name" style="color: ${doctorColor};"><i class="fas fa-user-md"></i> ${doctor?.nombre || apt.doctorNombre || 'Doctor'}</p>
                                <p class="specialty" style="background: ${specialtyBgColor}; color: ${specialtyColor}; padding: 4px 8px; border-radius: 3px; display: inline-block; font-size: 12px;">
                                    <i class="fas fa-stethoscope"></i> ${apt.especialidad}
                                </p>
                                ${apt.condiciones ? `<p class="conditions"><i class="fas fa-heart"></i> ${apt.condiciones}</p>` : ''}
                                <span class="badge badge-${apt.estado.toLowerCase()}">${apt.estado}</span>
                                ${this.htmlCobro(apt)}
                                ${this.htmlCancelacion(apt)}
                            </div>
                            <div class="appointment-actions">
                                ${this.htmlAccionesSalida(apt)}
                                ${['Atendida', 'Cancelada'].includes(apt.estado) ? '' : `<button class="btn-icon" onclick="confirmAppointmentAction('${apt.id}')" title="Confirmar">
                                    <i class="fas fa-check"></i>
                                </button>`}
                                ${apt.estado === 'Cancelada' ? '' : `<button class="btn-icon" onclick="editAppointmentAction('${apt.id}')" title="Editar">
                                    <i class="fas fa-edit"></i>
                                </button>`}
                                ${['Atendida', 'Cancelada'].includes(apt.estado) ? '' : `<button class="btn-icon" onclick="cancelAppointmentAction('${apt.id}')" title="Cancelar con motivo">
                                    <i class="fas fa-times"></i>
                                </button>`}
                            </div>
                        </div>
                    `;
                }).join('')}
        `;
    },

    // ---------- Cancelación con motivo ----------
    MOTIVOS_CANCELACION: ['PACIENTE NO VINO', 'PACIENTE CANCELÓ', 'REPROGRAMADA', 'MÉDICO NO DISPONIBLE'],

    htmlCancelacion(apt) {
        if (apt.estado !== 'Cancelada' || !apt.motivoCancelacion) return '';
        const detalle = [apt.canceladaPor, apt.canceladaEn ? formatFechaHora(apt.canceladaEn) : ''].filter(Boolean).join(' · ');
        return `<p class="cita-motivo-cancelacion"><i class="fas fa-ban" aria-hidden="true"></i> ${this.escapeHTML(apt.motivoCancelacion)}${detalle ? ` <small>(${this.escapeHTML(detalle)})</small>` : ''}</p>`;
    },

    // Pide el motivo; la cita queda cancelada (no se borra)
    pedirMotivoCancelacion(cita) {
        return new Promise(resolve => {
            const regresar = document.activeElement;
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-dialog dialogo-sm" role="dialog" aria-modal="true" aria-labelledby="cancTitulo">
                    <div class="modal-header">
                        <h2 id="cancTitulo"><i class="fas fa-ban" aria-hidden="true"></i> Cancelar cita</h2>
                        <button type="button" class="close-btn" data-canc="cerrar" aria-label="Cerrar">&times;</button>
                    </div>
                    <form class="modal-body cita-cancelar" novalidate>
                        <p><strong>${this.escapeHTML(cita.paciente)}</strong> · ${this.escapeHTML(formatFecha(cita.fecha))} ${this.escapeHTML(cita.hora)}</p>
                        <fieldset>
                            <legend>Motivo de la cancelación</legend>
                            ${this.MOTIVOS_CANCELACION.map((m, i) => `<label><input type="radio" name="motivoCanc" value="${this.escapeHTML(m)}"${i === 0 ? ' checked' : ''}> ${this.escapeHTML(m.charAt(0) + m.slice(1).toLowerCase())}</label>`).join('')}
                            <label><input type="radio" name="motivoCanc" value="otro"> Otro</label>
                        </fieldset>
                        <div class="form-group">
                            <label for="cancDetalle">Detalle <span class="form-hint">(obligatorio si es "Otro")</span></label>
                            <textarea id="cancDetalle" class="form-input" rows="2" maxlength="400"></textarea>
                        </div>
                        <p class="pr-error" role="alert" hidden></p>
                        <div class="pr-pie">
                            <button type="button" class="btn btn-secondary" data-canc="cerrar">Volver</button>
                            <button type="submit" class="btn btn-danger"><i class="fas fa-ban" aria-hidden="true"></i> Cancelar cita</button>
                        </div>
                    </form>
                </div>`;
            document.body.appendChild(overlay);
            const terminar = (valor) => {
                overlay.remove();
                document.removeEventListener('keydown', alTeclear, true);
                regresar?.focus?.();
                resolve(valor);
            };
            const alTeclear = (e) => {
                if (e.key === 'Escape') { e.stopPropagation(); terminar(null); }
            };
            document.addEventListener('keydown', alTeclear, true);
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.closest('[data-canc="cerrar"]')) terminar(null);
            });
            const detalle = overlay.querySelector('#cancDetalle');
            detalle.addEventListener('input', () => {
                const mayus = detalle.value.toLocaleUpperCase('es');
                if (mayus !== detalle.value) {
                    const { selectionStart: a, selectionEnd: b } = detalle;
                    detalle.value = mayus;
                    try { detalle.setSelectionRange(a, b); } catch (err) { /* sin cursor */ }
                }
            });
            overlay.querySelector('form').addEventListener('submit', (e) => {
                e.preventDefault();
                const elegido = overlay.querySelector('input[name="motivoCanc"]:checked')?.value;
                const texto = detalle.value.trim().toLocaleUpperCase('es');
                const error = overlay.querySelector('.pr-error');
                if (elegido === 'otro' && !texto) {
                    error.textContent = 'Escriba el motivo.';
                    error.hidden = false;
                    detalle.focus();
                    return;
                }
                const base = elegido === 'otro' ? '' : elegido;
                terminar([base, texto].filter(Boolean).join(': '));
            });
            overlay.querySelector('input[name="motivoCanc"]').focus();
        });
    },

    // ---------- Salida y cobro de la consulta ----------
    htmlCobro(apt) {
        const ingreso = apt.hospitalizacionId
            ? `<span class="cita-cobro cita-ingresada"><i class="fas fa-bed" aria-hidden="true"></i> ${apt.hospitalizacionEstado === 'alta' ? 'Ingresó (ya con alta)' : 'Ingresado'}</span>`
            : '';
        return ingreso + this.htmlEstadoCobro(apt);
    },

    htmlEstadoCobro(apt) {
        if (apt.ventaId) {
            return `<span class="cita-cobro cita-cobrada" title="Venta ${this.escapeHTML(apt.ventaNumero || '')}"><i class="fas fa-circle-check" aria-hidden="true"></i> Cobrada${apt.ventaNumero ? ` · ${this.escapeHTML(apt.ventaNumero)}` : ''}${apt.ventaTotal != null ? ` · ${formatQ(apt.ventaTotal)}` : ''}</span>`;
        }
        if (apt.estado === 'Atendida') return '<span class="cita-cobro cita-por-cobrar"><i class="fas fa-clock" aria-hidden="true"></i> Por cobrar</span>';
        return '';
    },

    htmlAccionesSalida(apt) {
        return this.htmlAccionIngreso(apt) + this.htmlAccionCobro(apt);
    },

    // Ingresar a hospitalización al paciente que viene de esta consulta (COEX)
    htmlAccionIngreso(apt) {
        if (apt.estado === 'Cancelada' || apt.hospitalizacionId || typeof IngresoHospitalario === 'undefined' || !IngresoHospitalario.puede()) return '';
        return `<button class="btn btn-secondary btn-small" type="button" onclick="AgendaAvanzadaModule.ingresarDesdeCita('${this.escapeHTML(apt.id)}')" title="Ingresar a hospitalización"><i class="fas fa-bed" aria-hidden="true"></i> Ingresar</button>`;
    },

    async ingresarDesdeCita(citaId) {
        const cita = this.state.citas.find(c => String(c.id) === String(citaId));
        if (!cita) return;
        await IngresoHospitalario.abrir({
            pacienteId: cita.pacienteId,
            citaId: cita.id,
            personalMedicoId: /^\d+$/.test(String(cita.doctorId)) ? cita.doctorId : null,
            motivo: cita.condiciones || '',
            alIngresar: (resultado) => {
                cita.estado = 'Atendida';
                cita.confirmada = false;
                cita.fechaSalida = cita.fechaSalida || new Date().toISOString();
                cita.hospitalizacionId = resultado.data?.id || 'si';
                cita.hospitalizacionEstado = 'activa';
                this.refrescarDia();
            }
        });
    },

    htmlAccionCobro(apt) {
        if (apt.estado === 'Cancelada' || apt.ventaId) return '';
        if (apt.estado === 'Atendida') {
            return this.puedeCobrar()
                ? `<button class="btn btn-primary btn-small" type="button" onclick="AgendaAvanzadaModule.cobrarCita('${this.escapeHTML(apt.id)}')"><i class="fas fa-cash-register" aria-hidden="true"></i> Cobrar</button>`
                : '';
        }
        return `<button class="btn btn-secondary btn-small" type="button" onclick="AgendaAvanzadaModule.darSalida('${this.escapeHTML(apt.id)}')" title="El paciente terminó su consulta"><i class="fas fa-door-open" aria-hidden="true"></i> Dar salida</button>`;
    },

    puedeCobrar() {
        return typeof VentasModule !== 'undefined' && (typeof Permisos === 'undefined' || Permisos.puede('ventas', 'edit'));
    },

    async apiAgenda(ruta, opciones = {}) {
        const host = (authManager?.apiBaseUrl || '').replace(/\/$/, '');
        const respuesta = await fetch(`${host}/api/appointments${ruta}`, {
            ...opciones,
            headers: { Authorization: `Bearer ${authManager.getToken()}`, 'Content-Type': 'application/json' }
        });
        const datos = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok || datos.success === false) throw new Error(datos.message || datos.error || `Error ${respuesta.status}`);
        return datos;
    },

    refrescarDia() {
        this.saveCitasToStorage();
        this.renderCalendar();
        if (this.state.selectedDate) this.displayAppointmentsForDate(this.state.selectedDate);
        this.renderResultadosBusqueda();
    },

    // El paciente terminó: la cita queda atendida y se abre el cobro
    async darSalida(citaId) {
        const cita = this.state.citas.find(c => String(c.id) === String(citaId));
        if (!cita) return;
        if (!confirm(`¿Dar salida a ${cita.paciente}? La cita quedará como atendida.`)) return;
        try {
            const { data } = await this.apiAgenda(`/${encodeURIComponent(cita.id)}/salida`, { method: 'POST' });
            cita.estado = 'Atendida';
            cita.fechaSalida = data?.fecha_salida || new Date().toISOString();
            this.refrescarDia();
        } catch (error) {
            AlertasModule.mostrarError(`No se pudo dar salida: ${error.message}`);
            return;
        }
        if (this.puedeCobrar()) this.cobrarCita(cita.id);
        else AlertasModule.mostrarExito(`Salida registrada. El cobro de la consulta queda pendiente en la agenda.`);
    },

    // Consulta del catálogo de servicios que corresponde a la especialidad del doctor (se puede cambiar al cobrar)
    consultaSugerida(cita) {
        const normalizar = t => this.normalizarTexto(t).toUpperCase();
        // La de seguimiento o individual antes que familiar, pareja o emergencia
        const prioridad = s => (/SEGUIMIENTO|INDIVIDUAL/.test(normalizar(s.nombre)) ? 0 : (/EMERGENCIA/.test(normalizar(s.nombre)) ? 2 : 1));
        // Primero los conceptos ligados a la especialidad de la cita (Códigos de artículos)
        const ligados = (VentasModule.state.articulos || [])
            .filter(a => cita.especialidadId && String(a.especialidadId) === String(cita.especialidadId) && a.precio > 0 && a.activo !== false);
        if (ligados.length) {
            const consultas = ligados.filter(a => normalizar(a.nombre).includes('CONSULTA'));
            return (consultas.length ? consultas : ligados).sort((a, b) => prioridad(a) - prioridad(b))[0];
        }
        const servicios = (VentasModule.state.articulos || [])
            .filter(a => normalizar(a.seccion) === 'SERVICIOS' && normalizar(a.nombre).includes('CONSULTA') && a.precio > 0);
        const especialidad = normalizar(cita.especialidad);
        const clave = especialidad.includes('PSIQUIATR') ? 'PSIQUIATR' : (especialidad.includes('PSICOLOG') ? 'PSICOLOG' : '');
        const deLaEspecialidad = clave ? servicios.filter(s => normalizar(s.nombre).includes(clave)) : [];
        if (!deLaEspecialidad.length) return null;
        return deLaEspecialidad.sort((a, b) => prioridad(a) - prioridad(b))[0];
    },

    async cobrarCita(citaId) {
        const cita = this.state.citas.find(c => String(c.id) === String(citaId));
        if (!cita || cita.ventaId) return;
        if (!this.puedeCobrar()) {
            AlertasModule.mostrarError('No tiene permiso para cobrar (Ventas).');
            return;
        }
        try {
            await VentasModule.abrirCobroCita({
                citaId: cita.id,
                pacienteId: cita.pacienteId,
                pacienteNombre: cita.paciente,
                items: [],
                observaciones: `Consulta del ${formatFecha(cita.fecha)} ${cita.hora} · ${cita.doctorNombre || cita.especialidad || ''}`.trim(),
                alGuardar: (venta) => {
                    cita.estado = 'Atendida';
                    cita.ventaId = venta?.id || 'cobrada';
                    cita.ventaNumero = venta?.numero_venta || '';
                    cita.ventaTotal = venta?.total != null ? Number(venta.total) : null;
                    this.refrescarDia();
                }
            });
            const consulta = this.consultaSugerida(cita);
            if (consulta) {
                VentasModule.state.items = [{
                    tipo: 'articulo', concepto_id: consulta.id, presentacion_id: '', cantidad: 1,
                    precio_unitario: consulta.precio, filtros: { seccion: '', familia: '', subfamilia: '' }
                }];
                VentasModule.renderItems();
            }
        } catch (error) {
            AlertasModule.mostrarError(`No se pudo abrir el cobro: ${error.message}`);
        }
    },

    // Navegar meses
    previousMonth() {
        this.state.currentDate.setMonth(this.state.currentDate.getMonth() - 1);
        this.state.selectedDate = null;
        this.renderCalendar();
        const container = document.getElementById('selectedDayAppointments');
        if (container) {
            container.innerHTML = '<p class="empty-message">Selecciona un día para ver las citas</p>';
        }
    },

    nextMonth() {
        this.state.currentDate.setMonth(this.state.currentDate.getMonth() + 1);
        this.state.selectedDate = null;
        this.renderCalendar();
        const container = document.getElementById('selectedDayAppointments');
        if (container) {
            container.innerHTML = '<p class="empty-message">Selecciona un día para ver las citas</p>';
        }
    },

    // Abrir modal de nueva cita
    openAppointmentModal() {
        const modal = document.getElementById('appointmentModal');
        if (modal) {
            delete modal.dataset.editingAppointmentId;
            modal.style.display = 'block';
            document.getElementById('patientSearch').value = '';
            document.getElementById('patientId').value = '';
            document.getElementById('patientName').value = '';
            document.getElementById('patientEmail').value = '';
            document.getElementById('patientPhone').value = '';
            document.getElementById('appointmentSpecialty').value = '';
            document.getElementById('appointmentDoctor').value = '';
            document.getElementById('appointmentDate').value = '';
            document.getElementById('appointmentTime').value = '';
            document.getElementById('appointmentConditions').value = '';
            document.getElementById('appointmentNotes').value = '';
            document.getElementById('patientSuggestions').style.display = 'none';
            this.renderPacienteSeleccionado(null);
            // Si hay un día seleccionado en el calendario, proponerlo
            if (this.state.selectedDate && this.state.selectedDate >= this.fechaISO(new Date())) {
                document.getElementById('appointmentDate').value = this.state.selectedDate;
            }
            // Si se filtró por doctor, proponerlo
            if (this.state.filterSpecialty) document.getElementById('appointmentSpecialty').value = this.state.filterSpecialty;
            this.updateDoctorsBySpecialty();
            if (this.state.filterDoctor) {
                document.getElementById('appointmentDoctor').value = this.state.filterDoctor;
                this.syncSpecialtyFromDoctor();
                this.updateAvailableHours();
            }
            const saveBtn = document.getElementById('saveAppointmentBtn');
            if (saveBtn) saveBtn.innerHTML = '<i class="fas fa-save"></i> Agendar cita';
            setTimeout(() => document.getElementById('patientSearch')?.focus(), 50);
        }
    },
    
    // Búsqueda de pacientes con filtro por campo (nombre, DPI, teléfono, email)
    handlePatientSearch(searchTerm) {
        const suggestionsDiv = document.getElementById('patientSuggestions');
        if (!suggestionsDiv) return;

        // Si se escribe de nuevo, el paciente elegido deja de estar seleccionado
        if (document.getElementById('patientName')?.value !== searchTerm) {
            document.getElementById('patientId').value = '';
            this.renderPacienteSeleccionado(null);
        }

        if (!searchTerm.trim()) {
            suggestionsDiv.style.display = 'none';
            return;
        }

        const pacientes = (typeof PacientesModule !== 'undefined' && PacientesModule.state?.pacientes) || [];
        const termino = this.normalizarTexto(searchTerm.trim());
        const soloDigitos = termino.replace(/\D/g, '');
        const campo = this.state.busquedaPacienteCampo;

        const camposDe = p => ({
            nombre: this.normalizarTexto(`${p.nombre || ''} ${p.apellidoPaterno || p.apellido_paterno || ''} ${p.apellidoMaterno || p.apellido_materno || ''}`),
            dpi: String(p.dpi || p.cedula || '').replace(/\D/g, ''),
            telefono: String(p.telefono || '').replace(/\D/g, ''),
            email: this.normalizarTexto(p.email)
        });
        const coincide = (valor, esNumero) => esNumero ? (soloDigitos && valor.includes(soloDigitos)) : valor.includes(termino);

        const filtered = pacientes.filter(p => {
            const c = camposDe(p);
            if (campo === 'nombre') return coincide(c.nombre);
            if (campo === 'dpi') return coincide(c.dpi, true);
            if (campo === 'telefono') return coincide(c.telefono, true);
            if (campo === 'email') return coincide(c.email);
            return coincide(c.nombre) || coincide(c.email) || coincide(c.dpi, true) || coincide(c.telefono, true);
        }).slice(0, 8);

        if (filtered.length === 0) {
            suggestionsDiv.innerHTML = `<div class="patient-suggestion-empty">No hay pacientes que coincidan.
                <button type="button" class="btn btn-secondary btn-small" onclick="AgendaAvanzadaModule.createPatientQuick()"><i class="fas fa-user-plus" aria-hidden="true"></i> Registrar paciente</button></div>`;
            suggestionsDiv.style.display = 'block';
            return;
        }

        this._sugerencias = filtered;
        suggestionsDiv.innerHTML = filtered.map((p, i) => {
            const nombreCompleto = `${p.nombre || ''} ${p.apellidoPaterno || p.apellido_paterno || ''} ${p.apellidoMaterno || p.apellido_materno || ''}`.replace(/\s+/g, ' ').trim();
            const proxima = this.proximaCitaDePaciente(p.id);
            return `
                <button type="button" class="patient-suggestion" onmousedown="event.preventDefault()" onclick="AgendaAvanzadaModule.selectPatientIndex(${i})">
                    <strong>${this.escapeHTML(nombreCompleto)}</strong>
                    <span>DPI ${this.escapeHTML(p.dpi || p.cedula || '—')} · Tel. ${this.escapeHTML(p.telefono || '—')}</span>
                    ${proxima ? `<span class="patient-suggestion-cita"><i class="fas fa-calendar-check" aria-hidden="true"></i> Próxima cita: ${formatFecha(proxima.fecha)} ${this.escapeHTML(proxima.hora)}</span>` : ''}
                </button>
            `;
        }).join('');

        suggestionsDiv.style.display = 'block';
    },

    proximaCitaDePaciente(pacienteId) {
        const hoy = this.fechaISO(new Date());
        return this.state.citas
            .filter(c => String(c.pacienteId) === String(pacienteId) && c.fecha >= hoy && c.estado !== 'Cancelada')
            .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))[0];
    },

    selectPatientIndex(index) {
        const p = this._sugerencias?.[index];
        if (!p) return;
        const nombre = `${p.nombre || ''} ${p.apellidoPaterno || p.apellido_paterno || ''} ${p.apellidoMaterno || p.apellido_materno || ''}`.replace(/\s+/g, ' ').trim();
        this.selectPatient(p.id, nombre, p.email || '', p.telefono || '');
        this.renderPacienteSeleccionado(p);
    },

    // Seleccionar paciente
    selectPatient(patientId, nombre, email, telefono) {
        document.getElementById('patientSearch').value = nombre;
        document.getElementById('patientId').value = patientId;
        document.getElementById('patientName').value = nombre;
        document.getElementById('patientEmail').value = email;
        document.getElementById('patientPhone').value = telefono;
        document.getElementById('patientSuggestions').style.display = 'none';
    },

    renderPacienteSeleccionado(p) {
        const info = document.getElementById('patientSelectedInfo');
        if (!info) return;
        if (!p) {
            info.hidden = true;
            info.innerHTML = '';
            return;
        }
        const proxima = this.proximaCitaDePaciente(p.id);
        info.hidden = false;
        info.innerHTML = `<i class="fas fa-circle-check" aria-hidden="true"></i>
            <span>DPI ${this.escapeHTML(p.dpi || '—')} · Tel. ${this.escapeHTML(p.telefono || '—')}${p.email ? ` · ${this.escapeHTML(p.email)}` : ''}
            ${proxima ? `<br>Ya tiene cita el ${formatFecha(proxima.fecha)} a las ${this.escapeHTML(proxima.hora)}` : ''}</span>`;
    },

    // Registro rápido sin salir de la cita: busca primero por nombre y deja al paciente elegido
    createPatientQuick() {
        const usar = (p) => {
            const nombre = [p.nombre, p.apellidoPaterno || p.apellido_paterno, p.apellidoMaterno || p.apellido_materno]
                .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
            this.selectPatient(p.id, nombre, p.email || '', p.telefono || '');
            this.renderPacienteSeleccionado(p);
        };
        if (typeof PacienteRapido === 'undefined') {
            document.getElementById('appointmentModal').style.display = 'none';
            navigateToPage('pacientes');
            setTimeout(() => document.getElementById('addPacientBtn')?.click(), 150);
            return;
        }
        document.getElementById('patientSuggestions').style.display = 'none';
        PacienteRapido.abrir({
            texto: document.getElementById('patientSearch')?.value || '',
            alCrear: usar,
            alElegir: usar
        });
    },

    // Guardar cita CON VALIDACIONES MEJORADAS
    saveAppointment() {
        const patientName = document.getElementById('patientName')?.value?.trim();
        const patientId = document.getElementById('patientId')?.value?.trim();
        const email = document.getElementById('patientEmail')?.value?.trim();
        const phone = document.getElementById('patientPhone')?.value?.trim();
        const specialtyId = document.getElementById('appointmentSpecialty')?.value;
        const doctorId = document.getElementById('appointmentDoctor')?.value;
        const dateStr = document.getElementById('appointmentDate')?.value;
        const time = document.getElementById('appointmentTime')?.value;
        const conditions = document.getElementById('appointmentConditions')?.value?.trim();
        const notes = document.getElementById('appointmentNotes')?.value?.trim();

        // Validación de campos obligatorios
        if (!patientName) {
            AlertasModule.mostrarError('Nombre del paciente es obligatorio');
            return;
        }
        if (!patientId || patientId.startsWith('PAC-TEMP-')) {
            AlertasModule.mostrarError('Selecciona un paciente registrado de la lista de resultados');
            return;
        }
        if (!doctorId) {
            AlertasModule.mostrarError('Selecciona un doctor');
            return;
        }
        if (!dateStr) {
            AlertasModule.mostrarError('Selecciona una fecha');
            return;
        }
        if (!time) {
            AlertasModule.mostrarError('Selecciona una hora');
            return;
        }
        if (!conditions) {
            AlertasModule.mostrarError('Describe la condición/motivo de la consulta');
            return;
        }

        // Validación de fecha (no puede ser en el pasado)
        const appointmentDate = this.parseFechaLocal(dateStr);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (appointmentDate < today) {
            AlertasModule.mostrarError('No puedes agendar citas en fechas pasadas');
            return;
        }

        // Validación de disponibilidad del doctor
        const modal = document.getElementById('appointmentModal');
        const editingAppointmentId = modal?.dataset.editingAppointmentId;
        const validationResult = this.validateAvailability(doctorId, dateStr, time, editingAppointmentId);
        if (!validationResult.available) {
            AlertasModule.mostrarError(validationResult.message);
            return;
        }

        // Crear nueva cita
        const doctor = this.getDoctor(doctorId);
        const especialidadCita = this.especialidadDeCita(doctor, specialtyId);
        const specialty = this.state.especialidades.find(e => e.id == especialidadCita);

        const appointmentData = {
            pacienteId: patientId,
            paciente: patientName,
            email: email || '',
            telefono: phone || '',
            doctorId: doctorId,
            doctorNombre: doctor?.nombre,
            doctorColor: doctor?.color,
            doctorBgColor: doctor?.bgColor,
            especialidad: specialty?.nombre || 'Sin especialidad',
            especialidadId: especialidadCita,
            especialidadColor: specialty?.color,
            especialidadBgColor: specialty?.bgColor,
            fecha: dateStr,
            hora: time,
            condiciones: conditions,
            notas: notes || '',
            estado: 'Pendiente',
            confirmada: false
        };

        let appointment;
        if (editingAppointmentId) {
            appointment = this.state.citas.find(cita => String(cita.id) === String(editingAppointmentId));
            if (!appointment) {
                AlertasModule.mostrarError('No se encontró la cita que deseas actualizar');
                return;
            }
            Object.assign(appointment, appointmentData);
            this.updateCitaInAPI(appointment);
        } else {
            appointment = {
                id: `CIT-${Date.now()}`,
                ...appointmentData,
                fechaCreacion: new Date().toISOString()
            };
            this.state.citas.push(appointment);
            this.saveCitaToAPI(appointment);
        }

        this.saveCitasToStorage();
        this.renderCalendar();

        if (modal) {
            delete modal.dataset.editingAppointmentId;
            modal.style.display = 'none';
        }

        const action = editingAppointmentId ? 'actualizada' : 'agendada';
        AlertasModule.mostrarExito(`✓ Cita ${action} para ${patientName} el ${dateStr} a las ${time}`);
        if (!editingAppointmentId) this.sendConfirmationEmail(appointment);
    },

    // Validar disponibilidad del doctor
    validateAvailability(doctorId, dateStr, timeStr, excludedAppointmentId = null) {
        const doctor = this.getDoctor(doctorId);
        
        // Verificar que el doctor existe
        if (!doctor) {
            return { available: false, message: 'El doctor seleccionado no existe' };
        }

        // Verificar que la fecha es válida
        const date = this.parseFechaLocal(dateStr);
        if (isNaN(date)) {
            return { available: false, message: 'Fecha inválida' };
        }

        // Verificar el día de la semana
        const dayName = this.diaSemana(dateStr);
        const turnos = this.turnosDelDia(doctor, dateStr);

        if (!turnos.length) {
            return { available: false, message: `El doctor no atiende los ${this.DIA_PLURAL[dayName]}` };
        }

        // Verificar si hay bloqueo de personal (vacaciones, permisos)
        const enBloqueo = this.state.bloqueoPersonal.some(bloqueo =>
            String(bloqueo.doctorId) === String(doctorId) &&
            this.isFechaEnRango(dateStr, bloqueo.fechaInicio, bloqueo.fechaFin)
        );

        if (enBloqueo) {
            return { available: false, message: `El doctor no está disponible en esa fecha (bloqueo de personal)` };
        }

        // Verificar disponibilidad de la hora específica
        const citaExistente = this.state.citas.some(c =>
            String(c.id) !== String(excludedAppointmentId) &&
            String(c.doctorId) === String(doctorId) &&
            c.fecha === dateStr &&
            c.hora === timeStr &&
            c.estado !== 'Cancelada'
        );

        if (citaExistente) {
            return { available: false, message: `Esa hora (${timeStr}) ya está reservada` };
        }

        // Verificar que la hora caiga dentro de alguno de los turnos del día
        const appTime = this.aMinutos(timeStr);
        if (!turnos.some(t => appTime >= this.aMinutos(t.inicio) && appTime < this.aMinutos(t.fin))) {
            return { available: false, message: `Hora fuera del horario de atención del ${this.DIA_NOMBRE[dayName].toLowerCase()} (${this.textoTurnos(turnos)})` };
        }

        return { available: true, message: 'Disponible' };
    },

    // Guardar cita a API
    saveCitaToAPI(appointment) {
        try {
            const token = authManager?.getToken?.();
            const apiHost = authManager?.apiBaseUrl || 'http://178.128.72.110:3011';
            const apiBase = apiHost.endsWith('/api') ? apiHost : `${apiHost}/api`;

            if (!token) {
                console.warn('No hay token, cita solo guardada en localStorage');
                return;
            }

            fetch(`${apiBase}/appointments`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(this.mapCitaToAPI(appointment))
            })
                .then(async response => {
                    const result = await response.json();
                    if (!response.ok || !result.success) throw new Error(result.message || 'No se pudo crear la cita');
                    if (result.data?.id) appointment.id = result.data.id;
                    this.saveCitasToStorage();
                })
                .catch(error => {
                    console.warn('Cita conservada localmente; falló la API:', error);
                    AlertasModule.mostrarError('La cita quedó guardada localmente por falta de conexión');
                });
        } catch (error) {
            console.warn('Error intentando guardar a API:', error);
        }
    },

    // Confirmar cita
    confirmAppointment(appointmentId) {
        const appointment = this.state.citas.find(c => String(c.id) === String(appointmentId));
        if (appointment) {
            appointment.estado = 'Confirmada';
            appointment.confirmada = true;
            appointment.fechaConfirmacion = new Date().toISOString();
            
            this.saveCitasToStorage();
            this.updateCitaInAPI(appointment);
            this.renderCalendar();
            
            if (this.state.selectedDate) {
                this.displayAppointmentsForDate(this.state.selectedDate);
            }
            AlertasModule.mostrarExito(`✓ Cita confirmada para ${appointment.paciente}`);
        }
    },

    // Editar cita
    editAppointment(appointmentId) {
        const appointment = this.state.citas.find(c => String(c.id) === String(appointmentId));
        if (appointment) {
            // Llenar el formulario modal con los datos de la cita
            document.getElementById('patientName').value = appointment.paciente;
            document.getElementById('patientId').value = appointment.pacienteId;
            document.getElementById('patientEmail').value = appointment.email;
            document.getElementById('patientPhone').value = appointment.telefono;
            document.getElementById('patientSearch').value = appointment.paciente;
            document.getElementById('patientSuggestions').style.display = 'none';
            const paciente = this.getPacienteDeCita(appointment);
            this.renderPacienteSeleccionado(paciente || null);
            document.getElementById('appointmentSpecialty').value = '';
            this.updateDoctorsBySpecialty();
            document.getElementById('appointmentDoctor').value = appointment.doctorId;
            // La especialidad con que se agendó (el doctor puede tener dos)
            if (appointment.especialidadId) document.getElementById('appointmentSpecialty').value = String(appointment.especialidadId);
            this.renderDoctorInfo();
            document.getElementById('appointmentDate').value = appointment.fecha;
            document.getElementById('appointmentConditions').value = appointment.condiciones;
            document.getElementById('appointmentNotes').value = appointment.notas || '';
            
            // Guardar el ID de la cita siendo editada
            const modal = document.getElementById('appointmentModal');
            if (modal) {
                modal.dataset.editingAppointmentId = appointmentId;
                modal.style.display = 'block';
            }
            this.updateAvailableHours();
            document.getElementById('appointmentTime').value = appointment.hora;
            
            // Cambiar botón de "Crear" a "Actualizar"
            const saveBtn = document.getElementById('saveAppointmentBtn');
            if (saveBtn) {
                saveBtn.innerHTML = '<i class="fas fa-save"></i> Actualizar cita';
            }
        }
    },

    // Cancelar cita
    async cancelAppointment(appointmentId) {
        const appointment = this.state.citas.find(c => String(c.id) === String(appointmentId));
        if (!appointment) return;
        if (appointment.estado === 'Atendida') {
            AlertasModule.mostrarError('La cita ya fue atendida; no se puede cancelar.');
            return;
        }
        const motivo = await this.pedirMotivoCancelacion(appointment);
        if (!motivo) return;
        try {
            const { data } = await this.apiAgenda(`/${encodeURIComponent(appointment.id)}/cancelar`, {
                method: 'POST',
                body: JSON.stringify({ motivo })
            });
            appointment.estado = 'Cancelada';
            appointment.confirmada = false;
            appointment.motivoCancelacion = data?.motivo_cancelacion || motivo;
            appointment.canceladaEn = data?.cancelada_en || new Date().toISOString();
            appointment.canceladaPor = data?.cancelada_por || '';
            this.refrescarDia();
            AlertasModule.mostrarExito(`✓ Cita cancelada: ${appointment.motivoCancelacion}`);
        } catch (error) {
            AlertasModule.mostrarError(`No se pudo cancelar la cita: ${error.message}`);
        }
    },

    // Actualizar cita en API
    updateCitaInAPI(appointment) {
        try {
            const token = authManager?.getToken?.();
            const apiHost = authManager?.apiBaseUrl || 'http://178.128.72.110:3011';
            const apiBase = apiHost.endsWith('/api') ? apiHost : `${apiHost}/api`;

            if (!token) {
                console.warn('No hay token, cambio solo en localStorage');
                return;
            }

            fetch(`${apiBase}/appointments/${encodeURIComponent(appointment.id)}`, {
                method: 'PUT',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(this.mapCitaToAPI(appointment))
            })
                .then(async response => {
                    const result = await response.json();
                    if (!response.ok || !result.success) throw new Error(result.message || 'No se pudo actualizar la cita');
                })
                .catch(error => {
                    console.warn('Cambio conservado localmente; falló la API:', error);
                    AlertasModule.mostrarError('El cambio quedó guardado localmente por falta de conexión');
                });
        } catch (error) {
            console.warn('Error intentando actualizar en API:', error);
        }
    },

    mapCitaToAPI(appointment) {
        const statuses = {
            Pendiente: 'pendiente',
            Confirmada: 'confirmada',
            Cancelada: 'cancelada',
            Atendida: 'atendida'
        };
        return {
            paciente_id: appointment.pacienteId,
            // El doctor es un registro de Personal Médico; doctor_id (usuario) lo asigna el servidor
            personal_medico_id: /^\d+$/.test(String(appointment.doctorId)) ? Number(appointment.doctorId) : undefined,
            fecha: appointment.fecha,
            hora: appointment.hora,
            diagnostico: appointment.condiciones,
            observaciones: appointment.notas || '',
            especialidad_id: Number(appointment.especialidadId) || undefined,
            // Cancelar pide motivo (POST /:id/cancelar): editar una cita cancelada no cambia su estado
            estado: appointment.estado === 'Cancelada' ? undefined : (statuses[appointment.estado] || String(appointment.estado || 'pendiente').toLowerCase())
        };
    },

    // Agregar bloqueo de personal
    addBloqueoPersonal(doctorId, fechaInicio, fechaFin, motivo) {
        const bloqueo = {
            id: `BLOQUEO-${Date.now()}`,
            doctorId: doctorId,
            fechaInicio: fechaInicio,
            fechaFin: fechaFin,
            motivo: motivo,
            fechaCreacion: new Date().toISOString()
        };

        this.state.bloqueoPersonal.push(bloqueo);
        this.saveBloqueoToStorage();
        return bloqueo;
    },

    // Guardar a localStorage
    saveCitasToStorage() {
        localStorage.setItem('agendaCitas', JSON.stringify(this.state.citas));
    },

    saveBloqueoToStorage() {
        localStorage.setItem('agendaBloqueos', JSON.stringify(this.state.bloqueoPersonal));
    },

    saveDoctorestoStorage() {
        localStorage.setItem('agendaDoctores', JSON.stringify(this.state.doctores));
    },

    saveRestriccionestoStorage() {
        localStorage.setItem('agendaRestricciones', JSON.stringify(this.state.restriccionesDoctor));
    },

    // Enviar email de confirmación
    sendConfirmationEmail(appointment) {
        console.log(`📧 Confirmación para ${appointment.email}:`, appointment);
    },

    // Obtener citas del día
    getTodayAppointments() {
        const today = new Date().toISOString().split('T')[0];
        return this.state.citas.filter(c => c.fecha === today && c.estado !== 'Cancelada');
    },

    // ========== MÉTODOS DE ADMINISTRACIÓN ==========

    // Abrir panel de administración
    openManagementPanel() {
        const modal = document.getElementById('agendaManagementModal');
        if (modal) {
            modal.style.display = 'block';
            this.renderDoctoresList();
            this.renderBloqueosList();
            this.loadRestrictionDoctors();
            this.loadBloqueoDoctors();
        }
    },

    // Mostrar/ocultar tabs de administración
    showManagementTab(tabName) {
        // Ocultar todos
        document.getElementById('mgmt-doctores').style.display = 'none';
        document.getElementById('mgmt-restricciones').style.display = 'none';
        document.getElementById('mgmt-bloqueos').style.display = 'none';

        // Mostrar seleccionado
        document.getElementById('mgmt-' + tabName).style.display = 'block';

        // Actualizar botones
        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
        event.target.closest('.tab-btn').classList.add('active');
    },

    // ========== GESTIÓN DE DOCTORES ==========

    puedeEditarHorario() {
        return typeof Permisos === 'undefined' || Permisos.puede('agenda', 'edit') || Permisos.puede('personal', 'edit');
    },

    renderDoctoresList() {
        const container = document.getElementById('doctoresList');
        if (!container) return;

        if (this.state.doctores.length === 0) {
            container.innerHTML = '<p class="empty-message">No hay personal médico registrado. Agrégalo en Personal Médico.</p>';
            return;
        }

        const editar = this.puedeEditarHorario();
        container.innerHTML = `
            <p class="form-hint">Los doctores vienen de <strong>Personal Médico</strong>. Aquí se configura su <strong>horario de atención</strong> por día; las horas para agendar salen de ese horario.</p>
            <div class="doctors-grid">
                ${this.state.doctores.map(doc => {
                    const color = doc.color || '#666';
                    const diasHtml = this.DIAS_ORDEN.map(dia => {
                        const turnos = doc.horariosLaborales?.[dia] || [];
                        return `<div class="horario-resumen-dia${turnos.length ? '' : ' libre'}">
                            <strong>${this.DIA_CORTO[dia]}</strong>
                            <span>${turnos.length ? turnos.map(t => `${t.inicio}–${t.fin}`).join('<br>') : 'No atiende'}</span>
                        </div>`;
                    }).join('');
                    return `
                    <div class="doctor-card" style="border-left: 4px solid ${color}; background: linear-gradient(to right, ${doc.bgColor || '#f0f0f0'}, white); padding: 15px; border-radius: 5px; margin-bottom: 10px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                        <div style="display: flex; justify-content: space-between; align-items: start; gap: 12px; flex-wrap: wrap;">
                            <div>
                                <h4 style="color: ${color}; margin: 0 0 6px 0;">${this.escapeHTML(doc.nombre)}</h4>
                                <p style="margin: 0; font-size: 13px; color: ${color}; font-weight: bold;">
                                    <i class="fas fa-stethoscope" aria-hidden="true"></i> ${this.escapeHTML(this.textoEspecialidades(doc) || 'Sin especialidad')}
                                    ${doc.estado !== 'activo' ? ' · <span style="color:#b91c1c;">Inactivo</span>' : ''}
                                </p>
                            </div>
                            <div style="display: flex; gap: 6px;">
                                ${editar ? `<button class="btn btn-sm btn-primary" onclick="editDoctorFormAction('${this.escapeHTML(doc.id)}')">
                                    <i class="fas fa-clock" aria-hidden="true"></i> Horario de atención
                                </button>` : ''}
                                <button class="btn btn-sm btn-secondary" onclick="AgendaAvanzadaModule.irAPersonalMedico()" title="Datos del doctor en Personal Médico">
                                    <i class="fas fa-id-card" aria-hidden="true"></i> Ficha
                                </button>
                            </div>
                        </div>
                        <div class="horario-resumen">${diasHtml}</div>
                    </div>`;
                }).join('')}
            </div>
        `;
    },

    openAddDoctorForm() {
        // Los doctores se registran en Personal Médico (fuente única)
        this.irAPersonalMedico();
        setTimeout(() => document.getElementById('btnNuevoPersonal')?.click(), 150);
    },

    // Abre el editor del horario de atención del doctor
    editDoctorForm(doctorId) {
        const doctor = this.getDoctor(doctorId);
        const modal = document.getElementById('doctorModal');
        if (!doctor || !modal) return;
        if (!this.puedeEditarHorario()) {
            showNotification('No tienes permiso para cambiar horarios', 'error');
            return;
        }

        document.getElementById('horarioDoctorNombre').textContent = `${doctor.nombre}${doctor.especialidad ? ` · ${doctor.especialidad}` : ''}`;
        this.renderDoctorScheduleForm(doctor.horariosLaborales);
        modal.dataset.doctorId = doctor.id;
        modal.style.display = 'block';
    },

    htmlTurno(turno = {}) {
        return `<div class="horario-turno">
            <input type="time" class="form-input" data-inicio value="${this.escapeHTML(turno.inicio || '')}" aria-label="Hora de inicio">
            <span>a</span>
            <input type="time" class="form-input" data-fin value="${this.escapeHTML(turno.fin || '')}" aria-label="Hora de fin">
            <button type="button" class="btn btn-sm btn-secondary" data-quitar-turno title="Quitar turno" aria-label="Quitar turno"><i class="fas fa-times" aria-hidden="true"></i></button>
        </div>`;
    },

    renderDoctorScheduleForm(horarios = {}) {
        const container = document.getElementById('doctorSchedule');
        if (!container) return;

        container.innerHTML = this.DIAS_ORDEN.map(dia => {
            const turnos = horarios?.[dia] || [];
            return `
                <div class="horario-dia${turnos.length ? '' : ' libre'}" data-dia="${dia}">
                    <label class="horario-dia-nombre">
                        <input type="checkbox" data-atiende ${turnos.length ? 'checked' : ''}> ${this.DIA_NOMBRE[dia]}
                    </label>
                    <div class="horario-turnos">
                        ${turnos.map(t => this.htmlTurno(t)).join('')}
                        <span class="horario-no-atiende">No atiende</span>
                    </div>
                    <button type="button" class="btn btn-sm btn-secondary horario-agregar" data-agregar-turno title="Agregar otro turno ese día">
                        <i class="fas fa-plus" aria-hidden="true"></i> Turno
                    </button>
                </div>`;
        }).join('');

        if (container.dataset.listo) return;
        container.dataset.listo = '1';
        container.addEventListener('click', (e) => {
            const fila = e.target.closest('.horario-dia');
            if (!fila) return;
            if (e.target.closest('[data-agregar-turno]')) {
                this.agregarTurno(fila);
            } else if (e.target.closest('[data-quitar-turno]')) {
                e.target.closest('.horario-turno').remove();
                if (!fila.querySelector('.horario-turno')) this.marcarDia(fila, false);
            }
        });
        container.addEventListener('change', (e) => {
            if (!e.target.matches('[data-atiende]')) return;
            const fila = e.target.closest('.horario-dia');
            if (e.target.checked && !fila.querySelector('.horario-turno')) this.agregarTurno(fila);
            else this.marcarDia(fila, e.target.checked);
        });
    },

    marcarDia(fila, atiende) {
        fila.classList.toggle('libre', !atiende);
        fila.querySelector('[data-atiende]').checked = atiende;
    },

    // Nuevo turno: después del último del día, o copia del horario de otro día ya puesto
    agregarTurno(fila) {
        const turnosFila = this.leerTurnos(fila);
        let turno;
        if (turnosFila.length) {
            const ultimo = turnosFila[turnosFila.length - 1];
            const inicio = Math.min(this.aMinutos(ultimo.fin || '12:00') + 60, 23 * 60);
            turno = { inicio: this.aHora(inicio), fin: this.aHora(Math.min(inicio + 180, 23 * 60 + 59)) };
        } else {
            const otro = [...document.querySelectorAll('#doctorSchedule .horario-dia:not(.libre)')]
                .map(f => this.leerTurnos(f)[0]).find(t => t?.inicio && t?.fin);
            turno = otro || { inicio: '08:00', fin: '16:00' };
        }
        fila.querySelector('.horario-no-atiende').insertAdjacentHTML('beforebegin', this.htmlTurno(turno));
        this.marcarDia(fila, true);
    },

    leerTurnos(fila) {
        return [...fila.querySelectorAll('.horario-turno')].map(t => ({
            inicio: t.querySelector('[data-inicio]').value,
            fin: t.querySelector('[data-fin]').value
        }));
    },

    // Guarda el horario de atención en Personal Médico
    async saveDoctorForm() {
        const modal = document.getElementById('doctorModal');
        const doctor = this.getDoctor(modal?.dataset.doctorId);
        if (!doctor) return;

        const horario = {};
        for (const fila of document.querySelectorAll('#doctorSchedule .horario-dia')) {
            if (!fila.querySelector('[data-atiende]').checked) continue;
            const dia = fila.dataset.dia;
            const turnos = this.leerTurnos(fila);
            const incompleto = turnos.find(t => !t.inicio || !t.fin);
            if (incompleto) {
                showNotification(`${this.DIA_NOMBRE[dia]}: escribe la hora de inicio y de fin de cada turno`, 'error');
                return;
            }
            const malo = turnos.find(t => t.fin <= t.inicio);
            if (malo) {
                showNotification(`${this.DIA_NOMBRE[dia]}: la hora de fin (${malo.fin}) debe ser después de la de inicio (${malo.inicio})`, 'error');
                return;
            }
            if (turnos.length) horario[dia] = turnos;
        }
        if (!Object.keys(horario).length) {
            showNotification('Marca al menos un día en que atiende el doctor', 'error');
            return;
        }

        const boton = document.getElementById('btnGuardarHorario');
        if (boton) boton.disabled = true;
        try {
            const respuesta = await fetch(`${this.getApiBase()}/personal-medico/${encodeURIComponent(doctor.id)}/horario`, {
                method: 'PUT',
                headers: { Authorization: `Bearer ${authManager.getToken()}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ horario_semanal: horario })
            });
            const datos = await respuesta.json().catch(() => ({}));
            if (!respuesta.ok) throw new Error(datos.error || datos.message || `Error ${respuesta.status}`);

            const indice = this.state.doctores.indexOf(doctor);
            this.state.doctores[indice] = this.mapPersonalADoctor(datos.personal, indice);
            this.renderDoctoresList();
            this.renderDoctorInfo();
            this.updateAvailableHours();
            this.renderCalendar();
            // Personal Médico carga sus datos una vez: que muestre el horario nuevo
            window.PersonalModule?.loadData?.();
            modal.style.display = 'none';
            delete modal.dataset.doctorId;
            showNotification(`Horario de ${doctor.nombre} guardado`, 'success');
        } catch (error) {
            showNotification(`No se pudo guardar el horario: ${error.message}`, 'error');
        } finally {
            if (boton) boton.disabled = false;
        }
    },

    removeDoctor(doctorId) {
        // Las bajas se hacen en Personal Médico para no desincronizar la agenda
        this.irAPersonalMedico();
    },

    // ========== GESTIÓN DE RESTRICCIONES ==========

    loadRestrictionDoctors() {
        const select = document.getElementById('restrictionDoctorSelect');
        if (!select) return;

        select.innerHTML = '<option value="">Selecciona doctor...</option>' +
            this.state.doctores.map(d => `<option value="${d.id}">${d.nombre}</option>`).join('');

        select.addEventListener('change', () => {
            const doctorId = select.value;
            if (doctorId) {
                this.showRestrictionForm(doctorId);
            } else {
                document.getElementById('restrictionForm').style.display = 'none';
            }
        });
    },

    showRestrictionForm(doctorId) {
        const restrictions = this.state.restriccionesDoctor[doctorId];
        if (!restrictions) return;

        document.getElementById('restrictionDuration').value = restrictions.duracionCitaMinutos || 30;
        document.getElementById('restrictionMaxPatients').value = restrictions.maxPacientesPorDia || 8;
        document.getElementById('restrictionBuffer').value = restrictions.tiempoEntreRecitasMinutos || 10;
        document.getElementById('restrictionOverlap').checked = restrictions.permitirTraslapoPaciente || false;

        document.getElementById('restrictionForm').style.display = 'block';
        document.getElementById('restrictionForm').dataset.doctorId = doctorId;
    },

    saveRestrictions() {
        const form = document.getElementById('restrictionForm');
        const doctorId = form.dataset.doctorId;

        if (!doctorId) {
            alert('Por favor selecciona un doctor');
            return;
        }

        this.state.restriccionesDoctor[doctorId] = {
            duracionCitaMinutos: parseInt(document.getElementById('restrictionDuration').value),
            maxPacientesPorDia: parseInt(document.getElementById('restrictionMaxPatients').value),
            tiempoEntreRecitasMinutos: parseInt(document.getElementById('restrictionBuffer').value),
            permitirTraslapoPaciente: document.getElementById('restrictionOverlap').checked,
            diasAnticipacionMínima: 0
        };

        this.saveRestriccionestoStorage();
        alert('✓ Restricciones guardadas');
    },

    // ========== GESTIÓN DE BLOQUEOS ==========

    loadBloqueoDoctors() {
        const select = document.getElementById('bloqueoDoctor');
        if (!select) return;

        select.innerHTML = '<option value="">Selecciona doctor...</option>' +
            this.state.doctores.map(d => `<option value="${d.id}">${d.nombre}</option>`).join('');
    },

    saveBloqueo() {
        const doctorId = document.getElementById('bloqueoDoctor').value;
        const motivo = document.getElementById('bloqueoMotivo').value;
        const fechaInicio = document.getElementById('bloqueoFechaInicio').value;
        const fechaFin = document.getElementById('bloqueoFechaFin').value;

        if (!doctorId || !motivo || !fechaInicio || !fechaFin) {
            alert('Por favor completa todos los campos');
            return;
        }

        if (new Date(fechaFin) < new Date(fechaInicio)) {
            alert('La fecha fin debe ser posterior a la fecha inicio');
            return;
        }

        this.addBloqueoPersonal(doctorId, fechaInicio, fechaFin, motivo);
        this.renderBloqueosList();

        document.getElementById('bloqueoDoctor').value = '';
        document.getElementById('bloqueoMotivo').value = '';
        document.getElementById('bloqueoFechaInicio').value = '';
        document.getElementById('bloqueoFechaFin').value = '';

        alert('✓ Bloqueo agregado');
    },

    renderBloqueosList() {
        const container = document.getElementById('bloqueosList');
        if (!container) return;

        if (this.state.bloqueoPersonal.length === 0) {
            container.innerHTML = '<p class="empty-message">No hay bloqueos registrados</p>';
            return;
        }

        container.innerHTML = `
            <table style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f5f5f5;">
                        <th style="padding: 10px; text-align: left; border-bottom: 1px solid #ddd;">Doctor</th>
                        <th style="padding: 10px; text-align: left; border-bottom: 1px solid #ddd;">Motivo</th>
                        <th style="padding: 10px; text-align: left; border-bottom: 1px solid #ddd;">Desde</th>
                        <th style="padding: 10px; text-align: left; border-bottom: 1px solid #ddd;">Hasta</th>
                        <th style="padding: 10px; text-align: center; border-bottom: 1px solid #ddd;">Acciones</th>
                    </tr>
                </thead>
                <tbody>
                    ${this.state.bloqueoPersonal.map(bloqueo => {
                        const doctor = this.state.doctores.find(d => d.id === bloqueo.doctorId);
                        return `
                            <tr style="border-bottom: 1px solid #eee;">
                                <td style="padding: 10px;">${doctor?.nombre || 'Doctor'}</td>
                                <td style="padding: 10px;">${bloqueo.motivo}</td>
                                <td style="padding: 10px;">${bloqueo.fechaInicio}</td>
                                <td style="padding: 10px;">${bloqueo.fechaFin}</td>
                                <td style="padding: 10px; text-align: center;">
                                    <button class="btn btn-sm btn-danger" onclick="removeBloqueoAction('${bloqueo.id}')" title="Eliminar">
                                        <i class="fas fa-trash"></i>
                                    </button>
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    },

    removeBloqueo(bloqueoId) {
        if (confirm('¿Estás seguro?')) {
            this.state.bloqueoPersonal = this.state.bloqueoPersonal.filter(b => b.id !== bloqueoId);
            this.saveBloqueoToStorage();
            this.renderBloqueosList();
            alert('✓ Bloqueo eliminado');
        }
    }
};
