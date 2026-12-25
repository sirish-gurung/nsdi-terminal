'use strict'

const healthCache = new Map()
let healthProject, repo, rootPath, panePorts = {}, lastChecked = 0, refreshing = false
let healthTab = 'changes', selectedItem, fileFilter='', detailVersion=0, requestNumber=0
let queuedScan, loadingHealth=false, portMessage=''
const gitQuery = (kind,params={}) => bridge('health',{kind,...params})
const gitLabel = {M:'Modified',A:'Added',D:'Deleted',R:'Renamed',C:'Copied',U:'Conflict',T:'Type changed','?':'New'}
const badgeText = (text,cls='')=>make('span','healthTag '+cls,text)
const relativeTime = time=>{
  if (!time) return 'Unknown'
  const elapsed = Math.max(0,Date.now()/1000-time)
  if (elapsed<60) return 'just now'
  if (elapsed<3600) return Math.floor(elapsed/60)+'m ago'
  if (elapsed<86400) return Math.floor(elapsed/3600)+'h ago'
  if (elapsed<604800) return Math.floor(elapsed/86400)+'d ago'
  return new Date(time*1000).toLocaleDateString()
}
const projectPanes = p=>sessions.get(p?.path)?.tabs.flatMap(t=>t.panes) || []
const runningPorts = p=>Array.from(new Set(projectPanes(p).flatMap(item=>panePorts[item.id] || []))).sort((a,b)=>a-b)
function failure(item) {
  return item.id && !item.busy && item.lastExit>0 && ![130,143].includes(item.lastExit)
}
function monitorPrompt(item) {
  item.term.parser.registerOscHandler(133,raw=>{
    const [marker,value] = raw.split(';')
    if (marker==='C') item.busy=true
    else if (marker==='D' && /^\d{1,3}$/.test(value)) {
      item.busy=false
      item.lastExit=Number(value)
      item.frame.classList.toggle('failed',!!failure(item))
      const dot = item.frame.querySelector('.live')
      dot.title = 'Last command exited ' + value
      const owner=projects.find(p=>projectPanes(p).includes(item))
      if (owner) scheduleHealth(false,owner.path)
    } else return false
    return true
  })
}
function summaryFor(project) {
  const repos=healthCache.get(project?.path)
  const available=(repos || []).filter(r=>!r.error)
  const sum=key=>available.reduce((total,r)=>total+r[key],0)
  const dirty=sum('count'), conflicts=sum('conflicts'), ahead=sum('ahead'), behind=sum('behind')
  const failures=projectPanes(project).filter(failure).length
  const unavailable=(repos?.length||0)-available.length
  const branch=available.length>1?available.length+' repos':available[0]?.branch
  const ports=runningPorts(project)
  let label='',level='quiet'
  if (failures || conflicts) { level='bad'; label=conflicts?conflicts+' conflict'+(conflicts===1?'':'s'):failures+' failed' }
  else if (unavailable) { level='warn'; label='Unavailable' }
  else if (dirty) { level='warn'; label=dirty+' changed' }
  else if (ahead || behind) {level='sync';label='↑'+ahead+' ↓'+behind}
  else if (available.length) {level='good';label='Clean'}
  const details=[branch,label,dirty && level!=='warn'?dirty+' changed':'',ports.length?':'+ports.join(', :'):''].filter(Boolean)
  return {branch,label,level,dirty,conflicts,failures,ports,unavailable,details:details.join(' · ')}
}
function miniHealth(p) {
  const el=make('button','miniHealth')
  el.dataset.project=p.path
  el.onclick=()=>openHealth(p)
  paintHealth(el,p)
  return el
}
function paintHealth(el,p) {
  const s=summaryFor(p)
  el.textContent=s.label
  el.dataset.level=s.level
  el.hidden=!s.label
  el.title=s.details
}
function decorateProject(row,p) {
  const state = summaryFor(p)
  row.title = compact(p.path)
  let mark = row.querySelector('.healthDot')
  if (!mark) {
    mark=make('em','healthDot')
    row.querySelector('span').after(mark)
    mark.onclick=event=>{event.stopPropagation();openHealth(p)}
  }
  mark.hidden = !state.label
  mark.dataset.level = state.level
  mark.textContent = state.level==='bad'?'!':state.dirty ? String(state.dirty) : state.level==='sync'?'↕':''
  mark.title = state.details + ' · Open project health'
}
function updateHealthJump() {
  const go=$('#gitJump')
  go.hidden=!current || view!=='project'
  if (go.hidden) return
  const s=summaryFor(current)
  go.querySelector('span').textContent=s.branch || 'Health'
  go.dataset.level=s.level
  go.title=(s.details || 'Project health')+'  ⌘4'
}
function updateHealthBadges() {
  const paths=new Map(projects.map(p=>[p.path,p]))
  for (const row of all('nav [data-workspace-path]')) {
    const p=paths.get(row.dataset.workspacePath)
    if (p) decorateProject(row,p)
  }
  for (const btn of all('.miniHealth')) {
    const p=paths.get(btn.dataset.project)
    if (p) paintHealth(btn,p)
  }
  updateHealthJump()
  if (view==='health') {
    if (healthProject) drawRuntime()
    else showOverview()
  }
}

