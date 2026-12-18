const TAU = Math.PI * 2;
const dust = Array.from({ length: 100 }, () => ({
  spread: Math.random() * 2 - 1, lift: .22 + Math.random() * .65,
  size: .004 + Math.random() ** 3 * .05, drift: Math.random() * TAU,
}));

function chalk(ctx, t) {
  const rise = 1 - (1 - t) ** 3;
  ctx.globalCompositeOperation = 'screen';
  for (const p of dust) {
    const x = .5 + p.spread * rise * .66 + Math.sin(t * 5 + p.drift) * .035;
    const y = .82 - p.lift * rise + .19 * t * t;
    const r = p.size * (.3 + rise * 1.7);
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, p.size > .015 ? '#fff3cbab' : '#ffedb8');
    glow.addColorStop(1, '#fff0');
    ctx.fillStyle = glow;
    ctx.fillRect(x-r, y-r, 2*r, 2*r);
  }
  ctx.strokeStyle = '#ffd87d';
  ctx.lineWidth = .008 * (1-t);
  ctx.beginPath();
  ctx.ellipse(.5, .82, .02 + rise*.75, .015 + rise*.14, 0, 0, TAU);
  ctx.stroke();
}

function mamba(ctx, t) {
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'screen';
  for (let trail = 0; trail < 2; trail++) {
    const head = 1.95*t - .16 - trail*.16;
    for (let i = 1; i <= 44; i++) {
      const point = j => {
        const x = head - (44-j)*.012;
        return [x, .62 - .35*x + .13*Math.sin(12*x + trail*1.3 - t*3)];
      };
      ctx.beginPath();
      ctx.moveTo(...point(i-1));
      ctx.lineTo(...point(i));
      ctx.lineWidth = .006 + .03*Math.sin(Math.PI*i/45);
      ctx.strokeStyle = trail ? '#8744ff99' : '#ca8bff';
      ctx.stroke();
    }
    const y = .62 - .35*head + .13*Math.sin(12*head + trail*1.3 - t*3);
    ctx.fillStyle = '#fff2ab';
    ctx.beginPath();
    ctx.moveTo(head-.02, y-.022);
    ctx.lineTo(head+.045, y);
    ctx.lineTo(head-.016, y+.015);
    ctx.fill();
  }
}

function banner(ctx, t) {
  for (let band = 0; band < 3; band++) {
    const x = Math.min(1.3, 2.8*t - .12*band);
    const y = .24 + band*.16;
    ctx.fillStyle = ['#a21431da', '#eb3049df', '#79112ccc'][band];
    ctx.beginPath();
    ctx.moveTo(-.1,y);
    ctx.bezierCurveTo(x*.3,y-.18,x*.65,y+.16,x,y-.15);
    ctx.lineTo(x-.07,y+.035);
    ctx.bezierCurveTo(x*.63,y+.27,x*.3,y-.03,-.1,y+.16);
    ctx.fill();
  }
  const y = .78 - .43*Math.sin(t*Math.PI/2);
  ctx.save();
  ctx.translate(.5,y);
  ctx.rotate((1-t)*.45);
  ctx.fillStyle = '#ffe28c';
  ctx.shadowColor = '#ffb928';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  for (let i=0; i<10; i++) {
    const angle = i*Math.PI/5 - Math.PI/2;
    const radius = (i%2 ? .068 : .16)*Math.min(1,t*4);
    ctx.lineTo(Math.cos(angle)*radius,Math.sin(angle)*radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function shockwave(ctx, t) {
  for (let ring = 0; ring < 4; ring++) {
    const radius = t * .92 - ring * .10;
    if (radius <= 0) continue;
    ctx.beginPath();
    ctx.ellipse(.5, .56, radius, radius * .73, 0, 0, TAU);
    ctx.strokeStyle = ring % 2 ? '#ffd38b' : '#ff684d';
    ctx.lineWidth = .012 + (1-t) * .014;
    ctx.stroke();
  }
}

function spectrum(ctx, t) {
  for (let bar = 0; bar < 25; bar++) {
    const height = (.12 + .48 * Math.abs(Math.sin(bar * .42 - t * 9))) * Math.sin(t * Math.PI);
    ctx.fillStyle = bar % 4 ? '#56dfd6bb' : '#d4fff7';
    ctx.fillRect(bar / 25, .54 - height / 2, .022, height);
  }
}

const painters = { lebron: chalk, kobe: mamba, ho: banner, godtone: shockwave, guodong: spectrum };
export function characterEffect(canvas, character) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    canvas.hidden = true;
  }
  return {
    stop,
    play(cue, delay = 0) {
      stop();
      if (motion.matches) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const box = canvas.parentElement.getBoundingClientRect();
      const scale = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(box.width*scale));
      canvas.height = Math.max(1, Math.round(box.height*scale));
      const start = performance.now() + delay;
      const duration = { intro: 1700, hit: 520, win: 2600 }[cue];
      function draw(now) {
        if (!canvas.isConnected || motion.matches || now >= start + duration) return stop();
        if (now >= start) {
          canvas.hidden = false;
          const t = (now-start)/duration;
          ctx.setTransform(canvas.width,0,0,canvas.height,0,0);
          ctx.clearRect(0,0,1,1);
          ctx.save();
          ctx.globalAlpha = Math.min(1,t*16,(1-t)*4);
          if (cue === 'hit') { ctx.translate(.15,.04); ctx.scale(.7,.75); }
          const phase = cue === 'win' ? (2*t)%1 : t;
          painters[character](ctx,phase);
          ctx.restore();
        }
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
    },
  };
}
