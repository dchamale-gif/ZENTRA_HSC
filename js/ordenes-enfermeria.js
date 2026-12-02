// ============================================
// MÓDULO DE ÓRDENES DE ENFERMERÍA
// ============================================
// Vista dividida: a la izquierda la orden del médico (texto libre, solo lectura), a la
// derecha la traducción de enfermería en indicaciones concretas, con las medicinas y
// conceptos del catálogo. Ambas quedan a la vista a la vez.

const OrdenesEnfermeriaModule = {
    TIPOS: [
        { valor: 'medicamento', texto: 'Medicamento' },
        { valor: 'concepto', texto: 'Concepto / insumo' },
        { valor: 'procedimiento', texto: 'Procedimiento' },
        { valor: 'cuidado', texto: 'Cuidado' },
        { valor: 'control_signos', texto: 'Signos vitales' },
        { valor: 'dieta', texto: 'Dieta' },
        { valor: 'laboratorio', texto: 'Laboratorio' },
        { valor: 'otro', texto: 'Otro' }
    ],

    ESTADOS: [
        { valor: 'pendiente', texto: 'Pendiente' },
        { valor: 'cumplida', texto: 'Cumplida' },
        { valor: 'suspendida', texto: 'Suspendida' }
    ],

    state: {
        ordenes: [],
        seleccionada: null,
        busqueda: '',
        filtro: 'por_traducir',
        cargando: false,
        sinGuardar: false,
        iniciado: false,
        catalogo: null
    },

    init() {
        if (this.state.iniciado) return;
        this.state.iniciado = true;

        document.getElementById('oeBuscar')?.addEventListener('input', e => {
            this.state.busqueda = e.target.value;
            this.renderLista();
        });
        document.getElementById('oeFiltros')?.addEventListener('click', e => {
            const boton = e.target.closest('[data-oe-filtro]');
            if (!boton) return;
            this.state.filtro = boton.dataset.oeFiltro;
            document.querySelectorAll('#oeFiltros [data-oe-filtro]').forEach(b => {
                const activo = b === boton;
                b.classList.toggle('activo', activo);
                b.setAttribute('aria-pressed', String(activo));
            });
            this.renderLista();
        });
        document.getElementById('oeActualizar')?.addEventListener('click', () => this.cargar());
        // Órdenes nuevas del médico o historias cerradas (en otra ventana o por otro usuario)
        document.addEventListener('zentra:ordenes-cambiaron', e => {
            if (e.detail?.origen === 'ordenes-enfermeria' && !e.detail.remoto) return;
            if (typeof ZentraSync === 'undefined' || ZentraSync.estaVisible('ordenes-enfermeria')) this.refrescar();
        });
        if (typeof ZentraSync !== 'undefined') ZentraSync.registrar('ordenes-enfermeria', () => this.refrescar());
        document.getElementById('oeLista')?.addEventListener('click', e => {
            const item = e.target.closest('[data-oe-orden]');
            if (item) this.seleccionar(item.dataset.oeOrden);
        });

        const panel = document.getElementById('oeEnfermeria');
        if (panel) this.conectarEditor(panel, {
            cambio: () => { this.state.sinGuardar = true; },
            guardado: async () => {
                this.state.sinGuardar = false;
                await this.cargar();
            }
        });

        window.addEventListener('beforeunload', e => {
            if (this.state.sinGuardar) e.preventDefault();
        });
    },

    // ---------- Editor de la traducción ----------
    // El editor vive en esta pantalla y dentro de la historia clínica, a veces los dos a la vez:
    // cada uno es un formulario [data-oe-editor] y todo se busca dentro de él, nunca por id.
    // ctx: { cambio(), guardado(orden), cancelar?() }
    parte(raiz, nombre) {
        return raiz?.querySelector(`[data-oe="${nombre}"]`) || null;
    },

    conectarEditor(contenedor, ctx) {
        const raizDe = e => e.target.closest('[data-oe-editor]');
        const esBuscador = e => e.target.matches('[data-oe="catalogo-buscar"]');
        contenedor.addEventListener('input', e => {
            const raiz = raizDe(e);
            if (!raiz) return;
            if (esBuscador(e)) return this.buscarEnCatalogo(raiz, e.target.value);
            ctx.cambio();
        });
        contenedor.addEventListener('change', e => {
            if (raizDe(e) && !esBuscador(e)) ctx.cambio();
        });
        contenedor.addEventListener('focusin', e => {
            if (esBuscador(e)) this.cargarCatalogo();
        });
        contenedor.addEventListener('keydown', e => {
            if (!esBuscador(e)) return;
            const raiz = raizDe(e);
            const primero = () => this.parte(raiz, 'catalogo-resultados')?.querySelector('[data-oe-catalogo]');
            if (e.key === 'Enter') {
                e.preventDefault();
                primero()?.click();
            }
            if (e.key === 'Escape') {
                e.stopPropagation();
                e.target.value = '';
                this.buscarEnCatalogo(raiz, '');
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                primero()?.focus();
            }
        });
        contenedor.addEventListener('click', e => {
            const raiz = raizDe(e);
            if (!raiz) return;
            const item = e.target.closest('[data-oe-catalogo]');
            if (item) {
                this.agregarDelCatalogo(raiz, Number(item.dataset.oeCatalogo));
                return ctx.cambio();
            }
            const accion = e.target.closest('[data-oe-accion]');
            if (!accion) return;
            const { oeAccion, indice } = accion.dataset;
            if (oeAccion === 'agregar') { this.agregarFila(raiz); ctx.cambio(); }
            if (oeAccion === 'quitar') { this.quitarFila(raiz, Number(indice)); ctx.cambio(); }
            if (oeAccion === 'servicios') { this.agregarServiciosDelMedico(raiz); ctx.cambio(); }
            if (oeAccion === 'eliminar') this.eliminar(raiz, ctx);
            if (oeAccion === 'cancelar') ctx.cancelar?.();
        });
        contenedor.addEventListener('submit', e => {
            const raiz = raizDe(e);
            if (!raiz) return;
            e.preventDefault();
            this.guardar(raiz, ctx);
        });
    },

    // ---------- Utilidades ----------
    puedeEditar() {
        return Permisos.puede('ordenes_enfermeria', 'edit');
    },

    async api(path = '', options = {}) {
        const response = await fetch(`${authManager.apiBaseUrl}/api/ordenes-enfermeria${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${authManager.getToken()}`,
                'Content-Type': 'application/json',
                ...(options.headers || {})
            }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) throw new Error(data.message || `Error ${response.status}`);
        return data;
    },

    nombrePaciente(o) {
        return [o.paciente_nombre, o.paciente_apellido_paterno, o.paciente_apellido_materno].filter(Boolean).join(' ');
    },

    fecha(valor) {
        if (!valor) return '—';
        return typeof formatFecha === 'function' ? formatFecha(String(valor).split('T')[0]) : String(valor).split('T')[0];
    },

    // Situación de la traducción, para la lista y el encabezado
    situacion(o) {
        if (o.estado === 'cancelada') return { clave: 'cancelada', texto: 'Orden cancelada' };
        // Con la historia clínica cerrada ya no hay nada por traducir
        if (o.historia_estado === 'cerrada' && !o.enfermeria_id) return { clave: 'cancelada', texto: 'Sin transcripción' };
        if (!o.enfermeria_id) return { clave: 'por-traducir', texto: 'Por traducir' };
        if (o.historia_estado === 'cerrada') return { clave: 'cumplida', texto: 'Historia cerrada' };
        if (o.orden_cambio) return { clave: 'cambio', texto: 'El médico la modificó' };
        const items = o.indicaciones || [];
        const abiertas = items.filter(i => i.estado === 'pendiente').length;
        if (items.length && abiertas === 0) return { clave: 'cumplida', texto: 'Cumplida' };
        if (abiertas < items.length) return { clave: 'en-curso', texto: 'En curso' };
        return { clave: 'traducida', texto: 'Traducida' };
    },

    confirmarDescartar() {
        return !this.state.sinGuardar || confirm('Hay cambios sin guardar en la orden de enfermería. ¿Descartarlos?');
    },

    // ---------- Catálogo de medicinas y conceptos ----------
    normalizar(texto) {
        return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    },

    async cargarCatalogo() {
        if (this.state.catalogo) return this.state.catalogo;
        if (this._catalogoPromesa) return this._catalogoPromesa;
        const pedir = async path => {
            const response = await fetch(`${authManager.apiBaseUrl}${path}`, { headers: { Authorization: `Bearer ${authManager.getToken()}` } });
            if (!response.ok) throw new Error(`Error ${response.status}`);
            return response.json();
        };
        this._catalogoPromesa = Promise.allSettled([
            pedir('/api/medicinas?activo=true'),
            pedir('/api/codigos-articulos?activo=true')
        ]).then(([medicinas, articulos]) => {
            const lista = [];
            if (medicinas.status === 'fulfilled') {
                (medicinas.value.medicinas || []).forEach(m => lista.push({
                    origen: 'medicina',
                    id: String(m.id),
                    nombre: m.nombre || 'Sin nombre',
                    codigo: m.codigo_interno || m.codigo_externo || m.codigo_barra || '',
                    detalle: [m.presentacion, m.concentracion].filter(Boolean).join(' ')
                }));
            }
            if (articulos.status === 'fulfilled') {
                (articulos.value.articulos || []).forEach(a => lista.push({
                    origen: 'articulo',
                    id: String(a.id),
                    nombre: a.nombre_articulo || 'Sin nombre',
                    codigo: a.codigo || a.codigo_barras || a.codigo_alternativo || '',
                    detalle: a.categoria || a.tipo || ''
                }));
            }
            lista.forEach(item => { item.busqueda = this.normalizar(`${item.nombre} ${item.codigo} ${item.detalle}`); });
            this._catalogoPromesa = null;
            if (medicinas.status === 'rejected' && articulos.status === 'rejected') {
                showNotification('No se pudo cargar el catálogo de medicinas y conceptos', 'warning');
                return [];
            }
            this.state.catalogo = lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
            // Quien ya escribió mientras cargaba ve sus resultados
            document.querySelectorAll('[data-oe="catalogo-buscar"]').forEach(buscador => {
                if (buscador.value) this.buscarEnCatalogo(buscador.closest('[data-oe-editor]'), buscador.value);
            });
            return this.state.catalogo;
        });
        return this._catalogoPromesa;
    },

    buscarEnCatalogo(raiz, texto) {
        const resultados = this.parte(raiz, 'catalogo-resultados');
        const buscador = this.parte(raiz, 'catalogo-buscar');
        if (!resultados) return;
        const termino = this.normalizar(texto).trim();
        if (!termino) {
            resultados.hidden = true;
            buscador?.setAttribute('aria-expanded', 'false');
            return;
        }
        if (!this.state.catalogo) {
            resultados.innerHTML = '<li class="oe-catalogo-vacio">Cargando catálogo…</li>';
        } else {
            const palabras = termino.split(/\s+/);
            raiz._coincidencias = this.state.catalogo.filter(item => palabras.every(p => item.busqueda.includes(p))).slice(0, 8);
            resultados.innerHTML = raiz._coincidencias.length
                ? raiz._coincidencias.map((item, i) => `
                    <li role="option">
                        <button type="button" class="oe-catalogo-item" data-oe-catalogo="${i}">
                            <span>${escapeHtml(item.nombre)}${item.detalle ? ` <small>${escapeHtml(item.detalle)}</small>` : ''}</span>
                            <small>${item.origen === 'medicina' ? 'Medicina' : 'Concepto'}${item.codigo ? ` · ${escapeHtml(item.codigo)}` : ''}</small>
                        </button>
                    </li>`).join('')
                : '<li class="oe-catalogo-vacio">Sin resultados. Los medicamentos deben estar registrados en Medicinas; otras indicaciones se pueden escribir con "Agregar indicación".</li>';
        }
        resultados.hidden = false;
        buscador?.setAttribute('aria-expanded', 'true');
    },

    agregarDelCatalogo(raiz, indice) {
        const item = raiz._coincidencias?.[indice];
        if (!item) return;
        const filas = this.leerFilas(raiz).filter(f => f.descripcion || f.dosis || f.via || f.frecuencia || f.horario);
        filas.push(this.filaVacia({
            tipo: item.origen === 'medicina' ? 'medicamento' : 'concepto',
            descripcion: item.nombre,
            catalogo: { origen: item.origen, id: item.id, codigo: item.codigo, nombre: item.nombre, detalle: item.detalle }
        }));
        this.redibujarFilas(raiz, filas);
        const buscador = this.parte(raiz, 'catalogo-buscar');
        if (buscador) {
            buscador.value = '';
            this.buscarEnCatalogo(raiz, '');
        }
        // Siguiente paso natural: la dosis de lo que se acaba de agregar
        this.parte(raiz, 'filas')?.querySelector('.oe-fila:last-child [data-campo="dosis"]')?.focus();
    },

    // ---------- Carga ----------
    async cargar() {
        this.init();
        const lista = document.getElementById('oeLista');
        if (!lista) return;
        this.state.cargando = true;
        if (!this.state.ordenes.length) lista.innerHTML = '<p class="oe-vacio">Cargando órdenes…</p>';

        try {
            const { data } = await this.api();
            this.state.ordenes = data || [];
            this.renderLista();
            // Mantener la selección (con datos frescos) si sigue existiendo y no hay cambios pendientes
            const actual = this.state.seleccionada;
            if (actual && !this.state.sinGuardar) {
                const fresca = this.state.ordenes.find(o => String(o.id) === String(actual.id));
                fresca ? this.seleccionar(fresca.id, { forzar: true }) : this.limpiarSeleccion();
            } else if (!actual) {
                this.limpiarSeleccion();
            }
        } catch (error) {
            lista.innerHTML = `<p class="oe-vacio">No se pudieron cargar las órdenes.<br><small>${escapeHtml(error.message)}</small></p>`;
        } finally {
            this.state.cargando = false;
        }
    },

    // Abre la pantalla con una orden médica ya elegida (desde Órdenes médicas)
    async abrir(ordenMedicaId) {
        if (!this.confirmarDescartar()) return;
        this.state.sinGuardar = false;
        this.state.filtro = 'todas';
        document.querySelectorAll('#oeFiltros [data-oe-filtro]').forEach(b => {
            const activo = b.dataset.oeFiltro === 'todas';
            b.classList.toggle('activo', activo);
            b.setAttribute('aria-pressed', String(activo));
        });
        this.state.seleccionada = { id: ordenMedicaId };
        navigateToPage('ordenes-enfermeria');
    },

    // ---------- Lista ----------
    filtradas() {
        const texto = this.state.busqueda.trim().toLocaleLowerCase('es');
        return this.state.ordenes.filter(o => {
            const s = this.situacion(o).clave;
            if (this.state.filtro === 'por_traducir' && !['por-traducir', 'cambio'].includes(s)) return false;
            if (this.state.filtro === 'traducidas' && ['por-traducir', 'cancelada'].includes(s)) return false;
            if (!texto) return true;
            return `${this.nombrePaciente(o)} ${o.paciente_dpi || ''} ${o.doctor || ''} ${o.descripcion || ''} ${o.id}`
                .toLocaleLowerCase('es').includes(texto);
        });
    },

    renderLista() {
        const lista = document.getElementById('oeLista');
        if (!lista) return;
        const ordenes = this.filtradas();
        const porTraducir = this.state.ordenes.filter(o => ['por-traducir', 'cambio'].includes(this.situacion(o).clave)).length;
        const contador = document.getElementById('oeContadorPendientes');
        if (contador) {
            contador.textContent = porTraducir;
            contador.hidden = porTraducir === 0;
        }

        if (!ordenes.length) {
            const mensaje = this.state.filtro === 'por_traducir' && !this.state.busqueda
                ? 'No hay órdenes médicas pendientes de traducir.'
                : 'No hay órdenes que coincidan.';
            lista.innerHTML = `<p class="oe-vacio">${mensaje}</p>`;
            return;
        }

        const seleccionadaId = String(this.state.seleccionada?.id ?? '');
        lista.innerHTML = ordenes.map(o => {
            const s = this.situacion(o);
            const activa = String(o.id) === seleccionadaId;
            return `
                <button type="button" class="oe-item${activa ? ' activa' : ''}" data-oe-orden="${o.id}" aria-pressed="${activa}">
                    <span class="oe-item-fila">
                        <strong>${escapeHtml(this.nombrePaciente(o))}</strong>
                        <span class="oe-item-fecha">${this.fecha(o.fecha_orden)}</span>
                    </span>
                    <span class="oe-item-desc">${escapeHtml(o.descripcion || '')}</span>
                    <span class="oe-item-fila">
                        <small>${escapeHtml(o.doctor || 'Sin médico')}</small>
                        <span class="oe-situacion oe-situacion-${s.clave}">${s.texto}</span>
                    </span>
                </button>`;
        }).join('');
    },

    // ---------- Selección ----------
    seleccionar(id, { forzar = false } = {}) {
        const orden = this.state.ordenes.find(o => String(o.id) === String(id));
        if (!orden) return;
        if (!forzar && String(this.state.seleccionada?.id) !== String(id) && !this.confirmarDescartar()) return;

        this.state.seleccionada = orden;
        this.state.sinGuardar = false;
        this.renderLista();
        this.renderMedico(orden);
        this.renderEnfermeria(orden);
        document.getElementById('oeLayout')?.classList.add('con-seleccion');
    },

    limpiarSeleccion() {
        this.state.seleccionada = null;
        this.state.sinGuardar = false;
        document.getElementById('oeLayout')?.classList.remove('con-seleccion');
        const medico = document.getElementById('oeMedico');
        const enfermeria = document.getElementById('oeEnfermeria');
        if (medico) medico.innerHTML = `
            <div class="oe-panel-vacio">
                <i class="fas fa-file-prescription" aria-hidden="true"></i>
                <p>Elija una orden de la lista para ver lo que indicó el médico.</p>
            </div>`;
        if (enfermeria) enfermeria.innerHTML = `
            <div class="oe-panel-vacio">
                <i class="fas fa-user-nurse" aria-hidden="true"></i>
                <p>Aquí escribirá las indicaciones de enfermería y agregará las medicinas y conceptos del catálogo, con la orden del médico a la vista.</p>
            </div>`;
    },

    renderMedico(o) {
        const panel = document.getElementById('oeMedico');
        if (!panel) return;
        const servicios = Array.isArray(o.servicios) ? o.servicios : [];
        panel.innerHTML = `
            <header class="oe-panel-header">
                <div>
                    <span class="oe-panel-etiqueta"><i class="fas fa-user-doctor" aria-hidden="true"></i> Orden del médico</span>
                    <h2>${escapeHtml(this.nombrePaciente(o))}</h2>
                    <p class="oe-panel-sub">DPI ${escapeHtml(o.paciente_dpi || 'N/A')} · Orden #${o.id}</p>
                </div>
                <span class="oe-situacion oe-situacion-medica-${escapeHtml(o.estado)}">${escapeHtml(o.estado.charAt(0).toUpperCase() + o.estado.slice(1))}</span>
            </header>
            <dl class="oe-datos">
                <div><dt>Médico</dt><dd>${escapeHtml(o.doctor || '—')}</dd></div>
                <div><dt>Fecha</dt><dd>${this.fecha(o.fecha_orden)}</dd></div>
            </dl>
            <section class="oe-bloque">
                <h3>Orden del médico</h3>
                <p class="oe-texto">${escapeHtml(o.descripcion || '—')}</p>
            </section>
            ${servicios.length ? `
            <section class="oe-bloque">
                <h3>Servicios solicitados</h3>
                <ul class="oe-servicios">
                    ${servicios.map(s => `<li><span>${escapeHtml(s.nombre)}</span><small>${escapeHtml(s.categoria || '')}</small></li>`).join('')}
                </ul>
            </section>` : ''}
            ${o.notas ? `
            <section class="oe-bloque">
                <h3>Notas del médico</h3>
                <p class="oe-texto">${escapeHtml(o.notas)}</p>
            </section>` : ''}`;
    },

    // Lo de una historia clínica cerrada queda en solo lectura
    editable(o) {
        return this.puedeEditar() && o.historia_estado !== 'cerrada';
    },

    renderEnfermeria(o) {
        const panel = document.getElementById('oeEnfermeria');
        if (!panel) return;
        const s = this.situacion(o);
        const autor = o.enfermeria_id
            ? `Última actualización: ${escapeHtml(o.actualizado_por_nombre || o.creado_por_nombre || '—')} · ${escapeHtml(typeof formatFechaHora === 'function' ? formatFechaHora(o.enfermeria_actualizada) : String(o.enfermeria_actualizada || ''))}`
            : 'Todavía no se ha traducido esta orden.';

        panel.innerHTML = `
            <form class="oe-form" data-oe-editor data-prefijo="oe" novalidate>
                <header class="oe-panel-header">
                    <div>
                        <span class="oe-panel-etiqueta"><i class="fas fa-user-nurse" aria-hidden="true"></i> Orden de enfermería</span>
                        <h2>Indicaciones para el paciente</h2>
                        <p class="oe-panel-sub">${autor}</p>
                    </div>
                    <span class="oe-situacion oe-situacion-${s.clave}">${s.texto}</span>
                </header>
                ${this.htmlEditor(o, 'oe')}
            </form>`;
        panel.querySelector('[data-oe-editor]')._orden = o;
    },

    // Cuerpo del editor (avisos, catálogo, indicaciones, observaciones y botones).
    // prefijo: distingue los id de cada editor cuando hay más de uno en la página.
    htmlEditor(o, prefijo, { cancelar = false } = {}) {
        const editable = this.editable(o);
        const indicaciones = (o.indicaciones && o.indicaciones.length)
            ? o.indicaciones
            : (editable ? [this.filaVacia()] : []);
        return `
                ${o.orden_cambio ? `
                <div class="oe-aviso" role="status">
                    <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
                    <span>El médico modificó su orden después de la última traducción. Revise las indicaciones y guarde para confirmarlas.</span>
                </div>` : ''}
                ${o.historia_estado === 'cerrada' ? `
                <div class="oe-aviso" role="status">
                    <i class="fas fa-lock" aria-hidden="true"></i>
                    <span>La historia clínica de esta orden${o.historia_fecha ? ` (${this.fecha(o.historia_fecha)})` : ''} está cerrada; la transcripción queda en solo lectura.</span>
                </div>` : ''}
                ${o.estado === 'cancelada' ? `
                <div class="oe-aviso" role="status">
                    <i class="fas fa-ban" aria-hidden="true"></i>
                    <span>El médico canceló esta orden. Suspenda las indicaciones que sigan pendientes.</span>
                </div>` : ''}

                ${editable ? `
                <div class="oe-catalogo">
                    <label for="${prefijo}CatalogoBuscar">Agregar medicina o concepto del catálogo</label>
                    <div class="saldo-busqueda">
                        <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
                        <input type="search" id="${prefijo}CatalogoBuscar" data-oe="catalogo-buscar" placeholder="Buscar por nombre o código" autocomplete="off"
                            role="combobox" aria-expanded="false" aria-controls="${prefijo}CatalogoResultados" aria-autocomplete="list">
                    </div>
                    <ul class="oe-catalogo-resultados" id="${prefijo}CatalogoResultados" data-oe="catalogo-resultados" role="listbox" aria-label="Resultados del catálogo" hidden></ul>
                </div>
                <div class="oe-filas" data-oe="filas">
                    ${indicaciones.map((item, i) => this.renderFila(item, i, prefijo)).join('')}
                </div>
                <div class="oe-acciones-filas">
                    <button type="button" class="btn btn-secondary" data-oe-accion="agregar"><i class="fas fa-plus" aria-hidden="true"></i> Agregar indicación</button>
                    ${(o.servicios || []).length ? `<button type="button" class="btn btn-outline" data-oe-accion="servicios"><i class="fas fa-arrow-right" aria-hidden="true"></i> Traer servicios solicitados</button>` : ''}
                </div>
                <div class="form-group oe-observaciones">
                    <label for="${prefijo}Observaciones">Observaciones de enfermería</label>
                    <textarea id="${prefijo}Observaciones" data-oe="observaciones" rows="3" maxlength="2000" placeholder="Alergias, precauciones, coordinación con otros turnos…">${escapeHtml(o.observaciones || '')}</textarea>
                </div>
                <footer class="oe-pie">
                    ${o.enfermeria_id ? '<button type="button" class="btn btn-outline oe-eliminar" data-oe-accion="eliminar"><i class="fas fa-trash" aria-hidden="true"></i> Eliminar</button>' : ''}
                    ${cancelar ? '<button type="button" class="btn btn-secondary" data-oe-accion="cancelar">Cancelar</button>' : ''}
                    <button type="submit" class="btn btn-primary" data-oe="guardar"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Guardar orden de enfermería</button>
                </footer>
                ` : this.renderSoloLectura(indicaciones, o)}`;
    },

    renderSoloLectura(indicaciones, o) {
        if (!indicaciones.length) return '<p class="oe-vacio">Enfermería aún no ha traducido esta orden.</p>';
        return `
            <ol class="oe-lectura">
                ${indicaciones.map(item => `
                    <li>
                        <span class="oe-lectura-tipo">${escapeHtml(this.TIPOS.find(t => t.valor === item.tipo)?.texto || 'Otro')}${item.catalogo ? ` · Del catálogo${item.catalogo.codigo ? ` (${escapeHtml(item.catalogo.codigo)})` : ''}` : ''}</span>
                        <strong>${escapeHtml(item.descripcion)}</strong>
                        <small>${['dosis', 'via', 'frecuencia', 'horario'].map(c => item[c]).filter(Boolean).map(escapeHtml).join(' · ')}</small>
                        <span class="oe-situacion oe-estado-${escapeHtml(item.estado)}">${escapeHtml(this.ESTADOS.find(e => e.valor === item.estado)?.texto || '')}</span>
                    </li>`).join('')}
            </ol>
            ${o.observaciones ? `<section class="oe-bloque"><h3>Observaciones</h3><p class="oe-texto">${escapeHtml(o.observaciones)}</p></section>` : ''}`;
    },

    filaVacia(datos = {}) {
        // Los medicamentos entran desde el catálogo; una fila escrita a mano empieza como cuidado
        return { tipo: 'cuidado', descripcion: '', dosis: '', via: '', frecuencia: '', horario: '', estado: 'pendiente', ...datos };
    },

    renderFila(item, i, prefijo = 'oe') {
        const id = `${prefijo}Fila${i}`;
        const opciones = (lista, valor) => lista.map(op => `<option value="${op.valor}"${op.valor === valor ? ' selected' : ''}>${op.texto}</option>`).join('');
        return `
            <fieldset class="oe-fila" data-indice="${i}"${item.catalogo ? ` data-catalogo="${escapeHtml(JSON.stringify(item.catalogo))}"` : ''}>
                <legend class="sr-only">Indicación ${i + 1}</legend>
                <div class="oe-fila-cabecera">
                    <span class="oe-fila-numero">${i + 1}</span>
                    <label class="sr-only" for="${id}Tipo">Tipo</label>
                    <select id="${id}Tipo" data-campo="tipo" class="form-input">${opciones(this.TIPOS, item.tipo)}</select>
                    <label class="sr-only" for="${id}Estado">Estado</label>
                    <select id="${id}Estado" data-campo="estado" class="form-input oe-fila-estado">${opciones(this.ESTADOS, item.estado)}</select>
                    <button type="button" class="btn-accion btn-accion-icono btn-accion-peligro" data-oe-accion="quitar" data-indice="${i}" title="Quitar indicación" aria-label="Quitar indicación ${i + 1}"><i class="fas fa-xmark" aria-hidden="true"></i></button>
                </div>
                ${item.catalogo ? `<span class="oe-catalogo-chip"><i class="fas fa-${item.catalogo.origen === 'medicina' ? 'pills' : 'tag'}" aria-hidden="true"></i> Del catálogo${item.catalogo.codigo ? ` · ${escapeHtml(item.catalogo.codigo)}` : ''}${item.catalogo.detalle ? ` · ${escapeHtml(item.catalogo.detalle)}` : ''}</span>` : ''}
                ${this.medicamentoSinCatalogo(item) ? '<p class="oe-fila-aviso"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Este medicamento no está ligado al catálogo. Búsquelo arriba en "Agregar medicina o concepto del catálogo" y agréguelo; luego quite esta fila.</p>' : ''}
                <label class="sr-only" for="${id}Desc">Indicación</label>
                <textarea id="${id}Desc" data-campo="descripcion" rows="2" maxlength="500" class="form-input" placeholder="Ej.: Ceftriaxona 1 g, curación de herida, dieta blanda…">${escapeHtml(item.descripcion)}</textarea>
                <div class="oe-fila-detalle">
                    ${[['dosis', 'Dosis', '1 g'], ['via', 'Vía', 'IV, VO, IM…'], ['frecuencia', 'Frecuencia', 'Cada 8 h'], ['horario', 'Horario', '06:00 · 14:00 · 22:00']]
                        .map(([campo, texto, ejemplo]) => `
                        <label class="oe-campo">
                            <span>${texto}</span>
                            <input type="text" data-campo="${campo}" maxlength="100" class="form-input" value="${escapeHtml(item[campo] || '')}" placeholder="${ejemplo}">
                        </label>`).join('')}
                </div>
            </fieldset>`;
    },

    // Los medicamentos deben ser medicinas del catálogo del sistema
    medicamentoSinCatalogo(item) {
        return item.tipo === 'medicamento' && item.catalogo?.origen !== 'medicina';
    },

    // Lee el formulario tal como está en pantalla
    leerFilas(raiz) {
        return [...(this.parte(raiz, 'filas')?.querySelectorAll('.oe-fila') || [])].map(fila => {
            const item = {};
            fila.querySelectorAll('[data-campo]').forEach(campo => { item[campo.dataset.campo] = campo.value.trim(); });
            if (fila.dataset.catalogo) item.catalogo = JSON.parse(fila.dataset.catalogo);
            return item;
        });
    },

    redibujarFilas(raiz, filas) {
        const contenedor = this.parte(raiz, 'filas');
        if (contenedor) contenedor.innerHTML = filas.map((item, i) => this.renderFila(item, i, raiz.dataset.prefijo)).join('');
    },

    agregarFila(raiz, datos) {
        const filas = this.leerFilas(raiz);
        filas.push(this.filaVacia(datos));
        this.redibujarFilas(raiz, filas);
        this.parte(raiz, 'filas')?.querySelector('.oe-fila:last-child textarea')?.focus();
    },

    quitarFila(raiz, indice) {
        const filas = this.leerFilas(raiz);
        filas.splice(indice, 1);
        this.redibujarFilas(raiz, filas.length ? filas : [this.filaVacia()]);
    },

    // Copia los servicios que pidió el médico como indicaciones (sin duplicar)
    agregarServiciosDelMedico(raiz) {
        const servicios = raiz._orden?.servicios || [];
        const filas = this.leerFilas(raiz).filter(f => f.descripcion);
        const existentes = new Set(filas.map(f => f.descripcion.toLocaleLowerCase('es')));
        servicios
            .filter(s => !existentes.has(String(s.nombre).toLocaleLowerCase('es')))
            .forEach(s => filas.push(this.filaVacia({
                tipo: /laborator/i.test(s.categoria || '') ? 'laboratorio' : 'procedimiento',
                descripcion: s.nombre
            })));
        this.redibujarFilas(raiz, filas.length ? filas : [this.filaVacia()]);
    },

    // Tarjeta de una orden: lo que indicó el médico junto a su transcripción de enfermería.
    // La usan la ficha del paciente y la historia clínica.
    // opciones (historia clínica): traducirAqui = botón para traducir en la misma tarjeta;
    // editando = la tarjeta muestra el editor en lugar de la traducción guardada.
    htmlTarjetaOrden(o, puedeAbrir, { traducirAqui = false, editando = false } = {}) {
        const s = this.situacion(o);
        const cerrada = o.historia_estado === 'cerrada';
        const indicaciones = o.indicaciones || [];
        const prefijo = `hcoe${o.id}`;
        const traduccion = editando
            ? `<form class="oe-form oe-form-tarjeta" data-oe-editor data-prefijo="${prefijo}" data-orden="${o.id}" novalidate>
                   ${this.htmlEditor(o, prefijo, { cancelar: true })}
               </form>`
            : `${o.orden_cambio ? '<p class="oe-aviso"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> El médico modificó la orden después de esta traducción.</p>' : ''}
               ${indicaciones.length
                    ? `${this.renderSoloLectura(indicaciones, o)}
                       <p class="ficha-orden-meta">Por ${escapeHtml(o.actualizado_por_nombre || o.creado_por_nombre || '—')} · ${escapeHtml(formatFechaHora(o.enfermeria_actualizada))}</p>`
                    : `<p class="ficha-orden-pendiente">${cerrada ? 'No se transcribió antes de cerrar la historia.' : 'Pendiente de traducir por enfermería.'}</p>`}`;
        const pie = editando ? '' : (traducirAqui && this.editable(o)
            ? `<footer class="ficha-orden-pie">
                <button type="button" class="btn btn-primary btn-small" data-hc2-traducir="${o.id}">
                    <i class="fas fa-user-nurse" aria-hidden="true"></i> ${indicaciones.length ? 'Editar traducción' : 'Traducir aquí'}
                </button>
            </footer>`
            : (puedeAbrir ? `
            <footer class="ficha-orden-pie">
                <button type="button" class="btn btn-secondary btn-small" data-ficha-orden="${o.id}">
                    <i class="fas fa-up-right-from-square" aria-hidden="true"></i> ${cerrada || indicaciones.length ? 'Ver en Órdenes de enfermería' : 'Traducir en Órdenes de enfermería'}
                </button>
            </footer>` : ''));
        return `
        <article class="ficha-orden${editando ? ' editando' : ''}" data-orden-tarjeta="${o.id}">
            <header class="ficha-orden-cabecera">
                <div>
                    <strong>Orden #${o.id}</strong>
                    <span class="ficha-orden-meta">${this.fecha(o.fecha_orden)} · ${escapeHtml(o.doctor || 'Sin médico')}</span>
                </div>
                <div class="ficha-orden-estados">
                    <span class="oe-situacion oe-situacion-medica-${escapeHtml(o.estado)}">${escapeHtml(o.estado.charAt(0).toUpperCase() + o.estado.slice(1))}</span>
                    <span class="oe-situacion oe-situacion-${s.clave}">${s.texto}</span>
                </div>
            </header>
            <div class="ficha-orden-cuerpo">
                <section>
                    <h4><i class="fas fa-user-doctor" aria-hidden="true"></i> Orden del médico</h4>
                    <p class="oe-texto">${escapeHtml(o.descripcion || '—')}</p>
                    ${o.notas ? `<p class="ficha-orden-notas"><strong>Notas:</strong> ${escapeHtml(o.notas)}</p>` : ''}
                </section>
                <section class="ficha-orden-enfermeria">
                    <h4><i class="fas fa-user-nurse" aria-hidden="true"></i> Traducción de enfermería</h4>
                    ${traduccion}
                </section>
            </div>
            ${pie}
        </article>`;
    },

    // ---------- Ficha del paciente ----------
    // Pestaña "Órdenes médicas" de la ficha: cada orden del médico con su traducción
    // de enfermería, en solo lectura. Para editar se abre la pantalla de enfermería.
    async montarEnFicha(contenedor, pacienteId) {
        contenedor.innerHTML = '<p class="cot-sub">Cargando órdenes…</p>';
        let ordenes;
        try {
            ({ data: ordenes = [] } = await this.api(`?paciente_id=${encodeURIComponent(pacienteId)}`));
        } catch (error) {
            contenedor.innerHTML = `<div class="cot-vacio"><p>No se pudieron cargar las órdenes médicas.</p><small>${escapeHtml(error.message)}</small></div>`;
            return;
        }
        // La ficha pudo cambiar de paciente mientras se cargaba
        if (String(document.getElementById('pacientId')?.value) !== String(pacienteId)) return;

        if (!ordenes.length) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Este paciente no tiene órdenes médicas.</p></div>';
            return;
        }

        const puedeAbrir = Permisos.puedeVerPagina('ordenes-enfermeria');
        const porTraducir = ordenes.filter(o => ['por-traducir', 'cambio'].includes(this.situacion(o).clave)).length;
        contenedor.innerHTML = `
            <p class="ficha-ordenes-resumen">
                ${ordenes.length} ${ordenes.length === 1 ? 'orden' : 'órdenes'}
                ${porTraducir ? `· <span class="oe-situacion oe-situacion-por-traducir">${porTraducir} por traducir</span>` : '· todas traducidas'}
            </p>
            ${ordenes.map(o => this.htmlTarjetaOrden(o, puedeAbrir)).join('')}`;

        contenedor.querySelectorAll('[data-ficha-orden]').forEach(boton => boton.addEventListener('click', () => {
            PacientesModule.closePacientModal();
            this.abrir(boton.dataset.fichaOrden);
        }));
    },

    // ---------- Guardar / eliminar ----------
    async guardar(raiz, ctx) {
        const orden = raiz?._orden;
        if (!orden || !this.puedeEditar()) return;

        const filasDe = () => [...(this.parte(raiz, 'filas')?.querySelectorAll('.oe-fila') || [])];
        const indicaciones = this.leerFilas(raiz).filter(f => f.descripcion || f.dosis || f.via || f.frecuencia || f.horario);
        const incompleta = indicaciones.findIndex(f => !f.descripcion);
        if (!indicaciones.length) {
            showNotification('Escriba al menos una indicación', 'warning');
            filasDe()[0]?.querySelector('textarea')?.focus();
            return;
        }
        if (incompleta >= 0) {
            showNotification(`Escriba qué indica la fila ${incompleta + 1}`, 'warning');
            filasDe()[incompleta]?.querySelector('textarea')?.focus();
            return;
        }
        const sinCatalogo = indicaciones.findIndex(f => this.medicamentoSinCatalogo(f));
        if (sinCatalogo >= 0) {
            showNotification(`La fila ${sinCatalogo + 1} es un medicamento: elíjalo del catálogo de Medicinas con el buscador`, 'warning');
            this.redibujarFilas(raiz, this.leerFilas(raiz));
            this.parte(raiz, 'catalogo-buscar')?.focus();
            return;
        }

        const boton = this.parte(raiz, 'guardar');
        if (boton) boton.disabled = true;
        try {
            await this.api(`/${encodeURIComponent(orden.id)}`, {
                method: 'PUT',
                body: JSON.stringify({
                    indicaciones,
                    observaciones: this.parte(raiz, 'observaciones')?.value || ''
                })
            });
            showNotification('Orden de enfermería guardada', 'success');
            await ctx.guardado(orden);
            this.avisarCambio(orden.paciente_id);
        } catch (error) {
            showNotification(`No se pudo guardar: ${error.message}`, 'error');
        } finally {
            if (boton) boton.disabled = false;
        }
    },

    // La historia clínica y Órdenes médicas (en esta y otras ventanas) se refrescan con este aviso
    avisarCambio(pacienteId) {
        const detalle = { pacienteId, origen: 'ordenes-enfermeria' };
        if (typeof ZentraSync !== 'undefined') ZentraSync.avisar(detalle);
        else document.dispatchEvent(new CustomEvent('zentra:ordenes-cambiaron', { detail: detalle }));
    },

    // Refresco automático: no interrumpe a quien está escribiendo
    async refrescar() {
        if (this.state.cargando || this.state.sinGuardar) return;
        if (document.getElementById('oeLayout')?.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
        await this.cargar();
    },

    async eliminar(raiz, ctx) {
        const orden = raiz?._orden;
        if (!orden?.enfermeria_id) return;
        const paciente = this.nombrePaciente(orden);
        if (!confirm(`¿Eliminar las indicaciones de enfermería${paciente ? ` de ${paciente}` : ''}? La orden del médico no se borra.`)) return;
        try {
            await this.api(`/${encodeURIComponent(orden.id)}`, { method: 'DELETE' });
            showNotification('Orden de enfermería eliminada', 'success');
            await ctx.guardado(orden);
            this.avisarCambio(orden.paciente_id);
        } catch (error) {
            showNotification(`No se pudo eliminar: ${error.message}`, 'error');
        }
    }
};
