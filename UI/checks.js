async function verifyStudio(web=false) {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const assert = (pass,name) => { if (!pass) throw Error(name) }
  assert(view==='desk' && $('#recent').children.length && boardReady,'Dashboard unavailable')
  $('.newSticky').click()
  $('#subject').value='Release checklist'
  $('#memo').value='Check deploy status'
  $('#linkProject').value = projects[0].path
  $('#stickPin').click()
  $('.taskLine').children[1].value = 'Verify changes'
  $('#appendTask').click()
  all('.taskLine')[1].children[1].value = 'Review release notes'
  $('#store').click()
  await wait(150)
  assert(!$('#editor').open && board.notes[0].pinned,'Save failed: '+$('#editor h2').textContent)
  $('#sample .todo input').click()
  await pendingSave
  const saved = await bridge('board')
  assert(saved.notes.length===1 && saved.notes[0].tasks[0].done,'Sticky storage failed '+JSON.stringify(saved)+' '+JSON.stringify(board))
  board.notes.push({...saved.notes[0],title:'Second'}, {...saved.notes[0],title:'Third'})
  drawDesk()
  assert($('#sample').children.length===3 && $('#recent').children.length===projects.length,'Show all dashboard items')
  const widgets = prefs.widgets
  prefs.widgets = ['sticky']
  mountWidgets()
  assert(!$('#columnGrip').offsetWidth && $('#sample').firstChild.offsetTop === $('#sample').lastChild.offsetTop,'Full-width note grid')
  prefs.widgets = widgets
  board.notes = saved.notes
  drawDesk()
  changeView('notes')
  $('#filter').value = ''
  drawBoard()
  assert(!$('#board .todo'),'Project note escaped its filter')
  $('#filter').value = projects[0].path
  drawBoard()
  assert($('#board .todo input').checked,'Task state lost')
  $('#board .noteTitle button').click()
  $('#palette').children[1].click()
  $('#store').click()
  await wait(150)
  assert(board.notes.length===1 && board.notes[0].color==='lilac','Edit failed')
  changeView('desk')
  $('#playTimer').click()
  await wait(100)
  $('#playTimer').click()
  assert(!board.until && board.remaining > 0,'Pause failed')
  $('#resetTimer').click()
  await pendingSave
  if (web) {
    changeView('ai')
    for (const key of Object.keys(providers)) {
      await openProvider(key)
      await wait(4500)
    }
    return 'Station switched'
  }
  await wait(180)
  return 'Board, checklist, filters, pin, edit and focus timer OK'
}