function scheduleHealth(full=false,path) {
  if (full) {
    clearTimeout(queuedScan)
    scanHealth()
    return
  }
  clearTimeout(queuedScan)
  queuedScan=setTimeout(()=>scanHealth(path),900)
}
async function scanHealth(path) {
  if (!projects.length) return
  if (refreshing) {
    clearTimeout(queuedScan)
    queuedScan=setTimeout(()=>scanHealth(),2200)
    return
  }
  refreshing=true
  $('#healthReload').classList.add('checking')
  try {
    const snapshot = await gitQuery('scan',path ? {path} : {})
    for (const [key,entries] of Object.entries(snapshot)) healthCache.set(key,entries)
    lastChecked=Date.now()
    updateHealthBadges()
    if (view==='health' && healthProject && (!path || path===healthProject.path)) await loadRepo()
  } catch (error) { toast(String(error)) }
  finally {
    refreshing=false
    $('#healthReload').classList.remove('checking')
  }
}
async function checkPorts() {
  if ((document.hidden && !testWorkspace) || loadingHealth) return
  loadingHealth=true
  try {
    panePorts = byID.size ? await gitQuery('ports') : {}
    portMessage = ''
  } catch(error) { portMessage='Port list unavailable' }
  finally {
    loadingHealth=false
    updateHealthBadges()
  }
}

function openHealth(project) {
  const target=project
  if (target?.path!==healthProject?.path) {
    rootPath=null
    resetGitPage()
  }
  healthProject=target
  changeView('health')
}
let portfolioFilter='All'
function showOverview() {
  const rows=recentProjects().map(p=>({...summaryFor(p),p,entries:healthCache.get(p.path) || [],shells:projectPanes(p).filter(x=>x.id).length}))
  const filters = {
    'All':()=>true, 'Needs attention':r=>r.conflicts || r.failures || r.unavailable,
    'Changed':r=>r.dirty, 'Running':r=>r.shells, 'Out of sync':r=>r.entries.some(g=>g.ahead || g.behind)
  }
  const counts=$('.healthCounts'), tabs=$('#projectFilters'), list=$('#projectHealthRows')
  counts.replaceChildren()
  tabs.replaceChildren()
  const offset=list.scrollTop
  list.replaceChildren()
  for (const name of Object.keys(filters)) {
    const btn=make('button',name===portfolioFilter?'active':'',name)
    btn.append(make('b','',String(rows.filter(filters[name]).length)))
    btn.onclick=()=>{portfolioFilter=name;showOverview();list.scrollTop=0}
    tabs.append(btn)
  }
  const repos = new Map(rows.flatMap(r=>r.entries.map(entry=>[entry.root,entry])))
  const total=key=>[...repos.values()].reduce((n,r)=>n+(r[key]||0),0)
  const stats = [['Repositories',repos.size],['Changed files',total('count')],['Conflicts',total('conflicts')],['Failed commands',rows.reduce((n,r)=>n+r.failures,0)]]
  for (const [label,value] of stats) {
    const card=make('div','')
    card.append(make('small','',label),make('strong','',String(value)))
    counts.append(card)
  }
  const header=make('div','healthColumns')
  for (const col of ['Workspace','Branch','Working tree','Tracking','Live']) header.append(make('span','',col))
  list.append(header)
  let matched=0
  for (const row of rows.filter(filters[portfolioFilter])) {
    matched++
    const {p,entries,dirty,branch,level,label,ports,shells}=row
    const button=make('button','healthColumns')
    button.title=compact(p.path)+'  '+row.details
    const name=make('strong','clip',p.name)
    name.prepend(icon('folder'))
    const vcs=make('span','clip',branch || (entries.length?'Unavailable':healthCache.has(p.path)?'No repository':'Scanning…'))
    const changes=make('span','')
    const tracking=make('span','clip','—')
    const runtime=make('span','clip',shells?shells+' shell'+(shells===1?'':'s'):'—')
    if (ports.length) runtime.textContent=ports.map(n=>':'+n).join(' ')
    if (row.failures) {
      runtime.textContent='Exit '+projectPanes(p).find(failure).lastExit+(ports.length?' · '+runtime.textContent:'')
      runtime.classList.add('alert')
    }
    if (entries.length) {
      changes.append(badgeText(row.conflicts?row.conflicts+' conflicts':row.unavailable?'Unavailable':dirty?dirty+' changed':'Clean',row.conflicts?'bad':dirty||row.unavailable?'warn':'good'))
      const tracked=entries.filter(g=>g.upstream)
      tracking.textContent=tracked.length?'↑'+tracked.reduce((n,r)=>n+r.ahead,0)+' ↓'+tracked.reduce((n,r)=>n+r.behind,0):'No upstream'
      if (tracked.some(r=>r.ahead||r.behind)) tracking.classList.add('diverged')
    } else changes.textContent='—'
    button.append(name,vcs,changes,tracking,runtime)
    button.onclick=()=>openHealth(p)
    list.append(button)
  }
  if (!matched) list.append(make('p','',projects.length?'No matching workspaces.':'Add a project folder to begin.'))
  list.scrollTop=offset
  $('#lastScan').textContent=lastChecked?'Scanned '+new Date(lastChecked).toLocaleTimeString():'Checking projects…'
}

