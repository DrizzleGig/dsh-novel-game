// Bind Typert @Remote markers onto a plain JS class without decorator syntax.
export const REMOTE_INITIALIZERS = Symbol.for('dsh-novel-game.remote.initializers');

export function bindRemoteMethods(klass, names, decorate) {
  const initializers = [];
  const proto = klass.prototype;
  for (const [method, exportName] of Object.entries(names)) {
    if (typeof proto[method] !== 'function') continue;
    const context = {
      kind: 'method',
      name: method,
      static: false,
      private: false,
      access: { has: (object) => method in object, get: (object) => object[method] },
      addInitializer(fn) {
        if (typeof fn === 'function') initializers.push(fn);
      },
      metadata: undefined,
    };
    const result = decorate(method, exportName ?? method)(proto[method], context);
    if (typeof result === 'function') proto[method] = result;
  }
  Object.defineProperty(klass, REMOTE_INITIALIZERS, { value: initializers });
}

export function runRemoteInitializers(instance) {
  const initializers = instance?.constructor?.[REMOTE_INITIALIZERS] ?? [];
  for (const initializer of initializers) initializer.call(instance);
}
