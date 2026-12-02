require('dotenv').config();
const { initDatabase, seedDatabase } = require('../database/migrate');
const { ejecutarBackup, limpiarBackupsViejos } = require('./services/backup-service');
const { createApp } = require('./app');

const PORT = process.env.PORT || 3001;

const db = initDatabase();
seedDatabase(db);
const app = createApp(db);

// Limpieza automática de backups viejos al arrancar
try { limpiarBackupsViejos(db); } catch (e) { console.warn('[Backup] Limpieza falló:', e.message); }
// Backup preventivo si el trigger es on_start
try { ejecutarBackup(db, 'start'); } catch (e) { console.warn('[Backup] on_start falló:', e.message); }

const httpServer = app.listen(PORT, () => {
  console.log('');
  console.log('==========================================');
  console.log('  Flux POS corriendo!');
  console.log('  Abre: http://localhost:' + PORT);
  console.log('==========================================');
  console.log('');
});

module.exports = { app, server: httpServer };
