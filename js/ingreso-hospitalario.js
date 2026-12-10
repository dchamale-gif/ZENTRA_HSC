// ============================================
// INGRESAR PACIENTE A HOSPITALIZACIÓN
// Un solo proceso, venga de COEX (cita de la Agenda), de Hospitalización o de la historia clínica:
// ocupa la cama, liga la historia clínica abierta del paciente (o abre una de ingreso) y, si viene
// de una cita, la deja atendida. Las órdenes médicas quedan en esa historia, es decir, en el ingreso.
// ============================================

const IngresoHospitalario = {
    TIPOS: [
        { valor: 'ingreso', texto: 'Ingreso' },
        { valor: 'reingreso', texto: 'Reingreso' },
        { valor: 'emergencia', texto: 'Emergencia' }
    ],
    TIPO_HC: { consulta: 'Consulta', ingreso: 'Ingreso', reingreso: 'Reingreso', emergencia: 'Emergencia', control: 'Control' },

    e(valor) {
        return typeof escapeHtml === 'function' ? escapeHtml(valor ?? '') : String(valor ?? '');
    },

    async api(ruta, opciones = {}) {
        const respuesta = await fetch(`${authManager.apiBaseUrl.replace(/\/$/, '')}/api${ruta}`, {
            ...opciones,
            headers: { Authorization: `Bearer ${authManager.getToken()}`, 'Content-Type': 'application/json' }
        });
        const datos = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok || datos.success === false) throw new Error(datos.message || datos.error || `Error ${respuesta.status}`);
        return datos;
    },

    puede() {
        return typeof Permisos === 'undefined' || Permisos.puede('hospitalizaciones', 'edit') || Permisos.puede('agenda', 'edit');
    },

    fecha(valor) {
        if (!valor) return '';
        const [y, m, d] = String(valor).slice(0, 10).split('-');
        return `${d}/${m}/${y}`;
    },

    textoCama(c) {
        return `Hab. ${c.habitacion_numero ?? '?'}${c.habitacion_tipo ? ` (${c.habitacion_tipo})` : ''} · Cama ${c.numero_cama ?? c.id}`;
    },

    /**
     * pacienteId          obligatorio
     * citaId              cita de la Agenda de la que viene (COEX)
     * personalMedicoId    médico tratante sugerido (el de la cita)
     * camaId              cama ya elegida (desde el plano de Hospitalización)
     * motivo              motivo sugerido (el de la cita)
     * alIngresar(resultado)
     */
    async abrir({ pacienteId, citaId = null, personalMedicoId = null, camaId = '', motivo = '', alIngresar } = {}) {
        if (!this.puede()) {
            showNotification('No tiene permiso para ingresar pacientes', 'warning');
            return;
        }
        if (!pacienteId || document.querySelector('.ing-overlay')) return;

        let datos;
        try {
            datos = (await this.api(`/hospitalizaciones/preparar/${encodeURIComponent(pacienteId)}`)).data;
        } catch (error) {
            showNotification(`No se pudo preparar el ingreso: ${error.message}`, 'error');
            return;
        }
        const activa = datos.hospitalizacion_activa;
        if (activa) {
            showNotification(`${datos.paciente.nombre} ya está hospitalizado (Hab. ${activa.habitacion_numero ?? '?'} · Cama ${activa.numero_cama ?? activa.cama_id}).`, 'warning');
            return;
        }
        if (datos.historia_abierta?.de_otro_ingreso) {
            showNotification(`La historia clínica del ingreso anterior de ${datos.paciente.nombre} (${this.fecha(datos.historia_abierta.fecha)}) sigue abierta. El médico debe cerrarla antes de un nuevo ingreso.`, 'warning');
            return;
        }
        if (!datos.camas.length) {
            showNotification('No hay camas libres para ingresar al paciente.', 'warning');
            return;
        }

        const hc = datos.historia_abierta;
        const avisoHistoria = hc
            ? `Se usará la historia clínica abierta del ${this.fecha(hc.fecha)} (${this.e(this.TIPO_HC[hc.tipo] || hc.tipo)}${hc.medico_nombre ? `, ${this.e(hc.medico_nombre)}` : ''})${['consulta', 'control'].includes(hc.tipo) ? '; pasará a ser la historia del ingreso' : ''}. Lo que ya escribió el médico se conserva.`
            : 'Se abrirá una historia clínica de ingreso con el motivo y el diagnóstico que escriba aquí.';

        // Camas libres agrupadas por habitación
        const grupos = [];
        datos.camas.forEach(c => {
            let g = grupos.find(x => x.id === c.habitacion_id);
            if (!g) grupos.push(g = { id: c.habitacion_id, texto: `Hab. ${c.habitacion_numero ?? '?'}${c.habitacion_tipo ? ` · ${c.habitacion_tipo}` : ''}`, camas: [] });
            g.camas.push(c);
        });
        const camaInicial = datos.camas.some(c => c.id === camaId) ? camaId : '';
        const medicoInicial = datos.medicos.some(m => String(m.id) === String(personalMedicoId)) ? String(personalMedicoId) : '';

        const regresar = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay ing-overlay';
        overlay.innerHTML = `
            <div class="modal-dialog pr-dialogo" role="dialog" aria-modal="true" aria-labelledby="ingTitulo">
                <div class="modal-header">
                    <h2 id="ingTitulo"><i class="fas fa-bed" aria-hidden="true"></i> Ingresar paciente</h2>
                    <button type="button" class="close-btn" data-ing="cerrar" aria-label="Cerrar">&times;</button>
                </div>
                <form class="modal-body pr-form" novalidate>
                    <p class="ing-paciente"><strong>${this.e(datos.paciente.nombre)}</strong>${citaId ? ' <span class="ing-origen">Viene de COEX</span>' : ''}</p>
                    <p class="ing-aviso"><i class="fas fa-notes-medical" aria-hidden="true"></i> ${avisoHistoria}</p>
                    <div class="pr-campos">
                        <div class="form-group">
                            <label for="ingTipo">Tipo de ingreso</label>
                            <select id="ingTipo" class="form-input">
                                ${this.TIPOS.map(t => `<option value="${t.valor}"${t.valor === datos.tipo_sugerido ? ' selected' : ''}>${t.texto}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="ingMedico">Médico tratante <span class="required">*</span></label>
                            <select id="ingMedico" class="form-input" required aria-required="true">
                                <option value="">Seleccionar…</option>
                                ${datos.medicos.map(m => `<option value="${m.id}"${String(m.id) === medicoInicial ? ' selected' : ''}>${this.e(m.nombre)}${m.especialidad ? ` · ${this.e(m.especialidad)}` : ''}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group pr-ancho">
                            <label for="ingCama">Cama <span class="required">*</span></label>
                            <select id="ingCama" class="form-input" required aria-required="true">
                                <option value="">Seleccionar cama libre…</option>
                                ${grupos.map(g => `<optgroup label="${this.e(g.texto)}">${g.camas.map(c => `<option value="${this.e(c.id)}"${c.id === camaInicial ? ' selected' : ''}>${this.e(this.textoCama(c))}</option>`).join('')}</optgroup>`).join('')}
                            </select>
                        </div>
                        <div class="form-group pr-ancho">
                            <label for="ingMotivo">Motivo de ingreso <span class="required">*</span></label>
                            <textarea id="ingMotivo" class="form-input" rows="2" maxlength="2000" required aria-required="true">${this.e(motivo)}</textarea>
                        </div>
                        <div class="form-group pr-ancho">
                            <label for="ingDiagnostico">Diagnóstico de ingreso</label>
                            <textarea id="ingDiagnostico" class="form-input" rows="2" maxlength="2000"></textarea>
                        </div>
                        <div class="form-group pr-ancho">
                            <label for="ingObservaciones">Observaciones</label>
                            <textarea id="ingObservaciones" class="form-input" rows="2" maxlength="2000"></textarea>
                        </div>
                    </div>
                    <p class="pr-error" role="alert" hidden></p>
                    <div class="pr-pie">
                        <button type="button" class="btn btn-secondary" data-ing="cerrar">Cancelar</button>
                        <button type="submit" class="btn btn-primary" data-ing="guardar"><i class="fas fa-bed" aria-hidden="true"></i> Ingresar paciente</button>
                    </div>
                </form>
            </div>`;
        document.body.appendChild(overlay);

        const cerrar = () => {
            overlay.remove();
            document.removeEventListener('keydown', alTeclear, true);
            regresar?.focus?.();
        };
        const alTeclear = (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                cerrar();
            }
        };
        document.addEventListener('keydown', alTeclear, true);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('[data-ing="cerrar"]')) cerrar();
        });
        // Como el resto del expediente: textos en mayúsculas
        overlay.querySelector('form').addEventListener('input', (e) => {
            const el = e.target;
            if (el.tagName !== 'TEXTAREA' || e.isComposing) return;
            const mayus = el.value.toLocaleUpperCase('es');
            if (mayus !== el.value) {
                const { selectionStart: a, selectionEnd: b } = el;
                el.value = mayus;
                try { el.setSelectionRange(a, b); } catch (err) { /* sin cursor */ }
            }
        });
        overlay.querySelector('form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.guardar(overlay, { pacienteId, citaId, cerrar, alIngresar, nombre: datos.paciente.nombre });
        });

        const motivoCampo = overlay.querySelector('#ingMotivo');
        motivoCampo.value = motivoCampo.value.toLocaleUpperCase('es');
        (overlay.querySelector('#ingMedico').value ? (camaInicial ? motivoCampo : overlay.querySelector('#ingCama')) : overlay.querySelector('#ingMedico')).focus();
    },

    async guardar(overlay, { pacienteId, citaId, cerrar, alIngresar, nombre }) {
        const error = overlay.querySelector('.pr-error');
        const valor = (id) => overlay.querySelector(`#${id}`).value.trim();
        const fallar = (texto, id) => {
            error.textContent = texto;
            error.hidden = false;
            if (id) overlay.querySelector(`#${id}`)?.focus();
        };
        error.hidden = true;
        if (!valor('ingMedico')) return fallar('Elija el médico tratante.', 'ingMedico');
        if (!valor('ingCama')) return fallar('Elija la cama.', 'ingCama');
        if (!valor('ingMotivo')) return fallar('Escriba el motivo de ingreso.', 'ingMotivo');

        const boton = overlay.querySelector('[data-ing="guardar"]');
        boton.disabled = true;
        try {
            const resultado = await this.api('/hospitalizaciones/ingresos', {
                method: 'POST',
                body: JSON.stringify({
                    paciente_id: pacienteId,
                    cita_id: citaId || null,
                    cama_id: valor('ingCama'),
                    medico_tratante_id: Number(valor('ingMedico')),
                    tipo: valor('ingTipo'),
                    motivo: valor('ingMotivo').toLocaleUpperCase('es'),
                    diagnostico: valor('ingDiagnostico').toLocaleUpperCase('es'),
                    observaciones: valor('ingObservaciones').toLocaleUpperCase('es')
                })
            });
            cerrar();
            const h = resultado.data || {};
            const historia = resultado.historia?.accion === 'abierta' ? 'se abrió su historia clínica de ingreso' : 'su historia clínica quedó ligada al ingreso';
            const lugar = `Hab. ${h.habitacionNumero ?? '?'}${h.habitacionTipo ? ` (${h.habitacionTipo})` : ''} · Cama ${h.camaNumero ?? h.cama}`;
            const codigo = resultado.codigo ? ` Código ${resultado.codigo}.` : '';
            showNotification(`${nombre} ingresado en ${lugar}; ${historia}.${codigo}`, 'success');
            // El código pasa de COEX a INT: que los listados de pacientes lo muestren
            if (resultado.codigo && typeof PacientesModule !== 'undefined') {
                const p = PacientesModule.state?.pacientes?.find(x => String(x.id) === String(pacienteId));
                if (p) p.codigoInterno = resultado.codigo;
            }
            // Que Hospitalización y la Historia clínica lo muestren sin recargar
            if (typeof HospitalizacionesModule !== 'undefined') HospitalizacionesModule.loadDataFromAPI?.();
            if (typeof HistoriaPanelModule !== 'undefined' && HistoriaPanelModule.cargarResumen) {
                HistoriaPanelModule.cargarResumen().then(() => HistoriaPanelModule.renderLista?.()).catch(() => {});
            }
            alIngresar?.(resultado);
        } catch (e) {
            fallar(`No se pudo ingresar al paciente: ${e.message}`);
            boton.disabled = false;
        }
    }
};

window.IngresoHospitalario = IngresoHospitalario;
