'use strict'

// xterm draws URLs as plain text. Find them and hand clicks to the default browser.
const urlPattern = /\bhttps?:\/\/[^\s"'<>`{}|\\^]+/gi

function trimURL(text) {
  for (;;) {
    const last = text.at(-1)
    const opener = {')':'(',']':'['}[last]
    if (opener ? text.split(last).length > text.split(opener).length : '.,;:!?'.includes(last)) text = text.slice(0,-1)
    else return text
  }
}

function openLink(event, url) {
  if (event.button === 0) bridge('link',{url}).catch(error => toast(String(error)))
}

function findLinks(term, row) {
  const buffer = term.buffer.active
  let first = row - 1
  while (first > 0 && buffer.getLine(first)?.isWrapped) first--
  // Track each character's cell, since a wide character fills two columns.
  let text = ''
  const cells = []
  for (let y = first; y === first || buffer.getLine(y)?.isWrapped; y++) {
    const line = buffer.getLine(y)
    if (!line) break
    for (let x = 0; x < line.length; x++) {
      const cell = line.getCell(x)
      if (!cell.getWidth()) continue
      const chars = cell.getChars() || ' '
      text += chars
      for (let i = 0; i < chars.length; i++) cells.push({x:x+1,y:y+1})
    }
  }
  const links = []
  for (const match of text.matchAll(urlPattern)) {
    const url = trimURL(match[0])
    if (!URL.canParse(url)) continue
    const range = {start:cells[match.index],end:cells[match.index+url.length-1]}
    if (range.start.y <= row && range.end.y >= row) links.push({range,text:url})
  }
  return links
}

function enableLinks(term, surface) {
  const actions = {
    // Dragging across a link selects its text instead of opening it.
    activate:(event,url) => { if (!term.hasSelection()) openLink(event,url) },
    hover:(_,url) => { surface.title = url },
    leave:() => { surface.removeAttribute('title') }
  }
  term.options.linkHandler = actions
  term.registerLinkProvider({
    provideLinks(row, done) { done(findLinks(term,row).map(link => ({...link,...actions}))) }
  })
}
