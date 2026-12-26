// The lightweight test agents only need commands, replies and snapshots.
function encodeInt(number) {
  const bytes = [];
  do {
    bytes.push(number % 128 + (number >= 128 ? 128 : 0));
    number = Math.floor(number / 128);
  } while (number);
  return Buffer.from(bytes);
}

function field(tag, bytes) {
  return Buffer.concat([Buffer.from([tag]), encodeInt(bytes.length), bytes]);
}

function value(v) {
  if (v === null) return Buffer.from([56, 1]);
  if (typeof v === 'string') return field(42, Buffer.from(v));
  if (typeof v === 'boolean') return Buffer.from([32, Number(v)]);
  if (Number.isSafeInteger(v) && v >= 0) return Buffer.concat([Buffer.from([16]), encodeInt(v)]);
  if (typeof v === 'number') {
    const b = Buffer.alloc(9);
    b[0] = 25;
    b.writeDoubleLE(v, 1);
    return b;
  }
  const array = Array.isArray(v);
  const children = Object.entries(v).map(([k, child]) =>
    field(74, array ? value(child) : Buffer.concat([field(10, Buffer.from(k)), value(child)])));
  return Buffer.concat([Buffer.from([48, Number(array)]), ...children]);
}

export function encodeFrame(message) {
  return Buffer.concat([Buffer.from([8, 2]), field(18, value(message))]);
}

export function decodeCommand(data) {
  const b = Buffer.from(data);
  let p = 0;
  function integer() {
    let n = 0;
    for (let shift = 0; shift <= 49 && p < b.length; shift += 7) {
      const byte = b[p++];
      n += (byte & 127) * 2 ** shift;
      if (byte < 128) return n;
    }
    throw new Error('Bad varint');
  }
  function end() { return integer() + p; }
  function string() {
    const stop = end();
    const text = b.toString('utf8', p, stop);
    p = stop;
    return text;
  }
  function read(stop) {
    switch (b[p++]) {
      case 16: return integer();
      case 25: p += 8; return b.readDoubleLE(p - 8);
      case 32: return Boolean(integer());
      case 42: return string();
      case 56: integer(); return null;
      case 48: {
        const array = Boolean(integer());
        const result = array ? [] : Object.create(null);
        while (p < stop) {
          if (b[p++] !== 74) throw new Error('Bad child');
          const next = end();
          if (array) result.push(read(next));
          else {
            if (b[p++] !== 10) throw new Error('Bad key');
            const key = string();
            result[key] = read(next);
          }
          if (p !== next) throw new Error('Bad length');
        }
        return result;
      }
      default: throw new Error('Unsupported value');
    }
  }
  if (b[p++] !== 8 || integer() !== 2 || b[p++] !== 18) throw new Error('Bad command');
  return read(end());
}
