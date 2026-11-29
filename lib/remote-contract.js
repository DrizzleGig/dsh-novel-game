/**
 * Typert remote contract for the game sidebar.
 * Mirrored in client.js — keep both copies in sync.
 */
const scalar = (validate) => ({
  parse(value) {
    validate(value);
    return value;
  },
  safeParse(value) {
    try {
      validate(value);
      return { success: true, data: value };
    } catch (error) {
      return { success: false, error };
    }
  },
});

const sessionIdSchema = scalar((value) => {
  if (typeof value !== 'string' || value.length === 0) throw new Error('sessionId must be a non-empty string');
});
const jsonObjectSchema = scalar((value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('options must be a JSON object');
});
const resultSchema = scalar((value) => {
  if (value === null || typeof value !== 'object') throw new Error('result must be a JSON object');
});

const codec = (typeSymbol, schema) => ({ mode: 'strict', typeSymbol, create: () => schema });
const param = (name, schema) => ({ name, wire: name, source: 'json', codec: codec(name, schema) });
const invocation = (method, params = []) => ({
  id: `dsh-novel-game#gamePanel/${method}`,
  namespace: 'gamePanel',
  service: 'gamePanel',
  method,
  invocation: { kind: 'direct' },
  parameters: [param('sessionId', sessionIdSchema), ...params],
  result: codec('GameResult', resultSchema),
});

export const DESCRIPTORS = [
  invocation('status'),
  invocation('listGames'),
  invocation('detect', [param('options', jsonObjectSchema)]),
  invocation('import', [param('options', jsonObjectSchema)]),
  invocation('jobStatus', [param('options', jsonObjectSchema)]),
  invocation('cancelJob', [param('options', jsonObjectSchema)]),
  invocation('scenes', [param('options', jsonObjectSchema)]),
  invocation('scene', [param('options', jsonObjectSchema)]),
  invocation('search', [param('options', jsonObjectSchema)]),
  invocation('routes', [param('options', jsonObjectSchema)]),
  invocation('characters', [param('options', jsonObjectSchema)]),
  invocation('glossary', [param('options', jsonObjectSchema)]),
  invocation('picks', [param('options', jsonObjectSchema)]),
  invocation('addPick', [param('options', jsonObjectSchema)]),
  invocation('remapPick', [param('options', jsonObjectSchema)]),
  invocation('pickPath', [param('options', jsonObjectSchema)]),
  invocation('export', [param('options', jsonObjectSchema)]),
  invocation('getSettings'),
  invocation('saveSettings', [param('options', jsonObjectSchema)]),
];

export default DESCRIPTORS;
