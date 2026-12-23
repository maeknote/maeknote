// Minimal stand-in for Electron's utilityProcess, recording forks/messages.
import { EventEmitter } from 'node:events'

// Shared through globalThis: tests import this file directly while the code under
// test gets a bundled copy of it.
export const forks = (globalThis.__fakeElectronForks ??= [])

class FakeChild extends EventEmitter {
  constructor() {
    super()
    this.messages = []
    this.killed = false
  }
  postMessage(message) {
    this.messages.push(message)
  }
  kill() {
    this.killed = true
    this.emit('exit', 0)
  }
}

export const utilityProcess = {
  fork() {
    const child = new FakeChild()
    forks.push(child)
    return child
  }
}
