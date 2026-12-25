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
  $('#customize').click()
  assert(settingsDialog.open,'Preferences not visible')
  $('#themes').children[1].click()
  $('#banners').children[1].click()
  $('#salute').value='Base camp'
  $('#salute').dispatchEvent(new Event('input'))
  $('[data-settings="widgets"]').click()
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
