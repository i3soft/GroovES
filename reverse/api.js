// What is known of JavaScript and the browser: the converter relies on it, and the mock browser keeps to it.

const words = s => new Set(s.trim().split(/\s+/))

/** What a method of this name returns, whoever it belongs to. `string?` is a string or null. */
export const RETURNS = Object.fromEntries(Object.entries({
  string: 'trim trimStart trimEnd toLowerCase toUpperCase toLocaleLowerCase toLocaleUpperCase padStart padEnd charAt substring substr toFixed toPrecision toISOString toLocaleString toLocaleDateString toLocaleTimeString toString join normalize toDataURL replace replaceAll repeat fromCharCode btoa atob',
  'string?': 'getItem getAttribute',
  boolean: 'test includes startsWith endsWith hasAttribute hasOwnProperty some every isArray isInteger isFinite isNaN matches has contains',
  int: 'indexOf lastIndexOf findIndex push unshift now',
  date: 'getTime getFullYear getMonth getDate getDay getHours getMinutes getSeconds getMilliseconds',
  array: 'split map filter slice concat splice keys entries values from querySelectorAll getElementsByTagName getElementsByClassName',
  object: 'createElement createTextNode createDocumentFragment getContext getBoundingClientRect then'
}).flatMap(([kind, names]) => [...words(names)].map(n => [n, kind])))

/** What a property of this name holds, for the names only the page's own objects have. The second list is for a `location`. */
export const HOLDS = Object.fromEntries(Object.entries({
  '~string': 'innerHTML outerHTML className tagName nodeName userAgent cssText textContent',
  number: `offsetWidth offsetHeight offsetLeft offsetTop clientWidth clientHeight clientX clientY pageX pageY scrollTop scrollLeft
    scrollWidth scrollHeight innerWidth innerHeight devicePixelRatio`
}).flatMap(([kind, names]) => [...words(names)].map(n => [n, kind])))
export const LOCATION = words('href origin protocol host hostname port pathname search hash')

/** Objects every page has: reading a member of one never throws. */
export const PRESENT = words(`window document navigator location localStorage sessionStorage console history screen performance globalThis
  Math JSON Object Array String Number Boolean Date Promise Reflect RegExp Error Symbol Map Set URL Intl crypto CSS self`)

/** Functions and objects of the page a class member can hide. globalThis reaches them. */
export const GLOBALS = words(`${[...PRESENT].join(' ')} setTimeout setInterval clearTimeout clearInterval requestAnimationFrame
  cancelAnimationFrame queueMicrotask fetch alert confirm prompt atob btoa open close print focus blur scroll scrollTo scrollBy stop parseInt parseFloat
  isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI getComputedStyle matchMedia getSelection structuredClone`)

/** Globals an element or a document has a member of the same name as: in an event handler GroovES looks there first. */
export const HIDDEN_IN_HANDLERS = words('URL name title open close focus blur scroll scrollTo scrollBy stop status origin event')

/** Callers that drop what the function they are given returns, and with a dot, properties whose function's result is dropped. */
export const DROPS_RESULT = words(`forEach setTimeout setInterval requestAnimationFrame queueMicrotask nextTick $nextTick addEventListener removeEventListener
  .onload .onerror .onsuccess .onupgradeneeded .onblocked .oncomplete .onmessage .onopen .onclose .onloadend .onprogress .ontimeout .onabort
  .onended .onstop .onstart .onresult .onend .ondataavailable .onreadystatechange`)

/** Callers that run the function they are given before they return. */
export const RUNS_NOW = words('forEach map filter some every find findIndex reduce sort flatMap')

export const STRING_ONLY = words('trim split replace replaceAll toLowerCase toUpperCase charAt charCodeAt startsWith endsWith padStart padEnd match substring substr localeCompare codePointAt')
export const ARRAY_ONLY = words('forEach map filter push pop shift unshift reduce some every sort splice join find findIndex reverse flat flatMap')
