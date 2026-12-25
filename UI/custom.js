'use strict'

// Palettes share the same tokens in the shell, sidebar, widgets and dialogs.
const schemes = {
  summit: ['Summit','#0c141c','#101b26','#172531','#182e40','#304657','#ffaa54','#8bcbf4','#9baaaf','#08121b'],
  forest: ['Pine','#0d1815','#11231e','#183129','#224638','#335647','#9ae6ac','#ffc07a','#a3bfb0','#091611'],
  glacier: ['Glacier','#0e1829','#112239','#1a304b','#244463','#39587a','#83e3ff','#b7ceff','#a5bddb','#091527'],
  ember: ['Ember','#1a1313','#241918','#342321','#50322c','#623c33','#ff9562','#ffcb81','#cbada2','#160e0c'],
  mono: ['Graphite','#101112','#191a1c','#202225','#313438','#43474a','#ecf0f3','#b7dcff','#aab1b8','#0a0b0d'],
  violet: ['Arcade','#141223','#1b182b','#231f36','#3b3057','#473e60','#bbf79e','#c4acff','#aba3c8','#121122']
}
const backdrops = {summit:'Himalayan ride',aurora:'Northern lights',plain:'Solid',photo:'My photo'}
const cards = {recent:'Workspaces',sticky:'Sticky notes',running:'Running projects',queue:'Open tasks',
  clocks:'World clock',tools:'AI shortcuts',pins:'Pinned projects'}
const stats = {shells:'Live shells',tasks:'Tasks done',timer:'Focus timer'}
const dashboardDefaults = {wideWidgets:[],columnSplit:50,recentHeight:0,stickyHeight:0,compactBanner:false}
const defaults = {...dashboardDefaults,theme:'summit',banner:'summit',photo:'',position:50,greeting:'',name:'',size:13,compact:false,
  widgets:['banner','metrics','recent','sticky'],metrics:Object.keys(stats),width:435,
  clocks:['Asia/Kathmandu','America/New_York','Europe/London'],duration:25}
let prefs = structuredClone(defaults)
let savedPrefs
let docked = false, expandAI = false
const settingsDialog = $('#appearancePanel')
const customReady = bridge('preferences').then(data=>{
  prefs = {...structuredClone(defaults),...data}
  applyStyle()
})

function shellColors() {
  const [,,,,,,accent,second,,bg] = schemes[prefs.theme]
  return {background:bg,foreground:'#dfebf3',cursor:accent,selectionBackground:second+'55',
    black:'#283645',red:'#ff8380',green:'#73dfac',yellow:'#f2cf85',blue:'#80bfff',
    magenta:'#c6a4ff',cyan:'#58dfee',white:'#e4f0ff',brightBlack:'#8da2b9'}
}
function applyStyle() {
  const root = document.documentElement
  const colors = schemes[prefs.theme] || schemes.summit
  const keys = ['bg','side','panel','hover','line','accent','alt','muted','term']
  keys.forEach((key,i)=>root.style.setProperty('--'+key,colors[i+1]))
  const image = prefs.banner === 'photo' ? 'url("'+prefs.photo+'")' :
    prefs.banner === 'plain' ? 'none' : 'url('+prefs.banner+'.png)'
  root.style.setProperty('--backdrop',image)
  root.style.setProperty('--crop',prefs.position+'%')
  root.style.setProperty('--fontSize',prefs.size+'px')
  document.body.dataset.banner = prefs.banner
  document.body.classList.toggle('dense',prefs.compact)
  for (const tab of sessions.values()) for (const set of tab.tabs) for (const pane of set.panes) {
    pane.term.options.theme = shellColors()
    pane.term.options.fontSize = prefs.size
    if (pane.frame.clientWidth) pane.fit.fit()
  }
  applyDashboardLayout()
  positionRail()
}

function applyDashboardLayout() {
  $('#desk .scene').classList.toggle('compactBanner',prefs.compactBanner)
  $('.lower').style.setProperty('--split',prefs.columnSplit/100)
  $('#columnGrip').setAttribute('aria-valuenow',prefs.columnSplit)
  for (const grip of all('.lower .rowGrip')) {
    const height = prefs[grip.dataset.dimension]
    grip.parentElement.style.setProperty('--card-height',height ? height+'px' : '')
  }
}

