'use strict'

// Keep the emulator DOM and the PTY mounted together, even for hidden tabs.
const sessions = new Map()
const byID = new Map()
function activeSet(project) {
  return sessions.get(project?.path)?.active
}
// Beside another app or the AI panel, a narrow window starts with the sidebar closed.
function sidebarCrowded() {
  return innerWidth<=1250 && (docked || document.body.classList.contains('paired'))
}
function sidebarOpen() {
  const state = document.body.classList
  return !state.contains('collapsed') && (!sidebarCrowded() || state.contains('withSidebar'))
}
function syncSidebar() {
  const open = sidebarOpen()
  if (open) hideTip()
  $('aside').classList.toggle('mini',!open)
  $('#toggle').setAttribute('aria-expanded',String(open))
}
function openSidebar() {
  document.body.classList.remove('collapsed')
  if (sidebarCrowded()) document.body.classList.add('withSidebar')
  syncSidebar()
}
// Called by HeaderClick.swift. Controls, labels and open menus keep their own clicks.
function headerEmptyAt(x, y) {
  if ($('dialog[open]') || !$('#menu').hidden) return false
  return !!document.elementFromPoint(x,y)?.matches('header,header .spacer,header #tabs')
}
function toggleSidebar() {
  if (!sidebarOpen()) openSidebar()
  else {
    if (sidebarCrowded()) document.body.classList.remove('withSidebar')
    else document.body.classList.add('collapsed')
    // A hidden search must not keep filtering the project icons.
    if (search.value) { search.value = ''; drawList() }
    search.blur()
    syncSidebar()
  }
  positionRail()
  if (!$('#sessions').hidden) activeSet(current)?.focused.term.focus()
}
function showSessions(project, configure) {
  const active = activeSet(project)
  const live = active && !configure
  $('#sessions').hidden = !live
  $('.content').hidden = !project || !!live
  $('#configure').hidden = !live
  $('#title').textContent = live ? project.name : 'zsh'
  $('#fresh').title = 'Start another tab with your saved layout  ⌘T'
  const tabs = $('#tabs')
  tabs.replaceChildren()
  for (const el of $('#sessions').children) el.hidden = !live || el !== active.el
  if (!live) return
  const group = sessions.get(project.path)
  group.tabs.forEach(tab => {
    const tabButton = make('button',tab === active ? 'chosen' : '', (tab.layout === 'single' ? tab.panes[0].pane.name + ' ' : 'Tab ') + tab.number)
    tabButton.onclick = () => {
      group.active = tab
      select(project)
    }
    const close = make('button','close')
    close.append(icon('xmark'))
    close.title = 'Close this tab'
    close.onclick = () => closeTab(project,tab)
    const pair = make('div','pair')
    pair.append(tabButton,close)
    tabs.append(pair)
  })
  $('.chosen')?.scrollIntoView({block:'nearest'})
  for (const item of active.panes) item.fit.fit()
  if (document.activeElement !== search) active.focused.term.focus()
}

async function receive(id, bytes) {
  const pane = byID.get(id)
  if (!pane) return
  const data = Uint8Array.from(atob(bytes),ch => ch.charCodeAt(0))
  return new Promise(resolve => pane.term.write(data, () => resolve(true)))
}
function shellEnded(id) {
  const item = byID.get(id)
  if (!item) return
  byID.delete(id)
  item.id = null
  item.lastExit = null
  item.busy = false
  item.term.options.disableStdin = true
  item.restart.hidden = false
  item.frame.classList.add('exited')
  item.term.write('\r\n\x1b[90mShell exited.\x1b[0m\r\n')
  drawList()
  if (view === 'desk') drawDesk()
}

function control(symbol, title, click) {
  const button = make('button','')
  button.append(icon(symbol))
  button.title = title
  button.setAttribute('aria-label',title)
  button.onclick = click
  return button
}

