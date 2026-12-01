// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * MP4 Cover Art Embedder
 * Embeds JPEG cover image into an MP4/M4V/MOV container using the Apple iTunes metadata atom hierarchy:
 * moov -> udta -> meta -> ilst -> covr -> data
 *
 * Automatically updates chunk offsets (stco / co64) if moov precedes mdat.
 */

function makeBox(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  return out;
}

function makeFullBox(type: string, version: number, flags: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  dv.setUint8(8, version);
  dv.setUint8(9, (flags >> 16) & 0xff);
  dv.setUint8(10, (flags >> 8) & 0xff);
  dv.setUint8(11, flags & 0xff);
  out.set(data, 12);
  return out;
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function makeUdtaWithCover(jpegBytes: Uint8Array): Uint8Array {
  // data box inside covr (type 13 = JPEG, locale 0)
  const dataPayload = new Uint8Array(8 + jpegBytes.length);
  const dv = new DataView(dataPayload.buffer);
  dv.setUint32(0, 0x0000000d); // type 13 = JPEG
  dv.setUint32(4, 0); // locale = 0
  dataPayload.set(jpegBytes, 8);
  const dataBox = makeBox('data', dataPayload);

  // covr box
  const covrBox = makeBox('covr', dataBox);

  // ilst box
  const ilstBox = makeBox('ilst', covrBox);

  // hdlr box inside meta
  const hdlrPayload = new Uint8Array(24);
  hdlrPayload.set([0x6d, 0x64, 0x69, 0x72], 4); // 'mdir'
  hdlrPayload.set([0x61, 0x70, 0x70, 0x6c], 8); // 'appl'
  const hdlrBox = makeFullBox('hdlr', 0, 0, hdlrPayload);

  // meta box (FullBox: version 0, flags 0)
  const metaBox = makeFullBox('meta', 0, 0, concat(hdlrBox, ilstBox));

  // udta box
  return makeBox('udta', metaBox);
}

/** Recursively adjust stco and co64 offsets in moov box when moov size changes. */
function adjustChunkOffsets(moovData: Uint8Array, diff: number) {
  if (diff === 0) return;
  const dv = new DataView(moovData.buffer, moovData.byteOffset, moovData.byteLength);

  function walk(start: number, end: number) {
    let pos = start;
    while (pos + 8 <= end) {
      let size = dv.getUint32(pos);
      const type = String.fromCharCode(
        moovData[pos + 4],
        moovData[pos + 5],
        moovData[pos + 6],
        moovData[pos + 7],
      );
      if (size === 1 && pos + 16 <= end) {
        size = Number(dv.getBigUint64(pos + 8));
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < 8 || pos + size > end) break;

      if (type === 'stco') {
        const entryCount = dv.getUint32(pos + 12);
        for (let i = 0; i < entryCount; i++) {
          const entryPos = pos + 16 + i * 4;
          if (entryPos + 4 <= pos + size) {
            const currentOffset = dv.getUint32(entryPos);
            dv.setUint32(entryPos, currentOffset + diff);
          }
        }
      } else if (type === 'co64') {
        const entryCount = dv.getUint32(pos + 12);
        for (let i = 0; i < entryCount; i++) {
          const entryPos = pos + 16 + i * 8;
          if (entryPos + 8 <= pos + size) {
            const currentOffset = dv.getBigUint64(entryPos);
            dv.setBigUint64(entryPos, currentOffset + BigInt(diff));
          }
        }
      } else if (['trak', 'mdia', 'minf', 'stbl', 'moov', 'udta'].includes(type)) {
        walk(pos + 8, pos + size);
      }
      pos += size;
    }
  }

  walk(0, moovData.byteLength);
}

/** Embeds a JPEG cover image into MP4 bytes and returns the modified MP4 bytes. */
export function embedMp4Cover(mp4Bytes: Uint8Array, jpegBytes: Uint8Array): Uint8Array {
  const dv = new DataView(mp4Bytes.buffer, mp4Bytes.byteOffset, mp4Bytes.byteLength);
  let pos = 0;
  let moovStart = -1;
  let moovSize = 0;
  let mdatStart = -1;

  while (pos + 8 <= mp4Bytes.byteLength) {
    let size = dv.getUint32(pos);
    const type = String.fromCharCode(
      mp4Bytes[pos + 4],
      mp4Bytes[pos + 5],
      mp4Bytes[pos + 6],
      mp4Bytes[pos + 7],
    );
    if (size === 1 && pos + 16 <= mp4Bytes.byteLength) {
      size = Number(dv.getBigUint64(pos + 8));
    } else if (size === 0) {
      size = mp4Bytes.byteLength - pos;
    }
    if (size < 8 || pos + size > mp4Bytes.byteLength) break;

    if (type === 'moov') {
      moovStart = pos;
      moovSize = size;
    } else if (type === 'mdat') {
      mdatStart = pos;
    }
    pos += size;
  }

  if (moovStart === -1 || moovSize < 8) {
    throw new Error('Not a valid MP4 file or no moov atom found');
  }

  // Extract moov content (excluding the 8-byte moov header)
  const moovHeaderLen = 8;
  const oldMoovChildren = mp4Bytes.subarray(moovStart + moovHeaderLen, moovStart + moovSize);
  const newUdta = makeUdtaWithCover(jpegBytes);

  // Filter out any existing 'udta' atom from moov
  const childrenWithoutUdta: Uint8Array[] = [];
  let childPos = 0;
  const childDv = new DataView(oldMoovChildren.buffer, oldMoovChildren.byteOffset, oldMoovChildren.byteLength);

  while (childPos + 8 <= oldMoovChildren.byteLength) {
    let cSize = childDv.getUint32(childPos);
    const cType = String.fromCharCode(
      oldMoovChildren[childPos + 4],
      oldMoovChildren[childPos + 5],
      oldMoovChildren[childPos + 6],
      oldMoovChildren[childPos + 7],
    );
    if (cSize === 1 && childPos + 16 <= oldMoovChildren.byteLength) {
      cSize = Number(childDv.getBigUint64(childPos + 8));
    } else if (cSize === 0) {
      cSize = oldMoovChildren.byteLength - childPos;
    }
    if (cSize < 8 || childPos + cSize > oldMoovChildren.byteLength) break;

    if (cType !== 'udta') {
      childrenWithoutUdta.push(oldMoovChildren.slice(childPos, childPos + cSize));
    }
    childPos += cSize;
  }

  const newMoovPayload = concat(...childrenWithoutUdta, newUdta);
  const newMoovBox = makeBox('moov', newMoovPayload);
  const diff = newMoovBox.length - moovSize;

  // If moov is located before mdat, chunk offsets in mdat need to be shifted by diff
  if (mdatStart > moovStart) {
    adjustChunkOffsets(newMoovBox, diff);
  }

  const beforeMoov = mp4Bytes.subarray(0, moovStart);
  const afterMoov = mp4Bytes.subarray(moovStart + moovSize);

  return concat(beforeMoov, newMoovBox, afterMoov);
}
