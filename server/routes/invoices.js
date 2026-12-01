const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const { status, customer_id, from, to } = req.query;
  let invoices = db.get('invoices').value();
  if (status) invoices = invoices.filter(i => i.payment_status === status);
  if (customer_id) invoices = invoices.filter(i => i.customer_id === Number(customer_id));
  if (from) invoices = invoices.filter(i => i.invoice_date >= from);
  if (to) invoices = invoices.filter(i => i.invoice_date <= to + 'T23:59:59');
  invoices = invoices.sort((a,b) => (b.invoice_date||'').localeCompare(a.invoice_date||''));
  const customers = db.get('customers').value();
  const users = db.get('users').value();
  invoices = invoices.map(inv => ({
    ...inv,
    customer_code: String(inv.customer_id).padStart(5,'0'),
    customer_name: customers.find(c=>c.id===inv.customer_id)?.full_name || '',
    doc_type: customers.find(c=>c.id===inv.customer_id)?.doc_type || '',
    doc_number: customers.find(c=>c.id===inv.customer_id)?.doc_number || '',
    user_name: users.find(u=>u.id===inv.user_id)?.full_name || '',
  }));
  res.json({ success: true, invoices });
});

router.get('/:id', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const inv = db.get('invoices').find({ id: Number(req.params.id) }).value();
  if (!inv) return res.status(404).json({ success: false, error: 'No encontrada' });
  const customer = db.get('customers').find({ id: inv.customer_id }).value();
  const lines = db.get('invoice_lines').filter({ invoice_id: inv.id }).value();
  const products = db.get('products').value();
  const linesWithProduct = lines.map(l => ({ ...l, ...products.find(p=>p.id===l.product_id) }));
  res.json({ success: true, invoice: {
    ...inv,
    customer_code: String(inv.customer_id).padStart(5,'0'),
    customer_name: customer?.full_name,
    doc_type: customer?.doc_type,
    doc_number: customer?.doc_number,
    phone: customer?.phone,
    city: customer?.city
  }, lines: linesWithProduct });
});

router.patch('/:id/cancel', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const id = Number(req.params.id);
  const inv = db.get('invoices').find({ id }).value();
  if (!inv) return res.status(404).json({ success: false, error: 'No encontrada' });
  if (inv.payment_status === 'cancelled') return res.status(400).json({ success:false, error:'La factura ya está anulada' });
  db.get('invoices').find({ id }).assign({ payment_status: 'cancelled' }).write();
  res.json({ success: true });
});

module.exports = router;
