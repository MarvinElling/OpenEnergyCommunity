/**
 * Zugang zum Belegungs-Worker.
 *
 * Der Worker wird erst beim ersten Bedarf erzeugt und danach wiederverwendet.
 */

import * as Comlink from 'comlink';
import type { PackingApi, PackRequest, PackResult } from './worker/packing.worker.ts';

let remote: Comlink.Remote<PackingApi> | null = null;

function api(): Comlink.Remote<PackingApi> {
  if (remote === null) {
    const worker = new Worker(new URL('./worker/packing.worker.ts', import.meta.url), {
      type: 'module',
    });
    remote = Comlink.wrap<PackingApi>(worker);
  }
  return remote;
}

/** Basis-URL der Anwendung, damit der Worker die Einstrahlungsdaten findet. */
const baseUrl = (): string => location.href.replace(/[^/]*$/, '');

export async function packAll(
  requests: readonly PackRequest[],
  onProgress?: (done: number, total: number) => void,
): Promise<PackResult[]> {
  return api().packAll(
    requests,
    baseUrl(),
    onProgress === undefined ? undefined : Comlink.proxy(onProgress),
  );
}

export type { PackRequest, PackResult };