async function verifyCustom(web=false) {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const assert = (pass,message) => { if (!pass) throw Error(message+' • '+$('#toast').textContent) }
  assert(view==='desk' && boardReady && prefs.banner==='summit','Dashboard')
  const split = $('#columnGrip')
  const workspacePanel = $('[data-widget=recent]')
  const notesPanel = $('[data-widget=sticky]')
  const resize = (grip,key) => grip.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))
  const initialWidth = notesPanel.offsetWidth
  const initialHeight = notesPanel.offsetHeight
  const bannerHeight = $('.scene').offsetHeight
  resize(split,'ArrowLeft')
  assert(notesPanel.offsetWidth > initialWidth,'Sticky notes should widen')
  assert(split.offsetLeft>=workspacePanel.offsetWidth-1 && split.offsetLeft<notesPanel.offsetLeft,'Center divider placement')
  resize(workspacePanel.querySelector('.rowGrip'),'ArrowDown')
  assert(notesPanel.offsetHeight === initialHeight && workspacePanel.offsetHeight === initialHeight+20,'Independent workspace height')
  resize(notesPanel.querySelector('.rowGrip'),'ArrowDown')
  await wait(120)
  const layout = await bridge('preferences')
  assert(layout.columnSplit===48 && layout.stickyHeight===initialHeight+20 && layout.recentHeight===initialHeight+20,'Save panel sizes')
  const resizedWidth = notesPanel.offsetWidth
  const handle = notesPanel.querySelector('.widgetMove')
  resize(handle,'ArrowUp')
  await wait(100)
  const stacked = await bridge('preferences')
  assert(stacked.widgets.indexOf('sticky')<stacked.widgets.indexOf('recent') && stacked.wideWidgets.includes('sticky'),'Persist stacked notes')
  assert(notesPanel.offsetWidth===$('.lower').offsetWidth && notesPanel.offsetTop<workspacePanel.offsetTop && !split.offsetWidth,'Full-width notes above workspaces')
  notesPanel.querySelector('.widgetWidth').click()
  assert(notesPanel.offsetTop===workspacePanel.offsetTop && split.offsetWidth,'Rejoin columns')
  resize(handle,'ArrowRight')
  assert(notesPanel.offsetWidth===resizedWidth && workspacePanel.offsetLeft<notesPanel.offsetLeft,'Restore side-by-side sizes')
  openStyle('widgets')
  $('#compactBanner').click()
  assert($('.scene').offsetHeight < bannerHeight,'Compact dashboard banner')
  $('#resetDashboard').click()
  assert(!prefs.compactBanner && notesPanel.offsetWidth===initialWidth && workspacePanel.offsetHeight===initialHeight,'Reset layout')
  $('#discard').click()
  assert(prefs.columnSplit===48 && notesPanel.offsetHeight===initialHeight+20,'Cancel layout reset')
  $('#customize').click()
  assert(settingsDialog.open,'Preferences not visible')
  $('#themes').children[1].click()
  $('#banners').children[1].click()
  $('#salute').value='Base camp'
  $('#salute').dispatchEvent(new Event('input'))
  $('[data-settings="widgets"]').click()
  $('#compactBanner').click()
  const clock = [...$('#widgetOptions').children].find(el=>el.textContent.includes('World clock'))
  clock.querySelector('input').click()
  assert($('#zones').children.length===3 && prefs.widgets.includes('clocks'),'Adding clock')
  $('#addClock').click()
  $('#widgetOptions .optionLine button:not(:disabled)').click()
  $('#statOptions input').click()
  $('#minutes').value='20'
  $('[data-settings="terminal"]').click()
  $('#fontSize').value='16'
  $('#fontSize').dispatchEvent(new Event('input'))
  $('#apply').click()
  await wait(200)
  const result = await bridge('preferences')
  assert(result.compactBanner && result.columnSplit===48,'Save banner and column layout')
  assert(!settingsDialog.open && result.theme===prefs.theme && result.size===16 && result.duration===20 && result.clocks.length===4 && result.widgets.includes('clocks') && result.metrics.length===2,'Settings persistence: '+$('#appearancePanel h2').textContent)
  openStyle()
  $('#defaults').click()
  $('#discard').click()
  assert(prefs.theme===result.theme && prefs.greeting==='Base camp','Cancel and restore')
  for (const id of Object.keys(cards)) {
    if (!prefs.widgets.includes(id)) prefs.widgets.push(id)
  }
  drawDesk()
  assert($('#assistants').children.length===3 && $('#runningList').children.length && $('#pinsList').children.length && $('#openTasks').children.length,'Additional widgets')
  prefs=structuredClone(result)
  previewStyle()
  if (web) {
    const first = {...projects[0],layout:'single',panes:[{name:'Test shell',command:'',path:home}]}
    projects[0]=first
    select(first)
    await launch()
    const pane = activeSet(first).panes[0]
    const full = pane.term.cols
    assert(pane.term.options.fontSize===16,'Font failed')
    changeView('ai')
    await wait(600)
    assert(docked && view==='project' && !$('#sessions').hidden && $('#webpage').clientWidth>=300 && pane.term.cols<full,'Side panel')
    const divider = $('#divider')
    const startWidth = $('#webpage').clientWidth
    divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))
    await wait(200)
    assert($('#webpage').clientWidth > startWidth,'Panel resizing')
    openStyle('terminal')
    $('#fontSize').value='14'
    $('#fontSize').dispatchEvent(new Event('input'))
    await wait(120)
    assert(pane.term.options.fontSize===14,'Switch font live')
    $('#discard').click()
    assert(pane.term.options.fontSize===16,'Cancel live preview')
    await bridge('input',{id:pane.id,text:"printf 'SPLIT_%s\\n' OK\r"})
    await wait(1200)
    const buffer = pane.term.buffer.active
    const output = Array.from({length:buffer.length},(_,i)=>buffer.getLine(i)?.translateToString(true)).join('\n')
    assert(output.includes('SPLIT_OK'),'Shell is not accepting input')
    $('#dockMode').click()
    await wait(200)
    assert(view==='ai' && !docked,'Expand AI')
    $('#dockMode').click()
    await wait(300)
    assert(docked && view==='project' && activeSet(first).panes[0]===pane,'Restore pane')
    for (const key of ['claude','openrouter','chatgpt']) {
      await openProvider(key)
      assert($('#desktop').hidden===(key==='openrouter'),'Desktop switch')
      await wait(2700)
    }
    return 'Split, expand, restore, provider switching, input, resize OK'
  }
  await wait(180)
  return 'Theme, banner, greeting, widgets, rearrange, clock, timer, font, save/cancel OK'
}

