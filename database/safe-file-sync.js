// Adaptador de lowdb que guarda de forma atómica: escribe en un .tmp, fuerza el guardado
// en disco (fsync) y luego reemplaza el archivo. Un corte de luz deja el archivo anterior
// completo en lugar de uno a medias o lleno de ceros (incidente del 23/11/2026).
const fs = require('fs');
const FileSync = require('lowdb/adapters/FileSync');

class SafeFileSync extends FileSync {
  read() {
    if (fs.existsSync(this.source)) {
      const raw = fs.readFileSync(this.source, 'utf8');
      if (raw.includes('\u0000')) {
        throw new Error(
          `La base de datos está dañada (contiene bytes nulos): ${this.source}. Restaure el último respaldo válido.`
        );
      }
    }
    return super.read();
  }

  write(data) {
    const tmp = this.source + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, this.serialize(data));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // shortcut: sin reintentos si el antivirus bloquea el archivo (EPERM); agregarlos si aparece en campo.
    fs.renameSync(tmp, this.source);
  }
}

module.exports = SafeFileSync;
