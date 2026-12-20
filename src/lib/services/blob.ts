// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Encode via FileReader so a video does not also need a JS byte array and binary string. */
export function blobToB64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(new DOMException('Read cancelled', 'AbortError'));
    reader.readAsDataURL(blob);
  });
}