async function verifyTimer() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{if (!ok) throw Error(message+' '+$('#toast').textContent)}
  for (const minutes of [15,45,25]) {
    $('[data-min="'+minutes+'"]').click()
    await wait(100)
    check(board.remaining===minutes*60 && $('#timeLeft').textContent===minutes+':00','Preset mismatch')
  }
  await $('#otherMinutes').onclick()
  check($('#chime').options.length===6,'Unavailable system sound')
  const input=$('#customTime')
  input.value='121'
  check(!input.checkValidity(),'Range check')
  input.value='3.5'
  check(!input.checkValidity(),'Whole minutes')
  input.value='37'
  input.dispatchEvent(new Event('input'))
  $('#chime').value='Ping'
  $('#setFocus').click()
  await wait(140)
  check($('#timeLeft').textContent==='37:00' && !$('#timerOptions').open,'Custom minutes')
  check((await bridge('preferences')).duration===37 && (await bridge('board')).chime==='Ping','Persistence')
  $('#playTimer').click()
  await pendingSave
  const deadline=board.until
  await $('#soundTimer').onclick()
  $('#chime').value='Hero'
  $('#setFocus').click()
  await wait(160)
  check(board.until===deadline && board.chime==='Hero','Sound change restarted timer')
  $('#playTimer').click()
  check(board.remaining > 0 && !board.until,'Pause failed')
  $('#playTimer').click()
  $('#resetTimer').click()
  await pendingSave
  check(board.remaining===37*60 && !board.until,'Reset failed')
  board.until=Date.now()+300
  await saveBoard()
  await wait(560)
  renderTimer()
  renderTimer()
  await pendingSave
  let native=await bridge('alarmStatus')
  check(native.started===1 && native.alerts===1 && native.completed===1 && board.remaining===0,'Alert failed '+JSON.stringify(native))
  board.chime='Off'
  board.until=Date.now()+300
  await saveBoard()
  await wait(540)
  renderTimer()
  await pendingSave
  native=await bridge('alarmStatus')
  check(native.alerts===1 && native.completed===2,'Mute failed')
  board.until=Date.now()+240
  board.chime='Glass'
  await saveBoard()
  await resetSession()
  await wait(400)
  native=await bridge('alarmStatus')
  check(native.completed===2,'Reset left an alarm scheduled')
  await $('#otherMinutes').onclick()
  await wait(200)
  return 'Preset, custom, pause, reset, macOS audio playback, native deadline, persistence, mute and cancellation verified'
}

