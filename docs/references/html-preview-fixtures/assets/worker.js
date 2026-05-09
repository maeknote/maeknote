self.onmessage = (event) => {
  self.postMessage(`Worker received: ${event.data}`)
}
