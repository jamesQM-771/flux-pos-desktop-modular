# Flux POS 🔌
**Sistema POS universal para cualquier tipo de negocio**

---

## Características

- 🛒 **Punto de Venta** - Venta rápida con búsqueda, carrito, IVA configurable
- 📦 **Inventario** - CRUD completo, alertas de stock, exportar CSV
- 💳 **CxC** - Cuentas por cobrar, pagos parciales, vencimientos
- 👥 **Clientes** - CRUD completo con tipos (unitario/mayorista)
- 🔄 **Devoluciones** - Garantías, cambios, defectos
- 🏦 **Caja** - Apertura/cierre de turno, movimientos
- 📊 **Reportes** - Ventas, marcas, cartera, inventario
- 🔐 **Usuarios** - Roles: Admin, Vendedor, Almacén, Contador
- ⚙️ **Configuración** - Moneda, IVA, logo, información de contacto

---

## Instalación

### Requisitos
- Node.js 18+ (https://nodejs.org)
- npm 9+

### Pasos

```bash
# 1. Entrar al directorio del proyecto
cd flux-pos

# 2. Instalar dependencias
npm install

# 3. Inicializar base de datos
node database/migrate.js

# 4. Ejecutar en modo desarrollo
npm run dev
```

### Compilar ejecutable

```bash
npm run build
```

El archivo `.exe` queda en la carpeta `dist/`

---

## Credenciales por defecto

| Usuario | Contraseña | Rol |
|---------|------------|-----|
| admin | admin123 | Administrador |
| vendedor1 | vendedor123 | Vendedor |

⚠️ **Cambia las contraseñas antes de usar en producción.**

---

## Tecnologías

- **Desktop**: Electron 28
- **Frontend**: HTML5 + JavaScript Vanilla
- **Backend**: Express 4
- **Base de datos**: LowDB (JSON)
- **Auth**: JWT (jsonwebtoken + bcryptjs)

---

## Estructura del proyecto

```
flux-pos/
├── electron/           # Proceso principal Electron
│   └── main.js        # Ventana, menú, servidor embebido
├── server/            # Backend Express
│   ├── index.js       # Servidor principal
│   ├── middleware/    # Auth JWT
│   └── routes/        # API REST
├── database/
│   └── migrate.js     # Inicialización
├── public/
│   └── index.html    # Frontend
├── package.json
└── .env
```

---

*Flux POS v1.0 · Sistema POS Universal*
