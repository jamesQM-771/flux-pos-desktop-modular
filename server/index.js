require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const { initDatabase, seedDatabase } = require('../database/migrate');
const { ejecutarBackup, limpiarBackupsViejos } = require('./services/backup-service');

const app = express();
const PORT = process.env.PORT || 3001;

const db = initDatabase();
seedDatabase(db);
app.locals.db = db;

// Limpieza automática de backups viejos al arrancar
try { limpiarBackupsViejos(db); } catch (e) { console.warn('[Backup] Limpieza falló:', e.message); }
// Backup preventivo si el trigger es on_start
try { ejecutarBackup(db, 'start'); } catch (e) { console.warn('[Backup] on_start falló:', e.message); }

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));

app.use('/api/auth',      require('./routes/auth'));
app.use('/api/products',  require('./routes/products'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/invoices',  require('./routes/invoices'));
app.use('/api/sales',     require('./routes/sales'));
app.use('/api/cxc',       require('./routes/cxc'));
app.use('/api/purchases', require('./routes/purchases'));
app.use('/api/returns',   require('./routes/returns'));
app.use('/api/cashier',   require('./routes/cashier'));
app.use('/api/reports',   require('./routes/reports'));
app.use('/api/users',     require('./routes/users'));
app.use('/api/config',    require('./routes/config'));
app.use('/api/dian',      require('./routes/dian'));
app.use('/api/backups',   require('./routes/backups'));

// Recursos de build (icono por defecto en login, etc.)
app.use('/app-build-assets', express.static(path.join(__dirname, '../build-assets'), { index: false }));

// Servir el frontend con charset explícito
const publicDir = path.join(__dirname, '../public');
app.use(
  express.static(publicDir, {
    setHeaders(res, filepath) {
      if (filepath.endsWith('.html')) res.setHeader('Content-Type', 'text/html; charset=utf-8');
      else if (filepath.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      else if (filepath.endsWith('.css')) res.setHeader('Content-Type', 'text/css; charset=utf-8');
    },
  })
);
app.get('*', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, error: err.message });
});

const httpServer = app.listen(PORT, () => {
  console.log('');
  console.log('==========================================');
  console.log('  Flux POS corriendo!');
  console.log('  Abre: http://localhost:' + PORT);
  console.log('==========================================');
  console.log('');
});

module.exports = { app, server: httpServer };
