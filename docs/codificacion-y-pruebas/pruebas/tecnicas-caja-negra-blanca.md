# Técnicas de diseño de casos (C2 caja negra, C3 caja blanca)

Todas las pruebas están implementadas y se ejecutan con `npm test`.

## C2 — Caja negra: partición de equivalencia y valores límite

### Función 1: `normalizeFx(body)` (tasa de cambio 1 USD = ? COP / VES)

Archivo: `server/services/pricing.service.js`. Pruebas: `tests/unit/pricing.service.test.js`, en el bloque `normalizeFx`.

| Clase | Tipo | Representante | Resultado esperado | Prueba |
|---|---|---|---|---|
| CE1: tasa > 0 numérica o texto numérico | Válida | `'4000'` | Devuelve `4000` como número | `acepta tasas positivas…` |
| CE2: tasa = 0 | Inválida | `0` | Error «1 USD = ? COP» | `rechaza una tasa COP cero` |
| CE3: tasa < 0 | Inválida | `-1` | Error | `rechaza una tasa COP negativa` |
| CE4: tasa no numérica | Inválida | `'abc'` | Error | `rechaza una tasa COP no numérica` |
| CE5: cuerpo ausente | Inválida | `undefined` | Error | `rechaza una tasa COP ausente` |
| CE6: COP válida y VES inválida | Inválida | `{4000, 0}` | Error «1 USD = ? VES» | `rechaza una tasa VES inválida…` |

**Valores límite:** el límite está entre 0 (inválido, CE2) y cualquier valor mayor que 0 (válido). Se prueban `-1`, `0` y un valor positivo.

### Función 2: `computeUnitPrice(product, customerType, config)` (margen de ganancia)

| Clase | Tipo | Representante | Resultado esperado (precio base 1000) | Prueba |
|---|---|---|---|---|
| CE1: cliente unitario | Válida | `'unitario'`, margen 20 | 1200 | `aplica el margen unitario…` |
| CE2: cliente mayorista | Válida | `'mayorista'`, margen 10 | 1100 | `aplica el margen mayorista…` |
| CE3: margen ≥ 0 | Válida | 0, 1 | 1000, 1010 | `con margen 0…`, `con margen 1…` |
| CE4: margen < 0 | Inválida (se fuerza a 0) | -1 | 1000 | `con margen -1…` |
| CE5: margen no numérico | Inválida (se fuerza a 0) | `'x'` | 1000 | `usa margen 0 si el margen no es numérico` |
| CE6: producto sin precio | Borde | `{}` | 0 | `devuelve 0 si el producto no tiene precio` |

**Valores límite del margen:** `-1` (justo bajo el límite), `0` (en el límite) y `1` (justo sobre el límite).

### Función 3: cambio de contraseña (`POST /api/auth/change-password`)

Pruebas: `tests/integration/seguridad.integration.test.js`.

| Clase | Tipo | Valor | Esperado |
|---|---|---|---|
| Longitud ≥ 6 | Válida | `'123456'` (límite exacto) | 200 y se puede iniciar sesión con ella |
| Longitud < 6 | Inválida | `'12345'` (límite − 1) | 400 |
| Vacía | Inválida | `''` | 400 |
| Ausente | Inválida | `undefined` | 400 (antes daba 500, defecto DEF-06) |

### Función 4: `amountToBase(amount, currency, base, fx)`

| Clase | Tipo | Ejemplo | Esperado |
|---|---|---|---|
| Misma moneda | Válida | COP → COP | Monto sin cambio |
| Moneda soportada distinta | Válida | USD → COP | Monto convertido |
| Moneda de pago no soportada | Inválida | EUR → COP | Error |
| Moneda base no soportada | Inválida | USD → MXN | Error |

## C3 — Caja blanca: grafo de flujo, V(G) y camino básico

### Función 1: `computeUnitPrice`

```js
46 function computeUnitPrice(product, customerType, config) {
47   const rawMargin = customerType === 'mayorista' ? config.margin_mayorista : config.margin_unitario; // P1
48   const margin = Number(rawMargin);
49   const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : 0;                           // P2, P3
50   return Number(product.sale_price || 0) * (1 + safeMargin / 100);                                  // P4
51 }
```

