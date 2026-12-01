const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { authenticate, authorize } = require('../middleware/auth');
const {
  DB_PATH,
  resolveBackupDir,
  listBackups,
  ejecutarBackup,
  limpiarBackupsViejos,
} = require('../services/backup-service');

const TABLE_KEYS = [
  'users', 'customers', 'suppliers', 'products',
  'invoices', 'invoice_lines', 'accounts_receivable', 'ar_payments',
  'purchase_orders', 'returns', 'cash_turns', 'cash_movements', 'stock_movements',
];

function normalizeRestoredState(rawState) {
  const warnings = [];
  const state = rawState && typeof rawState === 'object' ? { ...rawState } : {};

  TABLE_KEYS.forEach((k) => {
    if (!Array.isArray(state[k])) {
      state[k] = [];
      warnings.push(`Se creó la colección faltante: ${k}`);
    }
  });

  if (!state.config || typeof state.config !== 'object' || Array.isArray(state.config)) {
    state.config = {};
    warnings.push('Se creó objeto config faltante');
  }

  state.config = {
    company_name: state.config.company_name || 'Mi Negocio',
    pos_name: state.config.pos_name || 'Flux POS MODULAR',
    iva_rate: state.config.iva_rate ?? '19',
    iva_enabled: state.config.iva_enabled !== false,
    currency: state.config.currency || 'COP',
    tax_authority: state.config.tax_authority || 'DIAN',
    tax_authority_custom: state.config.tax_authority_custom || '',
    backup_dir: state.config.backup_dir || '',
    backup_enabled: state.config.backup_enabled !== false,
    backup_trigger: state.config.backup_trigger || 'on_sale',
    backup_retention_days: Number.isFinite(Number(state.config.backup_retention_days))
      ? Number(state.config.backup_retention_days)
      : 30,
    margin_default: state.config.margin_default ?? '30',
    margin_unitario: state.config.margin_unitario ?? '30',
    margin_mayorista: state.config.margin_mayorista ?? '15',
    min_stock_alert: state.config.min_stock_alert ?? '5',
    invoice_prefix: state.config.invoice_prefix || 'FAC',
    invoice_sequence: state.config.invoice_sequence || '1',
    dian_environment: state.config.dian_environment || 'test',
    dian_software_id: state.config.dian_software_id || '',
    dian_technical_key: state.config.dian_technical_key || '',
    thermal_printer: state.config.thermal_printer || 'false',
    logo: state.config.logo || '',
    developer: state.config.developer || '',
    support_email: state.config.support_email || '',
    support_phone: state.config.support_phone || '',
    website: state.config.website || '',
    ...state.config,
  };

  if (!state.users.length) {
    warnings.push('El respaldo no tenía usuarios; se creó admin/admin123');
    state.users = [{
      id: 1,
      username: 'admin',
      full_name: 'Administrador',
      password_hash: bcrypt.hashSync('admin123', 10),
      role: 'admin',
      email: 'admin@fluxpos.com',
      active: 1,
      created_at: new Date().toISOString(),
      last_login: null,
    }];
  } else {
    let generatedPasswords = 0;
    state.users = state.users.map((u, idx) => {
      const id = Number(u?.id) || (idx + 1);
      const username = String(u?.username || `user${id}`);
      const full_name = String(u?.full_name || username);
      const role = String(u?.role || 'seller');
      const hasHash = Boolean(u?.password_hash && String(u.password_hash).trim());
      if (!hasHash) generatedPasswords += 1;
      return {
        id,
        username,
        full_name,
        password_hash: hasHash ? String(u.password_hash) : bcrypt.hashSync('admin123', 10),
        role,
        email: u?.email || '',
        active: u?.active === 0 ? 0 : 1,
        created_at: u?.created_at || new Date().toISOString(),
        last_login: u?.last_login || null,
      };
    });
    if (generatedPasswords > 0) {
      warnings.push(`Se generaron contraseñas temporales para ${generatedPasswords} usuario(s) sin hash`);
    }
  }

  const maxId = (arr) => arr.reduce((m, x) => {
    const id = Number(x?.id);
    return Number.isFinite(id) && id > m ? id : m;
  }, 0);

  state._sequences = state._sequences && typeof state._sequences === 'object' ? state._sequences : {};
  state._sequences = {
    users: maxId(state.users) + 1,
    customers: maxId(state.customers) + 1,
    suppliers: maxId(state.suppliers) + 1,
    products: maxId(state.products) + 1,
    invoices: maxId(state.invoices) + 1,
    ar: maxId(state.accounts_receivable) + 1,
    purchases: maxId(state.purchase_orders) + 1,
    returns: maxId(state.returns) + 1,
    turns: maxId(state.cash_turns) + 1,
    movements: maxId(state.stock_movements) + 1,
    ar_payments: maxId(state.ar_payments) + 1,
    invoice_lines: maxId(state.invoice_lines) + 1,
    cash_movements: maxId(state.cash_movements) + 1,
    ...state._sequences,
  };

  return { state, warnings };
}

