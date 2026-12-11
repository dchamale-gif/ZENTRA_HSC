// ============================================
// TIPOS DE SERVICIO DEL PACIENTE
// Un paciente puede tener varios a la vez (p. ej. Psiquiatría y Psicología).
// Se guardan en pacientes.tipo_servicio separados por coma: "consulta_psiquiatria,consulta_psicologia".
// Los valores viejos (agudo, cronico, coex) se siguen mostrando con su nombre.
// ============================================
const TiposServicio = {
    OPCIONES: [
        ['consulta_psiquiatria', 'Consulta de Psiquiatría'],
        ['consulta_psicologia', 'Consulta de Psicología'],
        ['consulta_neuropsicologia', 'Consulta de Neuropsicología'],
        ['internamiento', 'Internamiento']
    ],
    CORTOS: {
        consulta_psiquiatria: 'Psiquiatría', consulta_psicologia: 'Psicología',
        consulta_neuropsicologia: 'Neuropsicología', internamiento: 'Internamiento',
        agudo: 'Agudo', cronico: 'Crónico', coex: 'COEX'
    },

    /** "a,b" o ['a','b'] -> ['a','b'] sin vacíos ni repetidos */
    lista(valor) {
        const partes = Array.isArray(valor) ? valor : String(valor || '').split(',');
        return [...new Set(partes.map(t => String(t).trim()).filter(Boolean))];
    },

    /** Para guardar: en el orden de OPCIONES; null si no hay ninguno */
    unir(valor) {
        const orden = this.OPCIONES.map(([v]) => v);
        const l = this.lista(valor).sort((a, b) => (orden.indexOf(a) + 1 || 99) - (orden.indexOf(b) + 1 || 99));
        return l.length ? l.join(',') : null;
    },

    tiene(valor, clave) {
        return this.lista(valor).includes(clave);
    },

    nombre(clave, corto = false) {
        const largo = this.OPCIONES.find(([v]) => v === clave)?.[1];
        return (corto ? this.CORTOS[clave] : largo || this.CORTOS[clave]) || clave;
    },

    /** "Consulta de Psiquiatría, Consulta de Psicología" (o versión corta) */
    texto(valor, corto = false, vacio = '') {
        const l = this.lista(valor);
        return l.length ? l.map(t => this.nombre(t, corto)).join(corto ? ' · ' : ', ') : vacio;
    },

    // ---------- Casillas de la ficha del paciente (#pacientTipoServicio) ----------
    leerFicha() {
        return [...document.querySelectorAll('#pacientTipoServicio input[type=checkbox]:checked')].map(c => c.value);
    },

    ponerFicha(valor) {
        const marcados = this.lista(valor);
        document.querySelectorAll('#pacientTipoServicio input[type=checkbox]').forEach(c => {
            c.checked = marcados.includes(c.value);
        });
    }
};

window.TiposServicio = TiposServicio;
