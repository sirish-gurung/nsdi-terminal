'use strict'

let view = 'project'
let board = {notes:[],until:0,remaining:1500}
let boardReady = false
let provider = 'chatgpt'
let pendingSave = Promise.resolve()
const providers = {chatgpt:'ChatGPT',claude:'Claude',openrouter:'OpenRouter'}
const palette = ['lemon','lilac','mint','peach','sky','pink']
const titles = {desk:'Dashboard',notes:'Sticky notes',ai:'AI station',health:'Project health'}
const all = selector => Array.from(document.querySelectorAll(selector))

function studioShortcut(key) {
  if ($('dialog[open]')) return
  const page = {'1':'desk','2':'notes','3':'ai','4':'health'}[key]
  if (page==='health') return openHealth(view==='project'?current:null)
  if (page) return changeView(page)
  if (key==='k') { focusSearch(); return }
  if (key==='b') { toggleSidebar(); return }
  if (key==='n') {
    if (view==='ai') changeView('notes')
    editSticky()
  }
}
function changeView(next) {
  if (next==='ai' && view==='project' && !$('#sessions').hidden && !expandAI) return toggleDock()
  expandAI = false
  if (next!=='project' && docked) setDock(false)
  if (view === 'ai' && next !== 'ai') bridge('station')
  view = next
  if (next!=='project') $('#gitJump').hidden = true
  document.body.dataset.view = view
  for (const page of ['desk','notes','ai','health']) $('#'+page).hidden = page !== view
  for (const button of all('#sections button[data-view]')) button.classList.toggle('selected',button.dataset.view===view)
  for (const id of ['more','ask','projectNote','refresh']) $('#'+id).hidden = view !== 'project'
  $('#menu').hidden = true
  if (view === 'project') {
    $('#ai').hidden = !docked
    $('#tabs').hidden = false
    return
  }
  search.value = ''
  search.blur()
  drawList()
  $('nav .active')?.classList.remove('active')
  for (const id of ['sessions','configure','fresh','code','tabs']) $('#'+id).hidden = true
  $('.content').hidden = true
  $('#title').textContent = titles[view]
  if (next === 'health') showHealth()
  if (next === 'desk') drawDesk()
  if (next === 'notes') {
    fillProjects($('#filter'),$('#filter').value,true)
    drawBoard()
  }
  if (next === 'ai') openProvider(provider)
}

function syncWeb() {
  if (view !== 'ai' && !docked) return
  if ($('dialog[open]') || document.body.classList.contains('resizing')) return bridge('station')
  const {x,y,width,height} = $('#webpage').getBoundingClientRect()
  if (width && height) return bridge('station',{provider,x,y,width,height})
}
function stationStatus(site,host) {
  if (site === provider) $('#host').textContent = host
}
function openProvider(key) {
  provider = key
  renderDockTools()
  $('#host').textContent = 'Opening ' + providers[provider] + '…'
  for (const button of all('[data-site]')) button.classList.toggle('selected',button.dataset.site===provider)
  return syncWeb()
}