// ─── Rutas existentes ─────────────────────────────────────────────────────────

router.get('/status', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const backupDir = resolveBackupDir(db);
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  res.json({
    success: true,
    db_path: DB_PATH,
    backup_dir: backupDir,
    total_backups: listBackups(db).length,
  });
});

router.get('/', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  res.json({ success: true, backups: listBackups(db) });
});

router.post('/restore/:file', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const backupDir = resolveBackupDir(db);
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const requestedFile = path.basename(req.params.file || '');
  if (!requestedFile.endsWith('.json')) {
    return res.status(400).json({ success: false, error: 'Archivo de respaldo inválido' });
  }

  const source = path.join(backupDir, requestedFile);
  if (!fs.existsSync(source)) {
    return res.status(404).json({ success: false, error: 'Respaldo no encontrado' });
  }

  try {
    const raw = fs.readFileSync(source, 'utf8');
    const parsed = JSON.parse(raw);
    const { state: normalizedState, warnings } = normalizeRestoredState(parsed);

    const safetyCopy = path.join(backupDir, `pre-restore-${Date.now()}.json`);
    if (fs.existsSync(DB_PATH)) fs.copyFileSync(DB_PATH, safetyCopy);

    // Aplica el restore en memoria y disco para evitar inconsistencias hasta reiniciar.
    db.setState(normalizedState).write();

    return res.json({
      success: true,
      message: 'Respaldo restaurado y aplicado',
      restored_file: requestedFile,
      safety_copy: path.basename(safetyCopy),
      warnings,
    });
  } catch (e) {
    return res.status(400).json({ success: false, error: 'No se pudo restaurar el respaldo: ' + e.message });
  }
});

// ─── Configuración de backups ─────────────────────────────────────────────────

/**
 * GET /api/backups/config
 * Devuelve la configuración actual de backup desde config.
 */
router.get('/config', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const cfg = db.get('config').value() || {};
  res.json({
    success: true,
    backup_config: {
      backup_enabled:        cfg.backup_enabled        ?? true,
      backup_trigger:        cfg.backup_trigger        || 'on_sale',
      backup_retention_days: cfg.backup_retention_days ?? 30,
      backup_dir:            cfg.backup_dir            || '',
    },
  });
});

/**
 * PUT /api/backups/config
 * Guarda las preferencias de backup en config.
 * Body: { backup_enabled, backup_trigger, backup_retention_days, backup_dir }
 */
router.put('/config', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  const { backup_enabled, backup_trigger, backup_retention_days, backup_dir } = req.body;

  const VALID_TRIGGERS = ['on_sale', 'on_start', 'on_close'];
  if (backup_trigger !== undefined && !VALID_TRIGGERS.includes(backup_trigger)) {
    return res.status(400).json({
      success: false,
      error: 'Trigger inválido. Use: on_sale, on_start o on_close',
    });
  }

  const retDays = Number(backup_retention_days);
  if (backup_retention_days !== undefined && (!Number.isFinite(retDays) || retDays < 0)) {
    return res.status(400).json({
      success: false,
      error: 'Días de retención inválidos. Use 0 (nunca borrar) o un número positivo.',
    });
  }

  const patch = {};
  if (backup_enabled   !== undefined) patch.backup_enabled        = Boolean(backup_enabled);
  if (backup_trigger   !== undefined) patch.backup_trigger        = backup_trigger;
  if (backup_retention_days !== undefined) patch.backup_retention_days = retDays;
  if (backup_dir       !== undefined) patch.backup_dir            = String(backup_dir).trim();

  const current = db.get('config').value();
  db.set('config', { ...current, ...patch }).write();

  res.json({ success: true, message: 'Configuración de respaldo guardada' });
});

/**
 * POST /api/backups/run
 * Ejecuta un backup inmediato (manual), sin importar el trigger configurado.
 */
router.post('/run', authenticate, (req, res) => {
  const db = req.app.locals.db;
  const context = req.query.trigger || 'manual';
  try {
    const backup = ejecutarBackup(db, context);
    if (!backup) {
      return res.json({ success: true, message: 'Backup no ejecutado (trigger no coincide o está deshabilitado)' });
    }
    return res.status(201).json({
      success: true,
      message: 'Respaldo creado',
      backup: { file: backup.file, size: backup.size, created_at: backup.created_at, context: backup.context },
    });
  } catch (e) {
    return res.status(500).json({ success: false, error: e.message });
  }
});

/**
 * POST /api/backups/cleanup
 * Fuerza la limpieza manual de archivos viejos según la retención configurada.
 */
router.post('/cleanup', authenticate, authorize('admin'), (req, res) => {
  const db = req.app.locals.db;
  try {
    const deleted = limpiarBackupsViejos(db);
    return res.json({
      success: true,
      message: `Limpieza completada. ${deleted.length} archivo(s) eliminado(s).`,
      deleted,
    });
  } catch (e) {
    return res.status(500).json({ success: false, error: e.message });
  }
});

module.exports = router;