// Fill single vacancies when a full-width widget breaks up a pair.
function arrangeCards() {
  const lower = $('.lower')
  const ids = prefs.widgets.filter(id => id in cards)
  const wide = new Set(prefs.wideWidgets)
  let pending, firstPair
  const rows = []
  for (const id of ids) {
    if (wide.has(id)) {
      pending = null
      rows.push([id])
    } else if (pending) {
      pending.push(id)
      firstPair ??= rows.length
      pending = null
    } else {
      pending = [id]
      rows.push(pending)
    }
  }
  lower.hidden = !ids.length
  lower.classList.toggle('one',!firstPair)
  $('#columnGrip').style.gridRow = firstPair || 'auto'
  for (const row of rows) for (const id of row) {
    const card = $('[data-widget="'+id+'"]')
    card.classList.toggle('fullRow',row.length===1)
    const toggle = card.querySelector('.widgetWidth')
    if (!toggle) continue
    toggle.hidden = ids.length === 1
    toggle.setAttribute('aria-pressed',wide.has(id))
    toggle.title = wide.has(id) ? 'Use automatic width' : 'Use full width'
  }
}

async function moveWidget(id,target,edge) {
  const previous = {widgets:prefs.widgets,wideWidgets:prefs.wideWidgets}
  const order = prefs.widgets.filter(key=>key!==id)
  const wide = new Set(prefs.wideWidgets)
  if (edge === 'width') {
    if (wide.has(id)) wide.delete(id)
    else wide.add(id)
    prefs.widgets = previous.widgets
  } else {
    const index = order.indexOf(target)
    if (index < 0) return
    const beside = edge==='left' || edge==='right'
    if (beside) {
      wide.delete(id)
      wide.delete(target)
      // Start a new pair if a single panel would otherwise take the first slot.
      let orphan
      for (const key of order.slice(0,index)) {
        if (!(key in cards)) continue
        orphan = wide.has(key) || orphan ? null : key
      }
      if (orphan) wide.add(orphan)
    } else {
      wide.add(id)
    }
    order.splice(index + Number(edge==='bottom' || edge==='right'),0,id)
    prefs.widgets = order
  }
  prefs.wideWidgets = [...wide]
  mountWidgets()
  try { await storePrefs() }
  catch (error) {
    if (settingsDialog.open) Object.assign(savedPrefs,previous)
    Object.assign(prefs,previous)
    mountWidgets()
    toast(String(error))
  }
}

function setupWidgetMoves() {
  for (const panel of all('.lower > section')) {
    const id = panel.dataset.widget
    const handle = make('button','widgetMove')
    handle.title = 'Drag '+cards[id]+' above, below or beside another panel'
    handle.setAttribute('aria-label','Move '+cards[id]+' with arrow keys')
    const width = make('button','widgetWidth')
    width.setAttribute('aria-label','Full width for '+cards[id])
    width.onclick = () => moveWidget(id,null,'width')
    const heading = panel.querySelector('.heading')
    heading.firstElementChild.after(width)
    panel.append(handle)

    handle.onkeydown = e => {
      const edges = {ArrowUp:'top',ArrowDown:'bottom',ArrowLeft:'left',ArrowRight:'right'}
      if (!Object.hasOwn(edges,e.key)) return
      e.preventDefault()
      const ids = prefs.widgets.filter(key=>key in cards)
      const step = ['ArrowUp','ArrowLeft'].includes(e.key) ? -1 : 1
      const next = ids[ids.indexOf(id)+step]
      if (next) moveWidget(id,next,edges[e.key])
    }

    let target, edge
    function clearDrop() {
      if (target) delete target.dataset.drop
      target = null
    }
    handle.onpointerdown = e => {
      if (!e.isPrimary || e.button!==0) return
      e.preventDefault()
      handle.setPointerCapture(e.pointerId)
      panel.classList.add('moving')
    }
    handle.onpointermove = e => {
      if (!handle.hasPointerCapture(e.pointerId)) return
      clearDrop()
      const desk = $('#desk')
      const box = desk.getBoundingClientRect()
      if (e.clientY > box.bottom-36) desk.scrollTop += 20
      if (e.clientY < box.top+36) desk.scrollTop -= 20
      const over = document.elementFromPoint(e.clientX,e.clientY)?.closest('.lower > section')
      if (!over || over===panel) return
      target = over
      const rect = target.getBoundingClientRect()
      const y = (e.clientY-rect.top)/rect.height
      if (y < 0.3) edge = 'top'
      else if (y > 0.7) edge = 'bottom'
      else edge = e.clientX < rect.left+rect.width/2 ? 'left' : 'right'
      target.dataset.drop = edge
    }
    handle.onpointerup = () => {
      if (target) moveWidget(id,target.dataset.widget,edge)
    }
    handle.onlostpointercapture = () => {
      panel.classList.remove('moving')
      clearDrop()
    }
  }
}

