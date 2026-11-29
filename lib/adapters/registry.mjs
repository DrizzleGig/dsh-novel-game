import { rpgmaker } from './rpgmaker.mjs';
import { renpy } from './renpy.mjs';
import { generic } from './generic.mjs';

export const ADAPTERS = [rpgmaker, renpy, generic];

export function getAdapter(id) {
  return ADAPTERS.find((adapter) => adapter.id === id) ?? null;
}

export function listAdapters() {
  return ADAPTERS.map((adapter) => ({ id: adapter.id, label: adapter.label }));
}
