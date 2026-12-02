# Plan de pruebas — Flux POS Modular

Formato basado en IEEE 829 / ISO/IEC/IEEE 29119-3. Cubre los ítems D1, D2, D3 y D4 del examen.

| Campo | Valor |
|---|---|
| Identificador | PP-FLUXPOS-01 |
| Versión del producto | 1.0.1 (rama `develop`) |
| Responsables | James Quintero Mosquera, Julian Daniel Erazo Garzon, Karen Julieth Mendez Diaz |
| Normas de calidad | ISO/IEC 25010: adecuación funcional, fiabilidad, seguridad y mantenibilidad |

## 1. Alcance

**Qué se prueba (dentro del alcance)**

| Módulo | Archivo | Requisito funcional |
|---|---|---|
| Servicio de precios y monedas | `server/services/pricing.service.js` | RF-03 Ventas |
| Guardado seguro de la BD | `database/safe-file-sync.js`, `database/migrate.js` | RNF Confiabilidad |
| Autenticación y roles | `server/middleware/auth.js`, `server/routes/auth.js`, `users.js` | RF-01 Autenticación, RF-11 Usuarios, RNF Seguridad |
| Ventas | `server/routes/sales.js` | RF-03 Ventas |
| Clientes | `server/routes/customers.js` | RF-05 Clientes |
| Caja (apertura, movimientos, cierre, informe X) | `server/routes/cashier.js` | RF-09 Caja |
| Inventario y kardex | `server/routes/products.js` | RF-02 Inventario |
| Facturas | `server/routes/invoices.js` | RF-04 Facturas |
| Configuración | `server/routes/config.js` | RF-12 Configuración |

**Qué no se prueba (fuera del alcance) y por qué**

| Módulo | Motivo | Cómo se mitiga |
|---|---|---|
| `routes/backups.js`, `services/backup-service.js` | Dependen del sistema de archivos del cliente y de rutas de Windows | En las pruebas se reemplazan por un mock. Se verifican a mano al instalar |
| `routes/dian.js` | Integración externa con la DIAN, todavía en ambiente de pruebas | Fuera de la versión evaluada |
| `routes/reports.js`, `cxc.js`, `purchases.js`, `returns.js` | Prioridad media o baja según la tabla de priorización (sección 6) | Siguiente iteración. Son los primeros candidatos a nuevas pruebas |
| `public/index.html` (interfaz) | Interfaz sin framework, sin pruebas automáticas de UI | Guion manual de aceptación (`casos-aceptacion-y-trazabilidad.md`) |
| `electron/main.js` | Shell de escritorio, solo abre una ventana | Prueba de humo manual al empaquetar |

## 2. Enfoque

| Nivel | Técnica | Herramienta | Carpeta |
|---|---|---|---|
| Unitario | Caja negra (partición de equivalencia, valores límite) y caja blanca (camino básico) | Jest 29 (familia xUnit: `describe`/`test`, `beforeEach`/`afterEach`, aserciones `expect`) | `tests/unit/` |
| Integración | Bottom-up, con dobles de prueba (fake, mock, stub, spy) | Jest + supertest | `tests/integration/` |
| Sistema / aceptación | Escenarios derivados de los RF, sobre la API completa | Jest + supertest | `tests/system/` |
| Regresión | Toda la suite en cada push y pull request | GitHub Actions | `.github/workflows/ci.yml` |
| Estático | Estándar de codificación y complejidad ciclomática | ESLint 9 | `eslint.config.js` |

Jest es el framework xUnit del ecosistema Node.js. Cumple el mismo papel que JUnit, NUnit o pytest: organiza las pruebas en suites y casos, tiene fixtures de preparación y limpieza, y reporta los resultados.

**Estrategia de integración: bottom-up.** Los módulos de más abajo (`pricing.service`, `SafeFileSync`) ya estaban probados de forma unitaria. Sobre ellos se integran el middleware de autenticación, las rutas y la base de datos. Se eligió así porque:

1. Los módulos de bajo nivel ya existían y eran estables. No hizo falta escribir *stubs* de módulos superiores, como pide la estrategia top-down.
2. Los defectos de cálculo (precios, IVA, monedas) se aíslan antes de llegar a la ruta de ventas.
3. `createApp(db)` permite inyectar una BD en memoria, así que el nivel superior se prueba completo sin disco.

## 3. Recursos

| Recurso | Detalle |
|---|---|
| Personas | 3 integrantes: diseño de casos, implementación y revisión |
| Hardware | Equipos personales con Windows 10/11 y el runner `ubuntu-latest` de GitHub Actions |
| Software | Node.js 20, Jest 29, supertest 7, ESLint 9 y gitleaks |
| Datos | BD en memoria con datos mínimos (`tests/helpers/test-app.js`). Nunca se usa la BD de un cliente |

## 4. Cronograma

| Semana | Actividad | Entregable |
|---|---|---|
| 1 | Estándar de codificación, linter y línea base | `eslint.config.js`, `docs/evidencias/B1-eslint-linea-base.txt` |
| 1 | TDD del servicio de precios | `docs/evidencias/tdd/precios-*.txt` |
| 2 | TDD del guardado seguro (incidente del 23/11) | `docs/evidencias/tdd/guardado-*.txt` |
| 2 | Pruebas de integración y de seguridad | `tests/integration/` |
| 3 | Pruebas de sistema, pipeline de CI e informe | `tests/system/`, `.github/workflows/ci.yml` |