async function startPane(item) {
  const {term,pane} = item
  item.restart.hidden = true
  item.frame.classList.remove('exited')
  term.options.disableStdin = false
  item.fit.fit()
  try {
    const id = await bridge('start',{pane,cols:term.cols,rows:term.rows})
    if (item.closed) return bridge('stop',{id})
    item.id = id
    byID.set(item.id,item)
    scheduleHealth(false,current?.path)
    drawList()
    if (view === 'desk') drawDesk()
  } catch (err) {
    item.restart.hidden = false
    item.frame.classList.add('exited')
    term.options.disableStdin = true
    term.writeln('Could not start shell: ' + err)
    throw err
  }
}
function attachPane(project, tab, pane) {
  const frame = make('section','shell')
  const bar = make('div','shellHeader')
  const surface = make('div','screen')
  const term = new Terminal({
    fontFamily:'"SF Mono", Menlo, monospace',lineHeight:1.18,
    scrollback:6000, cursorBlink:true, cursorStyle:'block', macOptionIsMeta:true,
    theme:shellColors(),fontSize:prefs.size
  })
  const fit = new FitAddon.FitAddon()
  term.loadAddon(fit)
  const restart = make('button','restart','Restart')
  restart.hidden = true
  const item = {frame,surface,term,fit,pane,restart,id:null}
  tab.restoreSize=()=>tab.el.querySelector('.expanded .paneZoom')?.click()
  restart.onclick = async () => {
    term.reset()
    await startPane(item)
    term.focus()
  }
  const zoom = control('arrow.up.left.and.arrow.down.right','Toggle pane size',() => {
    const restore = frame.classList.toggle('expanded')
    tab.el.classList.toggle('zoom',restore)
    zoom.replaceChildren(icon(restore?'arrow.down.right.and.arrow.up.left':'arrow.up.left.and.arrow.down.right'))
    term.focus()
  })
  zoom.classList.add('paneZoom')
  if (tab.layout === 'single') zoom.hidden = true
  const close = control('xmark','Close ' + pane.name,() => closePane(project,tab,item))
  close.classList.add('close')
  const folder = make('span','clip',pane.path.split('/').pop() || '/')
  folder.title = pane.path
  if (folder.textContent.toLowerCase() === pane.name.toLowerCase()) folder.hidden = true
  bar.append(make('b','live'),make('strong','clip',pane.name),folder,restart,zoom,close)
  frame.append(bar,surface)
  tab.el.append(frame)
  term.open(surface)
  monitorPrompt(item)
  enableLinks(term,surface)
  term.onData(text => {
    if (item.id) bridge('input',{id:item.id,text})
  })
  term.onResize(({cols,rows}) => {
    if (item.id) bridge('resize',{id:item.id,cols,rows})
  })
  surface.addEventListener('focusin', () => { tab.focused = item })
  frame.onmousedown = e => {
    if (!e.target.closest('button,.xterm')) term.focus()
  }
  item.observer = new ResizeObserver(() => {
    if (surface.clientWidth && surface.clientHeight) fit.fit()
  })
  item.observer.observe(surface)
  tab.panes.push(item)
}

function endPane(item) {
  item.closed = true
  if (item.id) {
    byID.delete(item.id)
    bridge('stop',{id:item.id})
  }
  item.observer.disconnect()
  item.term.dispose()
}
function removePane(project,tab,item) {
  if (item.closed) return
  if (tab.panes.length === 1) return removeTab(project,tab)
  if (item.frame.classList.contains('expanded')) tab.restoreSize()
  const index = tab.panes.indexOf(item)
  tab.panes.splice(index,1)
  endPane(item)
  item.frame.remove()
  if (tab.focused === item) tab.focused = tab.panes[Math.min(index,tab.panes.length-1)]
  // Rearrange this tab only. The saved workspace layout stays as it is.
  tab.layout = {1:'single',2:'columns',3:'trio'}[tab.panes.length]
  tab.el.className = 'set ' + tab.layout
  if (tab.layout === 'single') tab.panes[0].frame.querySelector('.paneZoom').hidden = true
  drawList()
  showSessions(project)
  scheduleHealth(false,project.path)
}
function closePane(project,tab,item) {
  // A startup command may not have reported in yet, so treat it as running.
  const running = item.id && (item.busy ?? !!item.pane.command)
  if (!running) return removePane(project,tab,item)
  modal('Close ' + item.pane.name + '?',()=>removePane(project,tab,item),{
    notice:'A command is still running in this terminal. Closing it ends that command.',button:'Close terminal'
  })
}