// Run with --check --health and NSDI_FIXTURE pointing at an isolated test workspace.
async function verifyHealth() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (pass,label)=>{ if (!pass) throw Error(label+' • '+$('#toast').textContent+' • '+$('#gitInfo').textContent) }
  const until = async (condition,label)=>{
    for (let n=0;n<38;n++) {
      if (condition()) return
      await wait(90)
    }
    check(false,label)
  }
  check(projects.length===4,'Isolated project required')
  const p=projects.find(p=>p.path.includes('nsdi-health-') && !['app','empty','api'].includes(p.name))
  await scanHealth()
  const roots=healthCache.get(p.path)
  check(roots?.length===3,'Subproject discovery '+JSON.stringify(roots))
  openHealth(null)
  check(all('#projectHealthRows button').length===4,'Missing portfolio rows')
  $('#projectFilters').children[2].click()
  check(all('#projectHealthRows button').length===2,'Changed project filter')
  $('#projectFilters').children[0].click()
  const appRoot=roots.find(row=>row.root.endsWith('/app'))
  check(appRoot?.count===3 && appRoot.ahead===1 && appRoot.behind===1,'Status '+JSON.stringify(appRoot))
  const root=appRoot.root
  const details=await gitQuery('overview',{root})
  check(details.stashes.length===1 && details.branches.length===3 && details.commits.length===2,'Refs and history')
  const run = (kind,hash)=>gitQuery(kind,{root,hash})
  const file = (mode,file='src/with space.txt')=>gitQuery('file',{root,file,mode})
  check((await file('staged')).includes('+staged line'),'Staged patch')
  check((await file('unstaged')).includes('+working changes'),'Unstaged patch')
  check((await file('untracked','new file.txt')).includes('scratch contents'),'Preview')
  check(!(await file('untracked','.env')).includes('sensitive sample'),'Hidden file')
  const branch=details.branches.find(b=>b.name==='feature')
  check((await run('commit',details.commits[0].id)).includes('Main checkpoint'),'Commit')
  check((await run('compare',branch.id)).includes('+on branch'),'Branch comparison')
  check((await run('stash',details.stashes[0].id)).includes('stored for later'),'Stash')
  const empty=await gitQuery('overview',{root:roots.find(r=>r.root.endsWith('/empty')).root})
  check(empty.commits.length===0,'Empty repo')
  p.layout='single'
  p.panes=[{name:'Local service',path:p.path,command:''}]
  select(p)
  await launch()
  const pane=activeSet(p).panes[0]
  const input=text=>bridge('input',{id:pane.id,text:text+'\r'})
  await wait(800)
  await input('false')
  await until(()=>pane.lastExit===1,'zsh nonzero exit code missing')
  await input('true')
  await until(()=>pane.lastExit===0,'Successful command did not clear failure')
  await input("python3 -c 'import socket,time;s=socket.socket();s.bind((\"127.0.0.1\",0));s.listen();time.sleep(24)'")
  await wait(900)
  await checkPorts()
  check(runningPorts(p).length===1,'Port lookup '+portMessage)
  await until(()=>!refreshing,'Git scan queue')
  openHealth(p)
  await until(()=>repo && !refreshing && $('#patch pre'),'Git UI')
  check($('#healthRepo').options.length===3 && $('#gitList .gitRow'),'Repo picker')
  for (const key of ['history','branches','stashes','changes']) {
    const tabButton = $('[data-git-tab='+key+']')
    tabButton.click()
    await until(()=>$('#gitList .gitRow') && ($('#patch pre') || $('#patch .branchEntry')),key)
    check(healthTab===key,'Tab stayed selected')
    if (key==='branches') {
      $('#gitActions button').click()
      await until(()=>$('#patch pre')?.textContent.includes('+on branch'),'Compare UI')
    }
  }
  $('#gitSearch').value='with space'
  $('#gitSearch').oninput({target:$('#gitSearch')})
  await until(()=>$('#patch pre'),'Detail view')
  check(all('.gitRow').length===2,'File filter')
  await wait(300)
  return 'Verified three repositories, staged + unstaged, untracked, refs, stash, history, compare, ports, failed + successful commands'
}

async function verifyLinks() {
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message) }
  const surface = make('div','screen')
  surface.style.cssText = 'position:fixed;inset:0;z-index:9999'
  document.body.append(surface)
  const term = new Terminal({cols:40,rows:12})
  term.open(surface)
  enableLinks(term,surface)
  await new Promise(done=>term.write([
    '  Local:   \x1b[36mhttp://localhost:\x1b[1m5199\x1b[22m/\x1b[39m',
    '日本 (http://192.168.1.108:5199/a_(b)).',
    'https://example.com/' + 'x'.repeat(50) + ' end',
    'file:///etc/passwd',
    '\x1b]8;;https://example.com/docs\x07docs\x1b]8;;\x07'
  ].join('\r\n'),done))
  check(findLinks(term,1)[0].text==='http://localhost:5199/','Styled URL')
  const wide = findLinks(term,2)[0]
  check(wide.text==='http://192.168.1.108:5199/a_(b)' && wide.range.start.x===7,'Wide characters or punctuation')
  check(findLinks(term,3)[0].text.length===70 && findLinks(term,4)[0].text.length===70,'Wrapped URL')
  check(!findLinks(term,5).length,'Only web links')

  const opened = []
  const original = openLink
  openLink = async (event,url) => { if (event.button===0) opened.push(await bridge('link',{url})) }
  const screen = surface.querySelector('.xterm-screen')
  const mouse = async (type,col,row,button=0) => {
    const box = screen.getBoundingClientRect()
    screen.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,view:window,button,detail:1,
      buttons:type==='mousedown'?1:0,
      clientX:box.left+(col-.5)*box.width/term.cols,clientY:box.top+(row-.5)*box.height/term.rows}))
    await wait(80)
  }
  const click = async (col,row,button) => {
    for (const type of ['mousemove','mousedown','mouseup']) await mouse(type,col,row,button)
  }
  await click(15,1)
  check(opened.join()==='http://localhost:5199/','Click: '+opened)
  await click(3,1)
  await click(15,1,2)
  check(opened.length===1,'Opened outside a link or on right-click')
  await click(2,6)
  check(opened[1]==='https://example.com/docs','Embedded link: '+opened)
  await mouse('mousemove',13,1)
  await mouse('mousedown',13,1)
  await mouse('mousemove',20,1)
  await mouse('mouseup',20,1)
  check(term.hasSelection() && opened.length===2,'Dragging opened a link')
  for (const url of ['file:///etc/passwd','javascript:alert(1)']) {
    check(await bridge('link',{url}).then(()=>false,()=>true),'Accepted '+url)
  }
  openLink = original
  term.dispose()
  surface.remove()
  return 'Styled, wrapped, wide, embedded links; click, right-click, drag and scheme checks OK'
}

