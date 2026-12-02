// Guardado seguro de la BD (B5 TDD, B7 cambio evolutivo, C4 dobles de prueba).
// Origen: incidente del 23/11, un corte de luz dejó la BD de un cliente llena de ceros.
const fs = require('fs');
const os = require('os');
const path = require('path');
const SafeFileSync = require('../../database/safe-file-sync');

let dir;
let dbFile;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxpos-safe-'));
  dbFile = path.join(dir, 'db.json');
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('escribe los datos y se pueden volver a leer', () => {
  // Arrange
  const adapter = new SafeFileSync(dbFile, { defaultValue: {} });
  // Act
  adapter.write({ products: [{ id: 1 }] });
  // Assert
  expect(new SafeFileSync(dbFile).read()).toEqual({ products: [{ id: 1 }] });
});

test('no deja el archivo temporal después de guardar', () => {
  const adapter = new SafeFileSync(dbFile);
  adapter.write({ ok: true });
  expect(fs.readdirSync(dir)).toEqual(['db.json']);
});

test('fuerza el guardado en disco (fsync) antes de reemplazar el archivo', () => {
  // Spy: registra el orden de las llamadas sin cambiar su comportamiento.
  const orden = [];
  jest.spyOn(fs, 'fsyncSync').mockImplementation(() => orden.push('fsync'));
  const renameReal = fs.renameSync;
  jest.spyOn(fs, 'renameSync').mockImplementation((a, b) => {
    orden.push('rename');
    return renameReal(a, b);
  });

  new SafeFileSync(dbFile).write({ ok: true });

  expect(orden).toEqual(['fsync', 'rename']);
});

test('si el guardado se interrumpe, el archivo anterior queda intacto', () => {
  // Arrange: datos buenos ya guardados
  const adapter = new SafeFileSync(dbFile);
  adapter.write({ version: 1 });
  // Stub: simula un corte justo antes de reemplazar el archivo
  jest.spyOn(fs, 'renameSync').mockImplementation(() => {
    throw new Error('corte de energía simulado');
  });

  // Act
  expect(() => adapter.write({ version: 2 })).toThrow('corte de energía simulado');

  // Assert
  jest.restoreAllMocks();
  expect(JSON.parse(fs.readFileSync(dbFile, 'utf8'))).toEqual({ version: 1 });
});

test('un archivo lleno de ceros da un error claro en vez de un JSON inválido genérico', () => {
  fs.writeFileSync(dbFile, Buffer.alloc(64));
  expect(() => new SafeFileSync(dbFile).read()).toThrow(/dañad/);
});
