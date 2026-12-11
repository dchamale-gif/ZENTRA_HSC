// ============================================
// REGISTRO RÁPIDO DE PACIENTE (desde la Agenda)
// Siempre pide el nombre y primero busca si el paciente ya está registrado.
// Los demás campos los elige el administrador en Configuración (se guardan en el servidor).
// ============================================

const PacienteRapido = {
    // Campos que se pueden pedir. api = columna del servidor
    CAMPOS: [
        { clave: 'apellidoMaterno', texto: 'Segundo apellido', api: 'apellido_materno' },
        { clave: 'telefono', texto: 'Teléfono', tipo: 'tel', api: 'telefono' },
        { clave: 'dpi', texto: 'DPI', api: 'dpi', modo: 'numeric' },
        { clave: 'codigoInterno', texto: 'Código interno', api: 'codigo_alternativo' },
        { clave: 'fechaNacimiento', texto: 'Fecha de nacimiento', tipo: 'date', api: 'fecha_nacimiento' },
        { clave: 'genero', texto: 'Sexo', tipo: 'select', api: 'genero', opciones: [['M', 'Masculino'], ['F', 'Femenino'], ['O', 'Otro']] },
        { clave: 'email', texto: 'Correo electrónico', tipo: 'email', api: 'email' },
        { clave: 'direccion', texto: 'Dirección', api: 'direccion' },
        { clave: 'municipio', texto: 'Municipio', api: 'municipio' },
        { clave: 'tipoServicio', texto: 'Tipo de servicio', tipo: 'casillas', api: 'tipo_servicio', opciones: 'tipoServicio' },
        { clave: 'motivoConsulta', texto: 'Motivo de consulta', tipo: 'textarea', api: 'motivo_consulta' }
    ],

    // Si el servidor no responde: lo mismo que el servidor usa por defecto
    POR_DEFECTO: { campos: [{ clave: 'telefono', obligatorio: true }, { clave: 'dpi', obligatorio: false }] },

    config: null,

    // ---------- Utilidades ----------
    e(valor) {
        return typeof escapeHtml === 'function' ? escapeHtml(valor ?? '') : String(valor ?? '');
    },

    normalizar(texto) {
        return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    },

    async api(ruta, opciones = {}) {
        const respuesta = await fetch(`${authManager.apiBaseUrl}/api${ruta}`, {
            ...opciones,
            headers: { Authorization: `Bearer ${authManager.getToken()}`, 'Content-Type': 'application/json', ...(opciones.headers || {}) }
        });
        const datos = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok || datos.success === false) throw new Error(datos.message || datos.error || `Error ${respuesta.status}`);
        return datos;
    },

    async cargarConfig() {
        try {
            this.config = (await this.api('/configuracion/paciente_rapido')).data || this.POR_DEFECTO;
        } catch (error) {
            this.config = this.config || this.POR_DEFECTO;
        }
        return this.config;
    },

    // Opciones de "Tipo de servicio": las mismas de la ficha del paciente
    opcionesDe(campo) {
        if (Array.isArray(campo.opciones)) return campo.opciones;
        return TiposServicio.OPCIONES;
    },

    pacientes() {
        return (typeof PacientesModule !== 'undefined' && PacientesModule.state?.pacientes) || [];
    },

    nombreDe(p) {
        return [p.nombre, p.apellidoPaterno || p.apellido_paterno, p.apellidoMaterno || p.apellido_materno].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    },

    // Reparte lo que se escribió en el buscador: "Juan Carlos Pérez López" -> nombres, apellidos
    repartirNombre(texto) {
        const p = String(texto || '').trim().split(/\s+/).filter(Boolean);
        if (p.length <= 1) return { nombre: p[0] || '', paterno: '', materno: '' };
        if (p.length === 2) return { nombre: p[0], paterno: p[1], materno: '' };
        if (p.length === 3) return { nombre: p[0], paterno: p[1], materno: p[2] };
        return { nombre: p.slice(0, 2).join(' '), paterno: p[2], materno: p.slice(3).join(' ') };
    },

    // ---------- Ventana ----------
    // opciones: { texto: lo escrito en el buscador, origen: 'COEX' (agenda) o 'INT' (hospitalización), alCrear(paciente), alElegir(paciente) }
    async abrir({ texto = '', origen = 'COEX', alCrear, alElegir } = {}) {
        if (typeof Permisos !== 'undefined' && !Permisos.puede('caratula', 'edit')) {
            showNotification('No tiene permiso para registrar pacientes', 'warning');
            return;
        }
        if (document.querySelector('.pr-overlay')) return;
        const config = await this.cargarConfig();
        const pedidos = (config.campos || [])
            .map(c => ({ ...this.CAMPOS.find(x => x.clave === c.clave), obligatorio: c.obligatorio }))
            .filter(c => c.clave);
        // Si solo se pide un apellido, ahí va todo lo que no es nombre
        const partes = this.repartirNombre(String(texto).toLocaleUpperCase('es'));
        if (!pedidos.some(c => c.clave === 'apellidoMaterno') && partes.materno) {
            partes.paterno = `${partes.paterno} ${partes.materno}`.trim();
            partes.materno = '';
        }

        const regresar = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay pr-overlay';
        const campoHtml = (c) => {
            const id = `pr_${c.clave}`;
            const req = c.obligatorio ? ' required aria-required="true"' : '';
            const etiqueta = c.tipo === 'casillas'
                ? `<span class="pr-etiqueta" id="${id}_titulo">${this.e(c.texto)}${c.obligatorio ? ' <span class="required">*</span>' : ''}</span>`
                : `<label for="${id}">${this.e(c.texto)}${c.obligatorio ? ' <span class="required">*</span>' : ''}</label>`;
            const valor = c.clave === 'apellidoMaterno' ? this.e(partes.materno) : '';
            let control;
            if (c.tipo === 'select') {
                control = `<select id="${id}" class="form-input" data-pr="${c.clave}"${req}><option value="">Seleccionar…</option>${this.opcionesDe(c).map(([v, t]) => `<option value="${this.e(v)}">${this.e(t)}</option>`).join('')}</select>`;
            } else if (c.tipo === 'casillas') {
                // Se pueden marcar varios (p. ej. Psiquiatría y Psicología)
                control = `<div id="${id}" class="checkbox-group pr-casillas" role="group" aria-labelledby="${id}_titulo" data-pr="${c.clave}" data-pr-casillas tabindex="-1">${this.opcionesDe(c).map(([v, t]) => `<label><input type="checkbox" value="${this.e(v)}"> ${this.e(t)}</label>`).join('')}</div>`;
            } else if (c.tipo === 'textarea') {
                control = `<textarea id="${id}" class="form-input" rows="2" maxlength="500" data-pr="${c.clave}"${req}></textarea>`;
            } else {
                control = `<input id="${id}" class="form-input" type="${c.tipo || 'text'}" data-pr="${c.clave}" value="${valor}" autocomplete="off"${c.modo ? ` inputmode="${c.modo}"` : ''}${c.clave === 'codigoInterno' ? ' maxlength="50"' : ''}${req}>`;
            }
            return `<div class="form-group${['textarea', 'casillas'].includes(c.tipo) ? ' pr-ancho' : ''}">${etiqueta}${control}</div>`;
        };
        overlay.innerHTML = `
            <div class="modal-dialog pr-dialogo" role="dialog" aria-modal="true" aria-labelledby="prTitulo">
                <div class="modal-header">
                    <h2 id="prTitulo">Paciente nuevo</h2>
                    <button type="button" class="close-btn" data-pr-accion="cerrar" aria-label="Cerrar">&times;</button>
                </div>
                <form class="modal-body pr-form" novalidate>
                    <p class="form-hint">Escriba el nombre: primero se revisa si el paciente ya está registrado.</p>
                    <div class="pr-campos">
                        <div class="form-group">
                            <label for="pr_nombre">Nombre(s) <span class="required">*</span></label>
                            <input id="pr_nombre" class="form-input" data-pr="nombre" required aria-required="true" autocomplete="off" value="${this.e(partes.nombre)}">
                        </div>
                        <div class="form-group">
                            <label for="pr_apellidoPaterno">Primer apellido <span class="required">*</span></label>
                            <input id="pr_apellidoPaterno" class="form-input" data-pr="apellidoPaterno" required aria-required="true" autocomplete="off" value="${this.e(partes.paterno)}">
                        </div>
                    </div>
                    <section class="pr-coincidencias" aria-live="polite" aria-label="Pacientes ya registrados con ese nombre"></section>
                    ${pedidos.length ? `<div class="pr-campos">${pedidos.map(campoHtml).join('')}</div>` : ''}
                    <p class="pr-error" role="alert" hidden></p>
                    <div class="pr-pie">
                        <button type="button" class="btn btn-secondary" data-pr-accion="cerrar">Cancelar</button>
                        <button type="submit" class="btn btn-primary" data-pr-accion="crear"><i class="fas fa-user-plus" aria-hidden="true"></i> Crear paciente</button>
                    </div>
                </form>
            </div>`;
        document.body.appendChild(overlay);

        const form = overlay.querySelector('form');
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
            if (e.target === overlay || e.target.closest('[data-pr-accion="cerrar"]')) return cerrar();
            const usar = e.target.closest('[data-pr-usar]');
            if (usar) {
                const p = this.pacientes().find(x => String(x.id) === usar.dataset.prUsar);
                if (p) {
                    cerrar();
                    alElegir?.(p);
                }
            }
        });
        // Igual que la ficha: todo en mayúsculas, menos el correo
        form.addEventListener('input', (e) => {
            const el = e.target;
            const esTexto = (el.tagName === 'INPUT' && ['text', 'tel', ''].includes(el.getAttribute('type') || '')) || el.tagName === 'TEXTAREA';
            if (esTexto && !e.isComposing) {
                const mayus = el.value.toLocaleUpperCase('es');
                if (mayus !== el.value) {
                    const { selectionStart: a, selectionEnd: b } = el;
                    el.value = mayus;
                    try { el.setSelectionRange(a, b); } catch (err) { /* sin cursor */ }
                }
            }
            if (['nombre', 'apellidoPaterno', 'apellidoMaterno'].includes(el.dataset.pr)) this.mostrarCoincidencias(overlay);
        });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.crear(overlay, pedidos, { cerrar, alCrear, origen });
        });

        this.mostrarCoincidencias(overlay);
        const nombre = overlay.querySelector('#pr_nombre');
        nombre.focus();
        nombre.setSelectionRange(nombre.value.length, nombre.value.length);
    },

    valores(overlay) {
        const v = {};
        overlay.querySelectorAll('[data-pr]').forEach(el => {
            if (el.hasAttribute('data-pr-casillas')) {
                v[el.dataset.pr] = TiposServicio.unir([...el.querySelectorAll('input:checked')].map(c => c.value)) || '';
                return;
            }
            // Solo los textos van en mayúsculas: las listas guardan su valor tal cual y el correo no se cambia
            const esTexto = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'tel'].includes(el.type));
            v[el.dataset.pr] = esTexto ? el.value.trim().toLocaleUpperCase('es') : el.value.trim();
        });
        return v;
    },

    // Pacientes registrados cuyo nombre contiene todo lo escrito
    buscar(v) {
        const palabras = this.normalizar([v.nombre, v.apellidoPaterno, v.apellidoMaterno].join(' ')).split(' ').filter(Boolean);
        if (!palabras.length) return [];
        return this.pacientes().filter(p => {
            const nombre = this.normalizar(this.nombreDe(p));
            return palabras.every(x => nombre.includes(x));
        });
    },

    mostrarCoincidencias(overlay) {
        const caja = overlay.querySelector('.pr-coincidencias');
        const v = this.valores(overlay);
        if (!this.normalizar(`${v.nombre} ${v.apellidoPaterno}`)) {
            caja.innerHTML = '';
            return;
        }
        const encontrados = this.buscar(v);
        if (!encontrados.length) {
            caja.innerHTML = '<p class="pr-sin-coincidencias"><i class="fas fa-circle-check" aria-hidden="true"></i> No hay pacientes registrados con ese nombre.</p>';
            return;
        }
        const max = 5;
        caja.innerHTML = `
            <p class="pr-coincidencias-titulo"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
                ${encontrados.length === 1 ? 'Ya hay 1 paciente' : `Ya hay ${encontrados.length} pacientes`} con ese nombre. Si es uno de ellos, úselo en lugar de crear otro:</p>
            <ul>
                ${encontrados.slice(0, max).map(p => `
                    <li>
                        <span><strong>${this.e(this.nombreDe(p))}</strong>
                            <small>${[p.codigoInterno ? `Código ${p.codigoInterno}` : '', p.dpi ? `DPI ${p.dpi}` : '', p.telefono ? `Tel. ${p.telefono}` : ''].filter(Boolean).map(t => this.e(t)).join(' · ') || 'Sin DPI ni teléfono'}</small></span>
                        <button type="button" class="btn btn-secondary btn-small" data-pr-usar="${this.e(p.id)}">Usar este</button>
                    </li>`).join('')}
            </ul>
            ${encontrados.length > max ? `<p class="form-hint">Y ${encontrados.length - max} más: escriba también el apellido para acotar.</p>` : ''}`;
    },

    async crear(overlay, pedidos, { cerrar, alCrear, origen = 'COEX' }) {
        const error = overlay.querySelector('.pr-error');
        const mostrarError = (texto, campo) => {
            error.textContent = texto;
            error.hidden = false;
            if (campo) overlay.querySelector(`[data-pr="${campo}"]`)?.focus();
        };
        error.hidden = true;
        const v = this.valores(overlay);
        if (!v.nombre) return mostrarError('Escriba el nombre del paciente.', 'nombre');
        if (!v.apellidoPaterno) return mostrarError('Escriba el primer apellido del paciente.', 'apellidoPaterno');
        const falta = pedidos.find(c => c.obligatorio && !v[c.clave]);
        if (falta) return mostrarError(`Falta ${falta.texto.toLowerCase()}.`, falta.clave);
        if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return mostrarError('El correo no tiene un formato válido.', 'email');

        // Mismo nombre completo: confirmar antes de duplicar
        const completo = this.normalizar([v.nombre, v.apellidoPaterno, v.apellidoMaterno].join(' '));
        const igual = this.pacientes().find(p => this.normalizar(this.nombreDe(p)) === completo);
        if (igual && !confirm(`Ya existe un paciente llamado ${this.nombreDe(igual)}. ¿Crear otro paciente con el mismo nombre?`)) return;

        // Sin código escrito, el servidor asigna el siguiente correlativo con COEX o INT según de dónde se crea
        const datos = { nombre: v.nombre, apellido_paterno: v.apellidoPaterno, origen: origen === 'INT' ? 'INT' : 'COEX' };
        pedidos.forEach(c => { if (v[c.clave]) datos[c.api] = v[c.clave]; });

        const boton = overlay.querySelector('[data-pr-accion="crear"]');
        boton.disabled = true;
        try {
            const respuesta = await this.api('/pacientes', { method: 'POST', body: JSON.stringify(datos) });
            const crudo = respuesta.paciente || respuesta.data || respuesta;
            const paciente = typeof DataNormalizer !== 'undefined' ? DataNormalizer.normalizePaciente(crudo) : crudo;
            // Que los buscadores lo encuentren de inmediato
            this.agregarALasListas(paciente);
            showNotification(`Paciente ${this.nombreDe(paciente)} registrado${paciente.codigoInterno ? ` con el código ${paciente.codigoInterno}` : ''}`, 'success');
            cerrar();
            alCrear?.(paciente);
        } catch (e) {
            mostrarError(`No se pudo crear el paciente: ${e.message}`);
            boton.disabled = false;
        }
    },

    agregarALasListas(paciente) {
        const listas = new Set([this.pacientes()]);
        if (typeof HistoriaClinicaModule !== 'undefined' && Array.isArray(HistoriaClinicaModule.state?.pacientes)) {
            listas.add(HistoriaClinicaModule.state.pacientes);
        }
        listas.forEach(lista => {
            if (!lista.some(p => String(p.id) === String(paciente.id))) lista.push(paciente);
        });
        try { PacientesModule?.renderPacientes?.(); } catch (e) { /* la lista se verá al entrar a Pacientes */ }
    },

    // ---------- Configuración ----------
    async montarConfiguracion() {
        const caja = document.getElementById('pacienteRapidoConfig');
        if (!caja) return;
        caja.innerHTML = '<p class="form-hint">Cargando…</p>';
        const config = await this.cargarConfig();
        const elegidos = new Map((config.campos || []).map(c => [c.clave, c.obligatorio]));
        const fila = (texto, pedir, obligatorio, clave) => `
            <tr${clave ? ` data-pr-config="${clave}"` : ''}>
                <td>${this.e(texto)}</td>
                <td class="pr-centro"><input type="checkbox" aria-label="Pedir ${this.e(texto)}" data-pr-pedir ${pedir ? 'checked' : ''} ${clave ? '' : 'disabled'}></td>
                <td class="pr-centro"><input type="checkbox" aria-label="${this.e(texto)} obligatorio" data-pr-obligatorio ${obligatorio ? 'checked' : ''} ${clave && pedir ? '' : 'disabled'}></td>
            </tr>`;
        caja.innerHTML = `
            <div class="table-responsive">
                <table class="data-table pr-tabla">
                    <thead><tr><th>Campo</th><th class="pr-centro">Pedir</th><th class="pr-centro">Obligatorio</th></tr></thead>
                    <tbody>
                        ${fila('Nombre(s) — siempre', true, true)}
                        ${fila('Primer apellido — siempre', true, true)}
                        ${this.CAMPOS.map(c => fila(c.texto, elegidos.has(c.clave), elegidos.get(c.clave) === true, c.clave)).join('')}
                    </tbody>
                </table>
            </div>
            <div class="pr-pie">
                <button type="button" class="btn btn-primary" data-pr-guardar><i class="fas fa-floppy-disk" aria-hidden="true"></i> Guardar campos</button>
            </div>`;
        caja.onchange = (e) => {
            const tr = e.target.closest('[data-pr-config]');
            if (!tr || !e.target.matches('[data-pr-pedir]')) return;
            const obligatorio = tr.querySelector('[data-pr-obligatorio]');
            obligatorio.disabled = !e.target.checked;
            if (!e.target.checked) obligatorio.checked = false;
        };
        caja.onclick = async (e) => {
            const boton = e.target.closest('[data-pr-guardar]');
            if (!boton) return;
            const campos = [...caja.querySelectorAll('[data-pr-config]')]
                .filter(tr => tr.querySelector('[data-pr-pedir]').checked)
                .map(tr => ({ clave: tr.dataset.prConfig, obligatorio: tr.querySelector('[data-pr-obligatorio]').checked }));
            boton.disabled = true;
            try {
                this.config = (await this.api('/configuracion/paciente_rapido', { method: 'PUT', body: JSON.stringify({ campos }) })).data;
                showNotification('Campos del registro rápido guardados', 'success');
            } catch (error) {
                showNotification(`No se pudo guardar: ${error.message}`, 'error');
            } finally {
                boton.disabled = false;
            }
        };
    }
};

window.PacienteRapido = PacienteRapido;