async function verifySidebar() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message) }
  const aside = $('aside')
  // Customize is hidden on the dashboard, so start from a project.
  $('nav button').click()
  const wide = aside.clientWidth
  $('#toggle').click()
  await wait(100)
  check(aside.offsetWidth===60 && wide>200,'Icon rail width '+aside.offsetWidth)
  // Removed projects are listed in the open sidebar and the workspace menu only.
  const targets = all('aside button, aside .search').filter(el=>el.id!=='removed')
  for (const el of targets) {
    const box = el.getBoundingClientRect()
    check(box.width>=36 && box.height>=34 && box.left>=0 && box.right<=60,'Icon size: '+el.title+' '+box.width+'x'+box.height)
    check(el.title,'Icon has no tooltip')
    check([...el.querySelectorAll('i,img')].filter(i=>i.offsetWidth).length===1,'One icon each: '+el.title)
  }
  check(aside.scrollWidth<=60,'Rail overflows')
  await loadIcons()
  const marks = all('aside nav .projectMark')
  await Promise.all(marks.map(el=>el.decode()))
  check(marks.length===projects.length && marks.every(el=>el.offsetWidth===24 && el.naturalWidth),'Project icons')
  const found = all('aside nav button').map(row=>row.dataset.workspacePath.split('/').pop()+': '+
    (projectIcons[row.dataset.workspacePath] ? 'own icon' : 'logo')+(row.querySelector('.onLight') ? ' on light' : '')).join(', ')
  const tip = $('#railTip'), hovered = $('nav button'), path = hovered.title
  hovered.querySelector('img').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))
  const label = tip.getBoundingClientRect(), row = hovered.getBoundingClientRect()
  check(!tip.hidden && tip.textContent===hovered.getAttribute('aria-label') && !hovered.title,'Project name on hover')
  check(label.left>=60 && Math.abs(label.top+label.height/2-row.top-row.height/2)<1.5,'Name sits beside its icon')
  $('nav').dispatchEvent(new MouseEvent('mouseleave'))
  check(tip.hidden && hovered.title===path,'Name hides when the mouse leaves')
  $('[data-view=notes]').click()
  check(view==='notes' && !sidebarOpen(),'Navigation from the rail')
  $('nav button').click()
  check(view==='project' && !sidebarOpen(),'Project from the rail')
  $('.search').click()
  await wait(50)
  check(sidebarOpen() && !aside.classList.contains('mini') && document.activeElement===search,'Search opens the sidebar')
  $('nav button').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))
  check(tip.hidden,'The open sidebar already shows names')
  search.value = 'no such project'
  search.oninput?.()
  toggleSidebar()
  check(!search.value && all('nav button').length===projects.length,'Rail kept the search filter')
  toggleSidebar()
  // The test window is 1100px wide, so pairing closes the sidebar by itself.
  document.body.classList.add('paired')
  await wait(50)
  check(aside.offsetWidth===60,'Paired window keeps the rail')
  toggleSidebar()
  check(aside.offsetWidth===215,'Open while paired')
  toggleSidebar()
  check(aside.offsetWidth===60,'Close while paired')
  document.body.classList.remove('paired')
  await wait(50)
  check(aside.clientWidth===wide,'Unpairing restores the sidebar')
  check(all('aside nav .projectMark').every(el=>!el.offsetWidth),'Rail icons in the full sidebar')
  toggleSidebar()
  const first = {...projects[0],layout:'single',panes:[{name:'Test shell',command:'',path:home}]}
  projects[0] = first
  select(first)
  await launch()
  await wait(700)
  const badge = $('aside nav .live')?.getBoundingClientRect()
  check($('#toggle').getBoundingClientRect().left>=72,'Header controls sit under the window buttons')
  check(badge?.width && badge.right<=60,'Running badge')
  await verifyRemoval(first,check,wait)
  await verifyOrder(check,wait)
  return 'Icon rail, tooltips, navigation, search, paired window, removing, adding back and ordering OK. '+found
}

