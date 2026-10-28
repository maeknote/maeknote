import { EventEmitter } from 'node:events'
export default {
  watch(path, options) {
    const watcher = new EventEmitter()
    watcher.close = async () => {}
    watcher.getWatched = () => ({})
    globalThis.__maekTestWatchers.push({ path, options, watcher })
    return watcher
  }
}
