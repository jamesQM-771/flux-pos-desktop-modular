# Lista de chequeo diligenciada — Flux POS Modular

Repositorio: https://github.com/jamesQM-771/flux-pos-desktop-modular (rama `develop`, versión evaluada con el tag `v1.0-evaluada`).
Estado: **C** = Cumple, **P** = Parcial, **N** = No cumple.

## Codificación y mantenimiento

| Ítem | Qué se verificó | Evidencia en el repositorio | Estado |
|---|---|---|---|
| B1 | ESLint 9 con reglas recomendadas, `eqeqeq`, `no-var` y límites de complejidad. 0 errores | `eslint.config.js`, `docs/codificacion-y-pruebas/evidencias/B1-eslint-linea-base.txt` (11 errores iniciales), commit `8360b00` (0 errores), etapa 2 del CI | C |
| B2 | Complejidad ciclomática ≤ 10 en el código nuevo. Las 21 funciones heredadas que la superan están explicadas | `docs/codificacion-y-pruebas/evidencias/B2-complejidad.txt`, `docs/codificacion-y-pruebas/pruebas/codificacion-solid-y-defensiva.md` § B2 | C |
| B3 | Responsabilidad única, inversión de dependencias y abierto/cerrado, con fragmentos comentados | `docs/codificacion-y-pruebas/pruebas/codificacion-solid-y-defensiva.md` § B3, `server/app.js`, `server/services/pricing.service.js`, `database/safe-file-sync.js` | C |
| B4 | 19 entradas validadas con su regla y su respuesta, secreto JWT fuera del código y escaneo con gitleaks | `docs/codificacion-y-pruebas/pruebas/codificacion-solid-y-defensiva.md` § B4, `.github/workflows/ci.yml` (etapa 3), commits `7fcee78` → `918e30b` | C |
| B5 | TDD en 2 funcionalidades: servicio de precios y guardado atómico de la BD | Precios: `0a52639` (rojo) → `5fa1934` (verde) → `a9eff04` (refactor). Guardado: `619ddc2` → `1e4036c` → `00f3eee`. `docs/codificacion-y-pruebas/evidencias/tdd/` | C |
| B6 | 45 commits en el historial con Conventional Commits, ramas `main`, `develop` y 11 `feature/*`, y commits de los 2 integrantes (James y Karen) | `docs/codificacion-y-pruebas/evidencias/B6-historial-git.txt` | C |
| B7 | 10 defectos clasificados (correctivo, adaptativo, perfectivo y preventivo) y 1 cambio evolutivo (guardado atómico) con su trazabilidad | `docs/codificacion-y-pruebas/pruebas/casos-aceptacion-y-trazabilidad.md` § B7 | C |

## Pruebas de software con xUnit

| Ítem | Qué se verificó | Evidencia en el repositorio | Estado |
|---|---|---|---|
| C1 | Jest 29: 40 pruebas unitarias independientes con Arrange-Act-Assert (70 en total: 40 unitarias, 18 de integración y 12 de sistema) | `tests/unit/`, `docs/codificacion-y-pruebas/evidencias/C6-cobertura.txt` | C |
| C2 | Partición de equivalencia y valores límite sobre 4 funciones | `docs/codificacion-y-pruebas/pruebas/tecnicas-caja-negra-blanca.md` § C2, `tests/unit/pricing.service.test.js`, `tests/integration/seguridad.integration.test.js` | C |
| C3 | Grafo de flujo y V(G) de `computeUnitPrice` y `toUsd`, casos del camino básico y 100 % de ramas en `pricing.service` | `docs/codificacion-y-pruebas/pruebas/tecnicas-caja-negra-blanca.md` § C3, commit `2693099` | C |
| C4 | Integración bottom-up justificada, con 18 pruebas entre módulos | `docs/codificacion-y-pruebas/pruebas/plan-de-pruebas.md` § 2, `tests/integration/` | C |
| C4 | Dobles de prueba: fake (BD en memoria), mock (respaldo), stub (respaldo que falla) y spy (log), cada uno justificado | `tests/helpers/test-app.js` y la cabecera de `tests/integration/flujo-venta.integration.test.js` (líneas 5-9, justificación de cada doble) | C |
| C5 | 12 escenarios de aceptación de 7 RF con precondiciones, pasos, resultado esperado y resultado obtenido, más 1 guion manual | `docs/codificacion-y-pruebas/pruebas/casos-aceptacion-y-trazabilidad.md` § C5, `tests/system/escenarios-rf.system.test.js` | C |
| C6 | Cobertura de líneas del 82,2 % (meta: 80 %) y análisis de lo no cubierto | `docs/codificacion-y-pruebas/evidencias/C6-cobertura.txt`, artefacto `cobertura` del CI | C |
| C7 | Matriz RF ↔ casos ↔ resultado y 7 defectos hallados, corregidos y re-probados (DEF-01 a DEF-07) | `docs/codificacion-y-pruebas/pruebas/casos-aceptacion-y-trazabilidad.md` § C7, `docs/codificacion-y-pruebas/evidencias/C7-*.txt` | C |

## Proceso de pruebas e integración continua

| Ítem | Qué se verificó | Evidencia en el repositorio | Estado |
|---|---|---|---|
| D1 | Plan IEEE 829 con alcance, qué se prueba y qué no, enfoque, recursos, cronograma, riesgos y criterios de entrada y salida | `docs/codificacion-y-pruebas/pruebas/plan-de-pruebas.md` | C |
| D2 | Priorización por riesgo × criticidad × frecuencia: 16,5 horas estimadas y 16,5 reales | `docs/codificacion-y-pruebas/pruebas/plan-de-pruebas.md` § 6 | C |
| D3 | Cobertura, tasa de aprobación, defectos críticos y densidad de defectos, con la decisión de hasta cuándo probar | `docs/codificacion-y-pruebas/pruebas/plan-de-pruebas.md` § 8 | C |
| D4 | Cuadro comparativo de automatización (costo, mantenimiento y retorno) y selección de herramientas | `docs/codificacion-y-pruebas/pruebas/plan-de-pruebas.md` § 9 | C |
| D5 | GitHub Actions disparado por push y PR, con instalación, ESLint, gitleaks, pruebas y cobertura | `.github/workflows/ci.yml`, run 46968329914 en verde | C |
| D6 | 5 ejecuciones, entre ellas un fallo provocado por cobertura bajo el umbral (`17763f7`) y su corrección (`5480530`) | `docs/codificacion-y-pruebas/evidencias/D6-ejecuciones-ci.txt`, `docs/codificacion-y-pruebas/pruebas/informe-ci-y-arquitectura.md` § D6 | C |
| D7 | Diagrama del flujo, herramientas, 4 beneficios y 5 desafíos | `docs/codificacion-y-pruebas/pruebas/informe-ci-y-arquitectura.md` § D7 | C |

## Requisitos generales

| Requisito | Evidencia | Estado |
|---|---|---|
| Repositorio accesible con commits de todos los integrantes | `docs/codificacion-y-pruebas/evidencias/B6-historial-git.txt` | C |
| Pipeline CI versionado | `.github/workflows/ci.yml` | C |
| Diagrama de componentes o UML | `docs/codificacion-y-pruebas/pruebas/informe-ci-y-arquitectura.md` (diagrama de componentes) | C |

## Conteo por bloque

| Bloque | C | P | N |
|---|---|---|---|
| B. Codificación y mantenimiento | 7 | 0 | 0 |
| C. Pruebas xUnit | 8 | 0 | 0 |
| D. Proceso y CI | 7 | 0 | 0 |
| **Total** | **22** | **0** | **0** |