async function verifyOrder(check,wait) {
  const rows = () => all('nav button[data-section=PROJECTS]')
  const paths = () => rows().map(row=>row.dataset.workspacePath)
  const send = (el,type,y,buttons=1) => el.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,buttons,clientY:y}))
  const middle = el => { const box = el.getBoundingClientRect(); return box.top+box.height/2 }
  const drag = async (from,to,offset,end='pointerup') => {
    const row = rows()[from], y = middle(rows()[to])+offset
    send(row,'pointerdown',middle(row))
    send(document,'pointermove',(middle(row)+y)/2)
    send(document,'pointermove',y)
    drawList()
    check(row.isConnected && row.classList.contains('dragged'),'A redraw interrupted the drag')
    if (end==='Escape') document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    else send(document,end,y,0)
    row.click()
    await wait(200)
  }
  changeView('desk')
  const before = paths(), last = before.length-1
  check(last>=2,'Three test projects required')
  await drag(0,last,8)
  const moved = [...before.slice(1),before[0]]
  check(String(paths())===String(moved),'Drag to the bottom: '+paths())
  check(view==='desk','Dropping a project opened it')
  await load(undefined,true)
  check(String(paths())===String(moved),'The order was not saved')
  await drag(last,0,-8,'Escape')
  check(String(paths())===String(moved),'Escape should cancel')
  await drag(last,0,-8)
  check(String(paths())===String(before),'Drag to the top: '+paths())
  send(rows()[1],'pointerdown',middle(rows()[1]))
  send(document,'pointermove',middle(rows()[1])+2)
  send(document,'pointerup',middle(rows()[1])+2,0)
  rows()[1].click()
  check(view==='project' && current.path===before[1],'A plain click still opens the project')
  await nudgeProject(-1)
  check(paths()[0]===before[1] && paths()[1]===before[0],'Option-Up moves the project')
  await nudgeProject(-1)
  check(paths()[0]===before[1],'The first project stays first')
}

async function verifyRemoval(running,check,wait) {
  const paths = () => projects.map(p=>p.path)
  const row = path => all('aside nav button').find(row=>row.dataset.workspacePath===path)
  const total = projects.length, before = removed.length
  const other = projects.find(p=>p.path!==running.path).path
  const remove = async path => {
    row(path).querySelector('.remove').dispatchEvent(new MouseEvent('click',{bubbles:true}))
    check(dialog.open && paths().includes(path),'Removing asks first')
    $('#save').click()
    for (let i=0; i<40 && dialog.open; i++) await wait(50)
    check(!dialog.open && !paths().includes(path) && !row(path),'Project still listed: '+$('#notice').textContent)
  }
  openSidebar()
  check(activeSet(running) && byID.size===1,'Running project')
  await remove(running.path)
  check(!byID.size && !sessions.has(running.path) && current?.path!==running.path,'Removing ends its terminals')
  changeView('desk')
  await remove(other)
  check(view==='desk','Removing left the dashboard')
  check(!$('#removed').hidden && $('#removed b').textContent===String(before+2),'Removed count')
  $('#removed').click()
  const back = path => all('.removedRow').find(el=>el.firstChild.title===path)?.querySelector('button')
  check(back(running.path) && back(other),'Removed list')
  back(other).click()
  await wait(400)
  check(paths().includes(other) && !paths().includes(running.path) && row(other),'Add one back')
  back(running.path).click()
  await wait(400)
  check(projects.length===total && row(running.path) && view==='desk','Add the other back')
  check(before || ($('#removed').hidden && !$('#removedPanel').open),'Empty removed list')
}

