// ============================================
// MÓDULO DE FACTURACIÓN MEJORADA
// Con descuentos robustos y integración con saldo
// ============================================

const FacturacionMejorada = {
    state: {
        facturas: [],
        items_actuales: [],
        descuentos_aplicados: [],
        paciente_seleccionado: null,
        config: {
            impuesto_iva: 12,
            moneda: 'GTQ',
            simbolo_moneda: 'Q'
        },
        totales: {
            subtotal: 0,
            total_descuentos: 0,
            total_impuestos: 0,
            total_neto: 0
        },
        filtros: {
            tipo_servicio: '',
            fecha_desde: '',
            fecha_hasta: ''
        }
    },

    // Inicializar
    init() {
        this.setupEventListeners();
        this.loadFacturas();
        console.log('Módulo de Facturación Mejorada inicializado');
    },

    // ============================================
    // EVENT LISTENERS
    // ============================================

    setupEventListeners() {
        // Búsqueda de paciente
        const inputBusquedaPaciente = document.getElementById('busquedaPaciente');
        if (inputBusquedaPaciente) {
            inputBusquedaPaciente.addEventListener('input', (e) => this.buscarPaciente(e.target.value));
        }

        // Filtros
        const filtroTipoServicio = document.getElementById('filtroTipoServicio');
        if (filtroTipoServicio) {
            filtroTipoServicio.addEventListener('change', (e) => {
                this.state.filtros.tipo_servicio = e.target.value;
                this.buscarPaciente(document.getElementById('busquedaPaciente')?.value || '');
            });
        }

        const filtroFechaDesde = document.getElementById('filtroFechaDesde');
        if (filtroFechaDesde) {
            filtroFechaDesde.addEventListener('change', (e) => {
                this.state.filtros.fecha_desde = e.target.value;
                this.buscarPaciente(document.getElementById('busquedaPaciente')?.value || '');
            });
        }

        const filtroFechaHasta = document.getElementById('filtroFechaHasta');
        if (filtroFechaHasta) {
            filtroFechaHasta.addEventListener('change', (e) => {
                this.state.filtros.fecha_hasta = e.target.value;
                this.buscarPaciente(document.getElementById('busquedaPaciente')?.value || '');
            });
        }

        const btnLimpiarFiltros = document.getElementById('btnLimpiarFiltros');
        if (btnLimpiarFiltros) {
            btnLimpiarFiltros.addEventListener('click', () => this.limpiarFiltros());
        }

        // Botones principales
        const btnNuevaFactura = document.getElementById('btnNuevaFacturaM');
        if (btnNuevaFactura) {
            btnNuevaFactura.addEventListener('click', () => this.abrirModalNuevaFactura());
        }

        const btnGuardar = document.getElementById('btnGuardarFacturaM');
        if (btnGuardar) {
            btnGuardar.addEventListener('click', () => this.guardarFactura());
        }

        const btnCancelar = document.getElementById('btnCancelarFacturaM');
        if (btnCancelar) {
            btnCancelar.addEventListener('click', () => this.cerrarModalFactura());
        }

        // Items
        const btnAgregarItem = document.getElementById('btnAgregarItemM');
        if (btnAgregarItem) {
            btnAgregarItem.addEventListener('click', () => this.agregarItem());
        }

        // Descuentos
        const btnAgregarDescuento = document.getElementById('btnAgregarDescuentoM');
        if (btnAgregarDescuento) {
            btnAgregarDescuento.addEventListener('click', () => this.abrirModalDescuento());
        }

        // Estado de Cuenta
        const btnVerEstadoCuenta = document.getElementById('btnVerEstadoCuenta');
        if (btnVerEstadoCuenta) {
            btnVerEstadoCuenta.addEventListener('click', () => {
                if (this.state.paciente_seleccionado) {
                    this.verEstadoCuenta(this.state.paciente_seleccionado.id);
                }
            });
        }

        const btnImprimirEstadoCuenta = document.getElementById('btnImprimirEstadoCuenta');
        if (btnImprimirEstadoCuenta) {
            btnImprimirEstadoCuenta.addEventListener('click', () => {
                if (this.state.paciente_seleccionado) {
                    this.imprimirEstadoCuentaMejorado(this.state.paciente_seleccionado.id);
                }
            });
        }
    },

    // ============================================
    // GESTIÓN DE FACTURAS
    // ============================================

    abrirModalNuevaFactura() {
        this.state.items_actuales = [];
        this.state.descuentos_aplicados = [];
        this.state.paciente_seleccionado = null;
        this.actualizarTotales();

        const modal = document.getElementById('modalFacturaM');
        if (modal) {
            modal.style.display = 'block';
        }
    },

    cerrarModalFactura() {
        const modal = document.getElementById('modalFacturaM');
        if (modal) {
            modal.style.display = 'none';
        }
    },

    buscarPaciente(termino) {
        if (!termino && !this.state.filtros.tipo_servicio && !this.state.filtros.fecha_desde && !this.state.filtros.fecha_hasta) {
            document.getElementById('resultadosBusquedaPaciente').innerHTML = '';
            return;
        }

        const pacientes = this.getPacientes(); // Obtener de localStorage o API
        let resultados = pacientes.filter(p => {
            // Filtro por texto de búsqueda
            const coincideTexto = !termino || 
                p.nombre?.toLowerCase().includes(termino.toLowerCase()) ||
                p.apellidoPaterno?.toLowerCase().includes(termino.toLowerCase()) ||
                p.apellidoMaterno?.toLowerCase().includes(termino.toLowerCase()) ||
                p.dpi?.includes(termino);

            // Filtro por tipo de servicio
            const coincideTipo = !this.state.filtros.tipo_servicio || 
                TiposServicio.tiene(p.tipoServicio, this.state.filtros.tipo_servicio);

            // Filtro por fecha de registro
            let coincideFecha = true;
            if (this.state.filtros.fecha_desde || this.state.filtros.fecha_hasta) {
                const fechaPaciente = p.fechaRegistro || p.created_at || p.fecha_registro || '';
                if (this.state.filtros.fecha_desde && fechaPaciente < this.state.filtros.fecha_desde) {
                    coincideFecha = false;
                }
                if (this.state.filtros.fecha_hasta && fechaPaciente > this.state.filtros.fecha_hasta) {
                    coincideFecha = false;
                }
            }

            return coincideTexto && coincideTipo && coincideFecha;
        });

        const html = resultados.map(p => {
            const edad = p.edad || this.calcularEdad(p.fechaNacimiento);
            const fechaNac = this.formatearFecha(p.fechaNacimiento);
            const tipoServ = TiposServicio.texto(p.tipoServicio, false, 'No especificado');
            const estado = p.estadoCivil || 'No especificado';
            const prof = p.profesion || 'No especificado';
            const ocup = p.ocupacion || 'No especificado';
            const nacionalidad = p.nacionalidad || 'No especificado';
            const gradoAcad = p.gradoAcademico || 'No especificado';
            const dpi = p.dpi || 'No tiene';
            
            return `
                <div class="resultado-paciente" onclick="FacturacionMejorada.seleccionarPaciente('${p.id}', '${p.nombre || ''} ${p.apellidoPaterno || ''}')">
                    <span class="nombre-paciente">${p.nombre || ''} ${p.apellidoPaterno || ''} ${p.apellidoMaterno || ''}</span>
                    <div>
                        <span class="dato"><strong>DPI:</strong> ${dpi}</span>
                        <span class="dato"><strong>Edad:</strong> ${edad || '-'}</span>
                        <span class="dato"><strong>Nacionalidad:</strong> ${nacionalidad}</span>
                    </div>
                    <div>
                        <span class="dato"><strong>F. Nacimiento:</strong> ${fechaNac}</span>
                        <span class="dato"><strong>Estado:</strong> ${estado}</span>
                        <span class="dato"><strong>Tipo Servicio:</strong> <strong style="color: #3498db;">${String(tipoServ).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</strong></span>
                    </div>
                    <div>
                        <span class="dato"><strong>Profesión:</strong> ${prof}</span>
                        <span class="dato"><strong>Ocupación:</strong> ${ocup}</span>
                        <span class="dato"><strong>Grado Académico:</strong> ${gradoAcad}</span>
                    </div>
                    <span class="saldo" id="saldo-${p.id}"></span>
                </div>
            `;
        }).join('');

        document.getElementById('resultadosBusquedaPaciente').innerHTML = html;
    },

    limpiarFiltros() {
        this.state.filtros = {
            tipo_servicio: '',
            fecha_desde: '',
            fecha_hasta: ''
        };
        document.getElementById('filtroTipoServicio').value = '';
        document.getElementById('filtroFechaDesde').value = '';
        document.getElementById('filtroFechaHasta').value = '';
        document.getElementById('busquedaPaciente').value = '';
        document.getElementById('resultadosBusquedaPaciente').innerHTML = '';
    },

    formatearFecha(fecha) {
        if (!fecha) return '-';
        const d = new Date(fecha);
        if (isNaN(d.getTime())) return fecha;
        return d.toLocaleDateString('es-GT');
    },

    calcularEdad(fechaNacimiento) {
        if (!fechaNacimiento) return null;
        const hoy = new Date();
        const fecha = new Date(fechaNacimiento);
        let edad = hoy.getFullYear() - fecha.getFullYear();
        const mes = hoy.getMonth() - fecha.getMonth();
        if (mes < 0 || (mes === 0 && hoy.getDate() < fecha.getDate())) {
            edad--;
        }
        return edad > 0 ? edad : null;
    },

    seleccionarPaciente(pacienteId, nombrePaciente) {
        this.state.paciente_seleccionado = { id: pacienteId, nombre: nombrePaciente };
        document.getElementById('busquedaPaciente').value = nombrePaciente;
        document.getElementById('resultadosBusquedaPaciente').innerHTML = '';
        document.getElementById('pacienteIdFactura').value = pacienteId;
        
        // Mostrar sección de estado de cuenta
        const seccionEstadoCuenta = document.getElementById('seccionEstadoCuenta');
        if (seccionEstadoCuenta) {
            seccionEstadoCuenta.style.display = 'block';
        }
        
        this.cargarSaldoPaciente(pacienteId);
    },

    async cargarSaldoPaciente(pacienteId) {
        try {
            const response = await fetch(`http://localhost:3011/api/saldo-paciente/${pacienteId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            if (result.success) {
                const elemento = document.getElementById('saldoActualPaciente');
                if (elemento) {
                    elemento.innerHTML = `
                        <strong>Saldo Actual:</strong> 
                        ${this.formatearMoneda(result.data.saldo_pendiente)} / 
                        Total Deuda: ${this.formatearMoneda(result.data.total_deuda)}
                    `;
                }
            }
        } catch (error) {
            console.error('Error al cargar saldo:', error);
        }
    },

    // ============================================
    // GESTIÓN DE ITEMS
    // ============================================

    agregarItem() {
        const descripcion = document.getElementById('descripcionItemM')?.value;
        const cantidad = parseFloat(document.getElementById('cantidadItemM')?.value);
        const precio = parseFloat(document.getElementById('precioItemM')?.value);

        if (!descripcion || !cantidad || !precio || cantidad <= 0 || precio <= 0) {
            alert('Complete todos los campos correctamente');
            return;
        }

        const item = {
            id: this.generarIdItem(),
            descripcion: descripcion,
            cantidad: cantidad,
            precio_unitario: precio,
            subtotal: cantidad * precio,
            descuentos: [],
            descuento_total: 0,
            total_item: cantidad * precio
        };

        this.state.items_actuales.push(item);
        this.limpiarFormItem();
        this.renderizarItems();
        this.actualizarTotales();
    },

    limpiarFormItem() {
        document.getElementById('descripcionItemM').value = '';
        document.getElementById('cantidadItemM').value = '';
        document.getElementById('precioItemM').value = '';
    },

    renderizarItems() {
        const tbody = document.getElementById('itemsTableBodyM');
        if (!tbody) return;

        if (this.state.items_actuales.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: #999; padding: 20px;">Sin items agregados</td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = this.state.items_actuales.map((item, idx) => `
            <tr>
                <td>${idx + 1}</td>
                <td>${item.descripcion}</td>
                <td class="text-center">${item.cantidad}</td>
                <td class="text-right">${this.formatearMoneda(item.precio_unitario)}</td>
                <td class="text-right">${this.formatearMoneda(item.subtotal)}</td>
                <td class="text-right">
                    ${item.descuento_total > 0 ? `
                        <span class="badge badge-warning">${this.formatearMoneda(item.descuento_total)}</span>
                    ` : '-'}
                </td>
                <td class="text-right font-weight-bold">${this.formatearMoneda(item.total_item)}</td>
                <td class="text-center">
                    <button class="btn btn-sm btn-info" onclick="FacturacionMejorada.abrirDescuentoItem('${item.id}')">Desc</button>
                    <button class="btn btn-sm btn-danger" onclick="FacturacionMejorada.eliminarItem('${item.id}')">Elim</button>
                </td>
            </tr>
        `).join('');
    },

    eliminarItem(itemId) {
        this.state.items_actuales = this.state.items_actuales.filter(i => i.id !== itemId);
        this.renderizarItems();
        this.actualizarTotales();
    },

    // ============================================
    // GESTIÓN DE DESCUENTOS
    // ============================================

    abrirModalDescuento() {
        const modal = document.getElementById('modalDescuentoM');
        if (modal) {
            modal.style.display = 'block';
        }
    },

    cerrarModalDescuento() {
        const modal = document.getElementById('modalDescuentoM');
        if (modal) {
            modal.style.display = 'none';
        }
    },

    agregarDescuentoFactura() {
        const tipo = document.getElementById('tipoDescuentoM')?.value;
        const valor = parseFloat(document.getElementById('valorDescuentoM')?.value);
        const motivo = document.getElementById('motivoDescuentoM')?.value;

        if (!tipo || !valor || valor <= 0) {
            alert('Ingrese un descuento válido');
            return;
        }

        // Validar según tipo
        if (tipo === 'porcentaje' && (valor < 0 || valor > 100)) {
            alert('El porcentaje debe estar entre 0 y 100');
            return;
        }

        const descuento = {
            id: this.generarIdDescuento(),
            tipo: tipo,
            valor: valor,
            motivo: motivo || 'No especificado',
            monto_aplicado: 0
        };

        this.state.descuentos_aplicados.push(descuento);
        this.limpiarFormDescuento();
        this.cerrarModalDescuento();
        this.actualizarTotales();
        this.renderizarDescuentos();
    },

    limpiarFormDescuento() {
        document.getElementById('tipoDescuentoM').value = 'porcentaje';
        document.getElementById('valorDescuentoM').value = '';
        document.getElementById('motivoDescuentoM').value = '';
    },

    renderizarDescuentos() {
        const tbody = document.getElementById('descuentosTableBodyM');
        if (!tbody) return;

        tbody.innerHTML = this.state.descuentos_aplicados.map((desc, idx) => `
            <tr>
                <td>${idx + 1}</td>
                <td><strong>${desc.tipo === 'porcentaje' ? desc.valor + '%' : this.formatearMoneda(desc.valor)}</strong></td>
                <td>${desc.tipo}</td>
                <td>${desc.motivo}</td>
                <td class="text-right font-weight-bold">${this.formatearMoneda(desc.monto_aplicado)}</td>
                <td class="text-center">
                    <button class="btn btn-sm btn-danger" onclick="FacturacionMejorada.eliminarDescuento('${desc.id}')">Eliminar</button>
                </td>
            </tr>
        `).join('');
    },

    eliminarDescuento(descId) {
        this.state.descuentos_aplicados = this.state.descuentos_aplicados.filter(d => d.id !== descId);
        this.renderizarDescuentos();
        this.actualizarTotales();
    },

    abrirDescuentoItem(itemId) {
        const item = this.state.items_actuales.find(i => i.id === itemId);
        if (!item) return;

        const tipo = prompt('Tipo de descuento:\n1. Porcentaje\n2. Cantidad Fija\n\nSeleccione 1 o 2:');
        if (!tipo) return;

        const tipoDesc = tipo === '1' ? 'porcentaje' : 'fijo';
        const valor = parseFloat(prompt(`Ingrese el valor (${tipoDesc}):`));

        if (isNaN(valor) || valor <= 0) {
            alert('Valor inválido');
            return;
        }

        if (tipoDesc === 'porcentaje' && (valor < 0 || valor > 100)) {
            alert('El porcentaje debe estar entre 0 y 100');
            return;
        }

        const motivo = prompt('Motivo del descuento (opcional):');

        const descuento = {
            id: this.generarIdDescuento(),
            tipo: tipoDesc,
            valor: valor,
            motivo: motivo || 'No especificado',
            monto: this.calcularDescuento(item.subtotal, tipoDesc, valor)
        };

        item.descuentos.push(descuento);
        item.descuento_total = item.descuentos.reduce((sum, d) => sum + d.monto, 0);
        item.descuento_total = Math.min(item.descuento_total, item.subtotal);
        item.total_item = item.subtotal - item.descuento_total;

        this.renderizarItems();
        this.actualizarTotales();
    },

    // ============================================
    // CÁLCULOS
    // ============================================

    calcularDescuento(base, tipo, valor) {
        if (tipo === 'porcentaje') {
            return (base * valor) / 100;
        } else if (tipo === 'fijo') {
            return Math.min(valor, base);
        }
        return 0;
    },

    actualizarTotales() {
        // Calcular subtotal
        let subtotal = this.state.items_actuales.reduce((sum, item) => sum + item.subtotal, 0);

        // Calcular descuentos
        let totalDescuentos = 0;

        // Descuentos de items
        this.state.items_actuales.forEach(item => {
            totalDescuentos += item.descuento_total || 0;
        });

        // Descuentos de factura
        this.state.descuentos_aplicados.forEach(desc => {
            const monto = desc.tipo === 'porcentaje' 
                ? (subtotal * desc.valor) / 100 
                : desc.valor;
            desc.monto_aplicado = monto;
            totalDescuentos += monto;
        });

        totalDescuentos = Math.min(totalDescuentos, subtotal);

        const baseImpuesto = subtotal - totalDescuentos;
        const impuestos = (baseImpuesto * this.state.config.impuesto_iva) / 100;
        const total = baseImpuesto + impuestos;

        this.state.totales = {
            subtotal: subtotal,
            total_descuentos: totalDescuentos,
            base_impuesto: baseImpuesto,
            total_impuestos: impuestos,
            total_neto: total
        };

        this.renderizarTotales();
    },

    renderizarTotales() {
        const elem = document.getElementById('totalesFacturaM');
        if (!elem) return;

        elem.innerHTML = `
            <div class="totales-factura">
                <div class="total-row">
                    <span>Subtotal:</span>
                    <strong>${this.formatearMoneda(this.state.totales.subtotal)}</strong>
                </div>
                ${this.state.totales.total_descuentos > 0 ? `
                    <div class="total-row descuento">
                        <span>Descuentos:</span>
                        <strong>-${this.formatearMoneda(this.state.totales.total_descuentos)}</strong>
                    </div>
                ` : ''}
                <div class="total-row">
                    <span>Base Imponible:</span>
                    <strong>${this.formatearMoneda(this.state.totales.base_impuesto)}</strong>
                </div>
                <div class="total-row">
                    <span>IVA ${this.state.config.impuesto_iva}%:</span>
                    <strong>${this.formatearMoneda(this.state.totales.total_impuestos)}</strong>
                </div>
                <div class="total-row total-final">
                    <span>TOTAL A PAGAR:</span>
                    <strong>${this.formatearMoneda(this.state.totales.total_neto)}</strong>
                </div>
            </div>
        `;
    },

    // ============================================
    // GUARDAR FACTURA
    // ============================================

    async guardarFactura() {
        if (this.state.items_actuales.length === 0) {
            alert('Debe agregar al menos un item');
            return;
        }

        if (!this.state.paciente_seleccionado) {
            alert('Debe seleccionar un paciente');
            return;
        }

        const factura = {
            paciente_id: this.state.paciente_seleccionado.id,
            items: this.state.items_actuales,
            descuentos: this.state.descuentos_aplicados,
            totales: this.state.totales,
            fecha: new Date().toISOString().split('T')[0],
            metodo_pago: document.getElementById('metodoPagoM')?.value || 'efectivo'
        };

        try {
            const response = await fetch('http://localhost:3011/api/billing/facturas-mejorada', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify(factura)
            });

            const result = await response.json();

            if (result.success) {
                alert('Factura guardada exitosamente');
                this.cerrarModalFactura();
                this.imprimirRecibo(result.data);
                this.loadFacturas();
            } else {
                alert('Error: ' + result.message);
            }
        } catch (error) {
            console.error('Error:', error);
            alert('Error al guardar la factura');
        }
    },

    // ============================================
    // IMPRESIÓN
    // ============================================

    imprimirRecibo(factura) {
        const ventana = window.open('', '_blank', 'width=600,height=800');
        
        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>Recibo</title>
                <style>
                    body { font-family: Arial, sans-serif; width: 600px; margin: 0; padding: 20px; }
                    .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 20px; margin-bottom: 20px; }
                    .header h1 { margin: 0; font-size: 24px; }
                    .header p { margin: 5px 0; }
                    .info-row { display: flex; justify-content: space-between; margin: 10px 0; }
                    .label { font-weight: bold; }
                    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
                    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
                    th { background-color: #f0f0f0; font-weight: bold; }
                    td.right { text-align: right; }
                    .totales { margin: 20px 0; border-top: 2px solid #000; padding-top: 10px; }
                    .total-row { display: flex; justify-content: space-between; margin: 5px 0; font-size: 14px; }
                    .total-final { font-size: 18px; font-weight: bold; border-top: 1px solid #000; padding-top: 10px; margin-top: 10px; }
                    .footer { text-align: center; margin-top: 30px; font-size: 12px; color: #666; }
                </style>
            </head>
            <body>
                <div class="header">
                    <h1>RECIBO DE PAGO</h1>
                    <p>Factura #${factura.numero_factura || factura.id}</p>
                    <p>Fecha: ${new Date().toLocaleDateString('es-GT')}</p>
                </div>

                <div class="info-row">
                    <div><span class="label">Paciente:</span> ${factura.paciente_nombre}</div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th>Descripción</th>
                            <th class="right">Cantidad</th>
                            <th class="right">Precio Unit.</th>
                            <th class="right">Subtotal</th>
                            <th class="right">Descuento</th>
                            <th class="right">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${factura.items.map(item => `
                            <tr>
                                <td>${item.descripcion}</td>
                                <td class="right">${item.cantidad}</td>
                                <td class="right">${formatQ(item.precio_unitario)}</td>
                                <td class="right">${formatQ(item.subtotal)}</td>
                                <td class="right">${formatQ(item.descuento_total || 0)}</td>
                                <td class="right">${formatQ(item.total_item || item.subtotal - (item.descuento_total || 0))}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                <div class="totales">
                    <div class="total-row">
                        <span>Subtotal:</span>
                        <strong>${formatQ(factura.totales.subtotal)}</strong>
                    </div>
                    ${factura.totales.total_descuentos > 0 ? `
                        <div class="total-row">
                            <span>Descuentos:</span>
                            <strong>-${formatQ(factura.totales.total_descuentos)}</strong>
                        </div>
                    ` : ''}
                    <div class="total-row">
                        <span>IVA 12%:</span>
                        <strong>${formatQ(factura.totales.total_impuestos)}</strong>
                    </div>
                    <div class="total-row total-final">
                        <span>TOTAL:</span>
                        <strong>${formatQ(factura.totales.total_neto)}</strong>
                    </div>
                </div>

                <div class="footer">
                    <p>Método de pago: ${factura.metodo_pago}</p>
                    <p>Gracias por su compra</p>
                </div>
            </body>
            </html>
        `;

        ventana.document.write(html);
        ventana.document.close();
        ventana.print();
    },

    // ============================================
    // ESTADO DE CUENTA
    // ============================================

    async verEstadoCuenta(pacienteId) {
        try {
            const response = await fetch(`http://localhost:3011/api/billing/estado-cuenta-detallado/${pacienteId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            console.log('=== RESPUESTA API ESTADO CUENTA ===');
            console.log('Status:', response.status);
            console.log('Resultado completo:', result);
            console.log('Paciente:', result.data?.paciente);
            console.log('Facturas:', result.data?.facturas);
            console.log('Totales:', result.data?.totales);
            console.log('Saldo:', result.data?.saldo);
            console.log('=====================================');
            
            if (result.success) {
                alert(`Estado de Cuenta de ${result.data.paciente.nombre}\n\nSubtotal: ${formatQ(result.data.totales.subtotal_total)}\nTotal: ${formatQ(result.data.totales.total_facturado)}\nSaldo Pendiente: ${formatQ(result.data.totales.saldo_pendiente)}`);
            } else {
                alert('Error: ' + result.message);
            }
        } catch (error) {
            console.error('Error:', error);
            alert('Error al obtener estado de cuenta');
        }
    },

    async imprimirEstadoCuentaMejorado(pacienteId) {
        try {
            const response = await fetch(`http://localhost:3011/api/billing/estado-cuenta-detallado/${pacienteId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            console.log('=== IMPRIMIR ESTADO CUENTA MEJORADO ===');
            console.log('Respuesta:', result);
            console.log('Datos:', result.data);
            console.log('Facturas a imprimir:', result.data?.facturas);
            console.log('Cantidad de facturas:', result.data?.facturas?.length || 0);
            console.log('=====================================');
            
            if (result.success) {
                this.generarEstadoCuentaPDFMejorado(result.data);
            } else {
                alert('Error: ' + result.message);
            }
        } catch (error) {
            console.error('Error:', error);
            alert('Error al generar estado de cuenta');
        }
    },

    async imprimirEstadoCuenta(pacienteId) {
        try {
            const response = await fetch(`http://localhost:3011/api/billing/estado-cuenta-detallado/${pacienteId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            console.log('=== IMPRIMIR ESTADO CUENTA ===');
            console.log('Response status:', response.status);
            console.log('Resultado:', result);
            console.log('Success:', result.success);
            console.log('Data:', result.data);
            if (result.data?.facturas) {
                console.log('Cantidad de facturas:', result.data.facturas.length);
                console.log('Facturas:', result.data.facturas);
            }
            console.log('=====================================');
            
            if (result.success) {
                this.generarEstadoCuentaPDFMejorado(result.data);
            } else {
                alert('Error: ' + result.message);
            }
        } catch (error) {
            console.error('Error:', error);
            alert('Error al generar estado de cuenta');
        }
    },

    generarEstadoCuentaPDFMejorado(data) {
        // Mapear categorías a nombres en español
        const categoriasNombres = {
            'internamiento': 'INTERNAMIENTO',
            'medicamentos': 'MEDICAMENTOS',
            'insumos': 'INSUMOS',
            'equipo_medico': 'EQUIPO MÉDICO',
            'examenes': 'EXÁMENES DE LABORATORIO',
            'honorarios': 'HONORARIOS',
            'extras': 'EXTRAS',
            'general': 'SERVICIOS'
        };

        // Calcular edad del paciente
        let edad = '';
        if (data.paciente.fecha_nacimiento) {
            const hoy = new Date();
            const nacimiento = new Date(data.paciente.fecha_nacimiento);
            edad = hoy.getFullYear() - nacimiento.getFullYear();
        }

        const ventana = window.open('', '_blank', 'width=1200,height=800,scrollbars=yes,resizable=yes,toolbar=no,location=no,status=no,menubar=no');

        let contenidoCategorias = '';

        // Generar secciones por categoría
        const categoriasOrdenadas = ['internamiento', 'medicamentos', 'insumos', 'equipo_medico', 'examenes', 'honorarios', 'extras', 'general'];
        
        for (const categoria of categoriasOrdenadas) {
            let items = [];
            
            // Recopilar items de todas las facturas para esta categoría
            data.facturas.forEach(factura => {
                if (factura.categorias[categoria]) {
                    items = items.concat(factura.categorias[categoria]);
                }
            });

            if (items.length > 0) {
                const totalCategoria = items.reduce((sum, item) => sum + item.total, 0);
                
                contenidoCategorias += `
                    <div style="margin: 20px 0; page-break-inside: avoid;">
                        <div style="background: #34495e; color: white; padding: 10px; font-weight: bold; border-radius: 4px; margin-bottom: 10px;">
                            🔹 ${categoriasNombres[categoria] || categoria.toUpperCase()}
                        </div>
                        <table style="width: 100%; border-collapse: collapse; margin-bottom: 15px;">
                            <thead>
                                <tr style="background: #ecf0f1; border-bottom: 2px solid #34495e;">
                                    <th style="padding: 10px; text-align: left; font-weight: bold; font-size: 11px;">Producto</th>
                                    <th style="padding: 10px; text-align: center; font-weight: bold; font-size: 11px;">Presentación</th>
                                    <th style="padding: 10px; text-align: center; font-weight: bold; font-size: 11px;">Cantidad</th>
                                    <th style="padding: 10px; text-align: right; font-weight: bold; font-size: 11px;">Precio Unitario</th>
                                    <th style="padding: 10px; text-align: right; font-weight: bold; font-size: 11px;">Descuento</th>
                                    <th style="padding: 10px; text-align: right; font-weight: bold; font-size: 11px;">Precio c/Desc</th>
                                    <th style="padding: 10px; text-align: right; font-weight: bold; font-size: 11px;">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${items.map(item => `
                                    <tr style="border-bottom: 1px solid #ddd; font-size: 12px;">
                                        <td style="padding: 8px; text-align: left;">${item.descripcion}</td>
                                        <td style="padding: 8px; text-align: center;">-</td>
                                        <td style="padding: 8px; text-align: center;">${item.cantidad}</td>
                                        <td style="padding: 8px; text-align: right;">${formatQ(item.precio_unitario)}</td>
                                        <td style="padding: 8px; text-align: right;">${item.descuento > 0 ? formatQ(item.descuento) : 'Q 0.00'}</td>
                                        <td style="padding: 8px; text-align: right;">${formatQ(item.precio_unitario - (item.descuento / item.cantidad))}</td>
                                        <td style="padding: 8px; text-align: right; font-weight: bold;">${formatQ(item.total)}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                            <tfoot>
                                <tr style="background: #ecf0f1; font-weight: bold; border-top: 2px solid #34495e;">
                                    <td colspan="6" style="padding: 10px; text-align: right;">TOTAL ${categoriasNombres[categoria] || categoria.toUpperCase()}:</td>
                                    <td style="padding: 10px; text-align: right;">${formatQ(totalCategoria)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                `;
            }
        }

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>Estado de Cuenta - ${data.paciente.nombre}</title>
                <style>
                    * { margin: 0; padding: 0; }
                    body { 
                        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                        padding: 20px; 
                        line-height: 1.5;
                        color: #333;
                    }
                    .container { 
                        max-width: 950px; 
                        margin: 0 auto;
                        background: white;
                    }
                    .header { 
                        text-align: center; 
                        border-bottom: 3px solid #34495e; 
                        padding-bottom: 15px; 
                        margin-bottom: 20px;
                    }
                    .header h1 { 
                        margin: 0; 
                        font-size: 28px; 
                        color: #2c3e50;
                        font-weight: bold;
                    }
                    .header h2 { 
                        margin: 5px 0 0 0; 
                        font-size: 16px; 
                        color: #7f8c8d; 
                    }
                    .info-section { 
                        display: grid; 
                        grid-template-columns: 1fr 1fr; 
                        gap: 30px; 
                        margin-bottom: 25px;
                        padding: 15px;
                        background: #f8f9fa;
                        border-radius: 4px;
                    }
                    .info-box label { 
                        display: block; 
                        font-weight: bold; 
                        margin-top: 8px; 
                        font-size: 11px; 
                        color: #7f8c8d;
                        text-transform: uppercase;
                    }
                    .info-box p { 
                        margin: 3px 0 0 0;
                        font-size: 13px;
                        color: #2c3e50;
                    }
                    .info-box p strong { 
                        font-weight: bold;
                        font-size: 14px;
                    }
                    .total-section { 
                        margin-top: 30px; 
                        border-top: 2px solid #34495e; 
                        padding-top: 15px;
                        background: #f8f9fa;
                        padding: 15px;
                        border-radius: 4px;
                    }
                    .total-row { 
                        display: flex; 
                        justify-content: space-between; 
                        padding: 8px 0; 
                        font-size: 12px; 
                        border-bottom: 1px solid #ecf0f1;
                    }
                    .total-row.subtotal {
                        font-weight: bold;
                    }
                    .total-row.iva {
                        font-weight: bold;
                    }
                    .total-row.grande { 
                        font-size: 16px; 
                        font-weight: bold; 
                        color: white;
                        background: #34495e;
                        padding: 12px;
                        border-radius: 4px;
                        margin-top: 5px;
                        border: none;
                    }
                    .right { 
                        text-align: right; 
                    }
                    .footer { 
                        margin-top: 30px; 
                        text-align: center; 
                        font-size: 11px; 
                        color: #7f8c8d; 
                        border-top: 1px solid #ddd; 
                        padding-top: 15px;
                    }
                    .resumen-financiero {
                        margin: 20px 0;
                        padding: 15px;
                        background: #ecf0f1;
                        border-left: 4px solid #34495e;
                        border-radius: 4px;
                    }
                    .resumen-financiero h3 {
                        font-size: 13px;
                        color: #34495e;
                        margin-bottom: 10px;
                        font-weight: bold;
                    }
                    .saldo-favor {
                        color: #27ae60;
                        font-weight: bold;
                    }
                    .saldo-deuda {
                        color: #e74c3c;
                        font-weight: bold;
                    }
                    @media print {
                        * {
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                            color-adjust: exact !important;
                        }
                        html, body { 
                            margin: 0 !important; 
                            padding: 0 !important;
                            width: 100%;
                            height: 100%;
                            background: white !important;
                            color: black !important;
                            font-size: 11pt;
                        }
                        .container {
                            max-width: 100%;
                            margin: 0 !important;
                            padding: 15mm !important;
                            background: white !important;
                        }
                        .header { 
                            border-bottom: 3px solid #34495e !important;
                            page-break-after: avoid;
                        }
                        .info-section {
                            page-break-inside: avoid;
                        }
                        .resumen-financiero {
                            background: #ecf0f1 !important;
                            page-break-inside: avoid;
                        }
                        .total-section {
                            background: #f8f9fa !important;
                            page-break-inside: avoid;
                            page-break-after: avoid;
                        }
                        .footer {
                            margin-top: 20px;
                            page-break-before: avoid;
                        }
                        table {
                            page-break-inside: avoid;
                            border: 1px solid #333;
                        }
                        thead {
                            display: table-header-group;
                            background: #34495e !important;
                            color: white !important;
                        }
                        tfoot {
                            display: table-footer-group;
                        }
                        tr {
                            page-break-inside: avoid;
                        }
                        @page {
                            size: A4;
                            margin: 10mm;
                        }
                    }
                </style>
            </head>
            <body>
                <div class="container">
                    <!-- ENCABEZADO -->
                    <div class="header">
                        <h1>ESTADO DE CUENTA</h1>
                        <h2>Clínica / Centro Médico - Psiquiatría Santa Clara</h2>
                    </div>

                    <!-- INFORMACIÓN DEL PACIENTE -->
                    <div class="info-section">
                        <div class="info-box">
                            <label>Paciente:</label>
                            <p><strong>${data.paciente.nombre} ${data.paciente.apellidoPaterno} ${data.paciente.apellidoMaterno || ''}</strong></p>
                            <label>DPI:</label>
                            <p>${data.paciente.dpi || 'N/A'}</p>
                            <label>Teléfono:</label>
                            <p>${data.paciente.telefono || 'N/A'}</p>
                        </div>
                        <div class="info-box">
                            <label>Edad:</label>
                            <p><strong>${edad || 'N/A'} años</strong></p>
                            <label>Estado de Cuenta al:</label>
                            <p>${new Date().toLocaleDateString('es-GT', { year: 'numeric', month: '2-digit', day: '2-digit' })}</p>
                            <label>Período:</label>
                            <p>Del 01 de enero al ${new Date().toLocaleDateString('es-GT', { year: 'numeric', month: '2-digit', day: '2-digit' })}</p>
                        </div>
                    </div>

                    <!-- CONTENIDO DE CATEGORÍAS -->
                    ${contenidoCategorias}

                    <!-- RESUMEN FINANCIERO -->
                    <div class="resumen-financiero">
                        <h3>📊 RESUMEN FINANCIERO</h3>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; font-size: 12px;">
                            <div>
                                <div class="total-row subtotal">
                                    <span>Subtotal:</span>
                                    <strong>${formatQ(data.totales.subtotal_total)}</strong>
                                </div>
                                <div class="total-row">
                                    <span>Descuentos:</span>
                                    <strong>${formatQ(data.totales.descuentos_total)}</strong>
                                </div>
                            </div>
                            <div>
                                <div class="total-row iva">
                                    <span>IVA (12%):</span>
                                    <strong>${formatQ(data.totales.impuestos_total)}</strong>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- TOTALES -->
                    <div class="total-section">
                        <div class="total-row grande">
                            <span>TOTAL FACTURADO:</span>
                            <strong class="right">${formatQ(data.totales.total_facturado)}</strong>
                        </div>
                        <div class="total-row" style="margin-top: 15px; padding: 12px; background: white; border-radius: 4px;">
                            <span>Saldo Pendiente:</span>
                            <strong class="right ${data.totales.saldo_pendiente > 0 ? 'saldo-deuda' : 'saldo-favor'}">
                                ${formatQ(Math.abs(data.totales.saldo_pendiente))}
                            </strong>
                        </div>
                        ${data.totales.saldo_favor > 0 ? `
                            <div class="total-row" style="padding: 12px; background: #d5f4e6; border-radius: 4px; margin-top: 8px;">
                                <span>💚 Saldo a Favor del Paciente:</span>
                                <strong class="right saldo-favor">${formatQ(data.totales.saldo_favor)}</strong>
                            </div>
                        ` : ''}
                    </div>

                    <!-- PIE DE PÁGINA -->
                    <div class="footer">
                        <p>📌 Nota: Los descuentos reflejan apoyos obligatorios al paciente. Gracias por permítir cuidar su bienestar.</p>
                        <p style="margin-top: 10px;">Estado de cuenta generado automáticamente • ${new Date().toLocaleString('es-GT')}</p>
                        <p style="margin-top: 5px;">Psiquiatría Santa Clara • PBX: (502) 2334-4545 • www.psiquiatriasantaclara.com</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        ventana.document.write(html);
        ventana.document.close();
        
        // Auto-print (opcional)
        setTimeout(() => {
            ventana.print();
        }, 250);
    },

    async imprimirEstadoCuenta(pacienteId) {
        try {
            const response = await fetch(`http://localhost:3011/api/billing/estado-cuenta/${pacienteId}`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            if (result.success) {
                this.generarEstadoCuentaPDF(result.data);
            }
        } catch (error) {
            console.error('Error:', error);
            alert('Error al generar estado de cuenta');
        }
    },

    generarEstadoCuentaPDF(data) {
        const ventana = window.open('', '_blank', 'width=1200,height=800,scrollbars=yes,resizable=yes,toolbar=no,location=no,status=no,menubar=no');

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>Estado de Cuenta</title>
                <style>
                    * { margin: 0; padding: 0; }
                    body { 
                        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                        padding: 20px; 
                        line-height: 1.6;
                        color: #333;
                        background: white;
                    }
                    .container { 
                        max-width: 950px; 
                        margin: 0 auto;
                        background: white;
                    }
                    .header { 
                        text-align: center; 
                        border-bottom: 3px solid #2c3e50; 
                        padding-bottom: 15px; 
                        margin-bottom: 20px;
                    }
                    .header h1 { 
                        margin: 0; 
                        font-size: 28px; 
                        color: #2c3e50;
                        font-weight: bold;
                    }
                    .header h2 { 
                        margin: 5px 0 0 0; 
                        font-size: 16px; 
                        color: #7f8c8d; 
                    }
                    .info-section { 
                        display: grid; 
                        grid-template-columns: 1fr 1fr; 
                        gap: 30px; 
                        margin-bottom: 25px;
                        padding: 15px;
                        background: #f8f9fa;
                        border-radius: 4px;
                    }
                    .info-box label { 
                        display: block; 
                        font-weight: bold; 
                        margin-top: 8px; 
                        font-size: 11px; 
                        color: #7f8c8d;
                        text-transform: uppercase;
                    }
                    .info-box p { 
                        margin: 3px 0 0 0;
                        font-size: 13px;
                        color: #2c3e50;
                    }
                    .info-box p strong { 
                        font-weight: bold;
                        font-size: 14px;
                    }
                    table { 
                        width: 100%; 
                        border-collapse: collapse; 
                        margin: 20px 0; 
                    }
                    th, td { 
                        padding: 12px; 
                        text-align: left; 
                        border: 1px solid #ddd; 
                    }
                    th { 
                        background-color: #2c3e50; 
                        color: white; 
                        font-weight: bold;
                        font-size: 12px;
                    }
                    tr:nth-child(even) { 
                        background-color: #f9f9f9; 
                    }
                    .total-section { 
                        margin-top: 30px; 
                        border-top: 2px solid #2c3e50; 
                        padding-top: 20px;
                        background: #f8f9fa;
                        padding: 20px;
                        border-radius: 4px;
                    }
                    .total-row { 
                        display: flex; 
                        justify-content: space-between; 
                        padding: 12px 0; 
                        font-size: 13px; 
                        border-bottom: 1px solid #ecf0f1;
                    }
                    .total-row.grande { 
                        font-size: 16px; 
                        font-weight: bold; 
                        color: white;
                        background: #2c3e50;
                        padding: 12px;
                        border-radius: 4px;
                        margin-top: 10px;
                        border: none;
                    }
                    .right { 
                        text-align: right; 
                    }
                    .footer { 
                        margin-top: 30px; 
                        text-align: center; 
                        font-size: 11px; 
                        color: #7f8c8d; 
                        border-top: 1px solid #ddd; 
                        padding-top: 15px;
                    }
                    @media print {
                        * {
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                            color-adjust: exact !important;
                        }
                        html, body { 
                            margin: 0 !important; 
                            padding: 0 !important;
                            width: 100%;
                            height: 100%;
                            background: white !important;
                            color: black !important;
                            font-size: 11pt;
                        }
                        .container {
                            max-width: 100%;
                            margin: 0 !important;
                            padding: 15mm !important;
                            background: white !important;
                        }
                        .header { 
                            border-bottom: 3px solid #2c3e50 !important;
                            page-break-after: avoid;
                        }
                        .info-section {
                            background: #f8f9fa !important;
                            page-break-inside: avoid;
                        }
                        .total-section {
                            background: #f8f9fa !important;
                            page-break-inside: avoid;
                            page-break-after: avoid;
                        }
                        .footer {
                            margin-top: 20px;
                            page-break-before: avoid;
                        }
                        table {
                            page-break-inside: avoid;
                            border: 1px solid #333;
                        }
                        thead {
                            display: table-header-group;
                            background: #2c3e50 !important;
                            color: white !important;
                        }
                        tfoot {
                            display: table-footer-group;
                        }
                        tr {
                            page-break-inside: avoid;
                        }
                        @page {
                            size: A4;
                            margin: 10mm;
                        }
                    }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>ESTADO DE CUENTA DETALLADO</h1>
                        <h2>Clínica / Centro Médico - Psiquiatría Santa Clara</h2>
                    </div>

                    <div class="info-section">
                        <div class="info-box">
                            <label>PACIENTE</label>
                            <p><strong>${data.paciente.nombre} ${data.paciente.apellidoPaterno} ${data.paciente.apellidoMaterno || ''}</strong></p>
                            <label style="margin-top: 15px;">DPI</label>
                            <p>${data.paciente.dpi || 'N/A'}</p>
                            <label style="margin-top: 15px;">TELÉFONO</label>
                            <p>${data.paciente.telefono || 'N/A'}</p>
                        </div>
                        <div class="info-box">
                            <label>PERÍODO</label>
                            <p>Del ${new Date().toLocaleDateString('es-GT')} al ${new Date().toLocaleDateString('es-GT')}</p>
                            <label style="margin-top: 15px;">FECHA DE GENERACIÓN</label>
                            <p>${new Date().toLocaleString('es-GT')}</p>
                            <label style="margin-top: 15px;">MONEDA</label>
                            <p>Quetzales (Q)</p>
                        </div>
                    </div>

                    <table>
                        <thead>
                            <tr>
                                <th style="width: 10%;">Fecha</th>
                                <th style="width: 25%;">Descripción</th>
                                <th style="width: 15%;">Concepto</th>
                                <th style="width: 15%; text-align: right;">Cargo</th>
                                <th style="width: 15%; text-align: right;">Abono</th>
                                <th style="width: 15%; text-align: right;">Saldo</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.movimientos.map(mov => `
                                <tr>
                                    <td>${new Date(mov.fecha).toLocaleDateString('es-GT')}</td>
                                    <td>${mov.descripcion}</td>
                                    <td>${mov.tipo}</td>
                                    <td class="right">${mov.tipo === 'cargo' ? formatQ(mov.monto) : '-'}</td>
                                    <td class="right">${mov.tipo === 'abono' ? formatQ(mov.monto) : '-'}</td>
                                    <td class="right"><strong>${formatQ(mov.saldo_acumulado)}</strong></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>

                    <div class="total-section">
                        <div class="total-row">
                            <span>Total de Cargos:</span>
                            <strong class="right">${formatQ(data.totales.total_cargos)}</strong>
                        </div>
                        <div class="total-row">
                            <span>Total de Abonos:</span>
                            <strong class="right">${formatQ(data.totales.total_abonos)}</strong>
                        </div>
                        <div class="total-row grande">
                            <span>SALDO ACTUAL:</span>
                            <strong class="right" style="color: ${data.totales.saldo_actual < 0 ? '#27ae60' : '#e74c3c'};">${formatQ(data.totales.saldo_actual)}</strong>
                        </div>
                    </div>

                    <div class="footer">
                        <p>Este es un estado de cuenta oficial. Para consultas o aclaraciones, contáctenos.</p>
                        <p style="margin-top: 20px;">Impreso el: ${new Date().toLocaleString('es-GT')}</p>
                        <p style="margin-top: 10px;">Psiquiatría Santa Clara • PBX: (502) 2334-4545 • www.psiquiatriasantaclara.com</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        ventana.document.write(html);
        ventana.document.close();
        
        // Auto-print con delay para asegurar que el documento esté completamente cargado
        setTimeout(() => {
            ventana.print();
        }, 250);
    },

    // ============================================
    // HELPERS
    // ============================================

    async loadFacturas() {
        try {
            const response = await fetch('http://localhost:3011/api/billing/facturas?limit=50', {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });

            const result = await response.json();
            if (result.success) {
                this.state.facturas = result.data;
            }
        } catch (error) {
            console.error('Error al cargar facturas:', error);
        }
    },

    getPacientes() {
        return JSON.parse(localStorage.getItem('pacientes')) || [];
    },

    generarIdItem() {
        return 'ITEM-' + Date.now() + Math.random().toString(36).substr(2, 5);
    },

    generarIdDescuento() {
        return 'DESC-' + Date.now() + Math.random().toString(36).substr(2, 5);
    },

    formatearMoneda(valor) {
        return formatQ(valor);
    }
};

// Inicializar cuando el DOM esté listo
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        FacturacionMejorada.init();
    });
} else {
    FacturacionMejorada.init();
}