function setupDashboardLayout() {
  const lower = $('.lower')
  const split = $('#columnGrip')
  for (const id of ['recent','sticky']) {
    const panel = $('[data-widget="'+id+'"]')
    const grip = make('div','layoutGrip rowGrip')
    const label = cards[id]
    grip.title = 'Drag to resize '+label+' · Double-click to reset'
    grip.tabIndex = 0
    grip.setAttribute('role','separator')
    grip.setAttribute('aria-label','Resize '+label)
    panel.append(grip)
    new ResizeObserver(() => {
      if (panel.offsetHeight) grip.setAttribute('aria-valuenow',panel.offsetHeight)
    }).observe(panel)
    bindGrip(grip,id+'Height',255,1200)
  }
  bindGrip(split,'columnSplit',30,70)
  arrangeCards()
  applyDashboardLayout()

  function bindGrip(grip,key,min,max) {
    const columns = grip === split
    grip.dataset.dimension = key
    grip.setAttribute('aria-valuemin',min)
    grip.setAttribute('aria-valuemax',max)
    const value = () => columns ? prefs.columnSplit : grip.parentElement.offsetHeight
    const clamp = n => Math.max(min,Math.min(max,Math.round(n)))
    function resize(n) {
      prefs[key] = n
      applyDashboardLayout()
    }
    async function save(previous) {
      if (previous === prefs[key]) return
      const next = prefs[key]
      try { await storePrefs() }
      catch (error) {
        if (prefs[key] === next) resize(previous)
        toast(String(error))
      }
    }
    let previous, offset
    grip.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return
      e.preventDefault()
      grip.setPointerCapture(e.pointerId)
      grip.classList.add('dragging')
      previous = prefs[key]
      offset = columns ? e.clientX - grip.getBoundingClientRect().left :
        grip.parentElement.getBoundingClientRect().bottom - e.clientY
    }
    grip.onpointermove = e => {
      if (!grip.hasPointerCapture(e.pointerId) || !(e.buttons & 1)) return
      if (columns) {
        const box = lower.getBoundingClientRect()
        const width = box.width - grip.offsetWidth
        const left = Math.max(300,Math.min(width-300,e.clientX-box.left-offset))
        resize(clamp(100*left/width))
      } else {
        resize(clamp(e.clientY-grip.parentElement.getBoundingClientRect().top+offset))
      }
    }
    grip.onpointercancel = () => resize(previous)
    grip.onlostpointercapture = () => {
      grip.classList.remove('dragging')
      save(previous)
    }
    grip.onkeydown = e => {
      const keys = columns ? ['ArrowLeft','ArrowRight'] : ['ArrowUp','ArrowDown']
      if (!keys.includes(e.key)) return
      e.preventDefault()
      const before = prefs[key]
      const direction = e.key === keys[0] ? -1 : 1
      resize(clamp(value()+direction*(columns ? 2 : 20)))
      save(before)
    }
    grip.ondblclick = () => {
      const before = prefs[key]
      resize(dashboardDefaults[key])
      save(before)
    }
  }
}

