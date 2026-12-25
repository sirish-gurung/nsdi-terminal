'use strict'

function secondsLeft(now=Date.now()) {
  return board.until ? Math.max(0, Math.ceil((board.until-now)/1000)) : board.remaining
}

function clockText(seconds) {
  return String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(seconds%60).padStart(2,'0')
}

function renderTimer() {
  if (!boardReady) return
  const seconds = secondsLeft()
  if (board.until && seconds===0) {
    board.until = 0
    board.remaining = 0
    saveBoard()
    toast('Focus session complete!')
  }
  const label = clockText(seconds)
  $('#timeLeft').textContent = label
  $('#focusChip').hidden = !board.until || (view==='desk' && !!$('#focus').offsetWidth)
  $('#focusChip span').textContent = label
  const play = $('#playTimer')
  const mode = board.until ? 'pause.fill' : 'play.fill'
  if (play.dataset.mode !== mode) {
    play.dataset.mode = mode
    play.replaceChildren(icon(mode))
    play.title = board.until ? 'Pause focus timer' : 'Start focus timer'
    play.setAttribute('aria-label',play.title)
  }
  const audio = $('#soundTimer')
  if (audio.dataset.tone !== board.chime) {
    audio.dataset.tone = board.chime
    audio.replaceChildren(icon(board.chime==='Off' ? 'speaker.slash.fill' : 'speaker.wave.2.fill'))
    audio.title = 'Completion sound: ' + board.chime
    audio.setAttribute('aria-label',audio.title)
  }
  for (const button of all('[data-min]')) {
    button.setAttribute('aria-pressed',String(Number(button.dataset.min)===prefs.duration))
    button.disabled = !!board.until
  }
  const custom = $('#otherMinutes')
  const chosen = ![15,25,45].includes(prefs.duration)
  custom.textContent = chosen ? prefs.duration+'m' : 'Custom'
  custom.setAttribute('aria-pressed',String(chosen))
  $('#timerFace').title = 'Session length: '+prefs.duration+' min · Click to customize'
}

function resetSession() {
  board.until = 0
  board.remaining = prefs.duration*60
  renderTimer()
  return saveBoard()
}

async function configureSession(minutes, chime, start=false) {
  const changed = minutes!==prefs.duration
  if (changed) {
    const previous = prefs.duration
    prefs.duration = minutes
    try { await storePrefs() }
    catch(error) { prefs.duration=previous; throw error }
  }
  board.chime = chime
  if (changed || start || (!board.until && !board.remaining)) {
    board.remaining = minutes*60
    board.until = start ? Date.now()+board.remaining*1000 : 0
  }
  renderTimer()
  await saveBoard()
}

function wireTimer() {
  const panel = $('#timerOptions')
  const field = $('#customTime')
  const sound = $('#chime')
  const preview = $('#listen')
  const hint = $('#timerHint')
  function refreshForm() {
    const duration = Number(field.value)
    for (const option of all('[data-length]')) {
      option.setAttribute('aria-pressed',String(Number(option.dataset.length)===duration))
    }
    preview.disabled = sound.value==='Off'
    const active = board.until || (board.remaining>0 && board.remaining<prefs.duration*60)
    $('#setFocus').textContent = active && duration!==prefs.duration ? 'Set & reset' : 'Save'
    $('#startFocus').textContent = active ? 'Restart' : 'Start'
    hint.textContent = active ? 'Changing the duration resets this session. You can save a new sound without resetting.' : 'Use 1–120 whole minutes. Your selection becomes the default.'
  }
  async function openTimer(initial=prefs.duration) {
    if (!boardReady || panel.open) return
    const tones = await bridge('chimes')
    sound.replaceChildren(...[...tones,'Off'].map(t=>new Option(t==='Off'?'Off · silent':t,t)))
    sound.value = board.chime
    if (sound.selectedIndex<0) sound.selectedIndex=0
    field.value = initial
    refreshForm()
    panel.showModal()
    field.select()
  }
  $('#setTimer').onclick = $('#soundTimer').onclick = $('#timerFace').onclick = $('#otherMinutes').onclick = $('#focusChip').onclick = () => openTimer()
  $('#timerCancel').onclick = $('#timerClose').onclick = () => panel.close()
  for (const option of all('[data-length]')) option.onclick = () => {
    field.value = option.dataset.length
    refreshForm()
  }
  field.oninput = sound.onchange = refreshForm
  preview.onclick = async () => {
    if (!await bridge('previewChime',{name:sound.value})) hint.textContent='Using the default system alert.'
  }
  $('#timerForm').onsubmit = async event => {
    event.preventDefault()
    if (!field.reportValidity()) return
    try {
      await configureSession(field.valueAsNumber,sound.value,event.submitter===$('#startFocus'))
      panel.close()
    } catch (error) { hint.textContent=String(error) }
  }
  for (const preset of all('[data-min]')) preset.onclick = () => {
    if (!boardReady || board.until) return
    const minutes=Number(preset.dataset.min)
    if (minutes!==prefs.duration) {
      if (board.remaining>0 && board.remaining<prefs.duration*60) return openTimer(minutes)
      return configureSession(minutes,board.chime)
    }
    if (!board.remaining) return resetSession()
  }
  $('#playTimer').onclick = () => {
    if (!boardReady) return
    if (board.until) {
      board.remaining = secondsLeft()
      if (board.remaining===0) return renderTimer()
      board.until = 0
    } else {
      board.remaining ||= prefs.duration*60
      board.until=Date.now()+board.remaining*1000
    }
    renderTimer()
    saveBoard()
  }
  $('#resetTimer').onclick = () => { if (boardReady) return resetSession() }
  document.addEventListener('visibilitychange',renderTimer)
  window.addEventListener('focus',renderTimer)
}
