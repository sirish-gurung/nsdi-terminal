'use strict'
const $ = selector => document.querySelector(selector)
const bridge = (action, data = {}) => window.webkit.messageHandlers.nsdi.postMessage({action, ...data})
const layouts = {
  single: ['Single', 'rectangle', 1],
  columns: ['Side by side', 'rectangle.split.2x1', 2],
  rows: ['Stacked', 'rectangle.split.1x2', 2],
  trio: ['Left + two right', 'sidebar.left', 3],
  grid: ['Four panes', 'rectangle.split.2x2', 4]
}
let testWorkspace=false
let projectIcons = {}
let removed = [], order = [], dragged = null
let projects = [], visible = [], current, home, symbols, toastTimer, busy = false
const dialog = $('dialog')
const search = $('#search')
function toast(text) {
  clearTimeout(toastTimer)
  $('#toast').textContent = text
  $('#toast').hidden = false
  toastTimer = setTimeout(() => $('#toast').hidden = true, 5300)
}
window.onunhandledrejection = event => toast(String(event.reason))
window.onerror = message => toast(message)
function make(tag, cls, text) {
  const el = document.createElement(tag)
  el.className = cls
  if (text) el.textContent = text
  return el
}
function icon(name) {
  const el = make('i','')
  el.dataset.icon = name
  paint(el)
  return el
}
function paint(el) {
  const png = symbols[el.dataset.icon] || symbols.terminal
  el.style.setProperty('--symbol','url(data:image/png;base64,' + png + ')')
}
function compact(path) {
  return path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
}
// Projects without an icon of their own get the NSDI logo.
function projectMark(project) {
  const own = projectIcons[project.path]
  const mark = make('img','projectMark' + (own?.dark ? ' onLight' : ''))
  mark.src = own?.src || 'nsdi.png'
  mark.alt = ''
  mark.draggable = false
  return mark
}
// Dark artwork on a clear background would vanish against the sidebar.
function isDark(image) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  context.drawImage(image,0,0,32,32)
  const {data} = context.getImageData(0,0,32,32)
  let solid = 0, light = 0
  for (let i=0;i<data.length;i+=4) {
    const alpha = data[i+3]/255
    solid += alpha
    light += alpha*(.21*data[i]+.72*data[i+1]+.07*data[i+2])/255
  }
  return solid < 32*32*.75 && light/solid < .45
}
async function loadIcons() {
  const icons = {}
  await Promise.all(Object.entries(await bridge('icons')).map(async ([path,src]) => {
    const image = new Image()
    image.src = src
    try {
      await image.decode()
      icons[path] = {src,dark:isDark(image)}
    } catch {} // Keep the logo when the icon can't be drawn.
  }))
  projectIcons = icons
  drawList()
}
function focusSearch() {
  if ($('dialog[open]')) return
  openSidebar()
  search.focus()
  search.select()
}
const section = p => activeSet(p) ? 'RUNNING' : p.pinned ? 'PINNED' : 'PROJECTS'
// The dragged order wins. Projects without a place yet, such as new ones, go first.
function sortProjects() {
  const place = new Map(order.map((path,i)=>[path,i]))
  const at = p => place.get(p.path) ?? -1
  projects.sort((a,b) => at(a)-at(b) || b.pinned-a.pinned || b.lastUsed-a.lastUsed || a.name.localeCompare(b.name))
}
// Reorder some projects among the places they already hold, leaving all others where they are.
async function reorder(paths) {
  const all = [...projects.map(p=>p.path).filter(path=>!order.includes(path)),...order]
  const moving = new Set(paths), queue = paths.slice()
  const next = all.map(path=>moving.has(path) ? queue.shift() : path)
  if (next.every((path,i)=>path===all[i])) return
  await bridge('order',{paths:next})
  order = next
  sortProjects()
}
async function nudgeProject(step) {
  const paths = visible.filter(p=>section(p)===section(current)).map(p=>p.path)
  const from = paths.indexOf(current?.path), to = from+step
  if (from < 0 || to < 0 || to >= paths.length) return
  paths.splice(to,0,...paths.splice(from,1))
  await reorder(paths)
  drawList()
  $('nav .active')?.scrollIntoView({block:'nearest'})
}
function sectionRows(row) {
  return [...$('nav').querySelectorAll('button')].filter(el=>el.dataset.section===row.dataset.section)
}
function placeDragged() {
  const {row,y} = dragged
  const middle = el => { const box = el.getBoundingClientRect(); return box.top+box.height/2 }
  const rows = sectionRows(row).filter(el=>el!==row)
  const next = rows.find(el=>y < middle(el))
  if (next) { if (next.previousElementSibling !== row) next.before(row) }
  else if (rows.length && rows.at(-1).nextElementSibling !== row) rows.at(-1).after(row)
}
async function endDrag(drop) {
  const {row,moving,timer} = dragged
  clearInterval(timer)
  if (!moving) { dragged = null; return }
  document.body.classList.remove('sorting')
  // Letting go of a moved row must not open that project.
  const swallow = e => { e.stopPropagation(); e.preventDefault() }
  $('nav').addEventListener('click',swallow,true)
  setTimeout(()=>$('nav').removeEventListener('click',swallow,true))
  const paths = sectionRows(row).map(el=>el.dataset.workspacePath)
  try { if (drop) await reorder(paths) }
  finally { dragged = null; drawList() }
}
$('nav').addEventListener('pointerdown',e => {
  const row = e.target.closest('button')
  if (e.button || !row || dragged || e.target.closest('.quick,.remove,.healthDot')) return
  dragged = {row,start:e.clientY,y:e.clientY}
})
document.addEventListener('pointermove',e => {
  if (!dragged || dragged.dropped) return
  if (!(e.buttons & 1)) return dropDragged(false)
  dragged.y = e.clientY
  if (!dragged.moving) {
    if (Math.abs(dragged.y-dragged.start) < 5) return
    // The list may have been redrawn since the press.
    const path = dragged.row.dataset.workspacePath
    dragged.row = [...$('nav').querySelectorAll('button')].find(el=>el.dataset.workspacePath===path)
    if (!dragged.row) { dragged = null; return }
    dragged.moving = true
    hideTip()
    dragged.row.classList.add('dragged')
    document.body.classList.add('sorting')
    dragged.timer = setInterval(() => {
      const {top,bottom} = $('nav').getBoundingClientRect()
      const step = dragged.y < top+22 ? -7 : dragged.y > bottom-22 ? 7 : 0
      if (step) { $('nav').scrollTop += step; placeDragged() }
    },16)
  }
  placeDragged()
})
const dropDragged = drop => {
  if (!dragged || dragged.dropped) return
  dragged.dropped = true
  endDrag(drop)
}
document.addEventListener('pointerup',() => dropDragged(true))
document.addEventListener('pointercancel',() => dropDragged(false))
window.addEventListener('blur',() => dropDragged(false))
document.addEventListener('keydown',e => {
  if (e.key !== 'Escape' || !dragged?.moving) return
  e.stopPropagation()
  e.preventDefault()
  dropDragged(false)
},true)
// The closed sidebar only has room for icons, so name the one under the mouse.
let tipRow = null
function hideTip() {
  if (tipRow) tipRow.title = tipRow.dataset.path
  tipRow = null
  $('#railTip').hidden = true
}
function showTip(row) {
  if (row === tipRow) return
  hideTip()
  if (!row || dragged?.moving || !$('aside').classList.contains('mini')) return
  tipRow = row
  row.dataset.path = row.title
  const name = row.getAttribute('aria-label')
  // The AI page is a native view that would cover the label, so use a system tooltip there.
  if (view === 'ai') { row.title = name; return }
  row.title = ''
  const tip = $('#railTip'), box = row.getBoundingClientRect()
  tip.textContent = name
  tip.hidden = false
  tip.style.left = box.right + 14 + 'px'
  tip.style.top = box.top + box.height/2 + 'px'
}
$('nav').addEventListener('mouseover',e => showTip(e.target.closest('button')))
$('nav').addEventListener('mouseleave',hideTip)
$('nav').addEventListener('scroll',hideTip)
$('nav').addEventListener('focusin',e => { if (e.target.matches('button:focus-visible')) showTip(e.target) })
$('nav').addEventListener('focusout',hideTip)
function drawList() {
  if (dragged?.moving) return // Redrawn when the drag ends.
  hideTip()
  const query = search.value.trim().toLowerCase()
  visible = projects.filter(p => (p.name + ' ' + p.path.split('/').pop()).toLowerCase().includes(query))
  const nav = $('nav')
  const offset = nav.scrollTop
  nav.replaceChildren()
  const labels = ['RUNNING','PINNED','PROJECTS']
  visible.sort((a,b) => labels.indexOf(section(a))-labels.indexOf(section(b)))
  for (const label of labels) {
    const group = visible.filter(p => section(p) === label)
    if (!group.length) continue
    const header = make('h3','',label)
    header.append(make('span','',String(group.length)))
    nav.append(header)
    for (const p of group) {
      const row = make('button',p === current ? 'active' : '')
      row.title = compact(p.path)
      row.dataset.workspacePath = p.path
      row.dataset.section = label
      row.setAttribute('aria-label',p.name)
      row.append(icon(p.pinned ? 'star.fill' : 'folder'), projectMark(p), make('span','',p.name))
      const remove = icon('xmark')
      remove.classList.add('remove')
      remove.title = 'Remove ' + p.name
      remove.onclick = e => { e.stopPropagation(); removeProject(p) }
      row.append(remove)
      if (activeSet(p)) {
        const running = sessions.get(p.path).tabs.some(tab=>tab.panes.some(item=>item.id))
        row.append(make('b',running ? 'live' : 'ended'))
      } else {
        const quick = icon('play.fill')
        quick.classList.add('quick')
        quick.title = 'Start ' + p.name
        row.append(quick)
      }
      row.onclick = e => {
        const start = e.target.closest('.quick') || (p === current && e.detail === 2)
        if (activeSet(p) || start) {
          search.value = ''
          search.blur()
        }
        select(p)
        if (start) launch()
      }
      decorateProject(row,p)
      nav.append(row)
    }
  }
  nav.scrollTop = offset
  if (!visible.length) nav.append(make('p','',query ? 'No matching projects' : 'Add a folder to get started.'))
}
function select(project, scroll = false, configure = false) {
  changeView('project')
  current = project
  for (const id of ['projectNote','claudeAgent','codexAgent']) $('#'+id).hidden = !current
  drawList()
  if (scroll) $('nav .active')?.scrollIntoView({block:'nearest'})
  showSessions(current,configure)
  updateHealthJump()
  if (docked && $('#sessions').hidden) setDock(false)
  if (docked) syncWeb()
  $('#code').hidden = $('#fresh').hidden = !current
  if (!current) return
  $('h1').textContent = current.name
  $('#path').textContent = compact(current.path)
  $('#pin').classList.toggle('pinned',current.pinned)
  $('#pin').title = current.pinned ? 'Unpin project' : 'Pin project'
  $('#pin').replaceChildren(icon(current.pinned ? 'star.fill' : 'star'))
  $('#launch').childNodes[1].textContent = activeSet(current) ? 'Back to terminals ' : 'Start terminals '
  for (const button of $('#layouts').children) button.classList.toggle('active',button.id === current.layout)
  const panes = $('#panes')
  panes.className = current.layout
  panes.replaceChildren()
  current.panes.slice(0,layouts[current.layout][2]).forEach((pane,index) => {
    const card = make('button','pane')
    card.title = 'Edit ' + pane.name + ' • ' + compact(pane.path)
    const row = make('div','row')
    const edit = icon('pencil')
    edit.className = 'edit'
    row.append(icon('terminal'),make('span','clip',pane.name),edit)
    const cmd = make('div','cmd')
    cmd.append(make('b','','❯'),make('span',pane.command ? 'clip' : 'clip idle',pane.command || 'Interactive zsh'))
    const path = make('div','path')
    path.append(make('bdi','',compact(pane.path)))
    card.append(row,path,cmd)
    card.onclick = () => editPane(index)
    panes.append(card)
  })
}
// A quiet load stays on the open page and leaves the sidebar and focus alone.
async function load(preferred = current?.path, quiet = false) {
  const result = await bridge('load')
  testWorkspace=result.testing
  home = result.home
  symbols = result.symbols
  $('#shortcut').hidden = !result.shortcut
  document.querySelectorAll('[data-icon]').forEach(paint)
  projects = result.projects
  order = result.order
  sortProjects()
  removed = result.removed
  $('#removed').hidden = !removed.length
  $('#removed b').textContent = String(removed.length)
  search.value = ''
  const next = projects.find(p => p.path === preferred) || projects[0]
  if (quiet && view !== 'project') {
    current = next
    changeView(view)
  } else select(next,true)
  loadIcons()
  if (!testWorkspace) scheduleHealth(true)
  if (!initialized) {
    initialized = true
    changeView('desk')
  } else if (!quiet && !activeSet(current)) focusSearch()
}
async function save(changes) {
  const workspace = {...current,...changes}
  await bridge('save',{workspace})
  Object.assign(current,changes)
  select(current,true,true)
  scheduleHealth(false,current.path)
}
for (const [key,[label,symbol,count]] of Object.entries(layouts)) {
  const button = make('button','')
  button.id = key
  button.title = label
  button.setAttribute('aria-label',label)
  button.onclick = () => {
    const panes = current.panes.slice()
    while (panes.length < count) panes.push({name:'Shell ' + (panes.length+1),path:panes[0].path,command:''})
    return save({layout:key, panes})
  }
  const mark = make('i','')
  mark.dataset.icon = symbol
  button.append(mark)
  $('#layouts').append(button)
}
function modal(title, submit, options = {}) {
  $('dialog h2').textContent = title
  $('#notice').textContent = options.notice || ''
  $('#notice').hidden = !options.notice
  $('#name').parentElement.hidden = options.name === undefined
  $('#name').required = options.name !== undefined
  $('#name').value = options.name || ''
  $('#details').hidden = !options.pane
  $('#save').textContent = options.button || 'Save'
  $('form').onsubmit = async e => {
    e.preventDefault()
    const name = $('#name').value.trim()
    if ($('#name').required && !name) return $('#name').focus()
    try {
      await submit(name)
      dialog.close()
    } catch (error) {
      $('#notice').hidden = false
      $('#notice').textContent = String(error)
    }
  }
  dialog.showModal()
  if ($('#name').required) $('#name').select()
}
function editPane(index) {
  const pane = current.panes[index]
  let path = pane.path
  $('#command').value = pane.command
  for (const preset of $('#presets').children) {
    preset.onclick = () => {
      $('#command').value = preset.dataset.command
      $('#command').focus()
    }
  }
  $('#folder').textContent = compact(path)
  $('#folder').onclick = async () => {
    path = await bridge('choose',{path}) || path
    $('#folder').textContent = compact(path)
  }
  modal('Edit pane',name => {
    const panes = current.panes.slice()
    panes[index] = {name,path,command:$('#command').value.trim()}
    return save({panes})
  },{name:pane.name,pane:true})
}
$('#launch').onclick = () => launch()
$('#fresh').onclick = () => launch(true)
$('#pin').onclick = () => save({pinned:!current.pinned})
$('#code').onclick = () => bridge('code',{path:current.path})
$('#path').onclick = () => bridge('reveal',{path:current.path})
$('#cancel').onclick = () => dialog.close()
$('#refresh').onclick = () => load()
$('#add').onclick = async () => {
  const path = await bridge('add')
  if (path) await load(path)
}
$('#more').onclick = () => {
  for (const id of ['rename','reset','hide']) $('#'+id).hidden = !current
  $('#restore').hidden = !removed.length
  $('#menu').hidden = !$('#menu').hidden
}
$('#rename').onclick = () => modal('Rename workspace',name => save({name}),{name:current.name})
$('#reset').onclick = () => modal('Reset layout?',async () => {
  await bridge('reset',{path:current.path})
  await load()
},{notice:'Replace saved panes and startup commands with the suggested folders for ' + current.name + '?',button:'Reset'})
function removeProject(project) {
  const tabs = sessions.get(project.path)?.tabs || []
  const running = tabs.some(tab=>tab.panes.some(item=>item.id))
  modal('Remove ' + project.name + '?',async () => {
    await bridge('hide',{path:project.path})
    for (const tab of sessions.get(project.path)?.tabs || []) {
      tab.panes.forEach(endPane)
      tab.el.remove()
    }
    sessions.delete(project.path)
    await load(current?.path,true)
  },{notice:(running ? 'This ends its running terminals. ' : '') +
    'The folder and its files stay on your Mac. You can add the project back later with its saved layout.',button:'Remove'})
}
function drawRemoved() {
  $('#removedList').replaceChildren(...removed.map(p => {
    const row = make('div','removedRow')
    const label = make('div','')
    label.append(make('strong','clip',p.name),make('small','clip',compact(p.path)))
    label.title = p.path
    const back = make('button','','Add back')
    back.setAttribute('aria-label','Add back ' + p.name)
    back.onclick = () => restoreProjects(p)
    row.append(label,back)
    return row
  }))
  $('#restoreAll').hidden = removed.length < 2
}
async function restoreProjects(project) {
  await bridge('restore',project ? {path:project.path} : {})
  await load(current?.path,true)
  drawRemoved()
  if (!removed.length) $('#removedPanel').close()
  toast(project ? project.name + ' is back in your projects.' : 'All projects are back.')
}
$('#hide').onclick = () => removeProject(current)
$('#removed').onclick = $('#restore').onclick = () => {
  drawRemoved()
  $('#removedPanel').showModal()
}
$('#restoreAll').onclick = () => restoreProjects()
$('#closeRemoved').onclick = () => $('#removedPanel').close()
search.oninput = () => {
  drawList()
  if (visible.length) select(visible[0],true)
  else select(null)
}
document.addEventListener('mousedown',e => {
  if (!e.target.closest('#menu,#more')) $('#menu').hidden = true
  dragFrom = e.button === 0 && e.target.matches('header,.brand,header .spacer') ? e : null
})
// A native drag swallows the mouse release, so wait for movement or header clicks are lost.
let dragFrom = null
document.addEventListener('mousemove',e => {
  if (!dragFrom) return
  if (!(e.buttons & 1)) { dragFrom = null; return }
  if (Math.hypot(e.screenX-dragFrom.screenX,e.screenY-dragFrom.screenY) < 4) return
  dragFrom = null
  bridge('drag')
})
document.addEventListener('mouseup',() => { dragFrom = null })
$('#menu').onclick = () => $('#menu').hidden = true
document.addEventListener('keydown',e => {
  if ($('dialog[open]')) return
  if (e.metaKey) {
    const actions = {t:()=>{if (current) {select(current);launch(true)}},o:()=>$('#add').click(),r:()=>load()}
    if (['1','2','3','4','n','b','k'].includes(e.key)) {
      e.preventDefault()
      return studioShortcut(e.key)
    }
    if (actions[e.key]) {
      e.preventDefault()
      actions[e.key]()
    }
    return
  }
  if (view !== 'project' && e.target===search && e.key==='Enter') search.oninput()
  if (e.target.closest('.xterm') || (view !== 'project' && e.target !== search)) return
  if (e.key === 'Escape') {
    $('#menu').hidden = true
    search.value = ''
    select(current || projects[0],true)
    focusSearch()
  }
  if (e.key === 'Enter' && (e.target === search || e.target === document.body)) {
    e.preventDefault()
    launch(e.shiftKey)
  }
  if (['ArrowUp','ArrowDown'].includes(e.key) && visible.length) {
    e.preventDefault()
    if (e.altKey) return nudgeProject(e.key === 'ArrowUp' ? -1:1)
    const i = visible.indexOf(current) + (e.key === 'ArrowUp' ? -1:1)
    select(visible[(i+visible.length)%visible.length],true)
    focusSearch()
  }
})
let initialized = false
const loaded = load()
async function checkUI() {
  await loaded
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
  const display = item => {
    const buffer = item.term.buffer.active
    return Array.from({length:buffer.length},(_,i)=>buffer.getLine(i)?.translateToString(true)).join('\n')
  }
  const until = async (item, token) => {
    for (let i=0; i<100; i++) {
      if (display(item).includes(token)) return
      await wait(80)
    }
    throw Error('Missing '+token+' in '+item.term.cols+'x'+item.term.rows+' • '+display(item).slice(-320))
  }
  await new Promise(resolve=>setTimeout(resolve,120))
  const first = projects.find(p=>p.panes[0].path !== p.panes[1]?.path) || projects[0]
  const second = projects.find(p=>p!==first)
  if (!first || !second) throw Error('Two project folders required for the switch test')
  const fixture = (p, layout) => ({...p, layout, panes:p.panes.slice(0,2).map((pane,i)=>({
    ...pane,command:"printf 'NSDI_%s\\n' " + (i+1)
  }))})
  const a = fixture(first,'columns'), b = fixture(second,'single')
  projects = [a,b,...projects.filter(p=>p!==first && p!==second)]
  select(a)
  await launch()
  const initial = activeSet(a)
  const [left,right] = initial.panes
  await Promise.all([until(left,'NSDI_1'),until(right,'NSDI_2')])
  await bridge('input',{id:left.id,text:"printf 'ALIVE_%s\\n' $$; sleep 1; printf 'DONE_%s\\n' $$\r"})
  await wait(180)
  select(b)
  await launch()
  await until(activeSet(b).panes[0],'NSDI_1')
  changeView('desk')
  if ($('#liveCount').textContent !== '3 shells') throw Error('Shell metric mismatch')
  changeView('notes')
  await until(left,'DONE_' + display(left).match(/ALIVE_(\d+)/)?.[1])
  const projectButton = [...$('nav').querySelectorAll('button')].find(row=>row.dataset.workspacePath===a.path)
  projectButton.click()
  if (current!==a || !left.term.element.contains(document.activeElement)) throw Error('Sidebar focus failed')
  if (activeSet(a)!==initial || byID.size!==3) throw Error('Workspace lost')
  await bridge('input',{id:right.id,text:"printf 'BACK_%s\\n' ok\r"})
  await until(right,'BACK_ok')
  await bridge('input',{id:right.id,text:"sleep 30\r"})
  await wait(220)
  await bridge('input',{id:right.id,text:"\u0003"})
  await bridge('input',{id:right.id,text:"printf 'INT_%s\\n' ok\r"})
  await until(right,'INT_ok')
  await launch(true)
  const fresh = activeSet(a)
  await until(fresh.panes[0],'NSDI_1')
  if (fresh === initial || byID.size !== 5) throw Error('New tab failed')
  removeTab(a,fresh)
  if (byID.size !== 3 || activeSet(a) !== initial) throw Error('Wrong tab closed')
  const hot = right.term.element.querySelector('textarea')
  right.term.focus()
  hot.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',code:'ArrowUp',keyCode:38,bubbles:true,cancelable:true}))
  if (current !== a) throw Error('Terminal keys changed the project')
  await bridge('input',{id:right.id,text:'\u0003'})
  const original = left.term.cols
  toggleSidebar()
  await wait(200)
  if (left.term.cols <= original) throw Error('No terminal resize')
  toggleSidebar()
  await wait(300)
  return JSON.stringify({projects:projects.length,live:byID.size,columns:left.term.cols,rows:left.term.rows})
}
