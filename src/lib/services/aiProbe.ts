// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Ports of common local AI servers (Ollama, oMLX, LM Studio) the capability check probes. */
export const LOCAL_AI_PORTS = [11434, 1060, 1234];

/**
 * Which local ports the capability check may probe: only in the browser version and only with network access
 * switched on. Every permission starts off, and in the app the CSP blocks these requests anyway (the Rust core has
 * its own discovery).
 */
export function localAiProbePorts(nativeApp: boolean, networkAllowed: boolean | undefined): number[] {
  return !nativeApp && networkAllowed === true ? LOCAL_AI_PORTS : [];
}