function removeTab(project,tab) {
  const group = sessions.get(project.path)
  tab.panes.forEach(endPane)
  tab.el.remove()
  group.tabs.splice(group.tabs.indexOf(tab),1)
  if (!group.tabs.length) sessions.delete(project.path)
  else if (group.active === tab) group.active = group.tabs.at(-1)
  select(project,true)
}
function closeTab(project,tab) {
  if (!tab.panes.some(item=>item.id)) return removeTab(project,tab)
  modal('Close tab ' + tab.number + '?',()=>removeTab(project,tab),{
    notice:'This ends the shells and running jobs in this tab of ' + project.name + '.',button:'Close tab'
  })
}

// Starting a project also runs its server in the first terminal. A startup
// command saved in Layout wins, unless it would start the same server twice.
async function startFirst(item) {
  const saved = item.pane.command
  try {
    const server = await bridge('health',{kind:'server',path:item.pane.path})
    if (item.closed) return
    const same = command => command.replace(/^(npm|pnpm|yarn|bun)( run)? /,'')
    if (server.command && (!saved || same(saved) === same(server.command))) {
      const up = server.ports.length > 0
      item.pane = {...item.pane,command:up ? '' : saved || server.command}
      if (up) toast('Server already running on :' + server.ports.join(', :'))
    }
  } catch (err) {
    if (item.closed) return
    toast('Could not check for a running server: ' + err)
  }
  return startPane(item)
}

async function launch(fresh = false, agent = null) {
  if (!current || busy) return
  const project = current
  search.value = ''
  search.blur()
  if (!fresh && activeSet(project)) return select(project,true)
  busy = true
  try {
    await bridge('open',{workspace:project})
    project.lastUsed = Date.now()/1000
    const group = sessions.get(project.path) || {tabs:[],counter:0}
    sessions.set(project.path,group)
    const layout = agent ? 'single' : project.layout
    const tab = {number:++group.counter,layout,panes:[],el:make('div','set ' + layout)}
    group.tabs.push(tab)
    group.active = tab
    $('#sessions').append(tab.el)
    if (agent) {
      attachPane(project,tab,{name:agent === 'codex' ? 'Codex' : 'Claude Code',path:project.path,command:agent})
    } else {
      for (const pane of project.panes.slice(0,layouts[layout][2])) attachPane(project,tab,pane)
    }
    tab.focused = tab.panes[0]
    if (current === project && view === 'project') select(project,true)
    else { tab.el.hidden = true; drawList() }
    const results = await Promise.allSettled(tab.panes.map((item,i) => !i && !fresh ? startFirst(item) : startPane(item)))
    const failed = results.find(result=>result.status === 'rejected')
    if (failed) throw failed.reason
  } finally { busy = false }
}

document.addEventListener('DOMContentLoaded',() => {
  $('#toggle').onclick = toggleSidebar
  $('.search').addEventListener('click',() => { if (!sidebarOpen()) focusSearch() })
  // Docking, pairing and resizing can all open or close the sidebar.
  new MutationObserver(syncSidebar).observe(document.body,{attributes:true,attributeFilter:['class']})
  addEventListener('resize',syncSidebar)
  $('#configure').onclick = () => select(current,false,true)
})
