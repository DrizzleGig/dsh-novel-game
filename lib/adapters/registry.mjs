import { rpgmaker } from './rpgmaker.mjs';
import { renpy } from './renpy.mjs';
import { generic } from './generic.mjs';
import { kirikiri } from './kirikiri.mjs';
import { nscripter } from './nscripter.mjs';
import { wolf } from './wolf.mjs';
import { godot } from './godot.mjs';
import { unity } from './unity.mjs';

export const ADAPTERS = [rpgmaker, renpy, kirikiri, nscripter, wolf, godot, unity, generic];

export function getAdapter(id) {
  return ADAPTERS.find((adapter) => adapter.id === id) ?? null;
}

export function listAdapters() {
  return ADAPTERS.map((adapter) => ({ id: adapter.id, label: adapter.label }));
}