async function verifyHeader() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message) }
  let expected = 0
  const click = async (x,y,changes,message,options={}) => {
    await bridge('clickHeader',{x,y,...options})
    await wait(250)
    expected += changes
    const count = await bridge('headerToggles')
    check(count===expected,message+': '+count+' toggles, expected '+expected)
  }
  const middle = selector => {
    const box = $(selector).getBoundingClientRect()
    return [box.left+box.width/2,box.top+box.height/2]
  }
  const [x,y] = middle('header .spacer')
  const top = $('header').getBoundingClientRect().top
  await click(x,y,1,'Empty header')
  await click(x,y,0,'Second half of a double-click',{clicks:2})
  await click(x,top+6,1,'Title bar strip')
  await click(x,y,0,'Dragging the window',{drag:40})
  await click(...middle('#title'),0,'Title')
  await click(...middle('#customize'),0,'Customize button')
  await click(...middle('#sections button'),0,'Sidebar')
  await click(x,$('header').getBoundingClientRect().bottom+8,0,'Below the header')
  $('#menu').hidden = false
  await click(x,y,0,'Open menu')
  $('#menu').hidden = true
  openStyle()
  await click(x,y,0,'Open dialog')
  $('#discard').click()
  $('nav button').click()
  await wait(100)
  await click(...middle('header .spacer'),1,'Project header')
  const mouse = (type,offset) => $('header .spacer').dispatchEvent(new MouseEvent(type,
    {bubbles:true,button:0,buttons:type==='mouseup'?0:1,screenX:300+offset,screenY:300}))
  for (const [type,offset] of [['mousedown',0],['mousemove',2],['mouseup',2],['mousemove',30]]) mouse(type,offset)
  await wait(50)
  check(await bridge('headerDrags')===0,'A click started a window drag')
  for (const [type,offset] of [['mousedown',0],['mousemove',10],['mousemove',30],['mouseup',30]]) mouse(type,offset)
  await wait(50)
  check(await bridge('headerDrags')===1,'Moving the mouse should drag the window once')
  return 'Header click, double-click, drag, controls, menu and dialog OK'
}

async function verifyPanes() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message) }
  const until = async (test,message)=>{
    for (let i=0; i<100; i++) { if (test()) return; await wait(100) }
    throw Error(message)
  }
  const names = ['One','Two','Three','Four']
  const project = {...projects[0],layout:'grid',panes:names.map(name=>({name,command:'',path:home}))}
  projects[0] = project
  select(project)
  await launch()
  const tab = activeSet(project)
  const [one,two,three,four] = tab.panes
  const shut = item => item.frame.querySelector('.shellHeader .close').click()
  const screen = item => {
    const buffer = item.term.buffer.active
    return Array.from({length:buffer.length},(_,i)=>buffer.getLine(i)?.translateToString(true)).join('\n')
  }
  check(tab.panes.length===4 && byID.size===4,'Four shells')

  shut(two)
  await wait(100)
  check(!dialog.open && byID.size===3 && tab.layout==='trio' && !two.frame.isConnected,'Close an idle terminal')

  await bridge('input',{id:three.id,text:'sleep 30\r'})
  await until(()=>three.busy,'Command did not start')
  shut(three)
  check(dialog.open && byID.size===3,'Ask before ending a running command')
  $('#cancel').click()
  check(!dialog.open && byID.size===3 && !three.closed,'Cancel keeps the terminal')
  shut(three)
  $('#save').click()
  await wait(150)
  check(!dialog.open && byID.size===2 && tab.layout==='columns','Confirm closes it')

  await bridge('input',{id:four.id,text:"printf 'STILL_%s\\n' ok\r"})
  await until(()=>screen(four).includes('STILL_ok'),'Other terminals stopped working')

  const narrow = one.term.cols
  one.frame.querySelector('.paneZoom').click()
  check(tab.el.classList.contains('zoom'),'Expand')
  shut(one)
  await wait(200)
  check(!tab.el.classList.contains('zoom') && tab.layout==='single' && tab.focused===four,'Close an expanded terminal')
  check(four.term.cols>narrow && four.frame.querySelector('.paneZoom').hidden,'Last terminal fills the tab')
  check(project.layout==='grid' && project.panes.length===4,'Saved layout changed')

  shut(four)
  await wait(100)
  check(!activeSet(project) && !byID.size && !$('.content').hidden,'Closing the last terminal closes the tab')

  for (const [button,name,command] of [['#codexAgent','Codex','codex'],['#claudeAgent','Claude Code','claude']]) {
    $(button).click()
    await until(()=>activeSet(project)?.panes[0]?.id,name+' button did not open a terminal: '+$('#toast').textContent)
    const agent = activeSet(project)
    check(agent.layout==='single' && agent.panes.length===1 && agent.panes[0].pane.command===command,name+' terminal')
    check(agent.panes[0].frame.querySelector('.shellHeader strong').textContent===name,name+' title')
    // Close before the shell finishes loading so the agent itself never runs.
    removeTab(project,agent)
    await until(()=>!busy,name+' launch did not finish')
  }
  project.layout = 'trio'
  await launch()
  await wait(1500)
  return 'Close idle, running, expanded and last terminals, agent buttons OK'
}

