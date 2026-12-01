const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { nextId } = require('../../database/migrate');

function nonNegativeNumber(value, fieldLabel) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(fieldLabel + ' no puede ser negativo');
  return n;
}

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { search, type, code, doc_number, name, nit } = req.query;
  let customers = db.get('customers').filter({active:1}).value();
  if (search) { 
    const s=search.toLowerCase();
    customers = customers.filter(c=>{
      const nameMatch = (c.full_name||'').toLowerCase().includes(s);
      const docMatch = (c.doc_number||'').includes(s);
      const phoneMatch = (c.phone||'').includes(s);
      const tradeMatch = (c.trade_name||'').toLowerCase().includes(s);
      const idMatch = String(c.id).includes(s);
      return nameMatch || docMatch || phoneMatch || tradeMatch || idMatch;
    }); 
  }
  if (type) { customers = customers.filter(c => c.doc_type === type); }
  if (code) {
    const codeStr = String(code).trim();
    customers = customers.filter(c => String(c.id) === codeStr || String(c.id).padStart(5,'0') === codeStr);
  }
  if (doc_number) {
    const d = String(doc_number).trim().toLowerCase();
    customers = customers.filter(c => (c.doc_number||'').toLowerCase().includes(d));
  }
  if (name) {
    const n = String(name).trim().toLowerCase();
    customers = customers.filter(c =>
      (c.full_name||'').toLowerCase().includes(n) ||
      (c.trade_name||'').toLowerCase().includes(n)
    );
  }
  if (nit) {
    const n = String(nit).trim().toLowerCase();
    customers = customers.filter(c => (c.doc_type === 'NIT') && (c.doc_number||'').toLowerCase().includes(n));
  }
  const invoices = db.get('invoices').value();
  const ars = db.get('accounts_receivable').value();
  customers = customers.map(c => ({
    ...c,
    total_invoices: invoices.filter(i=>i.customer_id===c.id&&i.payment_status!=='cancelled').length,
    total_purchased: invoices.filter(i=>i.customer_id===c.id&&i.payment_status!=='cancelled').reduce((s,i)=>s+Number(i.total||0),0),
    pending_balance: ars.filter(a=>a.customer_id===c.id&&!['paid','written_off'].includes(a.status)).reduce((s,a)=>s+a.balance,0),
  }));
  res.json({ success: true, customers });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const c = db.get('customers').find({ id: Number(req.params.id) }).value();
  if (!c) return res.status(404).json({ success: false, error: 'No encontrado' });
  const invoices = db.get('invoices').filter({ customer_id: c.id }).sortBy('invoice_date').reverse().take(20).value();
  const ar = db.get('accounts_receivable').filter({ customer_id: c.id }).value().filter(a=>!['paid','written_off'].includes(a.status));
  res.json({ success: true, customer: c, invoices, accounts_receivable: ar });
});

router.post('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { doc_type='CC', doc_number, full_name, trade_name, phone, email, address, city, tax_regime='simplificado', client_type='unitario', credit_limit=0, credit_days=0, notes } = req.body;
  if (!doc_number||!full_name) return res.status(400).json({ success: false, error: 'doc_number y full_name requeridos' });
  if (db.get('customers').find({ doc_number }).value()) return res.status(409).json({ success: false, error: 'Cliente con ese documento ya existe' });
  try {
    const safeCreditLimit = nonNegativeNumber(credit_limit, 'El límite de crédito');
    const safeCreditDays = nonNegativeNumber(credit_days, 'Los días de crédito');
    const id = nextId(db, 'customers');
    const customer = { 
      id, doc_type, doc_number, full_name, trade_name: trade_name || '', phone: phone || '', 
      email: email || '', address: address || '', city: city || '', 
      tax_regime, client_type, credit_limit: safeCreditLimit, credit_days: safeCreditDays, notes: notes || '',
      active:1, created_at:new Date().toISOString(), updated_at:new Date().toISOString() 
    };
    db.get('customers').push(customer).write();
    return res.status(201).json({ success: true, customer });
  } catch (e) {
    return res.status(400).json({ success: false, error: e.message });
  }
});

router.put('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const existing = db.get('customers').find({ id }).value();
  if (!existing) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
  const { doc_type, doc_number, full_name, trade_name, phone, email, address, city, tax_regime, client_type, credit_limit, credit_days, notes } = req.body;
  try {
    const updates = {
    ...(doc_type !== undefined && { doc_type }),
    ...(doc_number !== undefined && { doc_number }),
    ...(full_name !== undefined && { full_name }),
    ...(trade_name !== undefined && { trade_name }),
    ...(phone !== undefined && { phone }),
    ...(email !== undefined && { email }),
    ...(address !== undefined && { address }),
    ...(city !== undefined && { city }),
    ...(tax_regime !== undefined && { tax_regime }),
    ...(client_type !== undefined && { client_type }),
    ...(credit_limit !== undefined && { credit_limit: nonNegativeNumber(credit_limit, 'El límite de crédito') }),
    ...(credit_days !== undefined && { credit_days: nonNegativeNumber(credit_days, 'Los días de crédito') }),
    ...(notes !== undefined && { notes }),
    updated_at: new Date().toISOString()
  };
    db.get('customers').find({ id }).assign(updates).write();
    return res.json({ success: true, customer: db.get('customers').find({ id }).value() });
  } catch (e) {
    return res.status(400).json({ success: false, error: e.message });
  }
});

router.delete('/:id', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  db.get('customers').find({ id: Number(req.params.id) }).assign({ active: 0 }).write();
  res.json({ success: true });
});

module.exports = router;
