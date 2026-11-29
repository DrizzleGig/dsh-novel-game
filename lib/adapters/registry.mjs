import { rpgmaker } from './rpgmaker.mjs';
import { renpy } from './renpy.mjs';
import { generic } from './generic.mjs';
import { kirikiri } from './kirikiri.mjs';
import { nscripter } from './nscripter.mjs';
import { wolf } from './wolf.mjs';

export const ADAPTERS = [rpgmaker, renpy, kirikiri, nscripter, wolf, generic];

export function getAdapter(id) {
  return ADAPTERS.find((adapter) => adapter.id === id) ?? null;
}

export function listAdapters() {
  return ADAPTERS.map((adapter) => ({ id: adapter.id, label: adapter.label }));
}
