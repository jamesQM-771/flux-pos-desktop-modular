const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../database/fluxpos.json');
const DEFAULT_BACKUP_DIR = process.env.BACKUP_DIR || path.join(__dirname, '../../database/backups');

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pad2(v) {
  return String(v).padStart(2, '0');
}

/** Devuelve la fecha de hoy en formato YYYY-MM-DD */
function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Resuelve el directorio de backups: config → env → default */
function resolveBackupDir(db) {
  const cfgPath = String(db.get('config.backup_dir').value() || '').trim();
  if (cfgPath) return path.resolve(cfgPath);
  return path.resolve(DEFAULT_BACKUP_DIR);
}

/** Crea la carpeta si no existe */
function ensureBackupDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ─── API pública ──────────────────────────────────────────────────────────────

/**
 * Lista todos los backups del directorio configurado.
 */
function listBackups(db) {
  const dir = resolveBackupDir(db);
  ensureBackupDir(dir);
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json') && name.startsWith('backup-'))
    .map((name) => {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      return {
        file: name,
        size: stat.size,
        created_at: stat.birthtime.toISOString(),
        modified_at: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.modified_at.localeCompare(a.modified_at));
}

/**
 * Ejecuta el backup respetando la configuración del usuario.
 *
 * Trigger "on_sale":  backup-YYYY-MM-DD.json (sobreescribe si ya existe ese día)
 * Trigger "on_start": backup-YYYY-MM-DD-start.json
 * Trigger "on_close": backup-YYYY-MM-DD-close.json
 * Llamada manual:     backup-YYYY-MM-DD-manual.json (sobreescribe)
 *
 * @param {object} db         Instancia de lowdb
 * @param {string} [context]  'sale' | 'start' | 'close' | 'manual'
 */
function ejecutarBackup(db, context = 'manual') {
  const cfg = db.get('config').value() || {};

  // Si los backups están deshabilitados y no es llamada manual, salir.
  if (!cfg.backup_enabled && context !== 'manual') return null;

  const trigger = String(cfg.backup_trigger || 'on_sale');

  // Solo actuar si el contexto coincide con el trigger configurado,
  // a menos que sea una llamada manual.
  if (context !== 'manual') {
    const triggerMap = {
      on_sale:  'sale',
      on_start: 'start',
      on_close: 'close',
    };
    const expectedContext = triggerMap[trigger];
    if (expectedContext && expectedContext !== context) return null;
  }

  if (!fs.existsSync(DB_PATH)) throw new Error('Base de datos no encontrada: ' + DB_PATH);

  const dir = resolveBackupDir(db);
  ensureBackupDir(dir);

  // Determinar el nombre del archivo según el contexto
  const today = todayStr();
  let fileName;
  if (context === 'sale' || (context === 'manual' && trigger === 'on_sale')) {
    fileName = `backup-${today}.json`;
  } else if (context === 'start') {
    fileName = `backup-${today}-start.json`;
  } else if (context === 'close') {
    fileName = `backup-${today}-close.json`;
  } else {
    fileName = `backup-${today}-manual.json`;
  }

  const destination = path.join(dir, fileName);
  fs.copyFileSync(DB_PATH, destination);
  const stat = fs.statSync(destination);

  return {
    file: fileName,
    full_path: destination,
    size: stat.size,
    created_at: stat.birthtime.toISOString(),
    context,
  };
}

/**
 * Elimina backups más viejos que los días de retención configurados.
 * Si backup_retention_days === 0, no elimina nada (retención infinita).
 *
 * @param {object} db  Instancia de lowdb
 * @returns {string[]} Lista de archivos eliminados
 */
function limpiarBackupsViejos(db) {
  const cfg = db.get('config').value() || {};
  const retentionDays = Number(cfg.backup_retention_days ?? 30);

  // 0 = nunca borrar
  if (!retentionDays || retentionDays <= 0) return [];

  const dir = resolveBackupDir(db);
  if (!fs.existsSync(dir)) return [];

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const deleted = [];

  fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json') && name.startsWith('backup-'))
    .forEach((name) => {
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
          deleted.push(name);
        }
      } catch (_) {
        // Ignorar archivos que no se pueden leer/eliminar
      }
    });

  return deleted;
}

// Mantener compatibilidad con el código anterior que importa createBackup
function createBackup(db) {
  return ejecutarBackup(db, 'manual');
}

module.exports = {
  DB_PATH,
  resolveBackupDir,
  listBackups,
  createBackup,
  ejecutarBackup,
  limpiarBackupsViejos,
};
