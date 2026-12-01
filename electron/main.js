const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const http = require('http');

let mainWindow;
let server = null;
const PORT = 3001;
const APP_TITLE = 'Flux POS MODULAR';
const APP_REGISTRY_KEY = 'Software\\FluxPOSMODULAR';
const DB_FILE_PREFIX = 'fluxpos-modular';
app.setName(APP_TITLE);
app.setAppUserModelId('com.flux.pos.modular');

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function getInstallType() {
  const { execSync } = require('child_process');
  const exePath = process.execPath.toLowerCase();
  const isPerMachineInstall = exePath.includes('\\program files\\') || exePath.includes('\\program files (x86)\\');

  const readHKCU = () => {
    const userResult = execSync(`reg query "HKCU\\${APP_REGISTRY_KEY}" /v InstallType`, { encoding: 'utf8' });
    if (userResult.toLowerCase().includes('demo')) return 'demo';
    if (userResult.toLowerCase().includes('clean')) return 'clean';
    return null;
  };

  const readHKLM = () => {
    const machineResult = execSync(`reg query "HKLM\\${APP_REGISTRY_KEY}" /v InstallType`, { encoding: 'utf8' });
    if (machineResult.toLowerCase().includes('clean')) return 'clean';
    if (machineResult.toLowerCase().includes('demo')) return 'demo';
    return null;
  };

  try {
    if (isPerMachineInstall) {
      return readHKLM() || readHKCU() || 'clean';
    }
    return readHKCU() || readHKLM() || 'clean';
  } catch (_) {
    console.log('No se encontro tipo de instalacion en registro, usando clean');
    return 'clean';
  }
}

function startServer() {
  return new Promise((resolve, reject) => {
    try {
      process.env.PORT = String(PORT);
      process.env.NODE_ENV = 'production';
      process.env.INSTALL_TYPE = getInstallType();
      process.env.DB_PATH = path.join(
        app.getPath('userData'),
        process.env.INSTALL_TYPE === 'demo' ? `${DB_FILE_PREFIX}-demo.json` : `${DB_FILE_PREFIX}-clean.json`
      );
      // Carpeta de backups en Documentos del usuario (segura, con permisos de escritura)
      process.env.BACKUP_DIR = path.join(app.getPath('documents'), 'FluxPOS_Backups');
      
      const serverModule = require('../server/index.js');
      server = serverModule?.server;

      if (!server || typeof server.on !== 'function') {
        throw new Error('No se pudo obtener la instancia HTTP del servidor');
      }

      server.on('error', (err) => {
        console.error('[Server] Error:', err.message);
        reject(err);
      });
      
      console.log('Servidor iniciado correctamente');
      console.log('Tipo de instalacion:', process.env.INSTALL_TYPE);
      resolve();
    } catch (err) {
      console.error('[Server] Error al iniciar:', err.message);
      reject(err);
    }
  });
}

function getWindowIcon() {
  return path.join(__dirname, '../build-assets/icon.ico');
}

function waitForServer(cb, tries = 0) {
  if (tries > 30) {
    dialog.showErrorBox('Error', 'No se pudo iniciar el servidor. Verifica que el puerto 3001 esté disponible.');
    app.quit();
    return;
  }
  
  http.get('http://localhost:' + PORT + '/api/config', (res) => {
    if (res.statusCode === 200 || res.statusCode === 401) {
      cb();
    } else {
      setTimeout(() => waitForServer(cb, tries + 1), 500);
    }
  }).on('error', () => {
    setTimeout(() => waitForServer(cb, tries + 1), 500);
  });
}

function createWindow() {
  if (mainWindow) {
    mainWindow.focus();
    return;
  }
  
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: APP_TITLE,
    backgroundColor: '#f5f4f0',
    icon: getWindowIcon(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    show: false,
  });

  mainWindow.loadURL('http://localhost:' + PORT);
  
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
  
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.error('Error al cargar:', errorDescription);
  });

  const menu = Menu.buildFromTemplate([
    {
      label: 'Flux',
      submenu: [
        { label: 'Pantalla completa', accelerator: 'F11', role: 'togglefullscreen' },
        { label: 'Recargar', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { type: 'separator' },
        { label: 'Salir', accelerator: 'Alt+F4', role: 'quit' },
      ]
    },
    {
      label: 'Navegacion',
      submenu: [
        { label: 'Punto de Venta (F1)', accelerator: 'F1', click: () => mainWindow?.webContents.executeJavaScript("showView('pos')") },
        { label: 'Inventario (F2)', accelerator: 'F2', click: () => mainWindow?.webContents.executeJavaScript("showView('inventory')") },
        { label: 'Facturas (F3)', accelerator: 'F3', click: () => mainWindow?.webContents.executeJavaScript("showView('invoices')") },
        { label: 'Cuentas x Cobrar (F4)', accelerator: 'F4', click: () => mainWindow?.webContents.executeJavaScript("showView('cxc')") },
        { label: 'Reportes (F5)', accelerator: 'CmdOrCtrl+F5', click: () => mainWindow?.webContents.executeJavaScript("showView('reports')") },
      ]
    },
    {
      label: 'Ayuda',
      submenu: [
        { label: 'Consola de desarrollo', accelerator: 'Ctrl+Shift+I', click: () => mainWindow?.webContents.toggleDevTools() },
        { label: 'Acerca de Flux POS', click: () => {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: APP_TITLE,
            message: APP_TITLE + ' v1.0.0',
            detail: 'Sistema POS modular para cualquier negocio colombiano.\n\nDatos guardados en: ' + app.getPath('userData'),
            buttons: ['OK'],
          });
        }},
        { label: 'Abrir carpeta de datos', click: () => shell.openPath(app.getPath('userData')) },
      ]
    }
  ]);
  
  Menu.setApplicationMenu(menu);
}

app.whenReady().then(async () => {
  try {
    await startServer();
    waitForServer(() => {
      createWindow();
    });
  } catch (err) {
    dialog.showErrorBox('Error', 'No se pudo iniciar el servidor: ' + err.message);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (server && typeof server.close === 'function') {
    try {
      server.close();
    } catch (e) {
      console.log('Error al cerrar servidor:', e);
    }
  }
  app.quit();
});

app.on('before-quit', () => {
  // Backup de cierre de jornada (síncrono, directo a la función Node.js)
  try {
    const serverModule = require('../server/index.js');
    const db = serverModule?.app?.locals?.db;
    const { ejecutarBackup } = require('../server/services/backup-service');
    if (db) ejecutarBackup(db, 'close');
  } catch (e) {
    console.warn('[Backup] on_close falló:', e.message);
  }
  if (server && typeof server.close === 'function') {
    try {
      server.close();
    } catch (e) {
      console.log('Error al cerrar servidor:', e);
    }
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
