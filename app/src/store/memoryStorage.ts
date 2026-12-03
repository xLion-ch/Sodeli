/** localStorage as browsers have it, whose keys are its own properties (Object.keys), in memory: for the tests. */
export function memoryStorage(): Storage {
  const storage = {} as Record<string, string>;
  const hidden = (value: unknown): PropertyDescriptor => ({ value, enumerable: false });
  Object.defineProperties(storage, {
    getItem: hidden((key: string) => (Object.hasOwn(storage, key) ? storage[key] : null)),
    setItem: hidden((key: string, value: string) => void (storage[key] = String(value))),
    removeItem: hidden((key: string) => void delete storage[key]),
    clear: hidden(() => Object.keys(storage).forEach((key) => delete storage[key])),
    key: hidden((index: number) => Object.keys(storage)[index] ?? null),
    length: { get: () => Object.keys(storage).length, enumerable: false },
  });
  return storage as unknown as Storage;
}