async function storePrefs() {
  await bridge('customize',{preferences:prefs})
}
// The clock redraws every second, so leave the greeting alone unless it changed or is being edited.
function drawGreeting(opening) {
  const box = $('#greeting')
  if (box.querySelector('input')) return
  const state = JSON.stringify([opening,prefs.greeting,prefs.name])
  if (box.dataset.state === state) return
  box.dataset.state = state
  box.classList.toggle('named',!prefs.greeting)
  const line = make('div','')
  if (prefs.greeting) line.textContent = prefs.greeting
  else {
    const name = make('button',prefs.name ? '' : 'blank',prefs.name || 'your name')
    name.title = prefs.name ? 'Change your name' : 'Add your name or initials'
    name.onclick = () => editName(line,name)
    line.append(opening,name,'!')
  }
  box.replaceChildren(line)
}
function editName(line,name) {
  const input = make('input','')
  input.maxLength = 40
  input.value = prefs.name
  input.placeholder = 'Your name'
  input.spellcheck = false
  input.setAttribute('aria-label','Your name or initials')
  let done = false
  const finish = async save => {
    if (done) return
    done = true
    const previous = prefs.name
    if (save) prefs.name = input.value.trim()
    input.remove()
    delete $('#greeting').dataset.state
    tick()
    if (prefs.name === previous) return
    try { await storePrefs() }
    catch (error) { prefs.name = previous; tick(); toast(String(error)) }
  }
  input.onkeydown = e => {
    if (e.isComposing) return
    if (e.key === 'Enter') finish(true)
    if (e.key === 'Escape') finish(false)
  }
  input.onblur = () => finish(true)
  name.nextSibling.remove()
  name.replaceWith(input)
  input.focus()
  input.select()
}
function mountWidgets() {
  const active = prefs.widgets
  for (const card of all('[data-widget]')) {
    const id = card.dataset.widget
    card.hidden = !active.includes(id) || (id==='metrics' && !prefs.metrics.length)
    if (id in cards) card.style.order = active.indexOf(id)
  }
  for (const metric of all('[data-metric]')) metric.hidden = !prefs.metrics.includes(metric.dataset.metric)
  $('.metrics').style.setProperty('--count',Math.max(1,prefs.metrics.length))
  arrangeCards()
  if (active.includes('clocks')) drawClocks()
  if (active.includes('queue')) {
    const rows = []
    for (const note of sortedNotes()) for (const task of note.tasks) {
      if (task.done) continue
      const row = make('label','queueRow')
      const check = make('input','')
      check.type = 'checkbox'
      check.onclick = ()=>{task.done=check.checked; updateBoard()}
      row.append(check,make('span','clip',task.text))
      row.title = note.title || task.text
      rows.push(row)
    }
    $('#openTasks').replaceChildren(...(rows.length ? rows : [make('p','','All caught up.')]))
  }
  for (const key of ['pins','running']) {
    if (!active.includes(key)) continue
    const list = $('#'+key+'List')
    list.replaceChildren()
    for (const p of recentProjects().filter(p=>key==='pins'?p.pinned:activeSet(p))) {
      const row = make('button','projectShortcut')
      row.append(icon(key==='pins'?'star.fill':'terminal'),make('span','clip',p.name))
      row.onclick = ()=>select(p,true)
      list.append(row)
    }
    if (!list.children.length) list.append(make('p','',key==='pins'?'Pin a workspace with its star.':'Start a project to see it here.'))
  }
  if (active.includes('tools')) {
    const buttons = Object.keys(providers).map(key=>{
      const b = make('button','projectShortcut',providers[key])
      b.prepend(icon('sparkles'))
      b.onclick = () => { provider=key; changeView('ai') }
      return b
    })
    $('#assistants').replaceChildren(...buttons)
  }
}
function drawClocks() {
  const rows = prefs.clocks.map(zone=>{
    const row = make('div','zoneRow')
    const time = make('strong','')
    time.dataset.zone = zone
    row.append(make('span','',zone.split('/').pop().replaceAll('_',' ')),time)
    return row
  })
  $('#zones').replaceChildren(...(rows.length ? rows : [make('p','','Use Edit cities to add a clock.')]))
  updateClocks()
}
function updateClocks() {
  if (view !== 'desk') return
  for (const el of all('[data-zone]')) {
    const time = new Date().toLocaleTimeString('en-GB',{timeZone:el.dataset.zone,hour:'2-digit',minute:'2-digit'})
    if (time!==el.textContent) el.textContent=time
  }
}
function choices(container,labels,key) {
  container.replaceChildren()
  for (const [id,label] of Object.entries(labels)) {
    if (id==='photo' && !prefs.photo) continue
    const choice = make('button',prefs[key]===id?'selected':'')
    if (key==='theme') {
      const strip = make('span','swatch')
      for (const index of [1,3,6,7]) {
        const color = make('b','')
        color.style.background = schemes[id][index]
        strip.append(color)
      }
      choice.append(strip,make('span','',label[0]))
    } else {
      const preview = make('div','crop')
      if (id!=='plain') preview.style.backgroundImage = id==='photo'?'url("'+prefs.photo+'")':'url('+id+'.png)'
      choice.append(preview,make('span','',label))
    }
    choice.onclick = () => {
      prefs[key] = id
      choices(container,labels,key)
      previewStyle()
    }
    container.append(choice)
  }
}
function renderOptions(container, options, key) {
  container.replaceChildren()
  const ordered = [...prefs[key].filter(id=>id in options),...Object.keys(options).filter(id=>!prefs[key].includes(id))]
  ordered.forEach((id,index)=>{
    const line = make('div','optionLine')
    const label = make('label','')
    const box = make('input','')
    box.type = 'checkbox'
    box.checked = prefs[key].includes(id)
    label.append(box,make('span','',options[id]))
    box.onchange = () => {
      prefs[key] = box.checked ? [...prefs[key],id] : prefs[key].filter(entry=>entry!==id)
      renderOptions(container,options,key)
      previewStyle()
    }
    line.append(label)
    if (box.checked && key==='widgets' && id in cards) {
      const active = prefs.widgets.filter(entry=>entry in cards)
      for (const delta of [-1,1]) {
        const arrow = make('button','',delta===-1?'↑':'↓')
        const adjacent = active[active.indexOf(id)+delta]
        arrow.title = (delta===-1?'Move up: ':'Move down: ') + options[id]
        arrow.disabled = !adjacent
        arrow.onclick = () => {
          const a = prefs.widgets.indexOf(id), b = prefs.widgets.indexOf(adjacent)
          ;[prefs.widgets[a],prefs.widgets[b]] = [adjacent,id]
          renderOptions(container,options,key)
          previewStyle()
        }
        line.append(arrow)
      }
    }
    container.append(line)
  })
}
function renderZones() {
  const zones = Intl.supportedValuesOf('timeZone')
  $('#zoneOptions').replaceChildren()
  prefs.clocks.forEach((zone,index)=>{
    const row = make('div','zoneOption')
    const pick = make('select','')
    for (const region of new Set([zone,...zones])) pick.add(new Option(region.replaceAll('_',' '),region))
    pick.value=zone
    pick.onchange=()=>{prefs.clocks[index]=pick.value; previewStyle()}
    const remove = make('button','','Remove')
    remove.onclick=()=>{prefs.clocks.splice(index,1);renderZones();previewStyle()}
    row.append(pick,remove)
    $('#zoneOptions').append(row)
  })
  $('#addClock').disabled = prefs.clocks.length>=6
}
function previewStyle() {
  applyStyle()
  $('#sizeText').textContent = prefs.size+' px'
  $('#widthText').textContent = prefs.width+' px'
  $('#forgetPhoto').hidden = !prefs.photo
  $('#crop').parentElement.hidden = prefs.banner==='plain'
  if (view==='desk' && boardReady) drawDesk()
}
function populateStyle() {
  choices($('#themes'),schemes,'theme')
  choices($('#banners'),backdrops,'banner')
  $('#crop').value = prefs.position
  $('#salute').value = prefs.greeting
  $('#username').value = prefs.name
  $('#dense').checked = prefs.compact
  $('#compactBanner').checked = prefs.compactBanner
  $('#fontSize').value = prefs.size
  $('#railWidth').value = prefs.width
  $('#minutes').value = prefs.duration
  renderOptions($('#widgetOptions'),{banner:'Banner',metrics:'Quick stats',...cards},'widgets')
  renderOptions($('#statOptions'),stats,'metrics')
  renderZones()
  previewStyle()
}
function openStyle(tab='look') {
  $('#settingError').hidden = true
  savedPrefs = structuredClone(prefs)
  populateStyle()
  $('[data-settings="'+tab+'"]').click()
  settingsDialog.showModal()
  settingsDialog.scrollTop=0
}
function cancelStyle() {
  prefs=savedPrefs
  previewStyle()
  settingsDialog.close()
}

