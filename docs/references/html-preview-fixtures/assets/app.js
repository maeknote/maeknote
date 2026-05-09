const counter = document.querySelector('#counter')
const increment = document.querySelector('#increment')
const loadJson = document.querySelector('#load-json')
const jsonOutput = document.querySelector('#json-output')
const runWorker = document.querySelector('#run-worker')
const workerOutput = document.querySelector('#worker-output')
const remoteImage = document.querySelector('#remote-image')
const remoteStatus = document.querySelector('#remote-status')

increment.addEventListener('click', () => {
  counter.textContent = String(Number(counter.textContent) + 1)
})

loadJson.addEventListener('click', async () => {
  const response = await fetch('./data/sample.json')
  jsonOutput.textContent = JSON.stringify(await response.json(), null, 2)
})

runWorker.addEventListener('click', () => {
  const worker = new Worker('./assets/worker.js')
  worker.onmessage = (event) => {
    workerOutput.textContent = event.data
    worker.terminate()
  }
  worker.postMessage('html-preview')
})

remoteImage.addEventListener('error', () => {
  remoteStatus.textContent = 'Remote image blocked'
})