## 5. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Corte de luz que corrompe la BD del cliente (ya ocurrió el 23/11) | Media | Alto | Guardado atómico (`SafeFileSync`) con sus pruebas |
| Cálculos de precio o IVA erróneos | Media | Alto | 35 pruebas unitarias del servicio de precios, con 100 % de ramas |
| Acceso indebido por un token forjado | Baja | Alto | Secreto JWT fuera del código y prueba de regresión DEF-05 |
| Pruebas que dependen del orden o del disco | Media | Medio | BD fake nueva en cada prueba (`beforeEach`) |
| Integrantes sin acceso al repositorio | Media | Medio | Invitación de colaboradores en GitHub |

## 6. Estimación y priorización (D2)

Criterio: **prioridad = riesgo × criticidad × frecuencia de uso**, cada factor de 1 a 3. Las prioridades de 18 a 27 son altas, de 8 a 12 medias y por debajo de 8 bajas.

| Caso / grupo | Riesgo | Criticidad | Frecuencia | Prioridad | Horas estimadas | Horas reales |
|---|---|---|---|---|---|---|
| Precios, IVA y monedas (unitarias) | 3 | 3 | 3 | **27 Alta** | 4 | _por registrar_ |
| Venta completa caja → factura → kardex | 3 | 3 | 3 | **27 Alta** | 3 | _por registrar_ |
| Guardado atómico de la BD | 3 | 3 | 3 | **27 Alta** | 3 | _por registrar_ |
| Autenticación, roles y secreto JWT | 2 | 3 | 3 | **18 Alta** | 2 | _por registrar_ |
| Apertura, movimientos y cierre de caja | 2 | 3 | 3 | **18 Alta** | 2 | _por registrar_ |
| Clientes (alta, edición, duplicados) | 2 | 2 | 3 | **12 Media** | 1 | _por registrar_ |
| Inventario y ajustes de stock | 2 | 2 | 2 | **8 Media** | 1 | _por registrar_ |
| Configuración (IVA, moneda) | 2 | 2 | 1 | **4 Baja** | 0,5 | _por registrar_ |
| Reportes, CxC, compras, devoluciones | 2 | 2 | 1 | **4 Baja** | (siguiente iteración) | — |
| **Total** | | | | | **16,5 h** | |

## 7. Criterios de entrada y de salida

**Entrada:** el código compila sin errores de ESLint, existe la rama `feature/*` y los requisitos del módulo están identificados (RF-xx).

**Salida (cuándo dejar de probar):** se deja de probar cuando se cumplen a la vez los cuatro umbrales de la tabla de métricas.

## 8. Métricas y criterios de salida (D3)

| Métrica | Fórmula | Umbral | Valor obtenido | ¿Cumple? |
|---|---|---|---|---|
| Cobertura de líneas | líneas ejecutadas / líneas del alcance | ≥ 70 % (meta 80 %) | 82,2 % | Sí |
| Cobertura de ramas de `pricing.service` | ramas ejecutadas / ramas | ≥ 80 % | 100 % | Sí |
| Tasa de aprobación | pruebas aprobadas / pruebas ejecutadas | 100 % | 70 / 70 = 100 % | Sí |
| Defectos críticos abiertos | conteo | 0 | 0 (DEF-10 es de severidad media) | Sí |
| Densidad de defectos | defectos hallados / KLOC del alcance | informativo | 10 / 1,52 KLOC ≈ 6,6 defectos por KLOC | — |

**Conclusión:** la suite cumple los cuatro criterios de salida para el alcance definido. Las pruebas se detienen en esta iteración por tres razones:

- Los módulos de prioridad alta tienen más del 80 % de líneas cubiertas.
- No quedan defectos críticos abiertos.
- Las últimas ejecuciones ya no encontraron defectos nuevos en los módulos de prioridad alta.

Los de prioridad baja (reportes, CxC, compras y devoluciones) pasan al plan de la siguiente iteración. El defecto DEF-10, que sigue abierto, entra en ese plan.

## 9. Qué se automatiza y qué queda manual (D4)

| Criterio | Pruebas automáticas (Jest + supertest) | Pruebas manuales (guion formal) | UI automatizada (Cypress o Selenium) |
|---|---|---|---|
| Costo inicial | Bajo: se reutiliza Jest y supertest pesa 1 MB | Nulo | Alto: navegador y selectores sobre un HTML sin framework |
| Mantenimiento | Bajo: la API es estable | Alto: se repite en cada versión | Alto: la UI cambia a menudo |
| Retorno | Alto: corre en cada push en unos 20 s | Bajo | Medio |
| Velocidad de retroalimentación | Segundos | Horas | Minutos |
| Decisión | **Se automatiza:** lógica de negocio, API, seguridad y regresión | **Queda manual:** impresión térmica, instalador NSIS y aspecto visual | **Se descarta** en esta iteración por la relación entre costo y retorno |

Herramientas elegidas: **Jest** (ya era el ecosistema del proyecto y no requiere configuración extra), **supertest** (prueba Express sin abrir puertos), **ESLint** (la guía de estilo oficial de JavaScript), **gitleaks** (escaneo de secretos gratuito en GitHub Actions) y **GitHub Actions** (el repositorio ya está en GitHub y es gratis para repositorios privados pequeños).
