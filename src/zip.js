// Streaming ZIP (Store method + UTF-8 + Data Descriptor) for Cloudflare Workers

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32Update(crc, chunk) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < chunk.length; i++) {
    c = CRC_TABLE[(c ^ chunk[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d = new Date()) {
  const year = Math.max(1980, d.getFullYear());
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const date = (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, date };
}

const enc = new TextEncoder();

/**
 * Create a ReadableStream that packages async entries into a valid ZIP stream.
 * Each entry: { name: string, isDir?: boolean, getStream?: () => Promise<ReadableStream|Uint8Array|null> }
 */
export function createZipStream(entries) {
  const { time, date } = dosDateTime();
  return new ReadableStream({
    async start(controller) {
      let offset = 0;
      const cdRecords = [];
      const push = (bytes) => {
        controller.enqueue(bytes);
        offset += bytes.byteLength;
      };

      try {
        for (const entry of entries) {
          const rawName = String(entry.name || 'file').replace(/^\/+/, '');
          const zipName = entry.isDir ? (rawName.endsWith('/') ? rawName : `${rawName}/`) : rawName;
          const nameBytes = enc.encode(zipName);
          const localOffset = offset;

          // Local File Header (30 + nameBytes.length)
          const lfh = new Uint8Array(30 + nameBytes.length);
          const lv = new DataView(lfh.buffer);
          lv.setUint32(0, 0x04034b50, true);
          lv.setUint16(4, 20, true);
          lv.setUint16(6, 0x0808, true); // UTF-8 + Data Descriptor
          lv.setUint16(8, 0, true); // Store
          lv.setUint16(10, time, true);
          lv.setUint16(12, date, true);
          lv.setUint16(26, nameBytes.length, true);
          lfh.set(nameBytes, 30);
          push(lfh);

          let crc = 0;
          let size = 0;
          if (!entry.isDir && typeof entry.getStream === 'function') {
            const src = await entry.getStream();
            if (src instanceof Uint8Array) {
              if (src.byteLength) {
                crc = crc32Update(crc, src);
                size += src.byteLength;
                push(src);
              }
            } else if (src && typeof src.getReader === 'function') {
              const reader = src.getReader();
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength) {
                  crc = crc32Update(crc, value);
                  size += value.byteLength;
                  push(value);
                }
              }
            }
          }

          // Data Descriptor (16 bytes)
          const dd = new Uint8Array(16);
          const dv = new DataView(dd.buffer);
          dv.setUint32(0, 0x08074b50, true);
          dv.setUint32(4, crc >>> 0, true);
          dv.setUint32(8, size >>> 0, true);
          dv.setUint32(12, size >>> 0, true);
          push(dd);

          cdRecords.push({ nameBytes, crc, size, localOffset, isDir: Boolean(entry.isDir) });
        }

        const cdOffset = offset;
        for (const rec of cdRecords) {
          const cdfh = new Uint8Array(46 + rec.nameBytes.length);
          const cv = new DataView(cdfh.buffer);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint16(4, 20, true);
          cv.setUint16(6, 20, true);
          cv.setUint16(8, 0x0808, true);
          cv.setUint16(10, 0, true);
          cv.setUint16(12, time, true);
          cv.setUint16(14, date, true);
          cv.setUint32(16, rec.crc >>> 0, true);
          cv.setUint32(20, rec.size >>> 0, true);
          cv.setUint32(24, rec.size >>> 0, true);
          cv.setUint16(28, rec.nameBytes.length, true);
          cv.setUint32(38, rec.isDir ? 0x10 : 0, true);
          cv.setUint32(42, rec.localOffset >>> 0, true);
          cdfh.set(rec.nameBytes, 46);
          push(cdfh);
        }

        const cdSize = offset - cdOffset;
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, cdRecords.length, true);
        ev.setUint16(10, cdRecords.length, true);
        ev.setUint32(12, cdSize >>> 0, true);
        ev.setUint32(16, cdOffset >>> 0, true);
        push(eocd);
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}
