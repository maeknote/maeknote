/**
 * Module-level refs shared between PersistentTerminalHost and RightPanel so
 * the terminal's stable DOM mount node can be parked back into the hidden
 * host synchronously during RightPanel's unmount — avoiding a brief window
 * where the mount is orphaned from the document after its slot is removed.
 */
const refs: {
  mount: HTMLElement | null
  hiddenHost: HTMLElement | null
} = {
  mount: null,
  hiddenHost: null
}

export function setPersistentTerminalRefs(mount: HTMLElement, hiddenHost: HTMLElement): void {
  refs.mount = mount
  refs.hiddenHost = hiddenHost
}

export function clearPersistentTerminalRefs(): void {
  refs.mount = null
  refs.hiddenHost = null
}

export function parkTerminalMount(): void {
  const { mount, hiddenHost } = refs
  if (mount && hiddenHost && mount.parentElement !== hiddenHost) {
    hiddenHost.appendChild(mount)
  }
}