function setDock(enabled) {
  docked = enabled
  document.body.classList.toggle('docked',enabled)
  if (!enabled) document.body.classList.remove('withSidebar')
  $('#ai').hidden = !enabled && view!=='ai'
  $('#ask').classList.toggle('selected',enabled)
  positionRail()
  if (enabled) openProvider(provider)
  else {
    bridge('station')
    if (view==='project' && !$('#sessions').hidden) activeSet(current)?.focused.term.focus()
  }
}
function toggleDock() {
  if (view!=='project' || $('#sessions').hidden) return changeView('ai')
  setDock(!docked)
}
function positionRail() {
  if (!docked) return
  const max = Math.max(320, $('main').clientWidth-350)
  const width = Math.min(max,prefs.width)
  $('main').style.setProperty('--rail',width+'px')
  syncWeb()
}
function renderDockTools() {
  $('#dockMode').textContent = docked ? 'Full view' : 'Split view'
  $('#dockMode').disabled = !activeSet(current) && !sessions.size
  $('#dockMode').title = $('#dockMode').disabled ? 'Start a workspace first' : 'Switch between full and split view'
  $('#desktop').hidden = provider==='openrouter'
  $('#desktop').textContent = providers[provider] + ' Desktop ↗'
  $('#tileGuide').hidden = true
}
async function openDesktop(site=provider) {
  const fromStation = docked || view==='ai'
  $('#desktop').disabled = true
  let status
  try { status = await bridge('desktop',{provider:site}) }
  finally { $('#desktop').disabled = false }
  if (fromStation && !docked && view!=='ai') {
    if (['manual','adjust','tiled'].includes(status)) $('#undoTile').hidden = false
    return
  }
  if (status==='cancelled') return
  if (status==='fullscreen' || status==='narrow') return toast('Desktop app opened. Use a wider window outside full screen to tile both apps.')
  $('#undoTile').hidden = false
  document.body.classList.add('paired')
  if (docked) setDock(false)
  else if (view==='ai') {
    if (activeSet(current)) select(current)
    else changeView('desk')
  }
  if (status==='manual' || status==='adjust') {
    const info = $('#tileGuide')
    document.body.append(info)
    info.hidden=false
    info.replaceChildren(make('span','',status==='manual' ? 'NSDI made room. Drag the app to the right, or allow Accessibility and click Desktop again to tile automatically.' : 'NSDI made room. Move the app window into the space on the right.'))
    if (status==='manual') {
      const settings = make('button','','Accessibility settings')
      settings.onclick = ()=>bridge('tilingPermission')
      info.append(settings)
    }
    const dismiss = make('button','','Dismiss')
    dismiss.onclick = ()=>info.hidden=true
    info.append(dismiss)
  }
}
function setupStation() {
  $('#desktop').onclick = () => openDesktop()
  for (const button of all('[data-desktop]')) button.onclick = () => openDesktop(button.dataset.desktop)
  $('#undoTile').onclick = async () => {
    await bridge('restoreWindow')
    document.body.classList.remove('paired')
    $('#undoTile').hidden = $('#tileGuide').hidden = true
  }
  $('#dockMode').onclick = () => {
    if (docked) { expandAI=true; changeView('ai') }
    else {
      const project = activeSet(current) ? current : projects.find(p=>activeSet(p))
      if (!project) return toast('Start a workspace first.')
      select(project,true)
      setDock(true)
    }
  }
  $('#closeAI').onclick = () => {
    if (docked) return setDock(false)
    if (current) select(current,true)
    else changeView('desk')
  }
  const divider = $('#divider')
  divider.onpointerdown = e => {
    if (!docked) return
    e.preventDefault()
    divider.setPointerCapture(e.pointerId)
    document.body.classList.add('resizing')
    syncWeb()
  }
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return
    prefs.width = Math.round(Math.min(900,Math.max(320,innerWidth-e.clientX)))
    positionRail()
  }
  divider.onlostpointercapture = () => {
    document.body.classList.remove('resizing')
    syncWeb()
    storePrefs()
  }
  divider.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return
    e.preventDefault()
    prefs.width = Math.max(320,Math.min(900,prefs.width+(e.key==='ArrowLeft'?20:-20)))
    positionRail()
    storePrefs()
  }
  new ResizeObserver(positionRail).observe($('main'))
  new MutationObserver(syncWeb).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
}

