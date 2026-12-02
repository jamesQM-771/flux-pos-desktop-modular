# Casos de aceptación, matriz de trazabilidad y bitácora de defectos

Cubre los ítems C5, C7 y B7. Las pruebas de sistema están en `tests/system/escenarios-rf.system.test.js` y recorren la API completa (`createApp` + BD en memoria), igual que lo hace la interfaz.

## Requisitos funcionales

| RF | Descripción |
|---|---|
| RF-01 | Iniciar sesión con usuario y contraseña, y cambiar la contraseña |
| RF-02 | Gestionar el inventario: productos, ajustes de stock y kardex |
| RF-03 | Registrar ventas de contado y a crédito, con IVA, multimoneda y pagos divididos |
| RF-04 | Consultar y anular facturas |
| RF-05 | Gestionar clientes: alta, consulta, edición y cupo de crédito |
| RF-09 | Abrir caja, registrar entradas y salidas, emitir el informe X y cerrar con arqueo |
| RF-11 | Gestionar usuarios con roles (admin, almacén y vendedor) |
| RF-12 | Configurar el negocio: IVA y moneda |

La numeración es la del informe técnico (tabla 1). RF-06 CxC, RF-07 Devoluciones, RF-08 Compras, RF-10 Reportes, RF-13 Respaldos y RF-14 DIAN quedan fuera del alcance de esta iteración (plan de pruebas, sección 1).

## C5 — Escenarios de aceptación

Resultados de la ejecución del 2026-12-02 con `npm test`.

| ID | RF | Precondiciones | Pasos | Resultado esperado | Resultado obtenido |
|---|---|---|---|---|---|
| CA-01 | RF-09 | Admin autenticado y sin turno abierto | 1. Abrir caja con $50.000. 2. Registrar una entrada de $10.000. 3. Registrar una salida de $5.000. 4. Cerrar declarando $54.000 | Saldo esperado $55.000, diferencia -$1.000 y turno `closed` | Cumple: 200, esperado 55000, diferencia -1000 |
| CA-01b | RF-09 | Turno abierto | Abrir un segundo turno y registrar un movimiento de tipo inválido o de monto 0 | 409 y 400 | Cumple |
| CA-01c | RF-09 | Turno abierto con $20.000 | Registrar una salida de $3.000, anularla y pedir el informe X | El informe X muestra $20.000 esperados | Cumple |
| CA-02 | RF-05 | Admin autenticado | 1. Crear la clienta «Ana Gómez», mayorista. 2. Buscar «ana». 3. Editar el cupo a $300.000 por 15 días | Aparece en la búsqueda y el cupo queda guardado | Cumple |
| CA-02b | RF-05 | Existe un cliente con el documento 777 | Crear otro con el 777, con cupo -1 y sin documento | 409, 400 y 400 | Cumple |
| CA-03 | RF-03, RF-04 | Caja abierta y producto con stock 5 | Vender 1 unidad a crédito a 30 días y consultar las facturas | Factura `credit`, 1 cuenta por cobrar, factura con 1 línea | Cumple |
| CA-03b | RF-03 | Caja abierta | Venta con pagos divididos que suman $1.000 contra un total de $11.900 | 400 «no cuadran» | Cumple |
| CA-03c | RF-04 | Factura emitida | Anular la factura dos veces | 200 la primera vez y 400 la segunda | Cumple |
| CA-04 | RF-12 | Admin autenticado | Cambiar el IVA a 5 % y la moneda a USD, y probar la moneda EUR | 200, 400 y la configuración guardada | Cumple |
| CA-05 | RF-11 | Admin autenticado | Crear el usuario «bodega», renombrarlo, asignarle el rol `root`, desactivarlo y desactivar al admin principal | 201, 200, 400, 200 y 400 | Cumple |
| CA-06 | RF-02 | Producto con stock 5 | Ajustar -2 y luego -10, consultar las estadísticas y darlo de baja | Stock 3, 400 por stock negativo y `active = 0` | Cumple |
| CA-06b | RF-02 | Producto con stock 1 | Buscar «logi» y filtrar los productos con stock bajo | Aparece en ambas consultas | Cumple |

**Prueba manual complementaria (guion formal, D4):** impresión del ticket en la impresora térmica.

- **Precondición:** instalador NSIS instalado y una venta registrada.
- **Paso:** pulsar «Imprimir».
- **Esperado:** el ticket sale con el NIT y el número POS.
- **Resultado:** lo registra el integrante que hace la prueba.

## C7 — Matriz de trazabilidad RF ↔ casos ↔ resultado

