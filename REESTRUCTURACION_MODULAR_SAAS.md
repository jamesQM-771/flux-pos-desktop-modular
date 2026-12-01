# Reestructuracion Modular SaaS - Flux POS

## 1) Diagnostico del sistema actual

### Acoplamientos fuertes detectados
- Modelo de producto acoplado al nicho de pantallas (`product_type`, `compatible_models`, `quality`, `cost_usd/cost_cop`) en vez de un catalogo generico.
- Reglas de negocio dentro de rutas (`server/routes/*.js`) sin capa de servicios (ejemplo: `sales.js` calcula impuestos, cartera, stock y numeracion en el mismo handler).
- Configuracion de negocio centralizada en un objeto JSON (`config`) con claves fijas y sin versionado.
- Inventario mixto (campo `stock` en producto + movimientos), lo cual dificulta auditoria y reconciliacion.
- Facturacion electronica y normas fiscales embebidas por pais (antes DIAN, luego SENIAT), sin abstraccion de proveedor fiscal.
- Persistencia lowdb (JSON) funcional para desktop/small business, pero limitada para SaaS multiempresa concurrente.

### Cambios obligatorios (minimos para escalar)
- Separar dominio `Catalogo`, `Ventas`, `Inventario`, `Caja`, `Compras`, `CRM`, `Fiscal`, `Configuracion`.
- Introducir `tenant_id` (multiempresa) en tablas transaccionales.
- Pasar a inventario por movimientos como fuente de verdad.
- Soportar metodos de pago mixtos por transaccion.
- Parametrizar impuestos y comportamiento por empresa/region.
- Desacoplar facturacion electronica en modulo/proveedor.

---

## 2) Nueva arquitectura propuesta

### Estructura modular
- `core/` (autenticacion, usuarios, permisos, tenancy, auditoria, configuracion)
- `modules/catalog` (productos, categorias, atributos, variantes)
- `modules/sales` (cotizacion, orden, factura, devolucion)
- `modules/inventory` (kardex, ajustes, transferencias)
- `modules/purchase` (orden compra, recepcion, costos importacion)
- `modules/cash` (turnos, arqueo, movimientos)
- `modules/crm` (clientes, proveedores, creditos)
- `modules/fiscal` (impuestos, numeracion, integracion fiscal DIAN/SENIAT/SAT)
- `modules/reporting` (vistas agregadas + exportables)

### Separacion de responsabilidades (backend)
- `routes`: transporte HTTP, validacion basica, codigos de estado.
- `controllers`: orquestacion de casos de uso.
- `services`: reglas de negocio (sin HTTP).
- `repositories`: acceso a datos/queries.
- `domain`: entidades y value objects (dinero, impuesto, estado factura).

### Estructura sugerida
```txt
server/
  core/
    auth/
    tenancy/
    config/
  modules/
    sales/
      sales.controller.js
      sales.service.js
      sales.repository.js
      sales.routes.js
```

---

## 3) RediseÃ±o de base de datos (generico y modular)

### Tablas base multiempresa
```sql
CREATE TABLE tenants (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  country_code CHAR(2) NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'USD',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_users (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  user_id BIGINT NOT NULL,
  role_code VARCHAR(30) NOT NULL,
  UNIQUE (tenant_id, user_id)
);
```

### Catalogo generico + atributos dinamicos (EAV)
```sql
CREATE TABLE products (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  sku VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  category_id BIGINT,
  product_type VARCHAR(30) NOT NULL DEFAULT 'item', -- item/service
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, sku)
);

CREATE TABLE attributes (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  code VARCHAR(60) NOT NULL,
  name VARCHAR(100) NOT NULL,
  data_type VARCHAR(20) NOT NULL, -- text, number, bool, date, select
  UNIQUE (tenant_id, code)
);

CREATE TABLE product_attribute_values (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  product_id BIGINT NOT NULL REFERENCES products(id),
  attribute_id BIGINT NOT NULL REFERENCES attributes(id),
  value_text TEXT,
  value_number NUMERIC(18,6),
  value_bool BOOLEAN,
  UNIQUE (tenant_id, product_id, attribute_id)
);
```

### Variantes
```sql
CREATE TABLE product_variants (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  product_id BIGINT NOT NULL REFERENCES products(id),
  sku VARCHAR(80) NOT NULL,
  barcode VARCHAR(80),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, sku)
);
```

### Inventario por movimientos (kardex)
```sql
CREATE TABLE inventory_movements (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  warehouse_id BIGINT NOT NULL,
  product_variant_id BIGINT NOT NULL REFERENCES product_variants(id),
  movement_type VARCHAR(30) NOT NULL, -- purchase, sale, return, adjust
  qty NUMERIC(14,3) NOT NULL,
  unit_cost NUMERIC(14,4),
  reference_type VARCHAR(30),
  reference_id BIGINT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
```

