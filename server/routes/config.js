const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');

function isNonNegativeNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0;
}

router.get('/public', (req, res) => {
  const db = req.app.locals.db;
  const cfg = db.get('config').value();
  res.json({ 
    success: true, 
    config: {
      company_name: cfg.company_name || '',
      pos_name: cfg.pos_name || '',
      logo: cfg.logo || '',
      developer: cfg.developer || '',
      support_email: cfg.support_email || '',
      support_phone: cfg.support_phone || '',
      website: cfg.website || '',
    }
  });
});

router.get('/', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const config = { ...db.get('config').value() };
  if (req.user.role !== 'admin') { delete config.dian_technical_key; delete config.dian_software_id; }
  res.json({ success:true, config });
});

router.put('/', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const current = db.get('config').value();
  const payload = { ...req.body };

  const currency = String(payload.currency || current.currency || 'COP').toUpperCase();
  if (!['USD', 'COP', 'VES'].includes(currency)) {
    return res.status(400).json({ success:false, error:'Moneda inválida. Use USD, COP o VES' });
  }
  payload.currency = currency;

  if (payload.iva_rate !== undefined && !isNonNegativeNumber(payload.iva_rate)) {
    return res.status(400).json({ success:false, error:'IVA inválido' });
  }
  if (payload.min_stock_alert !== undefined && !isNonNegativeNumber(payload.min_stock_alert)) {
    return res.status(400).json({ success:false, error:'Stock mínimo inválido' });
  }
  if (payload.margin_unitario !== undefined && !isNonNegativeNumber(payload.margin_unitario)) {
    return res.status(400).json({ success:false, error:'Margen unitario inválido' });
  }
  if (payload.margin_mayorista !== undefined && !isNonNegativeNumber(payload.margin_mayorista)) {
    return res.status(400).json({ success:false, error:'Margen mayorista inválido' });
  }

  const taxAuthority = String(payload.tax_authority || current.tax_authority || 'DIAN').toUpperCase();
  if (!['DIAN', 'SENIAT', 'OTRA'].includes(taxAuthority)) {
    return res.status(400).json({ success:false, error:'Entidad tributaria inválida' });
  }
  payload.tax_authority = taxAuthority;
  if (taxAuthority !== 'OTRA') payload.tax_authority_custom = '';

  db.set('config', { ...current, ...payload }).write();
  res.json({ success:true, message:'Configuracion actualizada' });
});

module.exports = router;