function resetGitPage(nextTab='changes') {
  healthTab=nextTab
  fileFilter=''
  selectedItem=null
  $('#gitSearch').value=''
  $('#gitActions').replaceChildren()
  $('#patch').replaceChildren()
  detailVersion++
}
function showHealth() {
  const picker=$('#healthProject')
  healthProject=projects.find(p=>p.path===healthProject?.path)
  picker.replaceChildren(new Option('All projects','*'),...recentProjects().map(p=>new Option(p.name,p.path)))
  $('#healthOverview').hidden=!!healthProject
  for (const id of ['healthSummary','gitInfo','healthTabs','healthBody','healthReturn']) $('#'+id).hidden=!healthProject
  $('#healthReturn').disabled=!healthProject
  $('#healthReload').disabled=!projects.length
  if (!healthProject) {
    picker.value='*'
    $('#healthRepo').hidden=true
    $('#syncHint').textContent='Local Git data · shell status reflects the last command'
    requestNumber++
    repo=null
    showOverview()
    checkPorts()
    scanHealth()
    return
  }
  picker.value=healthProject.path
  drawRuntime()
  repo=null
  $('#gitInfo').textContent='Reading local Git status…'
  $('#gitList').replaceChildren()
  $('#healthTabs').replaceChildren()
  $('#gitPreview').hidden=true
  $('#healthBody').classList.add('wide')
  $('#gitFilter').hidden=true
  $('#healthRepo').hidden=true
  $('#syncHint').textContent=''
  checkPorts()
  if (healthCache.has(healthProject.path)) loadRepo()
  scanHealth(healthProject.path)
}
function drawRuntime() {
  const p=healthProject
  if (!p || view!=='health') return
  const list=projectPanes(p)
  const ports=runningPorts(p)
  const live=list.filter(row=>row.id)
  const failed=list.filter(failure)
  const area=$('#healthSummary')
  const runtime=make('div','runtime')
  runtime.append(make('strong','',p.name),make('span','',live.length+' live shell'+(live.length===1?'':'s')))
  if (ports.length) for (const port of ports) {
    const b=make('button','healthTag good',':'+port)
    b.title='Copy localhost:'+port
    b.onclick=()=>copyValue('http://localhost:'+port)
    runtime.append(b)
  }
  else runtime.append(make('span','muted',portMessage || 'No listening ports'))
  if (failed.length) runtime.append(badgeText(failed.length+' failed','bad'))
  area.replaceChildren(runtime)
  for (const [index,tab] of (sessions.get(p.path)?.tabs || []).entries()) {
    for (const pane of tab.panes) {
      const port=(panePorts[pane.id]||[]).map(port=>':'+port).join(', ')
      const status=!pane.id?'Exited':pane.busy?'Running':failure(pane)?'Exit '+pane.lastExit:pane.lastExit===0?'Exit 0':'Shell'
      const b=make('button','jobState')
      b.append(make('span','clip',pane.pane.name),badgeText([status,port].filter(Boolean).join(' · '),failure(pane)?'bad':pane.id?'good':'quiet'))
      b.title='Return to '+p.name+' · Tab '+(index+1)+' · '+pane.pane.name
      b.onclick=()=>{
        sessions.get(p.path).active=tab
        tab.focused=pane
        if (tab.el.classList.contains('zoom') && !pane.frame.classList.contains('expanded')) tab.restoreSize()
        select(p,true)
      }
      area.append(b)
    }
  }
}
async function loadRepo() {
  const p=healthProject
  if (!p || view!=='health') return
  const list=healthCache.get(p.path) || []
  const picker=$('#healthRepo')
  picker.hidden=!list.length
  picker.replaceChildren(...list.map(r=>new Option(r.root.split('/').pop()+'  ·  '+(r.branch||'Git'),r.root)))
  const target=list.find(r=>r.root===rootPath) || list.find(r=>r.conflicts) || list.find(r=>r.count) || list[0]
  const n=++requestNumber
  if (rootPath!==target?.root) { rootPath=target?.root; resetGitPage(); repo=null }
  if (!target || target.error) {
    repo=null
    $('#gitInfo').textContent=target?.error || 'No Git repository here. NSDI checks your project folder, child folders and terminal locations.'
    $('#gitList').replaceChildren()
    $('#healthTabs').replaceChildren()
    $('#gitFilter').hidden=$('#gitPreview').hidden=true
    $('#healthBody').classList.add('wide')
    $('#gitActions').replaceChildren()
    $('#patch').replaceChildren()
    $('#lastScan').textContent = 'Local scan complete'
    return
  }
  picker.value=rootPath
  picker.title=compact(rootPath)
  const root=rootPath
  if (!repo) $('#gitInfo').textContent='Loading '+compact(root)+'…'
  try {
    const result=await gitQuery('overview',{root})
    if (n!==requestNumber || view!=='health' || healthProject!==p) return
    repo=result
    const {files,commits,branches,stashes,...summary}=repo
    Object.assign(target,summary)
    renderGit()
    updateHealthBadges()
  } catch(error) {
    if (n!==requestNumber) return
    detailVersion++
    repo=null
    $('#gitInfo').textContent=String(error)
    $('#healthTabs').replaceChildren()
    $('#gitList').replaceChildren()
    $('#gitPreview').hidden=true
    $('#gitFilter').hidden=true
  }
}

