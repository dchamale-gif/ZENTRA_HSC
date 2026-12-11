// ============================================
// MÓDULO DE PACIENTES
// ============================================
// Un paciente puede ser cliente o no (independiente)
// Un cliente puede estar vinculado a uno o múltiples pacientes

const PacientesModule = {
    state: {
        pacientes: [],
        clientes: [],
        filtroTipo: 'todos',        // todos, cliente, no-cliente
        filtroOrden: 'default',     // default, alfabetico-asc, alfabetico-desc
        filtroPago: 'todos',        // todos, deudor, pagado
        filtroTipoServicio: '',     // todos, agudo, cronico, coex
        filtroFecha: '',            // hoy, semana, mes, trimestre, ano
        searchTerm: '',
        stats: {
            total: 0,
            clientes: 0,
            noClientes: 0,
            deudores: 0,
            pagados: 0
        }
    },
    documentosTemporales: {}, // Almacena documentos antes de guardar

    // Inicializar el módulo
    init() {
        this.setupEventListeners();
        this.loadData();
        console.log('Módulo de Pacientes inicializado');
    },

    // Configurar event listeners
    setupEventListeners() {
        const newPacientBtn = document.getElementById('addPacientBtn');
        if (newPacientBtn) {
            newPacientBtn.addEventListener('click', () => this.openPacientModal());
        }

        const savePacientBtn = document.getElementById('savePacientBtn');
        if (savePacientBtn) {
            savePacientBtn.addEventListener('click', () => {
                console.log('%c⭐ CLICK EN BOTÓN GUARDAR PACIENTE ⭐', 'color: orange; font-weight: bold; font-size: 14px;');
                this.savePacient();
            });
        }

        const searchInput = document.getElementById('searchPacient');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.searchTerm = e.target.value.toLowerCase();
                this.renderPacientes();
            });
        }

        const filterTipo = document.getElementById('filterPacient');
        if (filterTipo) {
            filterTipo.addEventListener('change', (e) => {
                this.state.filtroTipo = e.target.value;
                this.renderPacientes();
            });
        }

        const filterOrden = document.getElementById('filterOrden');
        if (filterOrden) {
            filterOrden.addEventListener('change', (e) => {
                this.state.filtroOrden = e.target.value;
                this.renderPacientes();
            });
        }

        const filtroPago = document.getElementById('filterPago');
        if (filtroPago) {
            filtroPago.addEventListener('change', (e) => {
                this.state.filtroPago = e.target.value;
                this.renderPacientes();
            });
        }

        const filtroTipoServicio = document.getElementById('filterTipoServicio');
        if (filtroTipoServicio) {
            filtroTipoServicio.addEventListener('change', (e) => {
                this.state.filtroTipoServicio = e.target.value;
                this.renderPacientes();
            });
        }

        const filtroFecha = document.getElementById('filterFecha');
        if (filtroFecha) {
            filtroFecha.addEventListener('change', (e) => {
                this.state.filtroFecha = e.target.value;
                this.renderPacientes();
            });
        }

        const closeBtnModal = document.querySelector('#pacientModal .close-btn');
        if (closeBtnModal) {
            closeBtnModal.addEventListener('click', () => this.closePacientModal());
        }

        const editForm = document.getElementById('editPacientForm');
        if (editForm) {
            editForm.addEventListener('change', () => this.validatePacientForm());
        }

        // Listeners para fotos
        const fotoFileInput = document.getElementById('pacientFotoInput');
        if (fotoFileInput) {
            fotoFileInput.addEventListener('change', (e) => this.handlePhotoUpload(e));
        }

        const camerInput = document.getElementById('pacientCameraInput');
        if (camerInput) {
            camerInput.addEventListener('change', (e) => this.handlePhotoUpload(e));
        }

        // El input de documentos lo engancha setupDocumentListeners()

        // Drag & Drop para foto del paciente
        const fotoDragZone = document.getElementById('pacientFotoDragZone');
        if (fotoDragZone) {
            fotoDragZone.addEventListener('dragover', (e) => this.handleDragOver(e));
            fotoDragZone.addEventListener('dragenter', (e) => this.handleDragEnter(e, fotoDragZone));
            fotoDragZone.addEventListener('dragleave', (e) => this.handleDragLeave(e, fotoDragZone));
            fotoDragZone.addEventListener('drop', (e) => this.handleFotoDrop(e));
        }

        // Drag & Drop para documentos
        const docDragZone = document.getElementById('pacientDocDragZone');
        if (docDragZone) {
            docDragZone.addEventListener('dragover', (e) => this.handleDragOver(e));
            docDragZone.addEventListener('dragenter', (e) => this.handleDragEnter(e, docDragZone));
            docDragZone.addEventListener('dragleave', (e) => this.handleDragLeave(e, docDragZone));
            docDragZone.addEventListener('drop', (e) => this.handleDocumentDrop(e));
        }

        // Event listener para calcular edad automáticamente desde fecha de nacimiento
        const fechaNacimientoInput = document.getElementById('pacientFechaNacimiento');
        if (fechaNacimientoInput) {
            fechaNacimientoInput.addEventListener('change', (e) => this.calcularEdadDesdeNacimiento(e));
        }

        // Event delegation para botones de acción (editar, eliminar, ver)
        const self = this;
        document.addEventListener('click', function(e) {
            // Primero encuentra el botón más cercano
            const button = e.target.closest('button.btn-icon');
            if (!button) return;

            // Luego encuentra la fila más cercana
            const row = button.closest('tr[data-pacient-id]');
            if (!row) return;

            const pacientId = row.getAttribute('data-pacient-id');
            if (!pacientId) {
                console.warn('No pacient ID found');
                return;
            }

            // Log para debug
            console.log('Button clicked, pacientId:', pacientId, 'classes:', button.className);

            // Verificar qué tipo de botón se clickeó
            if (button.classList.contains('btn-edit')) {
                console.log('Edit button clicked for pacient:', pacientId);
                self.editPacient(pacientId);
            } else if (button.classList.contains('btn-delete')) {
                console.log('Delete button clicked for pacient:', pacientId);
                self.deletePacient(pacientId);
            } else if (button.classList.contains('btn-view')) {
                console.log('View button clicked for pacient:', pacientId);
                self.viewPacientDetails(pacientId);
            }
        });
    },

    // Cargar datos desde API
    async loadData() {
        try {
            // Verificar si authManager está disponible
            if (typeof authManager === 'undefined') {
                throw new Error('authManager no disponible');
            }

            const token = authManager.getToken();
            if (!token) {
                console.error('❌ ERROR: No hay token de autenticación');
                this.showNotification('❌ Error: No hay token de autenticación. Por favor inicia sesión.', 'error');
                this.state.pacientes = [];
                this.renderPacientes();
                return;
            }

            console.log('🔄 Cargando pacientes desde API...');
            const response = await fetch(`${authManager.apiBaseUrl}/api/pacientes`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                console.error(`❌ HTTP Error ${response.status}: ${response.statusText}`);
                throw new Error(`Error ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            console.log('📦 Datos crudos de API:', data);
            
            // Normalizar datos del backend (snake_case → camelCase)
            if (!data.pacientes || !Array.isArray(data.pacientes)) {
                console.error('❌ Formato de respuesta inválido:', data);
                throw new Error('Respuesta de API con formato inválido');
            }

            this.state.pacientes = DataNormalizer.normalizePacientes(data.pacientes);
            console.log('✅ Datos normalizados:', this.state.pacientes);
            
            // IMPORTANTE: Siempre guardar en localStorage como copia de seguridad
            localStorage.setItem('pacientes', JSON.stringify(this.state.pacientes));
            
            this.renderPacientes();
            console.log(`✅ ${this.state.pacientes.length} pacientes cargados desde BD`);
        } catch (error) {
            console.error('❌ Error cargando desde API:', {
                message: error.message,
                stack: error.stack
            });
            
            // Fallback a localStorage SOLO si falla la API
            console.warn('⚠️ Intentando datos locales como fallback...');
            const pacientesLocal = localStorage.getItem('pacientes');
            if (pacientesLocal) {
                try {
                    this.state.pacientes = JSON.parse(pacientesLocal);
                    console.log(`⚠️ ${this.state.pacientes.length} pacientes cargados desde FALLBACK localStorage`);
                    this.renderPacientes();
                    // Mostrar alerta de que no está sincronizado
                    this.showNotification('⚠️ Datos desactualizados (sin conexión a BD)', 'warning');
                } catch (parseError) {
                    console.error('❌ Error parseando localStorage:', parseError);
                    this.state.pacientes = [];
                    this.renderPacientes();
                }
            } else {
                console.error('❌ No hay datos en localStorage');
                this.state.pacientes = [];
                this.renderPacientes();
            }
        }
    },

    // Cargar datos demo locales
    loadDemoData() {
        console.error('❌ ERROR: No hay datos de pacientes disponibles en localStorage');
        this.showNotification('❌ Error: No se puede acceder a la base de datos de pacientes', 'error');
        this.state.pacientes = [];
        this.renderPacientes();
    },

    // Abrir modal de nuevo paciente
    openPacientModal(isNew = true) {
        const modal = document.getElementById('pacientModal');
        const form = document.getElementById('editPacientForm');
        if (!modal || !form) return;

        // Solo limpiar si es un paciente NUEVO
        if (isNew) {
            form.reset();
            document.getElementById('pacientId').value = '';
            document.getElementById('pacientIsCliente').checked = false;
            document.getElementById('clienteSelectionDiv').style.display = 'none';
            
            // Limpiar foto
            this.removePacientPhoto();
            
            // Limpiar documentos
            this.documentosTemporales = {}; // Limpiar almacenamiento temporal
            document.getElementById('pacientDocCategory').value = '';
            const gallery = document.getElementById('pacientDocumentsGallery');
            if (gallery) {
                gallery.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #999;">No hay documentos cargados</p>';
            }
            
            // Limpiar contenedor de archivos
            const filesContainer = document.getElementById('pacientFilesContainer');
            if (filesContainer) {
                filesContainer.innerHTML = '<p style="text-align: center; color: #999;">Guarda el paciente para cargar archivos</p>';
            }
        }
        
        // Fecha de primer consulta / de internamiento / de reingreso según el tipo de servicio
        if (typeof actualizarDatosIngreso === 'function') actualizarDatosIngreso();

        // Fotos marcadas para borrar: se borran del servidor al guardar
        this.documentosEliminados = [];

        // Listeners de documentos y mayúsculas (se enganchan una sola vez)
        this.setupDocumentListeners();
        this.activarMayusculas();
        
        // Pestañas con permiso propio; si la que quedó abierta no se permite, volver a la primera,
        // y si se permite, mostrar los datos del paciente actual
        const pestañas = [
            { boton: 'pacientTabLaboratorios', panel: 'tab-laboratorios', modulos: ['laboratorios'], cargar: () => this.cargarLaboratoriosFicha() },
            { boton: 'pacientTabOrdenes', panel: 'tab-ordenesMedicas', modulos: ['ordenes_medicas', 'ordenes_enfermeria'], cargar: () => this.cargarOrdenesFicha() },
            { boton: 'pacientTabCotizaciones', panel: 'tab-cotizaciones', modulos: ['cotizaciones', 'cotizacion_paciente'], cargar: () => this.cargarCotizacionesFicha() },
            { boton: 'pacientTabCitas', panel: 'tab-citas', modulos: ['agenda'], cargar: () => this.cargarCitasFicha() }
        ];
        pestañas.forEach(({ boton, panel, modulos, cargar }) => {
            const tab = document.getElementById(boton);
            const permitida = typeof Permisos === 'undefined' || modulos.some(m => Permisos.puede(m));
            if (tab) tab.hidden = !permitida;
            if (!document.getElementById(panel)?.classList.contains('active')) return;
            if (permitida) cargar();
            else tab?.parentElement.querySelector('.tab-button').click();
        });

        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    },

    // Cerrar modal
    closePacientModal() {
        const modal = document.getElementById('pacientModal');
        if (modal) {
            modal.style.display = 'none';
            document.body.style.overflow = 'auto';
        }
    },

    // Manejo de fotos
    triggerFileUpload() {
        document.getElementById('pacientFotoInput').click();
    },

    triggerCameraCapture() {
        document.getElementById('pacientCameraInput').click();
    },

    handlePhotoUpload(event) {
        const file = event.target.files[0];
        if (file) {
            this.convertFileToBase64(file);
        }
        // Limpiar el input para permitir cargar el mismo archivo nuevamente
        event.target.value = '';
    },

    convertFileToBase64(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const base64 = e.target.result;
            document.getElementById('pacientFoto').value = base64;
            this.displayPhotoPreview(base64);
            document.getElementById('pacientFotoRemoveBtn').style.display = 'inline-block';
        };
        reader.readAsDataURL(file);
    },

    displayPhotoPreview(base64) {
        const preview = document.getElementById('pacientFotoPreview');
        preview.innerHTML = '';
        
        const img = document.createElement('img');
        img.src = base64;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'cover';
        
        preview.appendChild(img);
    },

    removePacientPhoto() {
        document.getElementById('pacientFoto').value = '';
        document.getElementById('pacientFotoInput').value = '';
        document.getElementById('pacientCameraInput').value = '';
        
        const preview = document.getElementById('pacientFotoPreview');
        preview.innerHTML = '<i class="fas fa-user" style="font-size: 60px; color: #999;"></i>';
        
        document.getElementById('pacientFotoRemoveBtn').style.display = 'none';
    },

    // Manejo de Drag & Drop
    handleDragOver(event) {
        event.preventDefault();
        event.stopPropagation();
    },

    handleDragEnter(event, zone) {
        event.preventDefault();
        event.stopPropagation();
        if (zone) {
            zone.style.backgroundColor = '#e3f2fd';
            zone.style.borderColor = '#1976d2';
            zone.style.boxShadow = '0 0 10px rgba(25, 118, 210, 0.3)';
        }
    },

    handleDragLeave(event, zone) {
        event.preventDefault();
        event.stopPropagation();
        if (zone && event.target === zone) {
            zone.style.backgroundColor = '';
            zone.style.borderColor = '';
            zone.style.boxShadow = '';
        }
    },

    handleFotoDrop(event) {
        event.preventDefault();
        event.stopPropagation();
        
        const zone = document.getElementById('pacientFotoDragZone');
        if (zone) {
            zone.style.backgroundColor = '';
            zone.style.borderColor = '';
            zone.style.boxShadow = '';
        }

        const files = Array.from(event.dataTransfer.files);
        const imageFiles = files.filter(file => file.type.startsWith('image/'));
        
        if (imageFiles.length === 0) {
            this.showNotification('⚠️ Por favor arrastra solo imágenes', 'warning');
            return;
        }

        // Procesar solo la primera imagen para la foto del paciente
        if (imageFiles[0]) {
            this.convertFileToBase64(imageFiles[0]);
        }
    },

    handleDocumentDrop(event) {
        event.preventDefault();
        event.stopPropagation();
        
        const zone = document.getElementById('pacientDocDragZone');
        if (zone) {
            zone.style.backgroundColor = '';
            zone.style.borderColor = '';
            zone.style.boxShadow = '';
        }

        const category = document.getElementById('pacientDocCategory').value;
        if (!category) {
            this.showNotification('⚠️ Por favor selecciona una categoría de documento primero', 'warning');
            return;
        }

        // Las funciones viejas de documento han sido reemplazadas por handleDocumentFiles()
        // que se invoca automáticamente mediante setupDocumentListeners()
        this.showNotification('⚠️ Por favor usa el campo de carga de documentos en la sección de Tab 7', 'warning');
    },

    // Guardar paciente
    // La ficha queda abierta después de guardar: solo se avisa y se puede seguir en otras pestañas
    async savePacient() {
        if (this.guardandoFicha) return;
        const boton = document.getElementById('savePacientBtn');
        const textoBoton = boton?.textContent;
        this.guardandoFicha = true;
        if (boton) {
            boton.disabled = true;
            boton.textContent = 'Guardando…';
        }
        try {
            await this.guardarFicha();
        } finally {
            this.guardandoFicha = false;
            if (boton) {
                boton.disabled = false;
                boton.textContent = textoBoton;
            }
        }
    },

    async guardarFicha() {
        console.log('%c🔴 INICIO savePacient()', 'color: red; font-weight: bold; font-size: 14px;');
        
        const form = document.getElementById('editPacientForm');
        if (!form) {
            console.error('❌ Formulario no encontrado');
            return;
        }

        console.log('✓ Formulario encontrado');

        // La ficha del paciente se guarda en mayúsculas (también lo que ya venía escrito)
        this.convertirFichaAMayusculas();

        // Validar en cliente
        console.log('🔍 Validando formulario...');
        const validation = this.validatePacientFormDetailed();
        console.log('Resultado validación:', validation);
        
        if (!validation.valid) {
            const errorMsg = validation.errors.join('\n');
            console.error('❌ VALIDACIÓN FALLIDA - Errores:', validation.errors);
            this.showNotification(`❌ Validación fallida:\n${errorMsg}`, 'error');
            alert(`❌ Por favor corrige los siguientes errores:\n\n${errorMsg}`);
            console.log('%c🔴 TERMINADO (validación falló)', 'color: red;');
            return;
        }

        console.log('✓ Validación pasada');
        const id = document.getElementById('pacientId').value.trim();
        console.log('ID del paciente:', id || '(nuevo)');
        
        try {
            console.log('%c📝 ENVIANDO DATOS AL BACKEND', 'color: blue; font-weight: bold; font-size: 12px;');
            
            // Construir objeto con datos del formulario (SOLO campos que existen en HTML)
            const pacientData = {
                nombre: document.getElementById('pacientNombre').value.trim(),
                apellidoPaterno: document.getElementById('pacientApellidoPaterno').value.trim(),
                apellidoMaterno: document.getElementById('pacientApellidoMaterno').value.trim() || null,
                dpi: document.getElementById('pacientDPI').value.trim() || null,
                // Sin el campo en pantalla (undefined) el servidor no toca el código guardado
                codigoInterno: document.getElementById('pacientCodigoInterno')?.value.trim().toUpperCase(),
                edad: document.getElementById('pacientEdad').value ? parseInt(document.getElementById('pacientEdad').value) : null,
                genero: document.getElementById('pacientGenero').value || null,
                fechaNacimiento: document.getElementById('pacientFechaNacimiento').value || null,
                telefono: document.getElementById('pacientTelefono').value.trim() || null,
                email: document.getElementById('pacientEmail').value.trim() || null,
                direccion: document.getElementById('pacientDireccion').value.trim() || null,
                colonia: document.getElementById('pacientColonia').value.trim() || null,
                zona: document.getElementById('pacientZona').value.trim() || null,
                municipio: document.getElementById('pacientMunicipio').value.trim() || null,
                departamento: document.getElementById('pacientDepartamento').value.trim() || null,
                nacionalidad: document.getElementById('pacientNacionalidad').value.trim() || null,
                estadoCivil: document.getElementById('estadoCivil').value || null,
                profesion: document.getElementById('profesion').value || null,
                ocupacion: document.getElementById('ocupacion').value.trim() || null,
                gradoAcademico: document.getElementById('gradoAcademico').value || null,
                tieneHijos: (() => {
                    const val = document.getElementById('tieneHijos').value;
                    if (val === 'si') return true;
                    if (val === 'no') return false;
                    return null;
                })(),
                tipoServicio: TiposServicio.unir(TiposServicio.leerFicha()),
                clasificacion: document.getElementById('pacientClasificacion').value || null,
                segmentoCOEX: document.getElementById('pacientCOEXSegmento').value || null,
                fechaPrimerConsulta: document.getElementById('fechaPrimerConsulta').value || null,
                // Solo con internamiento: primer internamiento o reingreso (con su fecha)
                ...(() => {
                    const esReingreso = TiposServicio.leerFicha().includes('internamiento')
                        && document.getElementById('pacientTipoIngreso')?.value === 'reingreso';
                    return { esReingreso, fechaReingreso: esReingreso ? (document.getElementById('fechaReingreso').value || null) : null };
                })(),
                motivoConsulta: document.getElementById('motivoConsulta').value.trim() || null,
                referencia: document.getElementById('referencia').value || null,
                foto: document.getElementById('pacientFoto').value || null,
                isCliente: document.getElementById('pacientIsCliente').checked || false,
                notas: document.getElementById('pacientNotas').value.trim() || null
            };

            // 🔍 DEBUG: Logging específico para DIRECCIÓN
            console.log('%c🔍 DEBUG DIRECCIÓN', 'color: purple; font-weight: bold; font-size: 12px;');
            const direccionElement = document.getElementById('pacientDireccion');
            console.log('  - HTML element encontrado:', !!direccionElement);
            if (direccionElement) {
                console.log('  - Value bruto:', JSON.stringify(direccionElement.value));
                console.log('  - Value trimmed:', JSON.stringify(direccionElement.value.trim()));
                console.log('  - En pacientData:', JSON.stringify(pacientData.direccion));
            }

            console.log('📦 Datos a guardar (camelCase):', JSON.stringify(pacientData, null, 2));

            // Convertir a snake_case para el backend
            const apiData = DataNormalizer.denormalizePaciente(pacientData);
            console.log('📦 Datos a guardar (snake_case):', JSON.stringify(apiData, null, 2));

            // Obtener token
            const token = authManager.getToken();
            if (!token) {
                console.error('❌ SIN TOKEN - No hay autenticación');
                this.showNotification('❌ No estás autenticado', 'error');
                return;
            }
            console.log('✓ Token obtenido');

            // Determinar URL y método
            const url = id 
                ? `${authManager.apiBaseUrl}/api/pacientes/${id}`
                : `${authManager.apiBaseUrl}/api/pacientes`;

            const method = id ? 'PUT' : 'POST';
            
            console.log(`%c🔗 ${method} ${url}`, 'color: green; font-weight: bold;');
            console.log('Headers:', { Authorization: `Bearer ${token.substring(0, 20)}...`, 'Content-Type': 'application/json' });
            console.log('Body:', apiData);

            // Hacer la petición
            console.log('⏳ Enviando fetch...');
            const response = await fetch(url, {
                method: method,
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(apiData)
            });

            console.log(`📊 Response status: ${response.status} ${response.statusText}`);

            if (!response.ok) {
                let errorDetail = '';
                try {
                    const errorData = await response.json();
                    errorDetail = errorData.error || errorData.message || '';
                } catch (e) {
                    errorDetail = `Error ${response.status}: ${response.statusText}`;
                }
                console.error('❌ ERROR HTTP:', {
                    status: response.status,
                    statusText: response.statusText,
                    error: errorDetail,
                    datosEnviados: apiData
                });
                throw new Error(errorDetail || `Error ${response.status}: ${response.statusText}`);
            }

            const respuesta = await response.json();
            console.log('✅ Respuesta del servidor:', JSON.stringify(respuesta, null, 2));
            // El servidor responde { message, paciente }: sin desenvolverlo, un paciente nuevo
            // quedaba sin id y se perdían sus fotos, empresa y responsable
            const result = respuesta?.paciente || respuesta?.data || respuesta;
            
            // Actualizar estado local
            if (id) {
                // Actualizar paciente existente
                const index = this.state.pacientes.findIndex(p => String(p.id) === String(id));
                if (index !== -1) {
                    this.state.pacientes[index] = { ...this.state.pacientes[index], ...result };
                    console.log('✅ Paciente actualizado en estado local');
                }
            } else {
                // Crear nuevo paciente
                this.state.pacientes.push(result);
                console.log('✅ Paciente creado en estado local');
            }

            // Guardar en localStorage
            localStorage.setItem('pacientes', JSON.stringify(this.state.pacientes));
            console.log('💾 Datos guardados en localStorage');

            // Guardar datos de empresa
            const pacienteId = result.id || id;
            console.log('🆔 pacienteId para guardar documentos:', pacienteId);
            console.log('🆔 result.id:', result.id);
            console.log('🆔 id (original):', id);
            
            if (!pacienteId) {
                console.error('❌ CRÍTICO: pacienteId está vacío. No se pueden guardar documentos.');
            }
            
            const empresaNombre = document.getElementById('empresaNombre')?.value.trim();
            const empresaTelefono = document.getElementById('empresaTelefono')?.value.trim();
            const empresaDireccion = document.getElementById('empresaDireccion')?.value.trim();
            
            if (empresaNombre || empresaTelefono || empresaDireccion) {
                try {
                    await fetch(`${authManager.apiBaseUrl}/api/empresas`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            paciente_id: pacienteId,
                            nombre: empresaNombre || null,
                            telefono: empresaTelefono || null,
                            direccion: empresaDireccion || null
                        })
                    });
                    console.log('✅ Empresa guardada');
                } catch (e) {
                    console.warn('⚠️ Error al guardar empresa:', e);
                }
            }

            // Guardar datos de contactos de emergencia
            const emergenciaNombre = document.getElementById('emergenciaNombre')?.value.trim();
            const emergenciaTelefono = document.getElementById('emergenciaTelefono')?.value.trim();
            const emergenciaParentesco = document.getElementById('emergenciaParentesco')?.value.trim();
            const emergenciaDireccion = document.getElementById('emergenciaDireccion')?.value.trim();
            
            // Contacto principal
            if (emergenciaNombre || emergenciaTelefono || emergenciaParentesco || emergenciaDireccion) {
                try {
                    await fetch(`${authManager.apiBaseUrl}/api/contactos-emergencia`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            paciente_id: pacienteId,
                            nombre: emergenciaNombre || null,
                            telefono: emergenciaTelefono || null,
                            parentesco: emergenciaParentesco || null,
                            direccion: emergenciaDireccion || null,
                            tipo: 'principal'
                        })
                    });
                    console.log('✅ Contacto de emergencia principal guardado');
                } catch (e) {
                    console.warn('⚠️ Error al guardar contacto emergencia principal:', e);
                }
            }

            // Contacto secundario
            const emergenciaNombre2 = document.getElementById('emergenciaNombre2')?.value.trim();
            const emergenciaTelefono2 = document.getElementById('emergenciaTelefono2')?.value.trim();
            const emergenciaParentesco2 = document.getElementById('emergenciaParentesco2')?.value.trim();
            const emergenciaDireccion2 = document.getElementById('emergenciaDireccion2')?.value.trim();
            
            if (emergenciaNombre2 || emergenciaTelefono2 || emergenciaParentesco2 || emergenciaDireccion2) {
                try {
                    await fetch(`${authManager.apiBaseUrl}/api/contactos-emergencia`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            paciente_id: pacienteId,
                            nombre: emergenciaNombre2 || null,
                            telefono: emergenciaTelefono2 || null,
                            parentesco: emergenciaParentesco2 || null,
                            direccion: emergenciaDireccion2 || null,
                            tipo: 'secundario'
                        })
                    });
                    console.log('✅ Contacto de emergencia secundario guardado');
                } catch (e) {
                    console.warn('⚠️ Error al guardar contacto emergencia secundario:', e);
                }
            }

            // Guardar datos familiares
            const padreNombre = document.getElementById('padreNombre')?.value.trim();
            const padreTelefono = document.getElementById('padreTelefono')?.value.trim();
            const padreOcupacion = document.getElementById('padreOcupacion')?.value.trim();
            const madreNombre = document.getElementById('madreNombre')?.value.trim();
            const madreTelefono = document.getElementById('madreTelefono')?.value.trim();
            const madreOcupacion = document.getElementById('madreOcupacion')?.value.trim();
            const parejaNombre = document.getElementById('parejaNombre')?.value.trim();
            const parejaTelefono = document.getElementById('parejaTelefono')?.value.trim();
            const parejaOcupacion = document.getElementById('parejaOcupacion')?.value.trim();
            const hermanosNumero = document.getElementById('hermanosNumero')?.value.trim();
            const hermanosObservaciones = document.getElementById('hermanosObservaciones')?.value.trim();
            const hijosNumero = document.getElementById('hijosNumero')?.value.trim();
            const hijosObservaciones = document.getElementById('hijosObservaciones')?.value.trim();

            if (padreNombre || padreTelefono || padreOcupacion || madreNombre || madreTelefono || madreOcupacion ||
                parejaNombre || parejaTelefono || parejaOcupacion || hermanosNumero || hermanosObservaciones ||
                hijosNumero || hijosObservaciones) {
                try {
                    await fetch(`${authManager.apiBaseUrl}/api/datos-familia`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            paciente_id: pacienteId,
                            padre_nombre: padreNombre || null,
                            padre_telefono: padreTelefono || null,
                            padre_ocupacion: padreOcupacion || null,
                            madre_nombre: madreNombre || null,
                            madre_telefono: madreTelefono || null,
                            madre_ocupacion: madreOcupacion || null,
                            pareja_nombre: parejaNombre || null,
                            pareja_telefono: parejaTelefono || null,
                            pareja_ocupacion: parejaOcupacion || null,
                            hermanos_numero: hermanosNumero ? parseInt(hermanosNumero) : null,
                            hermanos_observaciones: hermanosObservaciones || null,
                            hijos_numero: hijosNumero ? parseInt(hijosNumero) : null,
                            hijos_observaciones: hijosObservaciones || null
                        })
                    });
                    console.log('✅ Datos familiares guardados');
                } catch (e) {
                    console.warn('⚠️ Error al guardar datos familiares:', e);
                }
            }

            // Guardar responsable del paciente
            const responsableNombre = document.getElementById('responsableNombre')?.value.trim();
            const responsableRelacion = document.getElementById('responsableRelacion')?.value.trim();
            const responsableTelefono = document.getElementById('responsableTelefono')?.value.trim();
            const responsableEmail = document.getElementById('responsableEmail')?.value.trim();

            if (responsableNombre || responsableRelacion || responsableTelefono || responsableEmail) {
                try {
                    await fetch(`${authManager.apiBaseUrl}/api/responsables`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            paciente_id: pacienteId,
                            nombre: responsableNombre || null,
                            relacion: responsableRelacion || null,
                            telefono: responsableTelefono || null,
                            email: responsableEmail || null
                        })
                    });
                    console.log('✅ Responsable del paciente guardado');
                } catch (e) {
                    console.warn('⚠️ Error al guardar responsable:', e);
                }
            }

            // Guardar documentos del paciente desde almacenamiento temporal
            const habiaDocumentos = Object.keys(this.documentosTemporales).length > 0 || (this.documentosEliminados || []).length > 0;
            if (Object.keys(this.documentosTemporales).length > 0) {
                console.log('📸 Guardando documentos temporales...');
                console.log('documentosTemporales:', this.documentosTemporales);
                
                for (const categoria in this.documentosTemporales) {
                    const docs = this.documentosTemporales[categoria];

                    for (const doc of docs) {
                        // Las que tienen id ya están en el servidor: reenviarlas las duplicaba
                        if (doc.id) continue;
                        try {
                            const payload = {
                                paciente_id: pacienteId,
                                categoria: doc.categoria,
                                nombre_archivo: doc.nombre_archivo,
                                contenido: doc.contenido
                            };
                            
                            console.log(`📤 ENVIANDO documento: ${doc.nombre_archivo}`);
                            console.log('Payload:', JSON.stringify(payload, null, 2));
                            
                            const response = await fetch(`${authManager.apiBaseUrl}/api/documentos-paciente`, {
                                method: 'POST',
                                headers: {
                                    'Authorization': `Bearer ${token}`,
                                    'Content-Type': 'application/json'
                                },
                                body: JSON.stringify(payload)
                            });
                            
                            const responseText = await response.text();
                            console.log(`📩 Respuesta del servidor (${response.status}):`, responseText);
                            
                            if (response.ok) {
                                console.log(`✅ Documento ${doc.nombre_archivo} (${doc.categoria}) guardado`);
                            } else {
                                console.error(`❌ Error guardando documento ${doc.nombre_archivo}: ${response.status}`);
                                console.error('Respuesta:', responseText);
                            }
                        } catch (e) {
                            console.error(`❌ Error al guardar documento ${doc.nombre_archivo}:`, e);
                        }
                    }
                }
                
                // Limpiar documentos temporales después de guardar
                this.documentosTemporales = {};
            }

            // Borrar del servidor las fotos que se quitaron de la galería
            for (const id of this.documentosEliminados || []) {
                try {
                    const r = await fetch(`${authManager.apiBaseUrl}/api/documentos-paciente/${encodeURIComponent(id)}`, {
                        method: 'DELETE',
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    if (!r.ok && r.status !== 404) console.error(`❌ No se pudo borrar el documento ${id}: ${r.status}`);
                } catch (e) {
                    console.error(`❌ Error al borrar documento ${id}:`, e);
                }
            }
            this.documentosEliminados = [];

            // La ficha sigue abierta: desde ahora es la de este paciente (guardar otra vez actualiza, no crea otro)
            document.getElementById('pacientId').value = pacienteId;
            const codigo = document.getElementById('pacientCodigoInterno');
            if (codigo && result.codigo_alternativo !== undefined) codigo.value = result.codigo_alternativo || '';
            // Las fotos recién subidas ya tienen id: volver a leerlas para poder quitarlas después
            if (habiaDocumentos && pacienteId) await this.cargarDocumentosFicha(pacienteId);
            const quien = [result.nombre, result.apellido_paterno].filter(Boolean).join(' ');
            this.showNotification(id
                ? `✅ Cambios guardados${quien ? ` · ${quien}` : ''}`
                : `✅ Paciente creado${result.codigo_alternativo ? ` con el código ${result.codigo_alternativo}` : ''}. Puede seguir llenando la ficha.`, 'success');
            // Un paciente nuevo ya puede ver sus citas, órdenes, laboratorios y cotizaciones
            if (!id) {
                const activa = document.querySelector('#pacientModal .tab-content.active')?.id;
                const cargas = {
                    'tab-citas': () => this.cargarCitasFicha(),
                    'tab-laboratorios': () => this.cargarLaboratoriosFicha(),
                    'tab-ordenesMedicas': () => this.cargarOrdenesFicha(),
                    'tab-cotizaciones': () => this.cargarCotizacionesFicha()
                };
                cargas[activa]?.();
            }
            await this.loadData(); // Recargar el listado desde BD
            
            console.log('%c🎉 SAVEPACIENT COMPLETADO EXITOSAMENTE', 'color: green; font-weight: bold; font-size: 14px;');
        } catch (error) {
            console.error('%c❌ ERROR EN SAVEPACIENT', 'color: red; font-weight: bold; font-size: 14px;');
            console.error('Error:', error);
            console.error('Mensaje:', error.message);
            console.error('Stack:', error.stack);
            const errorMsg = error.message || 'Error desconocido';
            this.showNotification(`❌ Error al guardar paciente:\n${errorMsg}`, 'error');
            // También mostrar en alert para que sea más visible
            alert(`⚠️ Error al guardar paciente:\n\n${errorMsg}\n\nRevisa la consola (F12) para más detalles`);
        }
    },

    // Toggle campo de nombre cuando refiere otro paciente
    toggleNombrePacienteRefiere() {
        const referencia = document.getElementById('referencia');
        const pacienteRefiereName = document.getElementById('pacienteRefiereName');
        if (referencia && pacienteRefiereName) {
            if (referencia.value === 'otro-paciente') {
                pacienteRefiereName.style.display = 'block';
                document.getElementById('pacienteRefierenombre').focus();
            } else {
                pacienteRefiereName.style.display = 'none';
            }
        }
    },

    // Editar paciente
    async editPacient(id) {
        console.log('📝 editPacient() called with id:', id);
        
        // Convertir id a string para comparación
        const pacientId = String(id);
        
        // Buscar en estado actual
        let pacient = this.state.pacientes.find(p => String(p.id) === pacientId);
        
        if (!pacient) {
            console.error(`❌ Paciente ${pacientId} NO encontrado en estado local`);
            console.warn('⚠️ Intentando cargar desde API...');
            // Podría haber estado eliminado de memoria, pero todavía estar en BD
            // Por ahora, mostrar error
            this.showNotification(`❌ Paciente no encontrado en datos locales. Intenta recargar la página.`, 'error');
            return;
        }
        
        console.log('✅ Paciente encontrado:', pacient.nombre);
        console.log('📋 Datos completos del paciente:', JSON.stringify(pacient, null, 2));

        // Helper function para llenar campos de forma segura
        const fillField = (fieldId, value) => {
            const el = document.getElementById(fieldId);
            if (!el) {
                console.warn(`⚠️ Campo HTML no encontrado: ${fieldId}`);
                return false;
            }
            
            // Convertir null/undefined a string vacío
            const safeValue = (value === null || value === undefined) ? '' : value;
            el.value = safeValue;
            
            if (safeValue) {
                console.log(`✓ ${fieldId} = ${safeValue}`);
            }
            return true;
        };

        try {
            console.log('🔧 Llenando formulario con datos...');
            
            // 🧹 LIMPIAR todos los campos relacionados PRIMERO
            // Esto asegura que si no hay datos para este paciente, quedan vacíos
            console.log('🧹 Limpiando campos de datos relacionados...');
            
            // Limpiar empresa
            fillField('empresaNombre', null);
            fillField('empresaTelefono', null);
            fillField('empresaDireccion', null);
            
            // Limpiar contactos de emergencia
            fillField('emergenciaNombre', null);
            fillField('emergenciaTelefono', null);
            fillField('emergenciaParentesco', null);
            fillField('emergenciaDireccion', null);
            fillField('emergenciaNombre2', null);
            fillField('emergenciaTelefono2', null);
            fillField('emergenciaParentesco2', null);
            fillField('emergenciaDireccion2', null);
            
            // Limpiar datos familiares
            fillField('padreNombre', null);
            fillField('padreTelefono', null);
            fillField('padreOcupacion', null);
            fillField('madreNombre', null);
            fillField('madreTelefono', null);
            fillField('madreOcupacion', null);
            fillField('parejaNombre', null);
            fillField('parejaTelefono', null);
            fillField('parejaOcupacion', null);
            fillField('hermanosNumero', null);
            fillField('hermanosObservaciones', null);
            fillField('hijosNumero', null);
            fillField('hijosObservaciones', null);
            
            // Limpiar responsable
            fillField('responsableNombre', null);
            fillField('responsableRelacion', null);
            fillField('responsableTelefono', null);
            fillField('responsableEmail', null);
            
            console.log('✅ Campos relacionados limpiados');
            
            // ID oculto
            document.getElementById('pacientId').value = pacient.id;
            
            // Datos personales
            fillField('pacientNombre', pacient.nombre);
            fillField('pacientApellidoPaterno', pacient.apellidoPaterno);
            fillField('pacientApellidoMaterno', pacient.apellidoMaterno);
            fillField('pacientDPI', pacient.dpi);
            fillField('pacientCodigoInterno', pacient.codigoInterno);
            fillField('pacientEdad', pacient.edad);
            fillField('pacientFechaNacimiento', pacient.fechaNacimiento);
            fillField('pacientNacionalidad', pacient.nacionalidad);
            
            // Género
            const generoSelect = document.getElementById('pacientGenero');
            if (generoSelect) {
                generoSelect.value = pacient.genero || '';
                console.log(`✓ pacientGenero = ${pacient.genero || '(vacío)'}`);
            }
            
            // Dirección
            fillField('pacientDireccion', pacient.direccion);
            fillField('pacientColonia', pacient.colonia);
            fillField('pacientZona', pacient.zona);
            fillField('pacientMunicipio', pacient.municipio);
            fillField('pacientDepartamento', pacient.departamento);
            
            // Información Personal
            fillField('pacientNacionalidad', pacient.nacionalidad);
            const tieneHijosSelect = document.getElementById('tieneHijos');
            if (tieneHijosSelect) {
                // Convertir boolean a "si"/"no"
                if (pacient.tieneHijos === true) {
                    tieneHijosSelect.value = 'si';
                } else if (pacient.tieneHijos === false) {
                    tieneHijosSelect.value = 'no';
                } else {
                    tieneHijosSelect.value = '';
                }
                console.log(`✓ tieneHijos = ${tieneHijosSelect.value || '(vacío)'}`);
            }
            const estadoCivilSelect = document.getElementById('estadoCivil');
            if (estadoCivilSelect) {
                estadoCivilSelect.value = pacient.estadoCivil || '';
                console.log(`✓ estadoCivil = ${pacient.estadoCivil || '(vacío)'}`);
            }
            
            // Información Laboral y Educativa
            // Valores que no están en la lista (p. ej. cargados desde Excel) se agregan para no perderlos al guardar
            const elegirOpcion = (select, valor) => {
                if (!select) return;
                if (valor && ![...select.options].some(o => o.value === valor)) select.add(new Option(valor, valor));
                select.value = valor || '';
            };
            elegirOpcion(document.getElementById('profesion'), pacient.profesion);
            fillField('ocupacion', pacient.ocupacion);
            elegirOpcion(document.getElementById('gradoAcademico'), pacient.gradoAcademico);
            
            // Datos de Consulta
            fillField('fechaPrimerConsulta', pacient.fechaPrimerConsulta);
            fillField('fechaReingreso', pacient.fechaReingreso);
            fillField('pacientTipoIngreso', pacient.esReingreso ? 'reingreso' : 'primer');
            fillField('motivoConsulta', pacient.motivoConsulta);
            const referenciaSelect = document.getElementById('referencia');
            if (referenciaSelect) {
                referenciaSelect.value = pacient.referencia || '';
                console.log(`✓ referencia = ${pacient.referencia || '(vacío)'}`);
            }
            
            // Contacto
            fillField('pacientTelefono', pacient.telefono);
            fillField('pacientEmail', pacient.email);
            
            // Tipo de servicio
            TiposServicio.ponerFicha(pacient.tipoServicio);
            
            // Clasificación
            const clasificacionSelect = document.getElementById('pacientClasificacion');
            if (clasificacionSelect) {
                clasificacionSelect.value = pacient.clasificacion || '';
                console.log(`✓ pacientClasificacion = ${pacient.clasificacion || '(vacío)'}`);
            }
            
            // Segmento COEX
            const coexSelect = document.getElementById('pacientCOEXSegmento');
            if (coexSelect) {
                coexSelect.value = pacient.segmentoCOEX || '';
                console.log(`✓ pacientCOEXSegmento = ${pacient.segmentoCOEX || '(vacío)'}`);
            }
            
            // Foto
            if (pacient.foto) {
                document.getElementById('pacientFoto').value = pacient.foto;
                this.displayPhotoPreview(pacient.foto);
                const removeBtn = document.getElementById('pacientFotoRemoveBtn');
                if (removeBtn) removeBtn.style.display = 'inline-block';
                console.log('✓ Foto cargada');
            } else {
                document.getElementById('pacientFoto').value = '';
                const preview = document.getElementById('pacientFotoPreview');
                if (preview) preview.innerHTML = '<i class="fas fa-user" style="font-size: 60px; color: #999;"></i>';
                const removeBtn = document.getElementById('pacientFotoRemoveBtn');
                if (removeBtn) removeBtn.style.display = 'none';
                console.log('ℹ️ Sin foto');
            }
            
            // Cliente checkbox
            const clienteCheckbox = document.getElementById('pacientIsCliente');
            if (clienteCheckbox) {
                clienteCheckbox.checked = pacient.isCliente === true;
                console.log(`✓ pacientIsCliente = ${clienteCheckbox.checked}`);
            }
            
            // Notas
            fillField('pacientNotas', pacient.notas);
            
            // Cargar datos de empresa
            try {
                const token = authManager.getToken();
                const empresaResponse = await fetch(`${authManager.apiBaseUrl}/api/empresas/${pacient.id}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (empresaResponse.ok) {
                    const empresa = await empresaResponse.json();
                    fillField('empresaNombre', empresa.nombre);
                    fillField('empresaTelefono', empresa.telefono);
                    fillField('empresaDireccion', empresa.direccion);
                    console.log('✅ Datos de empresa cargados');
                } else if (empresaResponse.status === 404) {
                    // No hay empresa registrada, es normal
                    console.log('ℹ️ Sin información de empresa registrada');
                }
            } catch (e) {
                console.warn('⚠️ Error cargando empresa (no crítico):', e.message);
            }

            // Cargar datos de contactos de emergencia
            try {
                const token = authManager.getToken();
                const contactosResponse = await fetch(`${authManager.apiBaseUrl}/api/contactos-emergencia/${pacient.id}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (contactosResponse.ok) {
                    const contactos = await contactosResponse.json();
                    // Asumir que el array tiene máximo 2 elementos (principal y secundario)
                    contactos.forEach(contacto => {
                        if (contacto.tipo === 'principal') {
                            fillField('emergenciaNombre', contacto.nombre);
                            fillField('emergenciaTelefono', contacto.telefono);
                            fillField('emergenciaParentesco', contacto.parentesco);
                            fillField('emergenciaDireccion', contacto.direccion);
                        } else if (contacto.tipo === 'secundario') {
                            fillField('emergenciaNombre2', contacto.nombre);
                            fillField('emergenciaTelefono2', contacto.telefono);
                            fillField('emergenciaParentesco2', contacto.parentesco);
                            fillField('emergenciaDireccion2', contacto.direccion);
                        }
                    });
                    console.log('✅ Contactos de emergencia cargados');
                } else if (contactosResponse.status === 404) {
                    // No hay contactos de emergencia registrados, es normal
                    console.log('ℹ️ Sin contactos de emergencia registrados');
                }
            } catch (e) {
                console.warn('⚠️ Error cargando contactos de emergencia (no crítico):', e.message);
            }

            // Cargar datos familiares
            try {
                const token = authManager.getToken();
                const datosFamiliaResponse = await fetch(`${authManager.apiBaseUrl}/api/datos-familia/${pacient.id}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (datosFamiliaResponse.ok) {
                    const datosFamilia = await datosFamiliaResponse.json();
                    fillField('padreNombre', datosFamilia.padre_nombre);
                    fillField('padreTelefono', datosFamilia.padre_telefono);
                    fillField('padreOcupacion', datosFamilia.padre_ocupacion);
                    fillField('madreNombre', datosFamilia.madre_nombre);
                    fillField('madreTelefono', datosFamilia.madre_telefono);
                    fillField('madreOcupacion', datosFamilia.madre_ocupacion);
                    fillField('parejaNombre', datosFamilia.pareja_nombre);
                    fillField('parejaTelefono', datosFamilia.pareja_telefono);
                    fillField('parejaOcupacion', datosFamilia.pareja_ocupacion);
                    fillField('hermanosNumero', datosFamilia.hermanos_numero);
                    fillField('hermanosObservaciones', datosFamilia.hermanos_observaciones);
                    fillField('hijosNumero', datosFamilia.hijos_numero);
                    fillField('hijosObservaciones', datosFamilia.hijos_observaciones);
                    console.log('✅ Datos familiares cargados');
                } else if (datosFamiliaResponse.status === 404) {
                    console.log('ℹ️ Sin datos familiares registrados');
                }
            } catch (e) {
                console.warn('⚠️ Error cargando datos familiares (no crítico):', e.message);
            }

            // Cargar responsable del paciente
            try {
                const token = authManager.getToken();
                const responsableResponse = await fetch(`${authManager.apiBaseUrl}/api/responsables/${pacient.id}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (responsableResponse.ok) {
                    const responsable = await responsableResponse.json();
                    fillField('responsableNombre', responsable.nombre);
                    fillField('responsableRelacion', responsable.relacion);
                    fillField('responsableTelefono', responsable.telefono);
                    fillField('responsableEmail', responsable.email);
                    console.log('✅ Responsable del paciente cargado');
                } else if (responsableResponse.status === 404) {
                    console.log('ℹ️ Sin responsable registrado');
                }
            } catch (e) {
                console.warn('⚠️ Error cargando responsable (no crítico):', e.message);
            }

            // Cargar documentos del paciente
            await this.cargarDocumentosFicha(pacient.id);
            
            console.log('✅ TODOS LOS CAMPOS LLENADOS CORRECTAMENTE');
        } catch(error) {
            console.error('❌ Error llenando formulario:', error);
            console.error('Stack:', error.stack);
            this.showNotification('❌ Error al cargar datos del paciente', 'error');
            return;
        }
        
        console.log('✅ Modal listo para edición');
        this.openPacientModal(false); // false = es edición, no es nuevo
    },

    // Eliminar paciente
    deletePacient(id) {
        if (!confirm('¿Estás seguro de que quieres eliminar este paciente? Esta acción no se puede deshacer.')) return;

        try {
            const token = authManager.getToken();
            if (!token) {
                this.showNotification('❌ Error: No hay token de autenticación', 'error');
                return;
            }

            // Mostrar loading
            const btn = event?.target?.closest('.btn-delete');
            if (btn) btn.disabled = true;

            fetch(`${authManager.apiBaseUrl}/api/pacientes/${id}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                }
            }).then(response => {
                if (!response.ok) {
                    throw new Error(`Error ${response.status}: ${response.statusText}`);
                }
                return response.json();
            }).then(() => {
                // Eliminar del estado local - Comparar IDs como strings
                const pacientId = String(id);
                this.state.pacientes = this.state.pacientes.filter(p => String(p.id) !== pacientId);
                this.showNotification('✅ Paciente eliminado exitosamente', 'success');
                this.renderPacientes();
                console.log(`✅ Paciente ${id} eliminado de la BD`);
            }).catch(error => {
                console.error('❌ Error eliminando paciente:', error);
                this.showNotification(`❌ Error: No se pudo eliminar el paciente. ${error.message}`, 'error');
            }).finally(() => {
                if (btn) btn.disabled = false;
            });
        } catch (error) {
            console.error('❌ Error:', error);
            this.showNotification(`❌ Error: ${error.message}`, 'error');
        }
    },

    // Vincular/desvincular cliente
    toggleCheckIsCliente() {
        const isChecked = document.getElementById('pacientIsCliente').checked;
        document.getElementById('clienteSelectionDiv').style.display = isChecked ? 'block' : 'none';
        if (isChecked) {
            this.updateClienteSelect();
        }
    },

    // Actualizar select de clientes
    updateClienteSelect() {
        const select = document.getElementById('clienteSelect');
        if (!select) return;

        select.innerHTML = '<option value="">-- Selecciona un cliente --</option>' +
            this.state.clientes.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
    },

    // Validar formulario - Versión detallada con errores específicos
    validatePacientFormDetailed() {
        const errors = [];
        
        const nombre = document.getElementById('pacientNombre').value.trim();
        const apellidoPaterno = document.getElementById('pacientApellidoPaterno').value.trim();
        const telefono = document.getElementById('pacientTelefono').value.trim();
        const direccion = document.getElementById('pacientDireccion').value.trim();
        const email = document.getElementById('pacientEmail').value.trim();

        console.log('🔍 Validando campos:', { nombre, apellidoPaterno, telefono, direccion, email });

        // Validar campos requeridos
        if (!nombre) errors.push('✗ Nombre es requerido');
        if (!apellidoPaterno) errors.push('✗ Apellido Paterno es requerido');
        if (!telefono) errors.push('✗ Teléfono es requerido');
        if (!direccion) errors.push('✗ Dirección es requerida');

        // Validar formato de email (solo si se proporciona)
        if (email) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                errors.push('✗ Email tiene formato inválido (ej: usuario@ejemplo.com)');
            }
        }

        // Validar teléfono (mínimo 7 caracteres)
        if (telefono && telefono.length < 7) {
            errors.push('✗ Teléfono debe tener al menos 7 dígitos');
        }

        console.log('Errores de validación encontrados:', errors.length > 0 ? errors : 'NINGUNO ✓');

        return {
            valid: errors.length === 0,
            errors: errors
        };
    },

    /**
     * Calcular edad automáticamente desde fecha de nacimiento
     */
    calcularEdadDesdeNacimiento(event) {
        const fechaNacimiento = event.target.value;
        if (!fechaNacimiento) {
            return;
        }

        const birthDate = new Date(fechaNacimiento);
        const today = new Date();
        
        // Validar que la fecha sea válida y no sea en el futuro
        if (isNaN(birthDate.getTime()) || birthDate > today) {
            console.warn('Fecha de nacimiento inválida o en el futuro');
            document.getElementById('pacientEdad').value = '';
            return;
        }

        // Calcular edad en años
        let age = today.getFullYear() - birthDate.getFullYear();
        const monthDiff = today.getMonth() - birthDate.getMonth();
        
        // Ajustar si el cumpleaños aún no ha llegado este año
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }

        // Asegurar que la edad sea positiva
        if (age < 0) {
            age = 0;
        }

        // Actualizar el campo de edad
        document.getElementById('pacientEdad').value = age;
        console.log(`✅ Edad calculada automáticamente: ${age} años`);
    },

    // ========================================
    // FUNCIONES PARA CARGAR DOCUMENTOS
    // ========================================

    /**
     * Dispara el diálogo de carga de archivos
     */
    triggerDocumentUpload() {
        const fileInput = document.getElementById('pacientDocFileInput');
        if (fileInput) {
            fileInput.click();
        }
    },

    /**
     * Convierte un archivo a Base64
     */
    async fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    },

    /**
     * Maneja archivos cargados (tanto desde input como drag&drop)
     */
    async handleDocumentFiles(files) {
        const fileInput = document.getElementById('pacientDocFileInput');
        const categorySelect = document.getElementById('pacientDocCategory');

        if (!categorySelect.value) {
            this.showNotification('⚠️ Por favor selecciona una categoría antes de cargar', 'warning');
            return;
        }

        const categoria = categorySelect.value;
        
        for (const file of files) {
            if (!file.type.startsWith('image/')) {
                console.warn(`⚠️ Archivo ${file.name} no es una imagen, se ignora`);
                continue;
            }

            try {
                console.log(`📸 Procesando archivo: ${file.name} (${file.size} bytes)`);
                const base64 = await this.reducirImagen(file);
                
                // Almacenar documento temporal
                if (!this.documentosTemporales[categoria]) {
                    this.documentosTemporales[categoria] = [];
                }
                
                this.documentosTemporales[categoria].push({
                    nombre_archivo: file.name,
                    contenido: base64,
                    categoria: categoria,
                    timestamp: new Date().toISOString()
                });

                console.log(`✅ Documento ${file.name} agregado a temporales`);
                
                // Mostrar en galería
                this.renderDocumentGallery();
            } catch (error) {
                console.error(`❌ Error procesando ${file.name}:`, error);
                this.showNotification(`❌ Error cargando ${file.name}`, 'error');
            }
        }

        // Limpiar input file
        fileInput.value = '';
    },

    /**
     * Renderiza la galería de documentos temporales
     */
    renderDocumentGallery() {
        const gallery = document.getElementById('pacientDocumentsGallery');
        if (!gallery) return;

        // Nombre visible de cada categoría, tomado de la lista del formulario
        const etiquetas = {};
        document.querySelectorAll('#pacientDocCategory option').forEach(o => {
            if (o.value) etiquetas[o.value] = o.textContent.trim();
        });
        const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

        // El índice es dentro de su categoría: así se quita la foto correcta
        const documentos = [];
        for (const categoria in this.documentosTemporales) {
            this.documentosTemporales[categoria].forEach((doc, idx) => documentos.push({ ...doc, categoria, idx }));
        }

        if (documentos.length === 0) {
            gallery.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #999;">No hay documentos cargados</p>';
            return;
        }

        gallery.innerHTML = documentos.map(doc => `
            <div style="position: relative; text-align: center;">
                <img src="${esc(doc.contenido)}" alt="${esc(doc.nombre_archivo)}" title="${esc(doc.nombre_archivo)}"
                     style="width: 100%; height: 150px; object-fit: cover; border-radius: 4px; border: 1px solid #ddd;">
                <div style="margin-top: 5px; font-size: 11px; color: #3498db;">${esc(etiquetas[doc.categoria] || doc.categoria)}</div>
                <div style="margin-top: 2px; font-size: 10px; color: ${doc.id ? '#999' : '#e67e22'};">
                    ${doc.id ? esc(this.fechaDocumento(doc.timestamp_carga)) : 'Por guardar'}
                </div>
                <button type="button" title="Quitar foto" style="position: absolute; top: 5px; right: 5px; background: #e74c3c; color: white; border: none; border-radius: 50%; width: 24px; height: 24px; cursor: pointer; font-weight: bold; line-height: 1;"
                    onclick="PacientesModule.removeDocumentFromGallery('${esc(doc.categoria)}', ${doc.idx})">×</button>
            </div>
        `).join('');
    },

    fechaDocumento(fecha) {
        const d = fecha ? new Date(fecha) : null;
        return d && !isNaN(d) ? d.toLocaleString('es-GT', { dateStyle: 'short', timeStyle: 'short' }) : 'Guardada';
    },

    /**
     * Reduce las fotos grandes (celular) para que no pasen del límite del servidor.
     * Si el navegador no puede leer la imagen, se envía tal cual.
     */
    async reducirImagen(file, ladoMaximo = 1600) {
        const original = await this.fileToBase64(file);
        try {
            const img = await new Promise((ok, falla) => {
                const i = new Image();
                i.onload = () => ok(i);
                i.onerror = falla;
                i.src = original;
            });
            const escala = Math.min(1, ladoMaximo / Math.max(img.width, img.height));
            if (escala === 1 && file.size < 1.5 * 1024 * 1024) return original;
            const lienzo = document.createElement('canvas');
            lienzo.width = Math.round(img.width * escala);
            lienzo.height = Math.round(img.height * escala);
            const ctx = lienzo.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, lienzo.width, lienzo.height);
            ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
            return lienzo.toDataURL('image/jpeg', 0.85);
        } catch (e) {
            return original;
        }
    },

    // ========================================
    // MAYÚSCULAS EN LA FICHA DEL PACIENTE (excepto correos)
    // ========================================
    esCampoMayusculas(el) {
        if (el.tagName === 'TEXTAREA') return true;
        if (el.tagName !== 'INPUT') return false;
        return ['', 'text', 'tel', 'search'].includes((el.getAttribute('type') || '').toLowerCase());
    },

    aMayusculas(el) {
        const valor = el.value.toLocaleUpperCase('es');
        if (valor === el.value) return;
        const { selectionStart: inicio, selectionEnd: fin } = el;
        el.value = valor;
        try { el.setSelectionRange(inicio, fin); } catch (e) { /* campo sin cursor */ }
    },

    activarMayusculas() {
        const modal = document.getElementById('pacientModal');
        if (!modal || modal.dataset.mayusculas) return;
        modal.dataset.mayusculas = '1';
        // Durante una tilde (´ + e) se espera a que termine la letra
        modal.addEventListener('input', (e) => {
            if (!e.isComposing && this.esCampoMayusculas(e.target)) this.aMayusculas(e.target);
        });
        modal.addEventListener('compositionend', (e) => {
            if (this.esCampoMayusculas(e.target)) this.aMayusculas(e.target);
        });
    },

    convertirFichaAMayusculas() {
        document.querySelectorAll('#pacientModal input, #pacientModal textarea').forEach(el => {
            if (this.esCampoMayusculas(el)) this.aMayusculas(el);
        });
    },

    /**
     * Quita una foto de la galería. Si ya estaba guardada, se borra del servidor al guardar.
     */
    removeDocumentFromGallery(categoria, index) {
        const doc = this.documentosTemporales[categoria]?.[index];
        if (!doc) return;
        if (doc.id) {
            if (!confirm('¿Quitar esta foto? Se borrará al guardar el paciente.')) return;
            this.documentosEliminados = this.documentosEliminados || [];
            this.documentosEliminados.push(doc.id);
        }
        if (this.documentosTemporales[categoria]) {
            this.documentosTemporales[categoria].splice(index, 1);
            if (this.documentosTemporales[categoria].length === 0) {
                delete this.documentosTemporales[categoria];
            }
            this.renderDocumentGallery();
            console.log(`✅ Documento eliminado de temporales`);
        }
    },

    /**
     * Configura event listeners para drag & drop
     */
    setupDocumentListeners() {
        const dragZone = document.getElementById('pacientDocDragZone');
        const fileInput = document.getElementById('pacientDocFileInput');

        // Se llama cada vez que se abre la ficha: engancharlo de nuevo multiplicaba cada foto
        if (!dragZone || !fileInput || dragZone.dataset.listo) return;
        dragZone.dataset.listo = '1';

        // Eventos drag & drop
        dragZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dragZone.style.background = '#e8f4f8';
            dragZone.style.borderColor = '#2980b9';
        });

        dragZone.addEventListener('dragleave', () => {
            dragZone.style.background = '#f5f5f5';
            dragZone.style.borderColor = '#3498db';
        });

        dragZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dragZone.style.background = '#f5f5f5';
            dragZone.style.borderColor = '#3498db';
            
            const files = e.dataTransfer.files;
            this.handleDocumentFiles(files);
        });

        dragZone.addEventListener('click', () => {
            fileInput.click();
        });

        // Evento change del input file
        fileInput.addEventListener('change', (e) => {
            this.handleDocumentFiles(e.target.files);
        });
    },

    // Validar formulario - Versión antigua (se mantiene para compatibilidad)
    validatePacientForm() {
        const nombre = document.getElementById('pacientNombre').value.trim();
        const apellidoPaterno = document.getElementById('pacientApellidoPaterno').value.trim();
        const telefono = document.getElementById('pacientTelefono').value.trim();
        const email = document.getElementById('pacientEmail').value.trim();
        const direccion = document.getElementById('pacientDireccion').value.trim();

        // Campos requeridos (email es OPCIONAL)
        if (!nombre || !apellidoPaterno || !telefono || !direccion) {
            console.warn('⚠️ Campos requeridos faltando:', {
                nombre: !nombre,
                apellidoPaterno: !apellidoPaterno,
                telefono: !telefono,
                direccion: !direccion
            });
            return false;
        }

        // Validar formato email si se proporciona
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (email && !emailRegex.test(email)) {
            console.warn('⚠️ Formato de email inválido:', email);
            return false;
        }

        return true;
    },

    // Renderizar tabla de pacientes
    renderPacientes() {
        const container = document.getElementById('pacientesTableContainer');
        if (!container) return;

        let filtered = [...this.state.pacientes];

        // Calcular estadísticas
        this.calculateStats();
        this.renderStats();

        // FILTRO POR TIPO (Cliente / No-Cliente)
        if (this.state.filtroTipo === 'cliente') {
            filtered = filtered.filter(p => p.isCliente);
        } else if (this.state.filtroTipo === 'no-cliente') {
            filtered = filtered.filter(p => !p.isCliente);
        }

        // FILTRO POR ESTADO DE PAGO (Deudor / Pagado)
        if (this.state.filtroPago === 'deudor') {
            // Filtrar por pacientes con saldo pendiente
            filtered = filtered.filter(p => {
                const saldo = SaldoPacienteModule?.state?.saldosPacientes?.find(s => s.pacienteId == p.id);
                return saldo && saldo.saldoPendiente > 0;
            });
        } else if (this.state.filtroPago === 'pagado') {
            // Filtrar por pacientes sin saldo pendiente
            filtered = filtered.filter(p => {
                const saldo = SaldoPacienteModule?.state?.saldosPacientes?.find(s => s.pacienteId == p.id);
                return !saldo || saldo.saldoPendiente === 0;
            });
        }

        // FILTRO POR TIPO DE SERVICIO
        if (this.state.filtroTipoServicio) {
            filtered = filtered.filter(p => TiposServicio.tiene(p.tipoServicio, this.state.filtroTipoServicio));
        }

        // FILTRO POR FECHA
        if (this.state.filtroFecha) {
            const ahora = new Date();
            filtered = filtered.filter(p => {
                const fechaRegistro = new Date(p.createdAt || p.fechaRegistro);
                if (!fechaRegistro || isNaN(fechaRegistro)) return true; // Si no hay fecha, incluir
                
                const difDias = Math.floor((ahora - fechaRegistro) / (1000 * 60 * 60 * 24));
                
                switch(this.state.filtroFecha) {
                    case 'hoy':
                        return difDias === 0;
                    case 'semana':
                        return difDias <= 7;
                    case 'mes':
                        return difDias <= 30;
                    case 'trimestre':
                        return difDias <= 90;
                    case 'ano':
                        return difDias <= 365;
                    default:
                        return true;
                }
            });
        }

        // BÚSQUEDA - usar campos normalizados (camelCase)
        // Ahora busca por palabras individuales (más flexible)
        if (this.searchTerm) {
            // Dividir el término de búsqueda por espacios
            const palabras = this.searchTerm.trim().split(/\s+/).filter(word => word.length > 0);
            
            filtered = filtered.filter(p => {
                // Crear un texto combinado de todos los campos buscables
                const textoCompleto = [
                    p.nombre || '',
                    p.apellidoPaterno || '',
                    p.apellidoMaterno || '',
                    p.dpi || '',
                    p.codigoInterno || '',
                    p.email || '',
                    p.telefono || ''
                ].join(' ').toLowerCase();
                
                // TODAS las palabras buscadas deben estar en algún lugar del texto (AND lógico)
                return palabras.every(palabra => textoCompleto.includes(palabra));
            });
        }

        // ORDENAMIENTO
        if (this.state.filtroOrden === 'alfabetico-asc') {
            filtered.sort((a, b) => {
                const nameA = `${a.nombre} ${a.apellidoPaterno}`.toLowerCase().trim();
                const nameB = `${b.nombre} ${b.apellidoPaterno}`.toLowerCase().trim();
                return nameA.localeCompare(nameB, 'es');
            });
        } else if (this.state.filtroOrden === 'alfabetico-desc') {
            filtered.sort((a, b) => {
                const nameA = `${a.nombre} ${a.apellidoPaterno}`.toLowerCase().trim();
                const nameB = `${b.nombre} ${b.apellidoPaterno}`.toLowerCase().trim();
                return nameB.localeCompare(nameA, 'es');
            });
        } else {
            // Ordenamiento por defecto: apellido + nombre
            filtered.sort((a, b) => {
                const nameA = `${a.apellidoPaterno} ${a.nombre}`.toLowerCase().trim();
                const nameB = `${b.apellidoPaterno} ${b.nombre}`.toLowerCase().trim();
                return nameA.localeCompare(nameB, 'es');
            });
        }

        if (filtered.length === 0) {
            let mensaje = 'No hay pacientes registrados';
            let icon = '👥';
            
            if (this.searchTerm) {
                mensaje = `No se encontraron pacientes que coincidan con "${this.searchTerm}"`;
                icon = '🔍';
            } else if (this.state.filtroTipo === 'cliente') {
                mensaje = 'No hay clientes registrados';
                icon = '👤';
            } else if (this.state.filtroTipo === 'no-cliente') {
                mensaje = 'No hay pacientes sin vincular a cliente';
                icon = '❌';
            } else if (this.state.filtroPago === 'deudor') {
                mensaje = 'No hay pacientes con saldo pendiente';
                icon = '✓';
            } else if (this.state.filtroPago === 'pagado') {
                mensaje = 'No hay pacientes pagados';
                icon = '💰';
            }
            
            container.innerHTML = `
                <div style="text-align: center; padding: 60px 40px; background: white; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                    <div style="font-size: 48px; margin-bottom: 15px;">${icon}</div>
                    <p style="font-size: 18px; color: #333; margin: 10px 0; font-weight: 600;">${mensaje}</p>
                    <small style="color: #999;">Intenta ajustar los filtros o crear un nuevo paciente</small>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div class="table-responsive">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Código</th>
                            <th>DPI</th>
                            <th>Nombre Completo</th>
                            <th>Teléfono</th>
                            <th>Email</th>
                            <th>Tipo de Servicio</th>
                            <th>Tipo</th>
                            <th>Fecha Registro</th>
                            <th>Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filtered.map(pacient => this.renderPacientRow(pacient)).join('')}
                    </tbody>
                </table>
            </div>
            <div style="padding: 15px; background: #f5f5f5; border-top: 1px solid #ddd; border-radius: 0 0 8px 8px; font-size: 14px; color: #666;">
                <strong>Total:</strong> ${filtered.length} de ${this.state.pacientes.length} pacientes
            </div>
        `;
    },

    // Renderizar fila de paciente
    renderPacientRow(pacient) {
        const fullName = `${pacient.nombre} ${pacient.apellidoPaterno} ${pacient.apellidoMaterno || ''}`.trim();
        const tipoTag = pacient.isCliente 
            ? '<span class="badge badge-success">Cliente</span>'
            : '<span class="badge badge-info">No-Cliente</span>';
        const tipoServicioBadge = this.getTipoServicioBadge(pacient.tipoServicio, pacient.clasificacion, pacient.segmentoCOEX);

        return `
            <tr data-pacient-id="${pacient.id}" class="pac-fila" tabindex="0" title="Clic para ver opciones del paciente" aria-haspopup="menu">
                <td>${pacient.codigoInterno ? `<strong>${escapeHtml(pacient.codigoInterno)}</strong>` : '<span style="color: var(--text-gray);">—</span>'}</td>
                <td>${pacient.dpi || pacient.pasaporte || 'N/A'}</td>
                <td>${fullName}</td>
                <td>${pacient.telefono || 'N/A'}</td>
                <td>${pacient.email || 'N/A'}</td>
                <td>${tipoServicioBadge}</td>
                <td>${tipoTag}</td>
                <td>${pacient.fechaRegistro}</td>
                <td class="actions">
                    <button class="btn-icon btn-edit" title="Editar" type="button">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-icon btn-delete" title="Eliminar" type="button">
                        <i class="fas fa-trash"></i>
                    </button>
                    <button class="btn-icon btn-view" title="Ver Detalles" type="button">
                        <i class="fas fa-eye"></i>
                    </button>
                </td>
            </tr>
        `;
    },

    // Calcular estadísticas de pacientes
    calculateStats() {
        const stats = {
            total: this.state.pacientes.length,
            clientes: this.state.pacientes.filter(p => p.isCliente).length,
            noClientes: this.state.pacientes.filter(p => !p.isCliente).length,
            deudores: 0,
            pagados: 0
        };

        if (typeof SaldoPacienteModule !== 'undefined' && SaldoPacienteModule?.state?.saldosPacientes) {
            stats.deudores = this.state.pacientes.filter(p => {
                const saldo = SaldoPacienteModule.state.saldosPacientes.find(s => s.pacienteId == p.id);
                return saldo && saldo.saldoPendiente > 0;
            }).length;
            
            stats.pagados = this.state.pacientes.filter(p => {
                const saldo = SaldoPacienteModule.state.saldosPacientes.find(s => s.pacienteId == p.id);
                return !saldo || saldo.saldoPendiente === 0;
            }).length;
        }

        this.state.stats = stats;
    },

    // Renderizar estadísticas
    renderStats() {
        const container = document.getElementById('pacientesStats');
        if (!container) return;

        const stats = this.state.stats;
        
        container.innerHTML = `
            <div class="stat-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <div style="font-size: 12px; font-weight: 600; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-users"></i> TOTAL DE PACIENTES
                </div>
                <div style="font-size: 32px; font-weight: 700; margin: 0;">${stats.total}</div>
                <small style="opacity: 0.8;">Registrados en el sistema</small>
            </div>

            <div class="stat-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <div style="font-size: 12px; font-weight: 600; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-check-circle"></i> CLIENTES
                </div>
                <div style="font-size: 32px; font-weight: 700; margin: 0;">${stats.clientes}</div>
                <small style="opacity: 0.8;">${stats.clientes > 0 ? ((stats.clientes / stats.total * 100).toFixed(1) + '%') : '0%'}</small>
            </div>

            <div class="stat-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%); color: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <div style="font-size: 12px; font-weight: 600; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-credit-card"></i> CON SALDO PENDIENTE
                </div>
                <div style="font-size: 32px; font-weight: 700; margin: 0;">${stats.deudores}</div>
                <small style="opacity: 0.8;">${stats.deudores > 0 ? ((stats.deudores / stats.total * 100).toFixed(1) + '%') : '0%'}</small>
            </div>

            <div class="stat-card" style="background: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%); color: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <div style="font-size: 12px; font-weight: 600; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-check"></i> PAGADOS
                </div>
                <div style="font-size: 32px; font-weight: 700; margin: 0;">${stats.pagados}</div>
                <small style="opacity: 0.8;">${stats.pagados > 0 ? ((stats.pagados / stats.total * 100).toFixed(1) + '%') : '0%'}</small>
            </div>
        `;
    },

    // Ver detalles del paciente
    viewPacientDetails(id) {
        console.log('viewPacientDetails called with id:', id);
        
        // Convertir id a string
        const pacientId = String(id);
        const pacient = this.state.pacientes.find(p => String(p.id) === pacientId);
        
        if (!pacient) {
            console.error('❌ Paciente no encontrado con id:', id);
            this.showNotification('❌ Error: Paciente no encontrado', 'error');
            return;
        }

        const detailsModal = document.getElementById('pacientDetailsModal');
        const detailsContent = document.getElementById('pacientDetailsContent');

        if (!detailsModal || !detailsContent) {
            console.error('❌ Modal elements not found');
            return;
        }

        console.log('✅ Abriendo detalles para paciente:', pacient.nombre);

        const fullName = `${pacient.nombre} ${pacient.apellidoPaterno} ${pacient.apellidoMaterno || ''}`.trim();

        let html = `
            <div class="details-card" style="max-height: 80vh; overflow-y: auto;">
                <div class="details-header" style="display: flex; gap: 20px; align-items: flex-start; margin-bottom: 20px;">
                    <div>
                        ${pacient.foto ? `
                            <img src="${pacient.foto}" style="width: 120px; height: 120px; border-radius: 50%; object-fit: cover; border: 3px solid #3498db;">
                        ` : `
                            <div style="width: 120px; height: 120px; background: #e8e8e8; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid #ddd;">
                                <i class="fas fa-user" style="font-size: 60px; color: #999;"></i>
                            </div>
                        `}
                    </div>
                    <div>
                        <h3 style="margin: 0 0 10px 0;">${fullName}</h3>
                        ${pacient.codigoInterno ? `<p style="margin: 5px 0; color: #666;"><strong>Código interno:</strong> ${escapeHtml(pacient.codigoInterno)}</p>` : ''}
                        <p style="margin: 5px 0; color: #666;"><strong>DPI/Pasaporte:</strong> ${pacient.dpi || pacient.pasaporte || 'N/A'}</p>
                        <p style="margin: 5px 0; color: #666;"><strong>Teléfono:</strong> ${pacient.telefono || 'N/A'}</p>
                        <p style="margin: 5px 0; color: #666;"><strong>Email:</strong> ${pacient.email || 'N/A'}</p>
                        <p style="margin: 5px 0; color: #666;"><strong>Estado:</strong> 
                            ${pacient.isCliente ? '<span class="badge badge-success">Cliente</span>' : '<span class="badge badge-info">No-Cliente</span>'}
                        </p>
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
                    <div>
                        <h4 style="border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 10px;">Información Personal</h4>
                        <p><strong>Edad:</strong> ${pacient.edad || 'N/A'}</p>
                        <p><strong>Fecha Nacimiento:</strong> ${pacient.fechaNacimiento || 'N/A'}</p>
                        <p><strong>Género:</strong> ${pacient.genero || 'N/A'}</p>
                        <p><strong>Nacionalidad:</strong> ${pacient.nacionalidad || 'N/A'}</p>
                        <p><strong>Estado Civil:</strong> ${pacient.estadoCivil || 'N/A'}</p>
                        <p><strong>Tiene Hijos:</strong> ${pacient.tieneHijos || 'N/A'}</p>
                    </div>

                    <div>
                        <h4 style="border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 10px;">Información Laboral</h4>
                        <p><strong>Profesión:</strong> ${pacient.profesion || 'N/A'}</p>
                        <p><strong>Ocupación:</strong> ${pacient.ocupacion || 'N/A'}</p>
                        <p><strong>Grado Académico:</strong> ${pacient.gradoAcademico || 'N/A'}</p>
                        <p><strong>Tipo de Servicio:</strong> ${escapeHtml(TiposServicio.texto(pacient.tipoServicio, false, 'N/A'))}</p>
                    </div>

                    <div>
                        <h4 style="border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 10px;">Dirección</h4>
                        <p><strong>Dirección:</strong> ${pacient.direccion || 'N/A'}</p>
                        <p><strong>Colonia:</strong> ${pacient.colonia || 'N/A'}</p>
                        <p><strong>Zona:</strong> ${pacient.zona || 'N/A'}</p>
                        <p><strong>Municipio:</strong> ${pacient.municipio || 'N/A'}</p>
                        <p><strong>Departamento:</strong> ${pacient.departamento || 'N/A'}</p>
                    </div>

                    <div>
                        <h4 style="border-bottom: 2px solid #3498db; padding-bottom: 10px; margin-bottom: 10px;">Información de Consulta</h4>
                        <p><strong>${TiposServicio.tiene(pacient.tipoServicio, 'internamiento') ? (pacient.esReingreso ? 'Fecha del primer internamiento' : 'Fecha de internamiento') : 'Fecha Primera Consulta'}:</strong> ${pacient.fechaPrimerConsulta || 'N/A'}</p>
                        ${TiposServicio.tiene(pacient.tipoServicio, 'internamiento') && pacient.esReingreso ? `<p><strong>Fecha de reingreso:</strong> ${pacient.fechaReingreso || 'N/A'}</p>` : ''}
                        <p><strong>Motivo de Consulta:</strong> ${pacient.motivoConsulta || 'N/A'}</p>
                        <p><strong>Referencia:</strong> ${pacient.referencia || 'N/A'}</p>
                        <p><strong>Registrado:</strong> ${pacient.fechaRegistro || 'N/A'}</p>
                    </div>
                </div>

                ${pacient.notas ? `
                    <div style="margin-top: 20px; padding: 15px; background: #f0f0f0; border-radius: 5px;">
                        <h4 style="margin-top: 0;">Notas</h4>
                        <p>${pacient.notas}</p>
                    </div>
                ` : ''}
            </div>
        `;

        detailsContent.innerHTML = html;
        detailsModal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    },

    // Cerrar modal de detalles
    closeDetailsModal() {
        const modal = document.getElementById('pacientDetailsModal');
        if (modal) {
            modal.style.display = 'none';
            document.body.style.overflow = 'auto';
        }
    },

    // Calcular edad
    calculateAge(birthDate) {
        if (!birthDate) return 'N/A';
        const today = new Date();
        const birth = new Date(birthDate);
        let age = today.getFullYear() - birth.getFullYear();
        const monthDiff = today.getMonth() - birth.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
            age--;
        }
        return age;
    },

    // Generar ID único
    generateId(prefix) {
        const count = this.state.pacientes.length + 1;
        return `${prefix}-${String(count).padStart(4, '0')}`;
    },

    // Guardar en DB (localStorage)
    saveToDB() {
        localStorage.setItem('pacientes', JSON.stringify(this.state.pacientes));
    },

    // Mostrar notificación
    showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.textContent = message;
        document.body.appendChild(notification);

        setTimeout(() => {
            notification.classList.add('show');
        }, 10);

        setTimeout(() => {
            notification.classList.remove('show');
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    },

    // Galería de fotos y documentos de la ficha (/api/documentos-paciente)
    async cargarDocumentosFicha(pacienteId) {
        try {
            const documentosResponse = await fetch(`${authManager.apiBaseUrl}/api/documentos-paciente/${encodeURIComponent(pacienteId)}`, {
                headers: { 'Authorization': `Bearer ${authManager.getToken()}` }
            });
            if (documentosResponse.ok) {
                const documentos = await documentosResponse.json();
                this.documentosTemporales = {};
                (documentos || []).forEach(doc => {
                    if (!this.documentosTemporales[doc.categoria]) this.documentosTemporales[doc.categoria] = [];
                    this.documentosTemporales[doc.categoria].push(doc);
                });
                // Siempre, para no dejar en pantalla las fotos del paciente anterior
                this.renderDocumentGallery();
            } else if (documentosResponse.status === 404) {
                this.documentosTemporales = {};
                const gallery = document.getElementById('pacientDocumentsGallery');
                if (gallery) gallery.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #999;">No hay documentos cargados</p>';
            }
        } catch (e) {
            console.warn('⚠️ Error cargando documentos (no crítico):', e.message);
        }
    },

    // Pestaña Citas de la ficha: todas las citas del paciente en la Agenda, la más reciente primero
    async cargarCitasFicha() {
        const contenedor = document.getElementById('pacientCitas');
        if (!contenedor) return;
        const id = document.getElementById('pacientId').value;
        if (!id) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Guarde primero al paciente para ver sus citas.</p></div>';
            return;
        }
        contenedor.innerHTML = '<p class="ficha-citas-cargando" role="status"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Cargando citas…</p>';
        try {
            const respuesta = await fetch(`${authManager.apiBaseUrl}/api/appointments?paciente_id=${encodeURIComponent(id)}`, {
                headers: { 'Authorization': `Bearer ${authManager.getToken()}` }
            });
            const datos = await respuesta.json().catch(() => ({}));
            if (!respuesta.ok || datos.success === false) throw new Error(datos.message || `Error ${respuesta.status}`);
            // Si mientras tanto se abrió otro paciente, no mostrar estas citas
            if (document.getElementById('pacientId').value !== id) return;
            this.renderCitasFicha(contenedor, datos.data || []);
        } catch (e) {
            contenedor.innerHTML = `<div class="cot-vacio"><p>No se pudieron cargar las citas: ${escapeHtml(e.message)}</p>
                <button type="button" class="btn btn-secondary btn-small" onclick="PacientesModule.cargarCitasFicha()">Reintentar</button></div>`;
        }
    },

    renderCitasFicha(contenedor, citas) {
        if (!citas.length) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Este paciente no tiene citas en la agenda.</p></div>';
            return;
        }
        const ahora = new Date();
        const hoy = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
        const ESTADOS = { pendiente: 'Pendiente', activo: 'Pendiente', confirmada: 'Confirmada', atendida: 'Atendida', cancelada: 'Cancelada' };
        const lista = citas.map(c => {
            const fecha = String(c.fecha || '').slice(0, 10);
            const estado = String(c.estado || 'pendiente').toLowerCase();
            return { ...c, fecha, horaCorta: String(c.hora || '').slice(0, 5), estado, proxima: fecha >= hoy && ['pendiente', 'activo', 'confirmada'].includes(estado) };
        }).sort((a, b) => `${b.fecha} ${b.horaCorta}`.localeCompare(`${a.fecha} ${a.horaCorta}`));

        const cuenta = (f) => lista.filter(f).length;
        const resumen = [
            [lista.length, 'Citas en total'],
            [cuenta(c => c.estado === 'atendida'), 'Atendidas'],
            [cuenta(c => c.proxima), 'Próximas'],
            [cuenta(c => c.estado === 'cancelada'), 'Canceladas'],
            [cuenta(c => /NO VINO/i.test(c.motivo_cancelacion || '')), 'No vino']
        ];
        const fechaTexto = (f) => (typeof formatFecha === 'function' ? formatFecha(f) : f);
        const detalle = (c) => {
            const partes = [];
            if (c.diagnostico) partes.push(`<span>${escapeHtml(c.diagnostico)}</span>`);
            if (c.estado === 'cancelada' && c.motivo_cancelacion) {
                const quien = [c.cancelada_por, c.cancelada_en && typeof formatFechaHora === 'function' ? formatFechaHora(c.cancelada_en) : ''].filter(Boolean).join(' · ');
                partes.push(`<span class="ficha-cita-motivo"><i class="fas fa-ban" aria-hidden="true"></i> ${escapeHtml(c.motivo_cancelacion)}${quien ? ` <small>(${escapeHtml(quien)})</small>` : ''}</span>`);
            }
            if (c.venta_id) partes.push(`<span class="ficha-cita-nota"><i class="fas fa-receipt" aria-hidden="true"></i> Cobrada${c.numero_venta ? ` · ${escapeHtml(c.numero_venta)}` : ''}</span>`);
            else if (c.estado === 'atendida' && 'venta_id' in c) partes.push('<span class="ficha-cita-nota ficha-cita-pendiente">Cobro pendiente</span>');
            if (c.hospitalizacion_id) partes.push(`<span class="ficha-cita-nota"><i class="fas fa-bed" aria-hidden="true"></i> ${c.hospitalizacion_estado === 'activa' ? 'Hospitalizado' : 'Ingresó (ya con alta)'}</span>`);
            return partes.join('') || '<span class="ficha-cita-vacio">—</span>';
        };

        contenedor.innerHTML = `
            <div class="pac-cot-resumen">${resumen.map(([n, t]) => `<div><strong>${n}</strong><span>${t}</span></div>`).join('')}</div>
            <div class="table-responsive">
                <table class="data-table ficha-citas-tabla">
                    <thead><tr><th scope="col">Fecha</th><th scope="col">Hora</th><th scope="col">Médico</th><th scope="col">Especialidad</th><th scope="col">Estado</th><th scope="col">Detalle</th></tr></thead>
                    <tbody>
                        ${lista.map(c => `
                            <tr${c.proxima ? ' class="ficha-cita-proxima"' : ''}>
                                <td>${escapeHtml(fechaTexto(c.fecha))}${c.proxima ? ' <span class="ficha-cita-etiqueta">Próxima</span>' : ''}</td>
                                <td>${escapeHtml(c.horaCorta)}</td>
                                <td>${escapeHtml(c.doctor_nombre || '—')}</td>
                                <td>${escapeHtml(c.especialidad || '—')}</td>
                                <td><span class="ficha-cita-estado fce-${c.estado === 'activo' ? 'pendiente' : escapeHtml(c.estado)}">${escapeHtml(ESTADOS[c.estado] || c.estado)}</span></td>
                                <td class="ficha-cita-detalle">${detalle(c)}</td>
                            </tr>`).join('')}
                    </tbody>
                </table>
            </div>`;
    },

    // Pestaña Laboratorios de la ficha: mismos datos que Acciones → Laboratorios (/api/laboratorios)
    cargarLaboratoriosFicha() {
        const contenedor = document.getElementById('pacientLaboratorios');
        if (!contenedor || typeof PacienteAccionesModule === 'undefined') return;
        const id = document.getElementById('pacientId').value;
        if (!id) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Guarde primero al paciente para registrar sus laboratorios.</p></div>';
            return;
        }
        PacienteAccionesModule.montarLaboratorios(contenedor, id, { prefijo: 'fichaLab' });
    },

    // Pestaña Órdenes médicas de la ficha: orden del médico + traducción de enfermería
    cargarOrdenesFicha() {
        const contenedor = document.getElementById('pacientOrdenes');
        if (!contenedor || typeof OrdenesEnfermeriaModule === 'undefined') return;
        const id = document.getElementById('pacientId').value;
        if (!id) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Guarde primero al paciente para ver sus órdenes médicas.</p></div>';
            return;
        }
        OrdenesEnfermeriaModule.montarEnFicha(contenedor, id);
    },

    // Pestaña Cotizaciones de la ficha: cuántas veces ha cotizado y su listado (/api/cotizaciones)
    cargarCotizacionesFicha() {
        const contenedor = document.getElementById('pacientCotizaciones');
        const nueva = document.getElementById('pacientNuevaCotizacionBtn');
        if (!contenedor || typeof PacienteAccionesModule === 'undefined' || typeof CotizacionesModule === 'undefined') return;
        const id = document.getElementById('pacientId').value;
        if (nueva) nueva.hidden = !id;
        if (!id) {
            contenedor.innerHTML = '<div class="cot-vacio"><p>Guarde primero al paciente para ver sus cotizaciones.</p></div>';
            return;
        }
        const paciente = PacienteAccionesModule.paciente(id) || { id, nombre: document.getElementById('pacientNombre')?.value || '' };
        const alSalir = () => this.closePacientModal();
        if (nueva) nueva.onclick = () => PacienteAccionesModule.irACotizacion(paciente, null, alSalir);
        PacienteAccionesModule.montarCotizaciones(contenedor, paciente, { alSalir });
    },

    // Agregar alerta
    addAlerta() {
        const id = document.getElementById('pacientId').value;
        if (!id) {
            this.showNotification('⚠️ Por favor selecciona un paciente primero', 'warning');
            return;
        }

        const tipo = document.getElementById('alertaTipo').value;
        const descripcion = document.getElementById('alertaDescripcion').value.trim();

        if (!tipo || !descripcion) {
            this.showNotification('⚠️ Completa todos los campos de la alerta', 'warning');
            return;
        }

        const pacient = this.state.pacientes.find(p => p.id === id);
        if (!pacient) return;

        if (!pacient.alertas) {
            pacient.alertas = [];
        }

        pacient.alertas.push({
            id: this.generateId('ALT'),
            tipo: tipo,
            descripcion: descripcion,
            activa: true,
            fechaCreacion: new Date().toISOString().split('T')[0]
        });

        this.showNotification('✅ Alerta agregada', 'success');
        document.getElementById('alertaTipo').value = '';
        document.getElementById('alertaDescripcion').value = '';
        
        this.displayAlertas(id);
        this.saveToDB();
    },

    // Mostrar alertas
    displayAlertas(pacientId) {
        const pacient = this.state.pacientes.find(p => p.id === pacientId);
        const container = document.getElementById('alertasList');
        
        if (!container) return;

        if (!pacient || !pacient.alertas || pacient.alertas.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #999;">Sin alertas registradas</p>';
            return;
        }

        const tiposIcons = {
            alergia: '🔴',
            medicamento: '💊',
            riesgo: '⚠️',
            otro: '📌'
        };

        container.innerHTML = pacient.alertas.map(alt => `
            <div style="background: ${alt.activa ? '#fff3cd' : '#e8f5e9'}; border-left: 4px solid ${alt.activa ? '#ff9800' : '#4caf50'}; padding: 12px; margin-bottom: 10px; border-radius: 3px;">
                <div style="display: flex; justify-content: space-between; align-items: start;">
                    <div>
                        <strong>${tiposIcons[alt.tipo] || '📌'} ${alt.tipo.toUpperCase()}</strong>
                        <p style="margin: 5px 0 0 0; color: #333;">${alt.descripcion}</p>
                        <small style="color: #999;">Creada: ${alt.fechaCreacion}</small>
                    </div>
                    <div style="display: flex; gap: 5px;">
                        <button onclick="PacientesModule.toggleAlerta('${pacientId}', '${alt.id}')" style="background: none; border: none; cursor: pointer; font-size: 16px;">
                            ${alt.activa ? '⏸️' : '▶️'}
                        </button>
                        <button onclick="PacientesModule.deleteAlerta('${pacientId}', '${alt.id}')" style="color: #e74c3c; background: none; border: none; cursor: pointer;">🗑️</button>
                    </div>
                </div>
            </div>
        `).join('');
    },

    // Cambiar estado de alerta
    toggleAlerta(pacientId, alertaId) {
        const pacient = this.state.pacientes.find(p => p.id === pacientId);
        if (pacient && pacient.alertas) {
            const alerta = pacient.alertas.find(a => a.id === alertaId);
            if (alerta) {
                alerta.activa = !alerta.activa;
                this.displayAlertas(pacientId);
                this.saveToDB();
            }
        }
    },

    // Eliminar alerta
    deleteAlerta(pacientId, alertaId) {
        const pacient = this.state.pacientes.find(p => p.id === pacientId);
        if (pacient && pacient.alertas) {
            pacient.alertas = pacient.alertas.filter(a => a.id !== alertaId);
            this.displayAlertas(pacientId);
            this.saveToDB();
            this.showNotification('✅ Alerta eliminada', 'success');
        }
    },

    // Cargar y mostrar evoluciones desde historia clínica
    loadEvolucion(pacientId) {
        const historiasClinicas = JSON.parse(localStorage.getItem('historiasClinicas') || '[]');
        const historia = historiasClinicas.find(h => String(h.pacienteId ?? h.pacientId) === String(pacientId));
        const container = document.getElementById('evolucionList');
        
        if (!container) return;

        if (!historia || !historia.notas || historia.notas.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #999;">Sin notas de evolución</p>';
            return;
        }

        container.innerHTML = `
            <div style="max-height: 400px; overflow-y: auto;">
                ${[...historia.notas].reverse().map(nota => `
                    <div style="background: #f9f9f9; border-left: 3px solid #3498db; padding: 12px; margin-bottom: 10px; border-radius: 3px;">
                        <div style="display: flex; justify-content: space-between; align-items: start;">
                            <div style="flex: 1;">
                                <strong style="color: #2c3e50;">${nota.tipo.toUpperCase()}</strong>
                                <small style="color: #7f8c8d; margin-left: 10px;">📅 ${nota.fecha}</small>
                                ${nota.medico ? `<small style="color: #7f8c8d; margin-left: 10px;">👨‍⚕️ ${nota.medico}</small>` : ''}
                                <p style="margin: 8px 0 0 0; color: #2c3e50; line-height: 1.5;">${nota.contenido}</p>
                            </div>
                            <button type="button" class="btn btn-sm btn-secondary" onclick="HistoriaClinicaModule.editNote('${pacientId}', '${nota.id}')" title="Editar nota" aria-label="Editar nota">
                                <i class="fas fa-pen"></i>
                            </button>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    },

    // Obtener badge de tipo de servicio
    getTipoServicioBadge(tipoServicio, clasificacion, segmentoCOEX) {
        let badgeClass = 'badge';
        let badgeText = '';

        switch(tipoServicio) {
            case 'agudo':
                badgeClass += ' badge-warning';
                if (clasificacion === 'adicto') {
                    badgeText = '🚨 Agudo - Adicto';
                } else if (clasificacion === 'psiquiatrico') {
                    badgeText = '🚨 Agudo - Psiquiátrico';
                } else {
                    badgeText = '🚨 Agudo';
                }
                break;
            case 'cronico':
                badgeClass += ' badge-info';
                if (clasificacion === 'adicto') {
                    badgeText = '📋 Crónico - Adicto';
                } else if (clasificacion === 'psiquiatrico') {
                    badgeText = '📋 Crónico - Psiquiátrico';
                } else {
                    badgeText = '📋 Crónico';
                }
                break;
            case 'coex':
                badgeClass += ' badge-danger';
                if (segmentoCOEX === 'psiquiatrico') {
                    badgeText = '🧠 COEX - Psiquiátrico';
                } else if (segmentoCOEX === 'psicologico') {
                    badgeText = '💭 COEX - Psicológico';
                } else {
                    badgeText = '⚠️ COEX - Sin segmento';
                }
                break;
            default: {
                // Tipos actuales (pueden ser varios): una etiqueta por cada uno
                const tipos = TiposServicio.lista(tipoServicio);
                if (tipos.length) {
                    return tipos.map(t => `<span class="badge ${t === 'internamiento' ? 'badge-warning' : 'badge-info'}">${escapeHtml(TiposServicio.nombre(t, true))}</span>`).join(' ');
                }
                badgeClass += ' badge-secondary';
                badgeText = 'No definido';
            }
        }

        return `<span class="${badgeClass}">${badgeText}</span>`;
    }
};

// Ficha abierta en la pestaña Órdenes médicas: se refresca cuando cambian las órdenes de ese paciente
document.addEventListener('zentra:ordenes-cambiaron', e => {
    const panel = document.getElementById('tab-ordenesMedicas');
    const id = document.getElementById('pacientId')?.value;
    if (!panel || panel.offsetParent === null || !id) return;
    if (e.detail?.pacienteId == null || String(e.detail.pacienteId) === String(id)) PacientesModule.cargarOrdenesFicha();
});
