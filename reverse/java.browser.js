// In a page the server answers what worker.groovy answers in Node.

let server

/** `answer`: takes a question and gives a promise of its answer, both as in worker.groovy. */
export const useServer = answer => { server = answer }

export const ask = question => server(question)
export const transpile = source => ask({ source })
export const inspect = source => ask({ inspect: source })
export const runtime = async () => (await ask({ runtime: true })).js
