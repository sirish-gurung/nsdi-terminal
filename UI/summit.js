// Keep the lettering at native resolution and scale only the landscape.
(() => {
  const image = new Image()
  const helmets = new Image()
  helmets.src = 'helmets.png'
  image.onload = () => {
    // Use the artwork's native pixels with the original 432 by 144 animation grid.
    const scale = image.naturalWidth / 432
    const landscape = document.createElement('canvas')
    landscape.width = image.naturalWidth
    landscape.height = image.naturalHeight
    const base = landscape.getContext('2d')
    base.scale(scale, scale)

    function glow(ctx, x, y, radius, color) {
      const light = ctx.createRadialGradient(x, y, 0, x, y, radius)
      light.addColorStop(0, color)
      light.addColorStop(1, 'transparent')
      ctx.fillStyle = light
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }

    function lighting(hour) {
      if (hour < 5 || hour >= 20) return 'night'
      if (hour < 9) return 'mist'
      if (hour < 17) return 'sun'
      return 'sunset'
    }

    function illuminate(ctx, period) {
      ctx.save()
      if (period === 'night') {
        ctx.globalCompositeOperation = 'multiply'
        ctx.fillStyle = '#344876'
        ctx.fillRect(0, 0, 432, 144)
        ctx.globalCompositeOperation = 'source-over'
        const sky = ctx.createLinearGradient(0, 0, 0, 43)
        sky.addColorStop(0, '#050e29de')
        sky.addColorStop(1, '#10265000')
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, 432, 43)
        // Keep stars above the mountain ridge and off the prayer flags.
        ctx.fillStyle = '#bcdcffbf'
        for (let i = 0; i < 74; i++) {
          const x = 98 + (i * 73) % 295
          const y = (i * i * 13 + 7 * i) % 100 / 7
          if (x > 162 && x < 240 || x > 335 && x < 356) continue
          const size = i % 5 === 0 ? 0.55 : 0.28
          ctx.fillRect(x, y, size, size)
        }
        glow(ctx, 298, 29, 41, '#8ccfff66')
        ctx.fillStyle = '#e5f5ff'
        ctx.beginPath()
        ctx.arc(298, 28, 4.5, 0, 2 * Math.PI)
        ctx.fill()
        for (const [x, y] of [[125,70], [130,71], [139,72], [146,68], [158,63], [164,68], [172,69]]) {
          glow(ctx, x, y, 3, '#ff9d3266')
          ctx.fillStyle = '#ffda87'
          ctx.fillRect(x, y, 0.8, 1)
        }
        // The rally lights point left, toward the edge of the overlook.
        for (const x of [324.4, 330.2]) {
          glow(ctx, x, 64, 17, '#ffb53388')
          glow(ctx, x, 64, 7, '#fffab0ee')
          ctx.fillStyle = '#fffce3'
          ctx.beginPath()
          ctx.ellipse(x, 64, 1.9, 3.1, 0, 0, 2 * Math.PI)
          ctx.fill()
        }
        glow(ctx, 419, 76, 6, '#ff2300aa')
      } else if (period === 'mist') {
        ctx.fillStyle = '#94c8ec35'
        ctx.fillRect(0, 0, 432, 144)
        // Low bands of mist collect in the valley below the peaks.
        for (const [x, y,w, h] of [[136,48,120,21], [212,70,97,22], [176,87,100,17], [380,56,76,16]]) {
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(w, h)
          glow(ctx, 0, 0, 1, '#e1f5ffe0')
          ctx.restore()
        }
      } else if (period === 'sun') {
        ctx.globalCompositeOperation = 'screen'
        const sky = ctx.createLinearGradient(0, 0, 0, 68)
        sky.addColorStop(0, '#56bcffba')
        sky.addColorStop(1, '#7acfff00')
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, 432, 68)
        glow(ctx, 298, 26, 78, '#fff2aa90')
      }
      ctx.restore()
    }

    // Prepare the two turning poses with the same light as the resting helmet.
    function helmetPose(profile, period) {
      const pose = document.createElement('canvas')
      pose.width = Math.ceil(25 * scale)
      pose.height = Math.ceil(22 * scale)
      const ctx = pose.getContext('2d')
      ctx.scale(scale, scale)
      ctx.translate(-270, -31)
      ctx.drawImage(image, 0, 0, 432, 144)
      // Fill the space behind the visor with adjacent mountain pixels.
      ctx.drawImage(image, 266 * scale, 36 * scale, 5 * scale, 13 * scale, 271, 36, 5, 13)
      ctx.drawImage(image, 291 * scale, 36 * scale, 4 * scale, 13 * scale, 287, 36, 4, 13)
      const size = helmets.naturalWidth / 2
      ctx.drawImage(helmets, profile ? size : 0, 0, size, helmets.naturalHeight, 270, 31, 25, 22)
      illuminate(ctx, period)
      return pose
    }

    // Cache the full-resolution scene and both poses between lighting changes.
    let period, rear, side
    function refresh() {
      const next = lighting(new Date().getHours())
      if (period === next) return
      period = next
      base.drawImage(image, 0, 0, 432, 144)
      illuminate(base, period)
      if (helmets.naturalWidth) {
        rear = helmetPose(false, period)
        side = helmetPose(true, period)
      }
      for (const ctx of visible) ctx.drawImage(landscape, 0, 0, 432, 144)
    }

    function draw(ctx, seconds) {
      const glance = seconds % 10
      if (glance >= 3 && glance < 5 && side) {
        const pose = glance >= 3.2 && glance < 4.8 ? side : rear
        ctx.drawImage(pose, 0, 0, 25 * scale, 22 * scale, 270, 31, 25, 22)
      } else {
        ctx.drawImage(landscape, 270 * scale, 31 * scale, 25 * scale, 22 * scale, 270, 31, 25, 22)
      }

      // Anchor the top of each prayer flag and curl the free ends in the wind.
      for (let x = 351; x < 426; x++) {
        const rope = Math.round(32 - 0.28 * (x - 365) - 0.002 * (x - 365) ** 2)
        const phase = seconds * 4 + x * 0.18
        const wave = Math.sin(phase)
        const lift = Math.cos(phase)
        const length = x < 361 ? 8 : 14
        for (let depth = 1; depth <= length; depth++) {
          const sway = Math.min(depth / 8, 1, (length + 1 - depth) / 3)
          const dx = Math.round(2.4 * wave * sway)
          const dy = Math.round(1.8 * lift * sway)
          const y = rope + depth
          ctx.drawImage(landscape, (x - dx) * scale, (y - dy) * scale, scale, scale, x, y, 1, 1)
        }
      }
    }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const visible = new Set()
    const start = performance.now()
    let timer, clockTimer
    helmets.onload = () => {
      period = null
      refresh()
    }
    refresh()

    function update() {
      clearInterval(timer)
      clearInterval(clockTimer)
      if (!visible.size || document.hidden) return
      refresh()
      clockTimer = setInterval(refresh, 30000)
      if (reduced.matches) {
        for (const ctx of visible) ctx.drawImage(landscape, 0, 0, 432, 144)
      } else {
        timer = setInterval(() => {
          const seconds = (performance.now() - start) / 1000
          for (const ctx of visible) draw(ctx, seconds)
        }, 100)
      }
    }

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const ctx = entry.target.getContext('2d')
        if (entry.isIntersecting) visible.add(ctx)
        else visible.delete(ctx)
      }
      update()
    })
    for (const banner of document.querySelectorAll('.scene, #hero')) {
      const art = document.createElement('div')
      art.className = 'summitArt'
      art.setAttribute('aria-hidden', 'true')
      const canvas = landscape.cloneNode()
      const ctx = canvas.getContext('2d')
      ctx.scale(scale, scale)
      ctx.drawImage(landscape, 0, 0, 432, 144)
      art.append(canvas)
      banner.prepend(art)
      observer.observe(canvas)
    }
    reduced.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
  }
  image.src = 'summit.png'
})()