function saveBoard() {
  if (!boardReady) return Promise.reject(Error('Cannot save before the board loads.'))
  const snapshot = structuredClone(board)
  pendingSave = pendingSave.catch(()=>{}).then(()=>bridge('storeBoard',{board:snapshot}))
  return pendingSave
}
function updateBoard() {
  drawBoard()
  if (view === 'desk') drawDesk()
  return saveBoard()
}
function sortedNotes() {
  return board.notes.slice().sort((a,b)=>Number(b.pinned)-Number(a.pinned))
}
function fillProjects(menu, selected, filter=false) {
  menu.replaceChildren()
  if (filter) menu.add(new Option('All projects','*'))
  menu.add(new Option('Personal',''))
  for (const p of projects) menu.add(new Option(p.name,p.path))
  for (const note of board.notes) {
    if (![...menu.options].some(option=>option.value === note.project)) {
      menu.add(new Option(note.project.split('/').pop(),note.project))
    }
  }
  menu.value = selected ?? (filter ? '*' : '')
  if (menu.selectedIndex < 0) menu.selectedIndex = 0
}
function stickyCard(note) {
  const card = make('article','sticky ' + note.color)
  const top = make('div','noteTitle')
  if (note.pinned) top.append(icon('pin.fill'))
  const title = make('button','clip',note.title || 'Untitled')
  const edit = make('button','')
  edit.title = 'Edit sticky'
  edit.append(icon('pencil'))
  top.append(title,edit)
  card.append(top)
  if (note.text) card.append(make('p','memo',note.text))
  for (const task of note.tasks) {
    const label = make('label','todo')
    const box = make('input','')
    box.type = 'checkbox'
    box.checked = task.done
    box.onclick = () => {
      task.done = box.checked
      updateBoard()
    }
    label.append(box,make('span','',task.text))
    card.append(label)
  }
  if (note.project) {
    const p = projects.find(p=>p.path===note.project)
    const project = make('button','noteLink',p?.name || note.project.split('/').pop())
    project.prepend(icon('folder'))
    project.onclick = () => p ? select(p,true) : toast('Add the project folder to the sidebar to open it.')
    card.append(project)
  }
  card.onclick = e => {
    if (!e.target.closest('.todo,.noteLink')) editSticky(note)
  }
  return card
}
function drawBoard() {
  const filter = $('#filter').value
  const notes = sortedNotes().filter(note=>filter==='*' || note.project===filter)
  const grid = $('#board')
  grid.replaceChildren(...notes.map(note=>stickyCard(note)))
  if (!notes.length) grid.append(blankSticky())
  $('#noteCount').textContent = String(board.notes.length)
}
function blankSticky() {
  const blank = make('button','sticky lemon blank')
  blank.append(icon('plus'),make('strong','','Add a sticky'),make('div','','Notes, checklists, ideas…'))
  blank.onclick = () => editSticky()
  return blank
}
function taskRow(task={text:'',done:false}) {
  const row = make('div','taskLine')
  const box = make('input','')
  box.type = 'checkbox'
  box.checked = task.done
  const text = make('input','')
  text.value = task.text
  text.placeholder = 'Task'
  text.maxLength = 500
  text.onkeydown = e => {
    if (e.key==='Enter' && !e.isComposing) {
      e.preventDefault()
      taskRow().focus()
    }
  }
  const del = make('button','')
  del.title = 'Remove task'
  del.append(icon('xmark'))
  del.onclick = () => row.remove()
  row.append(box,text,del)
  $('#checklist').append(row)
  return text
}
function editSticky(note=null,link) {
  if (!boardReady) return toast('Sticky notes are still loading.')
  const editor = $('#editor')
  const target = link ?? (view==='project' ? current?.path : view==='notes' ? $('#filter').value : '')
  fillProjects($('#linkProject'),note?.project ?? (target==='*'?'':target))
  $('#editor h2').textContent = note ? 'Edit sticky' : 'New sticky'
  $('#subject').value = note?.title || ''
  $('#memo').value = note?.text || ''
  $('#checklist').replaceChildren()
  for (const task of note?.tasks || [{text:'',done:false}]) taskRow(task)
  let color = note?.color || palette[board.notes.length%palette.length]
  let pinned = !!note?.pinned
  $('#palette').replaceChildren()
  for (const tone of palette) {
    const chip = make('button',tone)
    chip.title = tone
    chip.onclick = () => { color=tone; paintEditor() }
    $('#palette').append(chip)
  }
  function paintEditor() {
    for (const chip of $('#palette').children) chip.replaceChildren(...(chip.className===color?[icon('checkmark')]:[]))
    $('#stickPin').replaceChildren(icon('pin.fill'),pinned ? 'Unpin' : 'Pin')
    $('#stickPin').classList.toggle('lit',pinned)
    editor.style.setProperty('--paper','var(--'+color+')')
  }
  paintEditor()
  $('#stickPin').onclick = () => { pinned=!pinned; paintEditor() }
  $('#trash').hidden = !note
  $('#trash').textContent = 'Delete'
  $('#trash').onclick = async () => {
    if ($('#trash').textContent === 'Delete') { $('#trash').textContent = 'Confirm delete'; return }
    board.notes = board.notes.filter(n=>n!==note)
    await updateBoard()
    editor.close()
  }
  $('#store').onclick = async () => {
    const title = $('#subject').value.trim()
    const text = $('#memo').value.trim()
    const tasks = all('.taskLine').map(row=>({text:row.children[1].value.trim(),done:row.children[0].checked})).filter(t=>t.text)
    if (!text && !tasks.length && !title) return $('#subject').focus()
    const data = {id:note?.id || crypto.randomUUID(),title,text,tasks,color,pinned,project:$('#linkProject').value}
    board.notes = [data,...board.notes.filter(n=>n!==note)]
    if ($('#filter').value !== data.project) $('#filter').value='*'
    try {
      await updateBoard()
      editor.close()
    } catch (error) { $('#editor h2').textContent = String(error) }
  }
  editor.showModal()
  $('#subject').focus()
}