| RF | Unitarias | Integración | Sistema | Resultado |
|---|---|---|---|---|
| RF-01 Autenticación | — | `flujo-venta` (login válido e inválido, ruta sin token), `seguridad` (DEF-05, DEF-06) | — | Aprobadas |
| RF-02 Inventario | — | `flujo-venta` (kardex de la venta y de la edición, DEF-04) | CA-06, CA-06b | Aprobadas |
| RF-03 Ventas | `pricing.service.test.js` (35) | `flujo-venta` (venta de contado, sin caja, sin stock, respaldo que falla) | CA-03, CA-03b | Aprobadas |
| RF-04 Facturas | — | — | CA-03, CA-03c | Aprobadas |
| RF-05 Clientes | — | — | CA-02, CA-02b | Aprobadas |
| RF-09 Caja | — | `flujo-venta` (apertura de caja) | CA-01, CA-01b, CA-01c | Aprobadas |
| RF-11 Usuarios | — | `seguridad` (DEF-07), `flujo-venta` (403 por rol) | CA-05 | Aprobadas |
| RF-12 Configuración | — | — | CA-04 | Aprobada |
| RNF Confiabilidad de la BD | `safe-file-sync.test.js` (5) | — | — | Aprobadas |

## B7 / C7 — Registro de defectos (bitácora con reejecución)

| ID | Descripción | Tipo de mantenimiento | Severidad | Cómo se detectó | Prueba que lo reproduce | Commit rojo → corrección | Reejecución |
|---|---|---|---|---|---|---|---|
| DEF-01 | Bloques `catch {}` vacíos al crear respaldos: los fallos eran silenciosos | Correctivo | Media | ESLint `no-empty` (línea base B1) | Ejecución de ESLint | `8360b00` | `npm run lint`: 0 errores |
| DEF-02 | Variables e imports sin uso (`openingMov`, `authorize` en cxc) | Perfectivo | Baja | ESLint `no-unused-vars` | Ejecución de ESLint | `8360b00` | 0 errores |
| DEF-03 | Un corte de luz el 23/11 dejó la BD de un cliente llena de bytes nulos (escritura no atómica) | Correctivo + **cambio evolutivo** | Crítica | Incidente en un cliente | `safe-file-sync.test.js` | `619ddc2` → `1e4036c` → `00f3eee` | `docs/codificacion-y-pruebas/evidencias/tdd/guardado-*.txt` |
| DEF-04 | El kardex guardaba como `before_stock` el stock ya descontado, y al editar un producto el ajuste no se registraba | Correctivo | Alta | Prueba de integración | `flujo-venta`: «el kardex registra el stock anterior…» | `2f6f595` → `29bddfc` | `docs/codificacion-y-pruebas/evidencias/C7-DEF04-{rojo,verde}.txt` |
| DEF-05 | Secreto JWT fijo en el código: cualquiera podía forjar un token de admin | Preventivo | Alta | Revisión B4 | `seguridad`: «token firmado con el secreto…» | `7fcee78` → `918e30b` | `C7-DEF05-07-{rojo,verde}.txt` |
| DEF-06 | El cambio de contraseña aceptaba claves vacías y daba 500 si la clave faltaba | Correctivo | Media | Revisión B4 y valores límite | `seguridad`: 3 casos límite | `7fcee78` → `918e30b` | Ídem |
| DEF-07 | El alta y la edición de usuarios aceptaban cualquier rol (`superadmin`) | Preventivo | Media | Revisión B4 | `seguridad`: «rechaza un rol…» | `7fcee78` → `918e30b` | Ídem |
| DEF-08 | Funciones de monedas y precio copiadas dentro de `sales.js` | Perfectivo | Baja | Revisión de código (complejidad 75) | `pricing.service.test.js` | `0a52639` → `5fa1934` → `a9eff04` | `docs/codificacion-y-pruebas/evidencias/tdd/precios-*.txt` |
| DEF-09 | La app Express no se podía probar sin abrir puerto ni BD real | Adaptativo (a CI) | Media | Diseño de las pruebas de integración | Toda la carpeta `tests/integration` | `4a6e1f1` | Suite completa en verde |
| DEF-10 | Anular una factura no devuelve el stock al inventario | Correctivo | Media | Revisión durante CA-03c | — | **Abierto**: siguiente iteración | — |

**Cambio evolutivo con trazabilidad (B7).** Corresponde a DEF-03: la base de datos ahora se guarda de forma atómica, escribiendo en `.tmp`, haciendo fsync y luego `rename`. La cadena completa es:

1. El incidente del 23/11.
2. Las pruebas en rojo (`619ddc2`).
3. El adaptador `SafeFileSync` (`1e4036c`).
4. El uso de `SafeFileSync` en `migrate.js` (`00f3eee`).
5. El merge a `develop` (`b84ed4a`).
