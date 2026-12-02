# Informe de integración continua y arquitectura (D5, D6, D7)

## Diagrama de componentes de Flux POS

```mermaid
flowchart LR
  subgraph Escritorio["Electron 28 (electron/main.js)"]
    UI["Interfaz<br/>public/index.html<br/>(HTML + JS sin framework)"]
  end
  subgraph API["Servidor Express 4 — createApp(db)<br/>server/app.js · puerto 3001"]
    MW["Middleware auth<br/>authenticate · authorize<br/>ROLES · JWT_SECRET"]
    R["14 rutas /api/*<br/>sales · cashier · products<br/>customers · invoices · users<br/>config · cxc · purchases<br/>returns · reports · dian · backups"]
    PS["pricing.service<br/>monedas · precios · IVA"]
    BS["backup-service<br/>respaldos"]
  end
  subgraph Datos["Persistencia"]
    DB["LowDB + SafeFileSync<br/>guardado atómico"]
    F[("database/fluxpos.json")]
  end
  UI -- "fetch /api/* + JWT" --> MW --> R
  R --> PS
  R --> BS
  R -- "app.locals.db" --> DB --> F
  BS --> F
```

Las rutas dependen de la BD que recibe `createApp(db)`. Por eso las pruebas de integración y de sistema sustituyen `DB` y `F` por una BD en memoria (fake) y `backup-service` por un mock o un stub.

## D5 — Flujo del pipeline

Archivo versionado: `.github/workflows/ci.yml`. Se dispara con cada push a `main`, `develop` o `feature/**` y con cada pull request hacia `main` o `develop`.

```mermaid
flowchart LR
  P["push / pull request"] --> C["Checkout<br/>historial completo"]
  C --> N["Node.js 20<br/>caché de npm"]
  N --> I["1. Instalación<br/>npm ci"]
  I --> L["2. Análisis estático<br/>ESLint (B1, B2)"]
  L --> S["3. Escaneo de secretos<br/>gitleaks"]
  S --> T["4. Pruebas + cobertura<br/>jest --coverage --ci<br/>70 pruebas"]
  T --> G{"¿Líneas ≥ 70 %?"}
  G -- sí --> OK["Build en verde"]
  G -- no --> KO["Build en rojo<br/>se bloquea el merge"]
  T --> A["5. Artefacto<br/>reporte de cobertura"]
```

Cualquier etapa que falle detiene el pipeline: un error de ESLint, un secreto en el historial, una prueba fallida o una cobertura de líneas por debajo del umbral (`coverageThreshold` en `package.json`).

## D6 — Ejecuciones y retroalimentación

Las ejecuciones están en la pestaña *Actions* del repositorio: https://github.com/jamesQM-771/flux-pos-desktop-modular/actions

| # | Rama | Commit | Qué se probó | Resultado | Enlace |
|---|---|---|---|---|---|
| 1 | `develop` | `669b3cb` | Primera ejecución con toda la suite | Éxito | [run 46968329914](https://github.com/jamesQM-771/flux-pos-desktop-modular/actions/runs/46968329914) |
| 2 | `develop` | `b7415f5` | Merge de la documentación de codificación | Éxito | [run 46968641993](https://github.com/jamesQM-771/flux-pos-desktop-modular/actions/runs/46968641993) |
| 3 | `feature/ci-fallo-provocado` | `17763f7` | **Fallo provocado:** umbral de cobertura subido a 90 % (la suite cubre 82 %) | **Falla** en la etapa 4 | [run 46968642506](https://github.com/jamesQM-771/flux-pos-desktop-modular/actions/runs/46968642506) |
| 4 | `feature/ci-fallo-provocado` | `5480530` | Corrección: umbral restaurado a 70 % | Éxito | [run 46968911205](https://github.com/jamesQM-771/flux-pos-desktop-modular/actions/runs/46968911205) |

El fallo provocado demuestra el criterio de D6: **el build falla si la cobertura cae bajo el umbral**. Jest termina con código de salida 1 y GitHub marca el commit en rojo.

## D7 — Herramientas, beneficios y desafíos

**Herramientas:** GitHub Actions (runner `ubuntu-latest`), Node.js 20, ESLint 9, gitleaks, Jest 29 con cobertura de Istanbul y supertest.

**Beneficios que observamos**

1. **Regresión automática.** Las 70 pruebas corren en cada push en menos de un minuto. Antes, la única verificación era abrir la app y vender a mano.
2. **Los defectos ya corregidos no vuelven.** DEF-04 a DEF-07 tienen una prueba que los reproduce. Si alguien reintroduce el secreto JWT en el código, fallan la prueba y gitleaks.
3. **Mismo criterio para los tres integrantes.** El estilo y la cobertura mínima los revisa el pipeline, no la opinión de quien revisa.
4. **Evidencia trazable.** Cada ejecución queda enlazada a su commit y guarda el reporte de cobertura como artefacto.

**Desafíos (reflexión crítica)**

1. **La app no estaba hecha para probarse.** El servidor abría el puerto y la BD real al importarse (DEF-09). Hubo que extraer `createApp(db)` antes de escribir la primera prueba de integración.
2. **Electron en el runner.** `npm ci` descargaba el binario de Electron (unos 100 MB) sin usarlo. Se evita con `ELECTRON_SKIP_BINARY_DOWNLOAD=1`.
3. **La cobertura depende del alcance.** El 82 % se mide sobre los módulos del alcance del plan (`collectCoverageFrom`), no sobre todo el repositorio. Medir todo bajaría el número sin mejorar la calidad. Lo correcto es ampliar el alcance a medida que se prueben los módulos de prioridad baja.
4. **Advertencias de complejidad.** ESLint reporta 21 funciones con V(G) mayor de 10 como advertencia y no como error. Volverlas error hoy rompería el build. El plan es convertir la regla en error cuando se refactorice `POST /api/sales`.
5. **Sin pruebas de interfaz.** La impresión térmica y el instalador NSIS siguen siendo manuales (plan, sección 9). Un siguiente paso sería un job en `windows-latest` que construya el instalador.