function recentProjects() {
  return projects.slice().sort((a,b)=>Number(!!activeSet(b))-Number(!!activeSet(a)) ||
    b.pinned-a.pinned || b.lastUsed-a.lastUsed || a.name.localeCompare(b.name))
}
function drawDesk() {
  const items = recentProjects()
  const resume = $('#resume')
  resume.hidden = !items.length
  const first = items[0]
  if (first) {
    resume.replaceChildren(icon(activeSet(first)?'terminal':'play.fill'),make('span','clip',(activeSet(first)?'Resume ':'Open ') + first.name))
    resume.onclick = () => { select(first,true); launch() }
  }
  $('#liveCount').textContent = byID.size + (byID.size===1?' shell':' shells')
  const tasks = board.notes.flatMap(n=>n.tasks)
  const done = tasks.filter(t=>t.done).length
  $('#doneCount').textContent = done + ' / ' + tasks.length
  $('#progress').style.setProperty('--done',100*done/Math.max(1,tasks.length)+'%')
  const recent = $('#recent')
  recent.replaceChildren()
  for (const [i,p] of items.slice(0,5).entries()) {
    const row = make('div','projectRow')
    const pick = make('button','workspace')
    const folder = make('div','pixelFolder')
    folder.style.setProperty('--folderColor',['#ad91ff','#78e7c1','#ffa4ab','#88cfff','#ffdc87'][i])
    const group = sessions.get(p.path)
    const live = group?.tabs.reduce((sum,t)=>sum+t.panes.filter(p=>p.id).length,0) || 0
    const summary = make('div','projectName')
    summary.append(make('strong','clip',p.name),make('small','clip',live ? live + ' live · ' + group.tabs.length + ' tab' + (group.tabs.length>1?'s':'') : p.panes.slice(0,layouts[p.layout][2]).map(pane=>pane.name).join(' · ')))
    pick.append(folder,summary)
    pick.onclick = () => select(p,true)
    const go = make('button',group?'returning':'')
    go.title = (group?'Resume ':'Launch ') + p.name
    go.append(icon(group?'arrow.right':'play.fill'))
    go.onclick = () => { select(p,true); launch() }
    row.dataset.healthPath = p.path
    row.append(pick,miniHealth(p),go)
    recent.append(row)
  }
  if (!items.length) recent.append(make('p','','Add a project to start.'))
  const notes = sortedNotes()
  $('#sample').replaceChildren(...notes.slice(0,2).map(n=>stickyCard(n)))
  if (notes.length<2) $('#sample').append(blankSticky())
  mountWidgets()
  tick()
}

function tick() {
  const now = new Date()
  $('#clock').textContent = now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})
  $('#date').textContent = now.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'})
  const hr = now.getHours()
  $('#greeting').textContent = 'Good ' + (hr<12?'morning':hr<18?'afternoon':'evening') + ', SG!'
  if (prefs.greeting) $('#greeting').textContent = prefs.greeting
  updateClocks()
  renderTimer()
}

function wireStudio() {
  for (const button of all('#sections button[data-view]')) button.onclick = () => button.dataset.view==='health' ? openHealth(view==='project'?current:null) : changeView(button.dataset.view)
  for (const button of all('[data-site]')) button.onclick = () => openProvider(button.dataset.site)
  for (const button of all('[data-op]')) button.onclick = () => bridge('provider',{command:button.dataset.op})
  $('#ask').onclick = toggleDock
  $('#projectNote').onclick = () => editSticky()
  $('#pick').onclick = focusSearch
  $('#shellMetric').onclick = () => {
    const live = recentProjects().find(p=>activeSet(p))
    if (live) select(live,true)
    else focusSearch()
  }
  $('#taskMetric').onclick = $('#allNotes').onclick = () => changeView('notes')
  $('#add').title = 'Add a project folder'
  for (const btn of all('.newSticky')) btn.onclick = () => editSticky()
  $('#dismiss').onclick = () => $('#editor').close()
  $('#appendTask').onclick = ()=>taskRow().focus()
  $('#filter').onchange = drawBoard
  wireTimer()
  $('#codexAgent').onclick = () => launch(true,'codex')
  $('#claudeAgent').onclick = () => launch(true,'claude')
  new ResizeObserver(syncWeb).observe($('#webpage'))
  window.addEventListener('resize',syncWeb)
  setInterval(tick,1000)
  tick()
}
async function initStudio() {
  await loaded
  await customReady
  setupSettings()
  wireStudio()
  board = await bridge('board')
  boardReady = true
  if (!board.chime && !board.until && board.remaining===1500) board.remaining = prefs.duration*60
  board.chime ??= 'Glass'
  tick()
  fillProjects($('#filter'),'*',true)
  drawBoard()
  if (view==='desk') drawDesk()
}
const studioReady = initStudio()
