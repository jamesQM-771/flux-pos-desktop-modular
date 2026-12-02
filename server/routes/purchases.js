const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');
const { createBackup } = require('../services/backup-service');

function toNonNegativeNumber(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(label + ' no puede ser negativo');
  return n;
}

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const orders = db.get('purchase_orders').value();
  const suppliers = db.get('suppliers').value();
  res.json({
    success:true,
    orders:orders
      .map(o=>({
        ...o,
        supplier_name:suppliers.find(s=>s.id===o.supplier_id)?.name||'',
      }))
      .sort((a,b)=> (b.created_at||'').localeCompare(a.created_at||'')),
  });
});

router.get('/suppliers', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const suppliers = db.get('suppliers').filter({ active:1 }).value().sort((a,b)=> (a.name||'').localeCompare(b.name||''));
  res.json({ success:true, suppliers });
});

router.post('/suppliers', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  let { name, country='Colombia', currency='USD', warranty_months=6, contact='', email='', phone='', address='', payment_terms='', notes='' } = req.body;
  phone = String(phone || '').replace(/[^\d+]/g, '').trim();
  if (!name) return res.status(400).json({ success:false, error:'Nombre del proveedor requerido' });
  const exists = db.get('suppliers').find(s => (s.name||'').toLowerCase() === String(name).toLowerCase() && s.active===1).value();
  if (exists) return res.status(409).json({ success:false, error:'Proveedor ya existe' });
  let warranty = 0;
  try {
    warranty = toNonNegativeNumber(warranty_months, 'La garantía');
  } catch (e) {
    return res.status(400).json({ success:false, error:e.message });
  }
  const id = nextId(db, 'suppliers');
  const supplier = {
    id, name, country, currency, warranty_months:warranty,
    contact, email, phone, address, payment_terms, notes,
    active:1, created_at:new Date().toISOString(),
  };
  db.get('suppliers').push(supplier).write();
  res.status(201).json({ success:true, supplier });
});

router.put('/suppliers/:id', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const supplier = db.get('suppliers').find({ id }).value();
  if (!supplier) return res.status(404).json({ success:false, error:'Proveedor no encontrado' });
  const updates = { ...req.body };
  if (updates.warranty_months !== undefined) {
    try {
      updates.warranty_months = toNonNegativeNumber(updates.warranty_months, 'La garantía');
    } catch (e) {
      return res.status(400).json({ success:false, error:e.message });
    }
  }
  db.get('suppliers').find({ id }).assign(updates).write();
  res.json({ success:true, supplier: db.get('suppliers').find({ id }).value() });
});

router.delete('/suppliers/:id', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const supplier = db.get('suppliers').find({ id }).value();
  if (!supplier) return res.status(404).json({ success:false, error:'Proveedor no encontrado' });
  db.get('suppliers').find({ id }).assign({ active:0 }).write();
  res.json({ success:true });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const po = db.get('purchase_orders').find({ id:Number(req.params.id) }).value();
  if (!po) return res.status(404).json({ success:false, error:'No encontrada' });
  res.json({ success:true, order:po, lines:[] });
});

router.post('/', authenticate, authorize('admin','warehouse'), (req, res) => {
  const db = req.app.locals.db;
  const {
    supplier_id,
    shipping_method='',
    notes='',
    subtotal_usd=0,
    shipping_cost=0,
    customs_cost=0,
    other_costs=0,
    total_usd=0,
    exchange_rate=4200,
    tracking_number='',
    estimated_arrival='',
  } = req.body;
  if (!supplier_id) return res.status(400).json({ success:false, error:'Selecciona un proveedor' });
  const supplier = db.get('suppliers').find({ id:Number(supplier_id), active:1 }).value();
  if (!supplier) return res.status(404).json({ success:false, error:'Proveedor no encontrado' });
  try {
    const subtotal = toNonNegativeNumber(subtotal_usd, 'El subtotal');
    const ship = toNonNegativeNumber(shipping_cost, 'El costo de envío');
    const customs = toNonNegativeNumber(customs_cost, 'El costo de aduana');
    const others = toNonNegativeNumber(other_costs, 'Otros costos');
    const computedTotal = subtotal + ship + customs + others;
    const finalTotal = total_usd === undefined || total_usd === null || total_usd === '' ? computedTotal : toNonNegativeNumber(total_usd, 'El total');
    if (finalTotal <= 0) return res.status(400).json({ success:false, error:'El total de compra debe ser mayor a 0' });
    const rate = toNonNegativeNumber(exchange_rate, 'La tasa de cambio');
    if (rate <= 0) return res.status(400).json({ success:false, error:'La tasa de cambio debe ser mayor a 0' });
    const effective_rate = subtotal > 0 ? ((finalTotal * rate) / subtotal) : rate;

    const seq = db.get('purchase_orders').size().value()+1;
    const id = nextId(db,'purchases');
    const po_number = 'OC-'+new Date().getFullYear()+'-'+String(seq).padStart(4,'0');
    db.get('purchase_orders').push({
      id, po_number, supplier_id:Number(supplier_id), status:'draft',
      subtotal_usd:subtotal, shipping_cost:ship, customs_cost:customs, other_costs:others,
      total_usd:finalTotal, exchange_rate:rate, effective_rate,
      shipping_method, tracking_number, estimated_arrival, notes,
      created_at:new Date().toISOString(),
    }).write();
    try { createBackup(db); } catch (e) { console.warn('[Backup] No se pudo crear el respaldo:', e.message); }
    return res.status(201).json({ success:true, po_id:id });
  } catch (e) {
    return res.status(400).json({ success:false, error:e.message });
  }
});

module.exports = router;
