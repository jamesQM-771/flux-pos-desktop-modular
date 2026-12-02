# Legibilidad, modularidad y codificación defensiva (B2, B3, B4)

## B2 — Funciones que superan la complejidad ciclomática de 10

El reporte completo está en `docs/codificacion-y-pruebas/evidencias/B2-complejidad.txt`, generado con la regla `complexity` de ESLint (umbral 10, configurada en `eslint.config.js`). Hay 21 funciones sobre el umbral y ninguna está en el código que se escribió con TDD:

| Función | V(G) | Por qué supera el umbral | Decisión |
|---|---|---|---|
| `POST /api/sales` (`server/routes/sales.js:16`) | 75 | Hace todo el flujo de venta en un solo manejador: valida, calcula precios, monedas, pagos divididos, crédito, kardex y respaldo | Ya se extrajeron los cálculos a `pricing.service.js` (DEF-08). Lo que sigue es extraer `validarPagos` y `registrarKardex`. Siguiente iteración |
| `normalizeRestoredState` (`server/routes/backups.js:20`) | 34 | Repara campos faltantes de respaldos de versiones anteriores, con un `if` por campo | Fuera del alcance de pruebas (sección 1 del plan). Se puede reemplazar por una tabla de valores por defecto |
| Cierre de caja (`server/routes/cashier.js:12`) | 31 | Suma por medio de pago y por moneda en el mismo recorrido | Cubierto por CA-01. Candidato a extraer `resumirMovimientos` |
| CxC, compras y devoluciones (13 a 24) | — | Manejadores que validan y escriben en la misma función | Prioridad baja (sección 6 del plan) |
| Clientes, productos y configuración (16) | 16 | Una validación por campo del formulario | Aceptado: cada rama es una regla de B4 y está probada en CA-02, CA-04 y CA-06 |

Todas las funciones nuevas cumplen el umbral: `pricing.service.js` tiene V(G) máximo de 4 (ver `tecnicas-caja-negra-blanca.md`, C3) y `SafeFileSync.write` tiene V(G) de 1.

## B3 — Principios SOLID aplicados

### 1. Responsabilidad única (S): `server/services/pricing.service.js`

Antes, `sales.js` mezclaba la ruta HTTP con la conversión de monedas y el cálculo de precios (DEF-08). Ahora el servicio solo calcula y no conoce Express ni la base de datos:

```js
// server/services/pricing.service.js
// Solo calcula: no lee req/res ni toca la BD. Por eso se prueba con 35 pruebas unitarias sin servidor.
function computeUnitPrice(product, customerType, config) { /* margen unitario o mayorista */ }
function calcularTotales(lines, { ivaEnabled, ivaRate }) {
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const ivaAmount = ivaEnabled ? subtotal * (ivaRate / 100) : 0;
  return { subtotal, ivaAmount, total: subtotal + ivaAmount };
}
```

La ruta de ventas solo los importa (`server/routes/sales.js:14`). Si cambia la regla del IVA, cambia un solo archivo.

### 2. Inversión de dependencias (D): `server/app.js`

La aplicación no crea su base de datos: la recibe. El código de alto nivel (rutas) depende de la interfaz de lowdb (`db.get(...)`) y no del archivo en disco.

```js
// server/app.js
// Recibe la BD ya creada, así las pruebas de integración pueden inyectar una BD en memoria (fake).
function createApp(db) {
  const app = express();
  app.locals.db = db;
  ...
}
```

En producción `server/index.js` le pasa la BD de `database/fluxpos.json`. En las pruebas, `tests/helpers/test-app.js` le pasa una BD en memoria. Así funcionan las 35 pruebas de integración y de sistema sin tocar el disco.

### 3. Abierto/cerrado (O): `database/safe-file-sync.js`

El guardado atómico se agregó **extendiendo** el adaptador de lowdb, sin modificar lowdb ni el código que lo usa:

```js
// database/safe-file-sync.js
class SafeFileSync extends FileSync {
  write(data) {
    const tmp = this.source + '.tmp';
    // escribe en .tmp, hace fsync y luego rename: un corte de luz deja el archivo anterior completo
  }
}
```

Como `SafeFileSync` se puede usar en cualquier lugar donde se usa `FileSync`, también cumple sustitución de Liskov (L): `migrate.js` solo cambió la clase que instancia (commit `00f3eee`).