async function verifyGreeting() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message+': '+$('#greeting').textContent) }
  const says = text => /^Good (morning|afternoon|evening), /.test($('#greeting').textContent) && $('#greeting').textContent.endsWith(', '+text+'!')
  const edit = value => {
    $('#greeting button').click()
    $('#greeting input').value = value
    return $('#greeting input')
  }
  const press = (input,key) => input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))
  changeView('desk')
  check(!prefs.name && says('your name') && $('#greeting button').classList.contains('blank'),'Fresh placeholder')

  let input = edit('  Asha R  ')
  check(document.activeElement===input,'Editing should focus the field')
  await wait(1200)
  check($('#greeting input')===input && input.value==='  Asha R  ','The clock interrupted typing')
  press(input,'Enter')
  await wait(100)
  check(says('Asha R') && (await bridge('preferences')).name==='Asha R','Save with Enter')
  press(edit('Nope'),'Escape')
  check(says('Asha R'),'Cancel with Escape')
  edit('<b>AR</b>').blur()
  await wait(100)
  check(says('<b>AR</b>') && !$('#greeting b'),'Save on blur, as plain text')

  openStyle()
  check($('#username').value==='<b>AR</b>','Customize shows the name')
  const type = (id,value) => { $(id).value=value; $(id).dispatchEvent(new Event('input')) }
  type('#username','Someone')
  check(says('Someone'),'Live preview')
  $('#discard').click()
  check(says('<b>AR</b>'),'Cancel Customize')
  openStyle()
  type('#username','JK')
  $('#defaults').click()
  check(prefs.name==='JK','Resetting the look keeps the name')
  type('#salute','Base camp')
  check($('#greeting').textContent==='Base camp','Banner text replaces the greeting')
  type('#salute','')
  $('#apply').click()
  await wait(200)
  check(says('JK') && (await bridge('preferences')).name==='JK','Save from Customize')
  check(await bridge('customize',{preferences:{...prefs,name:'x'.repeat(41)}}).then(()=>false,()=>true),'Name length limit')
  const {name,...older} = prefs
  check(await bridge('customize',{preferences:older}),'Settings saved before names existed')
  press(edit('W'.repeat(40)),'Enter')
  const scene = $('.scene').getBoundingClientRect()
  check($('#greeting').scrollHeight<=$('#greeting').clientHeight+1 && $('#resume').getBoundingClientRect().bottom<scene.bottom,'A long name overflows the banner')
  press(edit(''),'Enter')
  await wait(200)
  check(says('your name'),'Clearing the name brings back the placeholder')
  $('#toast').hidden = true
  edit('SG')
  return 'Placeholder, inline edit, Customize, cancel, clear and older settings OK'
}

// Run with --check --server and NSDI_FIXTURE pointing at a folder of test projects:
// node (pnpm dev script), up (dev script, server already running) and plain (no server).
async function verifyServer() {
  await studioReady
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check = (ok,message)=>{ if (!ok) throw Error(message) }
  const screen = item => {
    const buffer = item.term.buffer.active
    return Array.from({length:buffer.length},(_,i)=>buffer.getLine(i)?.translateToString(true)).join('\n')
  }
  const play = async name => {
    const project = projects.find(p=>p.name===name)
    project.layout = 'trio'
    project.panes = ['One','Two','Three'].map(name=>({name,path:project.path,command:''}))
    drawList()
    const row = [...$('nav').querySelectorAll('button')].find(row=>row.dataset.workspacePath===project.path)
    row.querySelector('.quick').click()
    for (let i=0; i<80 && !(activeSet(project)?.panes.every(item=>item.id)); i++) await wait(100)
    await wait(2500)
    return {project,panes:activeSet(project).panes}
  }
  const node = await play('node')
  check(node.panes[0].pane.command==='pnpm run dev' && node.panes[0].busy,'Server did not start: '+screen(node.panes[0]))
  check(node.panes.slice(1).every(item=>!item.pane.command && !item.busy),'Only the first terminal runs it')
  check(!node.project.panes[0].command,'Saved layout changed')
  let ports = []
  for (let i=0; i<30 && !ports.length; i++) {
    await wait(300)
    ports = (await bridge('health',{kind:'server',path:node.project.path})).ports
  }
  check(ports.length===1,'Running server not detected: '+ports+' '+screen(node.panes[0]))
  await launch(true)
  await wait(600)
  check(activeSet(node.project).panes.every(item=>!item.pane.command),'New tab started the server again')

  const up = await play('up')
  check(!up.panes[0].pane.command && !up.panes[0].busy,'Started a second server')
  check($('#toast').textContent.startsWith('Server already running on :'),'No notice: '+$('#toast').textContent)
  const plain = await play('plain')
  check(!plain.panes[0].pane.command && plain.panes[0].id,'Plain project should open a shell')
  return 'Server auto-start, already running and no server OK'
}