function copyValue(value) {
  return bridge('copyGit',{value}).then(()=>toast('Copied to clipboard'))
}
function copyButton(text,value) {
  const b=make('button','gitCopy',text)
  b.title='Copy '+value
  b.onclick=()=>copyValue(value)
  return b
}
function renderGit() {
  const r=repo
  const summary=$('#gitInfo')
  summary.replaceChildren()
  const branch=copyButton(r.branch,r.branch)
  branch.className='branchLabel'
  branch.prepend(icon('arrow.triangle.branch'))
  const status=r.conflicts ? badgeText(r.conflicts+' conflicts','bad') :
    r.count ? badgeText(r.count+' changed','warn'):badgeText('Clean','good')
  summary.append(branch,status)
  if (r.operation) summary.append(badgeText(r.operation+' in progress','bad'))
  if (r.upstream) {
    summary.append(make('span','clip',r.upstream),badgeText('↑ '+r.ahead+'  ↓ '+r.behind,'sync'))
    summary.lastChild.title=r.ahead+' commits ahead, '+r.behind+' behind '+r.upstream
  } else summary.append(make('span','muted',r.oid==='(initial)'?'First commit pending':'No tracking branch'))
  $('#syncHint').textContent = (r.fetched?'Last local fetch record: '+relativeTime(r.fetched)+' · ':'')+'Local refs only'
  $('#lastScan').textContent='Updated '+new Date().toLocaleTimeString()
  const counts={changes:r.count,history:r.commits.length,branches:r.branches.length,stashes:r.stashes.length}
  const tabs=$('#healthTabs')
  tabs.replaceChildren()
  for (const [key,label] of Object.entries({changes:'Changes',history:'Commits',branches:'Branches',stashes:'Stashes'})) {
    const t=make('button',key===healthTab?'on':'',label)
    t.dataset.gitTab=key
    t.append(make('b','',String(counts[key])+((key==='history' && counts[key]===75) || (key==='stashes' && counts[key]===50)?'+':'')))
    t.onclick=()=>{
      if (healthTab===key) return
      resetGitPage(key)
      renderGit()
    }
    tabs.append(t)
  }
  $('#gitSearch').placeholder={changes:'Filter files…',history:'Search message, author, hash…',branches:'Filter branches…',stashes:'Filter stashes…'}[healthTab]
  $('#gitFilter').hidden=false
  drawGitRows()
}
function gitRows() {
  const rows=[]
  if (healthTab==='changes') {
    for (const file of repo.files) {
      const common={file:file.path,old:file.old,name:file.path.split('/').pop(),kind:'file',info:file.old?file.old+' → '+file.path:file.path}
      const push=(group,mode,status)=>rows.push({...common,group,mode,status,key:mode+file.path})
      if (file.type==='u') push('Conflicts','conflict','U')
      else if (file.type==='?') push('Untracked','untracked','?')
      else {
        if (file.xy[0]!=='.') push('Staged','staged',file.xy[0])
        if (file.xy[1]!=='.') push('Unstaged','unstaged',file.xy[1])
      }
    }
  } else if (healthTab==='history') {
    for (const c of repo.commits) rows.push({kind:'commit',key:c.id,hash:c.id,name:c.subject || '(No subject)',info:c.short+' · '+c.author+' · '+relativeTime(c.date),extra:c.refs})
  } else if (healthTab==='branches') {
    for (const ref of repo.branches) rows.push({group:ref.remote?'Remote-tracking':'Local',kind:'history',key:ref.name+ref.id,hash:ref.id,name:ref.name,
      info:[ref.track,ref.upstream,relativeTime(ref.date)].filter(Boolean).join(' · '),status:ref.current?'★':''})
  } else {
    for (const s of repo.stashes) rows.push({kind:'stash',key:s.id,hash:s.id,name:s.subject,info:s.label+' · '+relativeTime(s.date)})
  }
  return rows.filter(row=>(row.name+' '+row.info+' '+(row.hash||'')).toLowerCase().includes(fileFilter))
}