**Grafo de flujo** (los nodos de decisión son P1 a P4):

```mermaid
flowchart TD
  N1{"N1: ¿mayorista? (P1)"} -->|sí| N2[N2: margen mayorista]
  N1 -->|no| N3[N3: margen unitario]
  N2 --> N4{"N4: ¿Number.isFinite? (P2)"}
  N3 --> N4
  N4 -->|sí| N5{"N5: ¿margen ≥ 0? (P3)"}
  N4 -->|no| N7[N7: safeMargin = 0]
  N5 -->|sí| N6[N6: safeMargin = margen]
  N5 -->|no| N7
  N6 --> N8{"N8: ¿sale_price? (P4)"}
  N7 --> N8
  N8 -->|sí| N9[N9: precio = sale_price]
  N8 -->|no| N10[N10: precio = 0]
  N9 --> N11([N11: return])
  N10 --> N11
```

- Nodos N = 11. Aristas E = 14: 1-2, 1-3, 2-4, 3-4, 4-5, 4-7, 5-6, 5-7, 6-8, 7-8, 8-9, 8-10, 9-11 y 10-11.
- **V(G) = E − N + 2 = 14 − 11 + 2 = 5**. Coincide con el número de predicados más uno (4 + 1 = 5).

| Camino independiente | Recorrido | Caso | Prueba |
|---|---|---|---|
| C1 | 1-2-4-5-6-8-9-11 | mayorista, margen 10, precio 1000 → 1100 | `aplica el margen mayorista…` |
| C2 | 1-3-4-5-6-8-9-11 | unitario, margen 20 → 1200 | `aplica el margen unitario…` |
| C3 | 1-3-4-7-8-9-11 | margen `'x'` (no finito) → 1000 | `usa margen 0 si el margen no es numérico` |
| C4 | 1-3-4-5-7-8-9-11 | margen -1 (finito y negativo) → 1000 | `con margen -1 el precio es 1000` |
| C5 | 1-3-4-5-6-8-10-11 | producto sin precio → 0 | `devuelve 0 si el producto no tiene precio` |

### Función 2: `toUsd(amount, currency, fx)`

```js
14 function toUsd(amount, currency, fx) {
15   if (currency === 'USD') return amount;                 // P1
16   if (currency === 'COP') return amount / fx.copPerUsd;  // P2
17   if (currency === 'VES') return amount / fx.vesPerUsd; // P3
18   throw new Error('Moneda no soportada en conversión: ' + currency);
19 }
```

```mermaid
flowchart TD
  N1{"N1: ¿USD? (P1)"} -->|sí| N2[N2: return amount]
  N1 -->|no| N3{"N3: ¿COP? (P2)"}
  N3 -->|sí| N4[N4: return amount / copPerUsd]
  N3 -->|no| N5{"N5: ¿VES? (P3)"}
  N5 -->|sí| N6[N6: return amount / vesPerUsd]
  N5 -->|no| N7[N7: throw Error]
  N2 --> N8([N8: salida])
  N4 --> N8
  N6 --> N8
  N7 --> N8
```

- N = 8. E = 10: 1-2, 1-3, 3-4, 3-5, 5-6, 5-7, 2-8, 4-8, 6-8 y 7-8.
- **V(G) = 10 − 8 + 2 = 4**.

| Camino | Recorrido | Caso | Prueba |
|---|---|---|---|
| C1 | 1-2-8 | 5 USD → 5 | `toUsd camino 1` |
| C2 | 1-3-4-8 | 8000 COP → 2 | `toUsd camino 2` |
| C3 | 1-3-5-6-8 | 80 VES → 2 | `toUsd camino 3` |
| C4 | 1-3-5-7-8 | EUR → error | `toUsd camino 4` |

### Cobertura de sentencias y ramas

Comando: `npx jest tests/unit/pricing --coverage --collectCoverageFrom=server/services/pricing.service.js`

| Archivo | Sentencias | Ramas | Funciones | Líneas |
|---|---|---|---|---|
| `pricing.service.js` | 100 % | 100 % | 100 % | 100 % |