**Acoplamiento y cohesión.** Cada módulo de `server/routes/` atiende un solo recurso (14 módulos) y comparte solo dos dependencias: el middleware `auth` y `app.locals.db`. Ninguna ruta importa a otra ruta.

## B4 — Entradas validadas

Toda entrada del cliente se valida en el servidor, antes de escribir en la base de datos. Las respuestas de error usan el formato `{ success: false, error }`.

| Entrada | Regla | Respuesta ante error | Ubicación | Prueba |
|---|---|---|---|---|
| `Authorization: Bearer <token>` | Token presente y firmado con `JWT_SECRET` | 401 «Token requerido» / «Token invalido o expirado» | `server/middleware/auth.js:9` | integración: «ruta protegida sin token», DEF-05 |
| Rol del usuario en cada ruta | Debe estar en los roles permitidos de la ruta | 403 «Sin permisos» | `server/middleware/auth.js:20` | integración: «un vendedor no puede crear productos» |
| `username`, `password` (login) | Ambos requeridos; la clave se compara con bcrypt | 400 / 401 «Credenciales incorrectas» | `server/routes/auth.js:9` | integración: login válido e inválido |
| `newPassword` | Al menos `MIN_PASSWORD_LENGTH` (6) caracteres | 400 | `server/routes/auth.js:29` | DEF-06: valores límite 5 y 6 |
| `role` (alta y edición de usuarios) | Debe estar en `ROLES` (`admin`, `warehouse`, `seller`) | 400 «Rol invalido» | `server/routes/users.js:28`, `:58` | DEF-07, CA-05 |
| `username` (alta) | No repetido | 409 | `server/routes/users.js:30` | CA-05 |
| Usuario con id 1 | El admin principal no se puede desactivar | 400 | `server/routes/users.js:74` | CA-05 |
| `items` de la venta | Lista no vacía y stock suficiente | 400 | `server/routes/sales.js:33` | integración: «vender más que el stock» |
| `credit_days` | No negativo | 400 | `server/routes/sales.js:35` | CA-03 |
| Caja abierta para vender | Debe existir un turno abierto | 409 | `server/routes/sales.js:39` | integración: «no se puede vender sin abrir caja» |
| Pagos divididos | La suma debe cuadrar con el total | 400 «no cuadran» | `server/routes/sales.js` | CA-03b |
| `doc_number`, `full_name` (cliente) | Requeridos; documento único; cupo ≥ 0 | 400 / 409 | `server/routes/customers.js:69` | CA-02b |
| Monto de apertura y de cierre | Número finito ≥ 0 | 400 | `server/routes/cashier.js:146`, `:181` | CA-01 |
| Movimiento de caja | `type` ∈ {income, expense}; monto > 0; concepto requerido | 400 | `server/routes/cashier.js:286` | CA-01b |
| `sku`, `brand`, `model` | Requeridos; SKU único | 400 / 409 | `server/routes/products.js:97` | integración: «el admin crea un producto» |
| Ajuste de stock | Cantidad numérica; el stock no queda negativo | 400 | `server/routes/products.js:188` | CA-06 |
| Moneda e IVA (configuración) | Moneda ∈ {USD, COP, VES}; IVA numérico válido | 400 | `server/routes/config.js:40` | CA-04 |
| Factura a anular | No anulada antes | 400 | `server/routes/invoices.js:50` | CA-03c |
| Archivo de la BD al iniciar | No debe contener bytes nulos | Error con instrucción de restaurar respaldo | `database/safe-file-sync.js:11` | `safe-file-sync.test.js` |

**Manejo de excepciones.** Las rutas envuelven la escritura en `try/catch` y responden 400 con el mensaje. El manejador global de `server/app.js` responde 500 sin cerrar el proceso. Los fallos de respaldo se registran en el log en lugar de ignorarse (DEF-01).

**Sin credenciales en el código.** El secreto JWT se lee de `.env` o se genera al arrancar (DEF-05). `.env` está en `.gitignore` y solo se versiona `.env.example`. El pipeline ejecuta **gitleaks** sobre todo el historial en cada push (`.github/workflows/ci.yml`, etapa 3).