function drawGitRows() {
  const list=$('#gitList')
  const offset=list.scrollTop
  list.replaceChildren()
  const rows=gitRows()
  const choice=rows.find(r=>r.key===selectedItem) || rows[0]
  $('#gitFilter small').textContent=String(rows.length)
  const groups=new Map()
  for (const row of rows) {
    const key=row.group || ''
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(row)
  }
  const order = healthTab==='changes'?['Conflicts','Staged','Unstaged','Untracked']:healthTab==='branches'?['Local','Remote-tracking']:['']
  for (const name of order) {
    const members=groups.get(name)
    if (!members) continue
    if (name) list.append(make('h3','',name+'  '+members.length))
    for (const row of members) {
      const button=make('button','gitRow')
      button.title=row.info
      if (row.status) {
        const mark=make('b','',row.status)
        mark.dataset.status=row.status
        mark.title=gitLabel[row.status] || 'Current branch'
        button.append(mark)
      }
      const label=make('div','gitName')
      label.append(make('strong','clip',row.name),make('small','clip',row.info))
      button.append(label)
      button.classList.toggle('chosen',row===choice)
      button.onclick=()=>{
        for (const el of all('.gitRow.chosen')) el.classList.remove('chosen')
        button.classList.add('chosen')
        showEntry(row)
      }
      list.append(button)
    }
  }
  if (repo.files.length<repo.count && healthTab==='changes') list.append(make('p','','Showing the first '+repo.files.length+' files.'))
  if (!rows.length) {
    list.append(make('p','',fileFilter?'No matching results.':{changes:'Working tree clean',history:'No commits yet',branches:'No branches yet',stashes:'No stashes'}[healthTab]))
  }
  list.scrollTop=offset
  $('#healthBody').classList.remove('wide')
  $('#gitPreview').hidden=false
  if (choice) showEntry(choice)
  else {
    selectedItem=null
    detailVersion++
    $('#gitActions').replaceChildren()
    const empty=make('div','gitEmpty')
    if (!fileFilter && healthTab==='changes' && repo.commits.length) {
      empty.append(make('h2','','Latest commit'),make('strong','',repo.commits[0].subject))
      const button=make('button','','See commit history →')
      button.onclick=()=>$('[data-git-tab=history]').click()
      empty.append(button)
    }
    $('#patch').replaceChildren(empty)
  }
}
async function showEntry(row,compare=false) {
  selectedItem=row.key
  const version=++detailVersion
  const root=rootPath
  const actions=$('#gitActions'), patch=$('#patch')
  const name=make('strong','clip',row.kind==='file'?row.file:row.name)
  name.title=name.textContent
  actions.replaceChildren(name)
  if (row.kind==='file') {
    actions.append(copyButton('Copy path',row.file))
    if (row.status!=='D') {
      const reveal=make('button','','Finder')
      reveal.onclick=()=>bridge('revealGit',{root,file:row.file})
      actions.append(reveal)
    }
  } else {
    if (row.kind==='history') {
      const button=make('button','',compare?'History':'Compare to HEAD')
      button.disabled=repo.oid==='(initial)'
      button.onclick=()=>showEntry(row,!compare)
      actions.append(button,copyButton('Copy name',row.name))
    }
    actions.append(copyButton('Copy SHA',row.hash))
  }
  const offset = patch.dataset.key===row.key ? patch.scrollTop : 0
  patch.dataset.key=row.key
  patch.replaceChildren(make('p','','Loading…'))
  try {
    const result=await gitQuery(compare?'compare':row.kind,{root,file:row.file||'',mode:row.mode||'',hash:row.hash||''})
    if (version!==detailVersion) return
    if (row.kind==='history' && !compare) {
      patch.replaceChildren(make('h3','',row.name+' · Latest commits'))
      for (const c of result) {
        const entry=make('button','branchEntry')
        entry.append(make('strong','',c.subject),make('small','',c.short+' · '+c.author+' · '+relativeTime(c.date)))
        entry.onclick=()=>showEntry({kind:'commit',key:row.key,hash:c.id,name:c.subject})
        patch.append(entry)
      }
    } else {
      const pre=make('pre','patchText')
      const lines = result.split('\n')
      for (const line of lines.slice(0,4000)) {
        let color=''
        if (row.mode!=='untracked') {
          if (/^(@@|diff --git|index |--- |\+\+\+ )/.test(line)) color='hunk'
          else if (line.startsWith('+')) color='added'
          else if (line.startsWith('-')) color='removed'
        }
        pre.append(make('div',color,line||' '))
      }
      if (!result) pre.append(make('p','',compare?'Identical file trees.':'No text diff. This may be a rename, mode change, or an empty file.'))
      if (lines.length>4000) pre.append(make('p','','Showing the first 4,000 lines.'))
      patch.replaceChildren(pre)
    }
    patch.scrollTop=offset
  } catch (err) { if (version===detailVersion) patch.replaceChildren(make('p','',String(err))) }
}

async function initHealth() {
  await studioReady
  $('#gitJump').onclick=()=>openHealth(current)
  $('#healthProject').onchange=e=>openHealth(projects.find(p=>p.path===e.target.value))
  $('#healthReturn').onclick=()=>select(healthProject,true)
  $('#healthRepo').onchange=e=>{
    rootPath=e.target.value
    resetGitPage()
    repo=null
    loadRepo()
  }
  $('#gitSearch').oninput=e=>{fileFilter=e.target.value.trim().toLowerCase();drawGitRows()}
  $('#healthReload').onclick=()=>{checkPorts();scanHealth(healthProject?.path)}
  if (testWorkspace) return
  let rounds=0
  setInterval(()=>{
    if (document.hidden) return
    if (sessions.size || Object.keys(panePorts).length) checkPorts()
    if (++rounds%12===0) scheduleHealth(true)
    else if (rounds%3===0 && view==='project' && current) scheduleHealth(false,current.path)
  },5000)
  window.addEventListener('focus',()=>{
    if (!document.hidden && Date.now()-lastChecked>5000) scheduleHealth(true)
  })
}
document.addEventListener('DOMContentLoaded',initHealth)
