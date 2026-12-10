// ============================================
// MÓDULO DE VENTAS
// ============================================

const VentasModule = {
    state: {
        ventas: [],
        receptores: [],
        medicinas: [],
        articulos: [],
        items: [],
        receptorId: '',
        receptorTipo: '',
        cobroCita: null, // { citaId, alGuardar(venta) } cuando se cobra una consulta desde la Agenda
        initialized: false
    },

    init() {
        if (this.state.initialized) return;
        document.getElementById('addSaleBtn')?.addEventListener('click', () => this.openSaleModal());
        document.getElementById('saveSaleBtn')?.addEventListener('click', () => this.saveSale());
        this.state.initialized = true;
        this.loadData();
    },

    async apiRequest(path, options = {}) {
        const response = await fetch(`${authManager.apiBaseUrl}${path}`, {
            ...options,
            headers: {
                'Authorization': `Bearer ${authManager.getToken()}`,
                'Content-Type': 'application/json',
                ...options.headers
            }
        });
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `Error ${response.status}`);
        }
        return response.json();
    },

    async loadData() {
        const requests = await Promise.allSettled([
            this.apiRequest('/api/ventas'),
            this.apiRequest('/api/ventas/receptores'),
            this.apiRequest('/api/medicinas'),
            this.apiRequest('/api/codigos-articulos')
        ]);
        const [ventasResult, receptoresResult, medicinasResult, articulosResult] = requests;

        if (ventasResult.status === 'fulfilled') {
            this.state.ventas = ventasResult.value.ventas || [];
        } else {
            this.notify(`No se pudieron cargar las ventas: ${ventasResult.reason.message}`, 'error');
        }
        if (receptoresResult.status === 'fulfilled') {
            this.state.receptores = receptoresResult.value.receptores || [];
        }
        if (medicinasResult.status === 'fulfilled') {
            this.state.medicinas = (medicinasResult.value.medicinas || []).map(medicina => ({
                ...medicina,
                id: String(medicina.id),
                nombre: medicina.nombre,
                codigo: medicina.codigo_interno || medicina.codigo_externo || medicina.codigo_barra || '',
                precio: Number(medicina.precio_venta ?? 0),
                stock: Number(medicina.cantidad ?? 0),
                seccion: medicina.seccion || medicina.categoria || '',
                familia: medicina.familia || '',
                subfamilia: medicina.subfamilia || ''
            }));
        }
        if (articulosResult.status === 'fulfilled') {
            this.state.articulos = (articulosResult.value.articulos || []).map(articulo => ({
                id: String(articulo.id),
                nombre: articulo.nombre_articulo,
                codigo: articulo.codigo || articulo.codigo_barras || articulo.codigo_alternativo || '',
                codigosExactos: [articulo.codigo, articulo.codigo_barras, articulo.codigo_alternativo].filter(Boolean).map(String),
                precio: Number(articulo.precio_unitario ?? 0),
                stock: Number(articulo.cantidad_disponible ?? 0),
                manejaInventario: articulo.maneja_inventario !== false,
                especialidadId: articulo.especialidad_id ?? null,
                activo: articulo.activo !== false,
                seccion: articulo.categoria || articulo.seccion || '',
                familia: articulo.familia || '',
                subfamilia: articulo.subfamilia || ''
            }));
        }

        requests.slice(1).forEach((result, index) => {
            if (result.status === 'rejected') {
                const names = ['receptores', 'medicinas', 'artículos'];
                this.notify(`No se pudieron cargar ${names[index]}: ${result.reason.message}`, 'warning');
            }
        });
        this.render();
    },

    render() {
        const tbody = document.querySelector('#ventasTable tbody');
        if (!tbody) return;
        if (this.state.ventas.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center">No hay ventas registradas</td></tr>';
            return;
        }
        tbody.innerHTML = this.state.ventas.map(venta => `
            <tr>
                <td><strong>${this.escapeHtml(venta.numero_venta)}</strong></td>
                <td>${this.formatDate(venta.fecha)}</td>
                <td>${this.escapeHtml(venta.receptor_nombre)}</td>
                <td>${formatQ(venta.total || 0)}</td>
                <td><span class="badge badge-${this.escapeHtml(venta.estado)}">${this.capitalize(venta.estado)}</span></td>
                <td class="actions">
                    <button class="btn-icon" type="button" title="Ver conceptos" onclick="VentasModule.viewSale('${venta.id}')">
                        <i class="fas fa-eye"></i>
                    </button>
                    <button class="btn-icon btn-edit" type="button" title="Editar venta" onclick="VentasModule.editSale('${venta.id}')">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-icon btn-delete" type="button" title="Eliminar venta" onclick="VentasModule.deleteSale('${venta.id}')">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>`).join('');
    },

    refreshTable() {
        this.render();
    },

    openSaleModal(venta = null) {
        document.getElementById('saleForm').reset();
        document.getElementById('saleId').value = venta?.id || '';
        document.getElementById('saleDate').value = venta ? this.dateValue(venta.fecha) : this.dateValue(new Date());
        document.getElementById('salePaymentMethod').value = venta?.metodo_pago || 'efectivo';
        document.getElementById('saleObservations').value = venta?.observaciones || '';
        document.getElementById('saleRecipientSearch').value = venta?.receptor_nombre === 'Consumidor final' ? '' : (venta?.receptor_nombre || '');
        document.getElementById('saleRecipientResults').hidden = true;
        this.state.receptorId = venta ? String(venta.paciente_id || venta.cliente_id || '') : '';
        this.state.receptorTipo = venta?.paciente_id ? 'paciente' : (venta?.cliente_id ? 'cliente' : '');
        this.state.items = venta?.items?.length ? venta.items.map(item => ({
            tipo: item.tipo,
            concepto_id: String(item.concepto_id),
            presentacion_id: item.presentacion_id != null ? String(item.presentacion_id) : '',
            cantidad: Number(item.cantidad),
            precio_unitario: Number(item.precio_unitario),
            filtros: { seccion: '', familia: '', subfamilia: '' }
        })) : [{ tipo: 'articulo', concepto_id: '', presentacion_id: '', cantidad: 1, precio_unitario: 0, filtros: { seccion: '', familia: '', subfamilia: '' } }];
        this.renderItems();
        document.getElementById('saleModal').style.display = 'flex';
        document.body.style.overflow = 'hidden';
    },

    closeSaleModal() {
        document.getElementById('saleModal').style.display = 'none';
        document.body.style.overflow = 'auto';
        this.state.items = [];
        this.state.cobroCita = null;
        const titulo = document.querySelector('#saleModal .modal-header h2');
        if (titulo) titulo.innerHTML = '<i class="fas fa-cash-register"></i> Nueva Venta';
    },

    // Cobro de una consulta desde la Agenda: la venta nace con el paciente y la consulta, se pueden
    // agregar más servicios, y al guardarse queda ligada a la cita (el servidor impide cobrarla dos veces)
    async abrirCobroCita({ citaId, pacienteId, pacienteNombre, items = [], observaciones = '', alGuardar }) {
        if (!this.state.initialized) {
            document.getElementById('addSaleBtn')?.addEventListener('click', () => this.openSaleModal());
            document.getElementById('saveSaleBtn')?.addEventListener('click', () => this.saveSale());
            this.state.initialized = true;
        }
        if (!this.state.articulos.length && !this.state.medicinas.length) await this.loadData();
        this.openSaleModal({
            fecha: new Date(),
            paciente_id: pacienteId,
            receptor_nombre: pacienteNombre,
            observaciones,
            items: items.length ? items : []
        });
        this.state.cobroCita = { citaId, alGuardar };
        const titulo = document.querySelector('#saleModal .modal-header h2');
        if (titulo) titulo.innerHTML = `<i class="fas fa-cash-register"></i> Cobro de consulta · ${this.escapeHtml(pacienteNombre || '')}`;
    },

    searchRecipient(term) {
        const results = document.getElementById('saleRecipientResults');
        this.state.receptorId = '';
        this.state.receptorTipo = '';
        const normalized = this.normalizeSearch(term);
        if (normalized.length < 2) {
            results.hidden = true;
            return;
        }
        const matches = this.state.receptores.filter(receptor =>
            this.normalizeSearch(`${receptor.nombre} ${receptor.nit || ''} ${receptor.telefono || ''}`).includes(normalized)
        ).slice(0, 8);
        results.innerHTML = matches.length ? matches.map(receptor => `
            <button class="concept-search-result" type="button" data-id="${this.escapeHtml(receptor.id)}" data-type="${receptor.tipo}"
                onclick="VentasModule.selectRecipient(this.dataset.id, this.dataset.type)">
                <strong>${this.escapeHtml(receptor.nombre)}</strong>
                <small>${receptor.tipo === 'paciente' ? 'Paciente' : 'Cliente'}${receptor.nit ? ` · ${this.escapeHtml(receptor.nit)}` : ''}</small>
            </button>`).join('') : '<div class="concept-search-empty">Sin coincidencias</div>';
        results.hidden = false;
    },

    selectRecipient(id, type) {
        const receptor = this.state.receptores.find(entry => String(entry.id) === String(id) && entry.tipo === type);
        if (!receptor) return;
        this.state.receptorId = String(id);
        this.state.receptorTipo = type;
        document.getElementById('saleRecipientSearch').value = receptor.nombre;
        document.getElementById('saleRecipientResults').hidden = true;
    },

    addItem() {
        this.state.items.push({ tipo: 'articulo', concepto_id: '', presentacion_id: '', cantidad: 1, precio_unitario: 0, filtros: { seccion: '', familia: '', subfamilia: '' } });
        this.renderItems();
    },

    removeItem(index) {
        if (this.state.items.length === 1) return;
        this.state.items.splice(index, 1);
        this.renderItems();
    },

    updateItem(index, field, value) {
        const item = this.state.items[index];
        if (!item) return;
        if (field === 'tipo') {
            item.tipo = value;
            item.concepto_id = '';
            item.presentacion_id = '';
            item.precio_unitario = 0;
            item.filtros = { seccion: '', familia: '', subfamilia: '' };
        } else if (field === 'presentacion_id') {
            // Cada presentación tiene su precio de venta
            const medicina = this.state.medicinas.find(entry => entry.id === String(item.concepto_id));
            item.presentacion_id = String(value || '');
            item.precio_unitario = InventarioMedicinas.presentacion(medicina, item.presentacion_id).precio_venta;
        } else {
            item[field] = Number(value);
        }
        this.renderItems();
    },

    // Código de barras escaneado (o escrito completo): elige el producto y, en medicinas, la presentación
    aplicarCodigo(index, codigo) {
        const item = this.state.items[index];
        const encontrado = InventarioMedicinas.buscarPorCodigo(this.state.medicinas, codigo);
        if (encontrado) {
            Object.assign(item, {
                tipo: 'medicina',
                concepto_id: encontrado.medicina.id,
                presentacion_id: String(encontrado.presentacion.id),
                precio_unitario: encontrado.presentacion.precio_venta
            });
        } else {
            const limpio = String(codigo || '').trim();
            const articulo = limpio && this.state.articulos.find(a => a.codigosExactos.includes(limpio));
            if (!articulo) return false;
            Object.assign(item, { tipo: 'articulo', concepto_id: articulo.id, presentacion_id: '', precio_unitario: articulo.precio });
        }
        this.renderItems();
        document.querySelector(`#saleItemsBody tr:nth-child(${index + 1}) [data-venta-cantidad]`)?.select();
        return true;
    },

    // Enter en el buscador (los lectores de código lo envían al final): código exacto o el único resultado
    alTeclearConcepto(event, index) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (this.aplicarCodigo(index, event.target.value)) return;
        const resultados = document.querySelectorAll(`#saleConceptResults-${index} .concept-search-result`);
        if (resultados.length === 1) resultados[0].click();
    },

    getCatalog(type) {
        return type === 'medicina' ? this.state.medicinas : this.state.articulos;
    },

    getFilterOptions(item, field) {
        const filters = item.filtros || {};
        const catalog = this.getCatalog(item.tipo).filter(concepto =>
            (field === 'seccion' || !filters.seccion || concepto.seccion === filters.seccion) &&
            (field !== 'subfamilia' || !filters.familia || concepto.familia === filters.familia)
        );
        return [...new Set(catalog.map(concepto => concepto[field]).filter(Boolean))]
            .sort((left, right) => left.localeCompare(right));
    },

    toggleConceptFilters(index) {
        const panel = document.getElementById(`saleConceptFilters-${index}`);
        if (panel) panel.hidden = !panel.hidden;
    },

    setConceptFilter(index, field, value) {
        const item = this.state.items[index];
        if (!item) return;
        item.filtros ||= { seccion: '', familia: '', subfamilia: '' };
        item.filtros[field] = value;
        if (field === 'seccion') {
            item.filtros.familia = '';
            item.filtros.subfamilia = '';
        } else if (field === 'familia') {
            item.filtros.subfamilia = '';
        }
        this.renderItems();
        document.getElementById(`saleConceptFilters-${index}`).hidden = false;
        this.searchConcept(index, document.getElementById(`saleConceptSearch-${index}`).value);
    },

    searchConcept(index, term) {
        const item = this.state.items[index];
        const results = document.getElementById(`saleConceptResults-${index}`);
        if (!item || !results) return;
        const selected = this.getCatalog(item.tipo).find(entry => entry.id === String(item.concepto_id));
        if (!selected || selected.nombre !== term) {
            item.concepto_id = '';
            item.presentacion_id = '';
            item.precio_unitario = 0;
            this.updateTotalsOnly();
        }
        if (InventarioMedicinas.buscarPorCodigo(this.state.medicinas, term) && this.aplicarCodigo(index, term)) return;
        const normalized = this.normalizeSearch(term);
        const filters = item.filtros || {};
        const hasFilters = filters.seccion || filters.familia || filters.subfamilia;
        if (normalized.length < 2 && !hasFilters) {
            results.hidden = true;
            return;
        }
        const matches = this.getCatalog(item.tipo).filter(concepto =>
            (!normalized || this.normalizeSearch(`${concepto.nombre} ${concepto.codigo}`).includes(normalized)) &&
            (!filters.seccion || concepto.seccion === filters.seccion) &&
            (!filters.familia || concepto.familia === filters.familia) &&
            (!filters.subfamilia || concepto.subfamilia === filters.subfamilia)
        ).slice(0, 8);
        results.innerHTML = matches.length ? matches.map(concepto => `
            <button class="concept-search-result" type="button" data-id="${this.escapeHtml(concepto.id)}"
                onclick="VentasModule.selectConcept(${index}, this.dataset.id)">
                <strong>${this.escapeHtml(concepto.nombre)}</strong>
                <small>${this.escapeHtml(concepto.codigo || 'Sin código')} · ${item.tipo !== 'medicina' && concepto.manejaInventario === false ? 'Sin control de existencia' : `Existencia: ${this.escapeHtml(item.tipo === 'medicina' ? InventarioMedicinas.existencia(concepto) : concepto.stock)}`}</small>
            </button>`).join('') : '<div class="concept-search-empty">Sin coincidencias</div>';
        results.hidden = false;
    },

    selectConcept(index, id) {
        const item = this.state.items[index];
        const concepto = this.getCatalog(item.tipo).find(entry => entry.id === String(id));
        if (!concepto) return;
        item.concepto_id = concepto.id;
        item.presentacion_id = '';
        item.precio_unitario = concepto.precio;
        this.renderItems();
    },

    // Medicina elegida: presentación (tableta, blíster, caja…) y su equivalente en unidades base
    htmlPresentacion(item, index) {
        if (item.tipo !== 'medicina' || !item.concepto_id) return '';
        const medicina = this.state.medicinas.find(entry => entry.id === String(item.concepto_id));
        if (!medicina) return '';
        const presentaciones = InventarioMedicinas.presentaciones(medicina);
        const elegida = InventarioMedicinas.presentacion(medicina, item.presentacion_id);
        const unidad = InventarioMedicinas.unidadBase(medicina);
        const total = (Number(item.cantidad) || 0) * elegida.factor;
        return `<div class="inv-presentacion">
            ${presentaciones.length > 1 ? `<label class="sr-only" for="salePresentation-${index}">Presentación</label>
            <select id="salePresentation-${index}" class="form-input" onchange="VentasModule.updateItem(${index}, 'presentacion_id', this.value)">
                ${presentaciones.map(p => `<option value="${this.escapeHtml(p.id)}" ${String(p.id) === String(elegida.id) ? 'selected' : ''}>${this.escapeHtml(InventarioMedicinas.nombrePresentacion(medicina, p))} · ${formatQ(p.precio_venta)}</option>`).join('')}
            </select>` : ''}
            <small>${elegida.factor > 1 ? `Descuenta ${this.escapeHtml(InventarioMedicinas.texto(total, unidad))} · ` : ''}Existencia: ${this.escapeHtml(InventarioMedicinas.existencia(medicina))}</small>
        </div>`;
    },

    renderItems() {
        const tbody = document.getElementById('saleItemsBody');
        if (!tbody) return;
        tbody.innerHTML = this.state.items.map((item, index) => {
            item.filtros ||= { seccion: '', familia: '', subfamilia: '' };
            const selected = this.getCatalog(item.tipo).find(entry => entry.id === String(item.concepto_id));
            const subtotal = (Number(item.cantidad) || 0) * (Number(item.precio_unitario) || 0);
            const sections = this.getFilterOptions(item, 'seccion');
            const families = this.getFilterOptions(item, 'familia');
            const subfamilies = this.getFilterOptions(item, 'subfamilia');
            return `<tr>
                <td><select class="form-input" onchange="VentasModule.updateItem(${index}, 'tipo', this.value)">
                    <option value="articulo" ${item.tipo === 'articulo' ? 'selected' : ''}>Artículo</option>
                    <option value="medicina" ${item.tipo === 'medicina' ? 'selected' : ''}>Medicina</option>
                </select></td>
                <td><div class="concept-search"><div class="concept-search-input"><i class="fas fa-search"></i>
                    <input id="saleConceptSearch-${index}" class="form-input" type="search" autocomplete="off" placeholder="Buscar por nombre o código..."
                        value="${this.escapeHtml(selected?.nombre || '')}" oninput="VentasModule.searchConcept(${index}, this.value)" onkeydown="VentasModule.alTeclearConcepto(event, ${index})">
                    <button class="concept-filter-toggle" type="button" title="Filtrar conceptos" onclick="VentasModule.toggleConceptFilters(${index})"><i class="fas fa-filter"></i></button>
                    </div>
                    <div id="saleConceptFilters-${index}" class="concept-filter-panel" hidden>
                        <select class="form-input" aria-label="Sección" onchange="VentasModule.setConceptFilter(${index}, 'seccion', this.value)">
                            <option value="">Todas las secciones</option>
                            ${sections.map(value => `<option value="${this.escapeHtml(value)}" ${item.filtros.seccion === value ? 'selected' : ''}>${this.escapeHtml(value)}</option>`).join('')}
                        </select>
                        <select class="form-input" aria-label="Familia" onchange="VentasModule.setConceptFilter(${index}, 'familia', this.value)">
                            <option value="">Todas las familias</option>
                            ${families.map(value => `<option value="${this.escapeHtml(value)}" ${item.filtros.familia === value ? 'selected' : ''}>${this.escapeHtml(value)}</option>`).join('')}
                        </select>
                        <select class="form-input" aria-label="Subfamilia" onchange="VentasModule.setConceptFilter(${index}, 'subfamilia', this.value)">
                            <option value="">Todas las subfamilias</option>
                            ${subfamilies.map(value => `<option value="${this.escapeHtml(value)}" ${item.filtros.subfamilia === value ? 'selected' : ''}>${this.escapeHtml(value)}</option>`).join('')}
                        </select>
                    </div>
                    <div id="saleConceptResults-${index}" class="concept-search-results" hidden></div></div>
                    ${this.htmlPresentacion(item, index)}</td>
                <td><input class="form-input" type="number" min="1" step="1" value="${item.cantidad}" data-venta-cantidad onchange="VentasModule.updateItem(${index}, 'cantidad', this.value)"></td>
                <td><input class="form-input" type="number" min="0" step="0.01" value="${item.precio_unitario}" onchange="VentasModule.updateItem(${index}, 'precio_unitario', this.value)"></td>
                <td><strong>${formatQ(subtotal)}</strong></td>
                <td><button class="btn-icon btn-delete" type="button" title="Quitar concepto" onclick="VentasModule.removeItem(${index})" ${this.state.items.length === 1 ? 'disabled' : ''}><i class="fas fa-trash"></i></button></td>
            </tr>`;
        }).join('');
        this.updateTotalsOnly();
    },

    updateTotalsOnly() {
        const total = this.state.items.reduce((sum, item) =>
            sum + (Number(item.cantidad) || 0) * (Number(item.precio_unitario) || 0), 0);
        document.getElementById('saleCalculatedTotal').textContent = `${formatQ(total)}`;
    },

    async saveSale() {
        const id = document.getElementById('saleId').value;
        const payload = {
            fecha: document.getElementById('saleDate').value,
            metodo_pago: document.getElementById('salePaymentMethod').value,
            observaciones: document.getElementById('saleObservations').value.trim() || null,
            items: this.state.items.map(item => ({
                tipo: item.tipo,
                concepto_id: item.concepto_id,
                presentacion_id: item.tipo === 'medicina' && item.presentacion_id ? Number(item.presentacion_id) : null,
                cantidad: Number(item.cantidad),
                precio_unitario: Number(item.precio_unitario)
            }))
        };
        if (this.state.receptorId) payload[`${this.state.receptorTipo}_id`] = this.state.receptorId;
        const cobro = !id ? this.state.cobroCita : null;
        if (cobro) payload.cita_id = cobro.citaId;
        if (!payload.fecha || payload.items.some(item => !item.concepto_id || !Number.isInteger(item.cantidad) || item.cantidad <= 0 || item.precio_unitario < 0)) {
            this.notify('Completa la fecha y todos los conceptos de la venta.', 'warning');
            return;
        }

        const button = document.getElementById('saveSaleBtn');
        button.disabled = true;
        try {
            const respuesta = await this.apiRequest(id ? `/api/ventas/${id}` : '/api/ventas', {
                method: id ? 'PUT' : 'POST',
                body: JSON.stringify(payload)
            });
            this.closeSaleModal();
            await this.loadData();
            if (cobro) {
                this.notify(`Consulta cobrada · venta ${respuesta?.venta?.numero_venta || ''}`.trim(), 'success');
                cobro.alGuardar?.(respuesta?.venta || null);
            } else {
                this.notify(id ? 'Venta actualizada e inventario recalculado.' : 'Venta registrada y existencias actualizadas.', 'success');
            }
        } catch (error) {
            this.notify(error.message, 'error');
        } finally {
            button.disabled = false;
        }
    },

    viewSale(id) {
        const venta = this.state.ventas.find(entry => String(entry.id) === String(id));
        if (!venta) return;
        const details = venta.items.map(item =>
            `${item.concepto_nombre}: ${item.cantidad}${item.presentacion_nombre ? ` ${item.presentacion_nombre}` : ''} × ${formatQ(item.precio_unitario)}`
        ).join('\n');
        alert(`${venta.numero_venta}\n${venta.receptor_nombre}\n\n${details}\n\nTotal: ${formatQ(venta.total)}`);
    },

    editSale(id) {
        const venta = this.state.ventas.find(entry => String(entry.id) === String(id));
        if (venta) this.openSaleModal(venta);
    },

    async deleteSale(id) {
        if (!confirm('¿Eliminar esta venta y restituir sus existencias?')) return;
        try {
            await this.apiRequest(`/api/ventas/${id}`, { method: 'DELETE' });
            await this.loadData();
            this.notify('Venta eliminada e inventario restituido.', 'success');
        } catch (error) {
            this.notify(error.message, 'error');
        }
    },

    dateValue(value) {
        // Una fecha del navegador (hoy) va en hora local: en UTC, después de las 18:00 en Guatemala salía mañana
        if (value instanceof Date) {
            const dos = n => String(n).padStart(2, '0');
            return `${value.getFullYear()}-${dos(value.getMonth() + 1)}-${dos(value.getDate())}`;
        }
        return new Date(value).toISOString().slice(0, 10);
    },

    normalizeSearch(value = '') {
        return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    },

    formatDate(value) {
        return value ? new Date(value).toLocaleDateString('es-GT', { timeZone: 'UTC' }) : '-';
    },

    capitalize(value = '') {
        return value.charAt(0).toUpperCase() + value.slice(1);
    },

    escapeHtml(value = '') {
        const element = document.createElement('div');
        element.textContent = String(value ?? '');
        return element.innerHTML;
    },

    notify(message, type) {
        if (window.NotificationsModule?.show) window.NotificationsModule.show(message, type);
        else alert(message);
    }
};