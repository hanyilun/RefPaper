import { t } from './i18n.js';

// ZIP's stored method keeps already-compressed images byte-for-byte and lets the
// browser assemble the archive from Blob parts without copying every image.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

async function checksum(blob) {
  let value = 0xffffffff;
  const reader = blob.stream().getReader();
  try {
    for (;;) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      for (const byte of chunk) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
    }
  } finally {
    reader.releaseLock();
  }
  return (value ^ 0xffffffff) >>> 0;
}

function header(size) {
  return new DataView(new ArrayBuffer(size));
}

export async function makeZip(entries) {
  if (entries.length > 0xffff) throw new Error(t('资料太多，无法放进单个 ZIP 文件。', 'Too many files for a single ZIP archive.'));
  const data = [],
    directory = [];
  const now = new Date();
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >>> 1);
  const encoder = new TextEncoder();
  let offset = 0,
    directorySize = 0;
  for (const { name, blob } of entries) {
    const filename = encoder.encode(name);
    if (offset + blob.size + directorySize + filename.length * 2 + 98 > 0xffffffff) {
      throw new Error(t('资料包超过 4 GB，请减少参考图后再导出。', 'This ZIP exceeds 4 GB. Remove some references and try again.'));
    }
    const crc = await checksum(blob);
    const local = header(30);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // ZIP 2.0
    local.setUint16(6, 0x0800, true); // UTF-8 filename
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, filename.length, true);
    data.push(local.buffer, filename, blob);

    const central = header(46);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4, 26));
    central.setUint32(42, offset, true);
    directory.push(central.buffer, filename);
    offset += local.byteLength + filename.length + blob.size;
    directorySize += central.byteLength + filename.length;
  }
  const end = header(22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...data, ...directory, end.buffer], { type: 'application/zip' });
}