### Pagos multiples por venta
```sql
CREATE TABLE sales (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  customer_id BIGINT,
  subtotal NUMERIC(14,2) NOT NULL,
  tax_total NUMERIC(14,2) NOT NULL,
  total NUMERIC(14,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'paid',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE sale_payments (
  id BIGSERIAL PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  payment_method VARCHAR(20) NOT NULL, -- cash, card, transfer, credit
  amount NUMERIC(14,2) NOT NULL,
  reference VARCHAR(120)
);
```

### Configuracion dinamica
```sql
CREATE TABLE settings (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  scope VARCHAR(30) NOT NULL, -- tax,pos,fiscal,ui,inventory
  key VARCHAR(80) NOT NULL,
  value_json JSONB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, scope, key)
);
```

---

## 4) Plan de migracion (sin perder datos)

### Orden recomendado (estricto)
1. Crear tablas nuevas paralelas (`*_new`) sin tocar las actuales.
2. Migrar catalogo actual (`products`) -> `products` + `product_variants`.
3. Migrar clientes/proveedores agregando `tenant_id`.
4. Migrar ventas/facturas y lineas.
5. Migrar inventario desde historial + stock inicial.
6. Activar doble escritura (old + new) por una version.
7. Validar reportes (totales y stock) con script de reconciliacion.
8. Cortar lectura al modelo nuevo.
9. Desactivar escritura vieja y archivar tablas legacy.

### SQL base de migracion (ejemplo)
```sql
-- 1) tenant por defecto
INSERT INTO tenants (id, name, country_code, currency_code)
VALUES (1, 'Default Tenant', 'VE', 'USD');

-- 2) productos legacy -> productos/variantes
INSERT INTO products (tenant_id, sku, name, product_type, active)
SELECT 1, p.sku, CONCAT(COALESCE(p.brand,''),' ',COALESCE(p.model,'')), 'item', (p.active = 1)
FROM products_legacy p;

INSERT INTO product_variants (tenant_id, product_id, sku, active)
SELECT 1, np.id, np.sku, TRUE
FROM products np;

-- 3) inventario inicial desde stock legacy
INSERT INTO inventory_movements (
  tenant_id, warehouse_id, product_variant_id, movement_type, qty, unit_cost, reference_type, reference_id
)
SELECT 1, 1, v.id, 'initial_balance', pl.stock, COALESCE(pl.cost_usd,0), 'migration', 1
FROM products_legacy pl
JOIN product_variants v ON v.sku = pl.sku AND v.tenant_id = 1;
```

---

## 5) Sistema de modulos activables

### Tabla de modulos
```sql
CREATE TABLE modules (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL, -- credits, restaurant, advanced_inventory
  name VARCHAR(120) NOT NULL,
  description TEXT
);

CREATE TABLE tenant_modules (
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  module_id BIGINT NOT NULL REFERENCES modules(id),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id, module_id)
);
```

### Reflejo en codigo
- Middleware `requireModule('credits')` en rutas.
- Menu frontend por capacidad (`/api/me/capabilities`).
- Servicios desacoplados por contrato (ejemplo `FiscalProvider`).

---

## 6) Configuracion dinamica que debe salir del codigo

- Impuestos: porcentaje, inclusivo/exclusivo, multiples tasas.
- Moneda y precision decimal.
- Reglas de numeracion (prefijos, secuencias por tipo doc).
- Flujo POS: permitir venta sin stock, redondeo, cambio maximo.
- Facturacion fiscal: proveedor, ambiente, credenciales.
- Politicas de credito: dias por defecto, tope, bloqueo por mora.

Ejemplo real:
```sql
INSERT INTO settings (tenant_id, scope, key, value_json)
VALUES
  (1, 'tax', 'default_vat', '{"rate":16,"enabled":true}'),
  (1, 'fiscal', 'provider', '{"name":"seniat","mode":"test"}'),
  (1, 'pos', 'allow_negative_stock', 'false');
```

---

## 7) Buenas practicas para mantener escalabilidad

- No usar campos especificos de un rubro en tablas nucleares.
- Reglas de negocio solo en `services`, nunca en rutas.
- Eventos de dominio para procesos transversales (venta creada -> descontar stock -> asiento caja).
- Versionado de API y migraciones idempotentes.
- Tests por modulo (unitarios + integracion por caso de uso).
- Feature flags por `tenant_modules`.

---

## 8) Resultado final esperado

- POS configurable por tipo de negocio (tecnologia, ropa, restaurante, servicios) sin rehacer codigo base.
- Nuevos modulos activables por cliente (SaaS plan-based).
- Soporte multiempresa real (aislamiento por tenant).
- Reportes consistentes gracias a inventario por movimientos.
- Motor fiscal desacoplado por pais/proveedor.
- Evolucion incremental: el sistema actual se mantiene operativo mientras migras por fases.

---

## Cambios inmediatos recomendados (primer sprint)

1. Introducir capa `services` en ventas y compras.
2. Crear `tenant_id` + `settings` + `modules` sin romper pantallas actuales.
3. Implementar doble escritura para ventas (legacy + nuevo modelo).
4. Activar reconciliacion diaria de stock y totales.

