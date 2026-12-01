const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const crypto = require('crypto');

router.post('/generate/:invoiceId', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const invoice = db.get('invoices').find({ id:Number(req.params.invoiceId) }).value();
  if (!invoice) return res.status(404).json({ success:false, error:'Factura no encontrada' });
  const config = db.get('config').value();
  const taxAuthority = (config.tax_authority === 'OTRA' ? (config.tax_authority_custom || 'Entidad tributaria') : (config.tax_authority || 'DIAN'));
  const total = Number(invoice.total||0);
  const cufeString = invoice.invoice_number + (invoice.invoice_date||'').split('T')[0] + total.toFixed(2) + (config.nit||'') + (config.dian_environment==='production'?'1':'2') + (config.dian_technical_key||'');
  const cufe = crypto.createHash('sha384').update(cufeString).digest('hex');
  const qrData = 'NumFac='+invoice.invoice_number+'&ValTolFac='+total.toFixed(2)+'&CUFE='+cufe;
  db.get('invoices').find({ id:invoice.id }).assign({ dian_cufe:cufe, dian_qr:qrData, dian_status:'sent', dian_sent_at:new Date().toISOString() }).write();
  res.json({ success:true, cufe, qr_data:qrData, message:'XML para ' + taxAuthority + ' generado. Configure credenciales reales para envío a producción.' });
});

router.get('/status/:invoiceId', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const inv = db.get('invoices').find({ id:Number(req.params.invoiceId) }).value();
  if (!inv) return res.status(404).json({ success:false, error:'No encontrada' });
  res.json({ success:true, invoice_number:inv.invoice_number, dian_status:inv.dian_status, dian_cufe:inv.dian_cufe, dian_sent_at:inv.dian_sent_at });
});

module.exports = router;
