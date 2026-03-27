declare global {
  interface Map<K, V> {
    getOrInsertComputed?(key: K, init: (key: K) => V): V
    getOrInsert?(key: K, defaultValue: V): V
  }
}

if (typeof Map.prototype.getOrInsertComputed !== 'function') {
  Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
    value: function getOrInsertComputed<K, V>(this: Map<K, V>, key: K, init: (key: K) => V): V {
      if (this.has(key)) {
        return this.get(key) as V
      }
      const value = init(key)
      this.set(key, value)
      return value
    },
    configurable: true,
    writable: true,
  })
}

if (typeof Map.prototype.getOrInsert !== 'function') {
  Object.defineProperty(Map.prototype, 'getOrInsert', {
    value: function getOrInsert<K, V>(this: Map<K, V>, key: K, defaultValue: V): V {
      if (this.has(key)) {
        return this.get(key) as V
      }
      this.set(key, defaultValue)
      return defaultValue
    },
    configurable: true,
    writable: true,
  })
}

export {}