function settingsError(error) {
  $('#settingError').textContent=String(error)
  $('#settingError').hidden=false
}
function setupSettings() {
  setupWidgetMoves()
  setupDashboardLayout()
  $('#compactBanner').onchange = e => {
    prefs.compactBanner = e.target.checked
    applyDashboardLayout()
  }
  $('#resetDashboard').onclick = () => {
    Object.assign(prefs,structuredClone(dashboardDefaults))
    const enabled = new Set(prefs.widgets)
    prefs.widgets = ['banner','metrics',...Object.keys(cards)].filter(id=>enabled.has(id))
    renderOptions($('#widgetOptions'),{banner:'Banner',metrics:'Quick stats',...cards},'widgets')
    mountWidgets()
    $('#compactBanner').checked = false
    applyDashboardLayout()
  }
  $('#customize').onclick = $('#appearance').onclick = () => openStyle()
  $('#editZones').onclick = () => openStyle('widgets')
  $('#queueAdd').onclick = ()=>editSticky()
  $('#closeStyle').onclick = $('#discard').onclick = cancelStyle
  settingsDialog.oncancel = event=>{event.preventDefault();cancelStyle()}
  for (const button of all('[data-settings]')) button.onclick = () => {
    for (const tab of all('[data-settings]')) {
      tab.classList.toggle('selected',tab===button)
      $('#'+tab.dataset.settings).hidden = tab!==button
    }
    settingsDialog.scrollTop=0
  }
  for (const [id,key] of Object.entries({crop:'position',fontSize:'size',railWidth:'width'})) {
    $('#'+id).oninput = e => { prefs[key]=Number(e.target.value); previewStyle() }
  }
  $('#salute').oninput = e=>{prefs.greeting=e.target.value; tick()}
  $('#username').oninput = e=>{prefs.name=e.target.value.trim(); tick()}
  $('#dense').onchange = e=>{prefs.compact=e.target.checked;previewStyle()}
  $('#forgetPhoto').onclick = () => {
    prefs.photo=''
    if (prefs.banner==='photo') prefs.banner=defaults.banner
    choices($('#banners'),backdrops,'banner')
    previewStyle()
  }
  $('#choosePhoto').onclick = async () => {
    try {
      const photo = await bridge('picture')
      if (!photo) return
      prefs.photo = photo
      prefs.banner = 'photo'
      choices($('#banners'),backdrops,'banner')
      previewStyle()
    } catch(error) { settingsError(error) }
  }
  $('#addClock').onclick=()=>{
    const zone=['Asia/Tokyo','America/Los_Angeles','Europe/London','Asia/Kathmandu','UTC','Asia/Singapore'].find(z=>!prefs.clocks.includes(z))
    prefs.clocks.push(zone)
    renderZones()
    previewStyle()
  }
  $('#defaults').onclick=()=>{prefs={...structuredClone(defaults),photo:prefs.photo,name:prefs.name};populateStyle()}
  $('#apply').onclick=async()=>{
    $('#settingError').hidden = true
    const duration = Number($('#minutes').value)
    if (!Number.isInteger(duration) || duration<1 || duration>120) {
      $('[data-settings=widgets]').click()
      $('#minutes').focus()
      return $('#minutes').reportValidity()
    }
    if (!prefs.widgets.some(id=>id!=='metrics' || prefs.metrics.length)) {
      $('[data-settings=widgets]').click()
      return settingsError('Keep at least one widget visible.')
    }
    prefs.duration=duration
    try {
      await storePrefs()
      if (savedPrefs.duration!==duration && boardReady && !board.until) {
        board.remaining = prefs.duration*60
        await saveBoard()
      }
      settingsDialog.close()
      tick()
      toast('Workspace preferences saved')
    } catch(error) {
      settingsError(error)
    }
  }
  setupStation()
}
