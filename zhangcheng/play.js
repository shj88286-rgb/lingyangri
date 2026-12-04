/* All simulation distances are logical pixels. The canvas may scale independently. */
class MergeBoard {
  constructor(radii, events = {}) {
    this.radii = radii;
    this.width = 400;
    this.height = 500;
    this.line = 75;
    this.floor = this.height - 5;
    this.events = events;
    this.reset();
  }

  reset() {
    this.balls = [];
    this.score = 0;
    this.danger = 0;
    this.lost = false;
    this.won = false;
  }

  add(level, x, y, vx = 0, vy = 0) {
    const r = this.radii[level];
    const ball = { level, r, x: Math.max(r, Math.min(this.width - r, x)), y,
      vx, vy, angle: 0, landed: false, pop: 0 };
    this.balls.push(ball);
    return ball;
  }

  bounds(b) {
    if (b.x <= b.r || b.x >= this.width - b.r) {
      const left = b.x <= b.r;
      b.x = left ? b.r : this.width - b.r;
      if (left ? b.vx < 0 : b.vx > 0) b.vx *= -0.27;
    }
    if (b.y + b.r >= this.floor - 0.05) {
      b.y = this.floor - b.r;
      if (b.vy > 0) b.vy = b.vy > 65 ? b.vy * -0.15 : 0;
      b.vx *= 0.94;
      b.landed = true;
    }
  }

  combine(a, b) {
    const level = a.level + 1;
    const x = (a.x + b.x) / 2;
    const y = Math.min((a.y + b.y) / 2, this.floor - this.radii[level]);
    this.balls = this.balls.filter(ball => ball !== a && ball !== b);
    const result = this.add(level, x, y, (a.vx + b.vx) * 0.36, Math.min(10, (a.vy + b.vy) * 0.18) - 34);
    result.pop = 1;
    result.landed = a.landed || b.landed;
    const points = 2 ** level;
    this.score += points;
    const firstWin = level === this.radii.length - 1 && !this.won;
    if (firstWin) this.won = true;
    this.events.merge?.(result, points, firstWin);
  }

  solvePair(a, b) {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const sum = a.r + b.r;
    const squared = dx * dx + dy * dy;
    if (squared >= sum * sum) return false;
    if (a.level === b.level && a.level < this.radii.length - 1) {
      this.combine(a, b);
      return true;
    }
    const distance = Math.sqrt(squared);
    if (distance < 0.00001) { dx = 1; dy = 0; }
    else { dx /= distance; dy /= distance; }
    const invA = 1 / (a.r * a.r), invB = 1 / (b.r * b.r);
    const partA = invA / (invA + invB), partB = 1 - partA;
    const depth = Math.max(0, sum - distance - 0.02) * 0.92;
    a.x -= dx * depth * partA;
    a.y -= dy * depth * partA;
    b.x += dx * depth * partB;
    b.y += dy * depth * partB;
    const normalSpeed = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
    if (normalSpeed < 0) {
      const impulse = -normalSpeed * (normalSpeed < -65 ? 1.13 : 1);
      const tangent = (b.vx - a.vx) * -dy + (b.vy - a.vy) * dx;
      const friction = Math.max(-impulse * 0.20, Math.min(impulse * 0.20, -tangent));
      a.vx -= (dx * impulse - dy * friction) * partA;
      a.vy -= (dy * impulse + dx * friction) * partA;
      b.vx += (dx * impulse - dy * friction) * partB;
      b.vy += (dy * impulse + dx * friction) * partB;
    }
    if (dy > 0.32 && b.landed) a.landed = true;
    if (dy < -0.32 && a.landed) b.landed = true;
    return false;
  }

  step(dt) {
    if (this.lost) return;
    for (const b of this.balls) {
      b.age += dt;
      b.pop = Math.max(0, b.pop - dt * 4);
      b.supported = false;
      b.vy += 850 * dt;
      b.vx *= 1 - 0.27 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle = Math.max(-0.26, Math.min(.26, b.angle + b.vx * dt / b.r * .28));
      this.bounds(b);
    }
    for (let pass = 0; pass < 6; pass++) {
      let merged = false;
      for (let i = 0; i < this.balls.length && !merged; i++) {
        for (let j = i + 1; j < this.balls.length; j++) {
          if (this.solvePair(this.balls[i], this.balls[j])) { merged = true; break; }
        }
      }
      for (const b of this.balls) this.bounds(b);
    }
    this.updateOverflow(dt);
  }

  updateOverflow(dt) {
    // Falling pieces are harmless until they join the pile. A merge inherits
    // its parents' landing state, so shaking the pile cannot restart the timer.
    let pileTop = this.floor;
    for (const ball of this.balls) {
      if (ball.landed) pileTop = Math.min(pileTop, ball.y - ball.r);
    }
    if (pileTop < this.line || (this.danger > 0 && pileTop < this.line + 3)) {
      this.danger += dt;
    } else {
      this.danger = 0;
    }
    if (this.danger >= 2) {
      this.lost = true;
      this.events.lose?.();
    }
  }
}
if (typeof module !== 'undefined' && module.exports) module.exports = MergeBoard;

(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const art = window.GAME_ART, { levels } = art;
  const scorePrefix = window.ARCADE_GAME?.prefix ?? 'zc-arcade-';
  const board = $('board'), ctx = board.getContext('2d');
  const modal = $('modal'), rankDialog = $('rank-dialog'), screen = $('screen');
  const paused = () => modal.open || rankDialog.open;
  const launchY = 30, fixedStep = 1 / 120;
  const radii = [18, 22, 26, 30, 35, 40, 46, 52, 59, 66, 75, 85];
  const getStored = (key, fallback) => {
    try { return localStorage.getItem(scorePrefix + key) ?? fallback; }
    catch { return fallback; }
  };
  function save(key, value) {
    try { localStorage.setItem(scorePrefix + key, String(value)); } catch {}
  }
  let high = Math.max(0, Number(getStored('best', 0)) || 0);
  let sound = getStored('sound', 'on') === 'on', audio;
  let current, next, aim, cooldown, drops, particles = [], points = [], bag = [];
  let activePointer = null, keyDirection = 0, modalKind = '';
  let last = 0, accumulator = 0, wonPending = false, lostPending = false;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const images = levels.map(level => {
    const im = new Image();
    im.src = level.file;
    return im;
  });
  function soundState() {
    $('sound-label').textContent = sound ? '音效开' : '音效关';
    $('sound-use').setAttribute('href', sound ? '#sound' : '#muted');
    $('sound-btn').setAttribute('aria-pressed', String(sound));
  }
  function activateAudio() {
    if (!sound) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio && !audio) audio = new Audio();
      if (audio?.state === 'suspended') audio.resume().catch(() => {});
    } catch {}
  }
  function note(freq, length, delay = 0, type = 'sine', volume = .055) {
    if (!sound || !audio || audio.state !== 'running') return;
    const osc = audio.createOscillator(), gain = audio.createGain();
    const start = audio.currentTime + delay;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + .008);
    gain.gain.exponentialRampToValueAtTime(.001, start + length);
    osc.connect(gain); gain.connect(audio.destination);
    osc.start(start); osc.stop(start + length + .01);
  }
  $('sound-btn').addEventListener('click', () => {
    sound = !sound; save('sound', sound ? 'on' : 'off'); soundState();
    activateAudio(); note(554, .09);
  });
  function updateScores() {
    $('score').textContent = String(sim.score).padStart(3, '0');
    $('best').textContent = String(high).padStart(3, '0');
  }
  function onMerge(b, amount, firstWin) {
    window.ArcadeRanking.observe(sim.score);
    if (sim.score > high) { high = sim.score; save('best', high); }
    updateScores();
    $('score').classList.remove('score-pop');
    void $('score').offsetWidth;
    $('score').classList.add('score-pop');
    const level = levels[b.level];
    const count = reducedMotion ? 0 : 12;
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * 2 * i / count;
      const speed = 50 + Math.random() * 80;
      particles.push({x:b.x, y:b.y, vx:Math.cos(angle)*speed, vy:Math.sin(angle)*speed-30,
        life:.48, color:i % 2 ? level.color : '#fff2a2', size:i%3+2});
    }
    points.push({x:b.x, y:b.y - b.r * .7, life:.85, amount});
    const freq = 295 * 2 ** (b.level / 10);
    note(freq, .11, 0, 'triangle'); note(freq * 1.5, .13, .075, 'triangle');
    $('announce').textContent = '合成' + level.name + '，加' + amount + '分';
    if (firstWin) wonPending = true;
  }
  const sim = new MergeBoard(radii, {merge:onMerge, lose:() => { lostPending = true; }});
  const W = sim.width, H = sim.height;
  function drawLevel() {
    if (!bag.length) {
      const peak = sim.balls.reduce((max, ball) => Math.max(max, ball.level), 0);
      bag = drops < 9 ? [0,0,0,1,1,2] : [0,0,1,1,2,2,3];
      if (peak >= 6) bag.push(3,4);
      if (peak >= 8) bag.push(4,5);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    return bag.pop();
  }
  function setAim(value) {
    const margin = radii[current] + 1;
    aim = Math.max(margin, Math.min(W - margin, value));
  }
  function updateNext() {
    $('next-img').hidden = drops === 0;
    $('next-empty').hidden = drops > 0;
    if (!drops) {
      $('next-token').style.removeProperty('border-color');
      return;
    }
    $('next-img').src = levels[next].file;
    $('next-img').alt = levels[next].name;
    $('next-token').style.borderColor = levels[next].color;
  }
  function reset() {
    window.ArcadeRanking.flush(true);
    sim.reset(); particles = []; points = []; bag = [];
    current = 0; next = 0; drops = 0; cooldown = 0; setAim(W / 2);
    activePointer = null; keyDirection = 0; wonPending = false; lostPending = false;
    $('guide').hidden = false; $('danger').hidden = true;
    updateScores(); updateNext();
  }
  function drop() {
    if (paused() || sim.lost || cooldown > 0) return;
    activateAudio(); note(175, .07, 0, 'triangle', .034);
    sim.add(current, aim, launchY, 0, 15);
    current = next; drops++; next = drawLevel(); setAim(aim);
    cooldown = .32; updateNext(); $('guide').hidden = true;
  }

  // A low-resolution landscape stays crisp while the portrait tokens render at screen resolution.
  const landscape = document.createElement('canvas');
  landscape.width = 200; landscape.height = 205;
  const bg = landscape.getContext('2d');
  const sky = bg.createLinearGradient(0,0,0,190);
  sky.addColorStop(0,'#e3daf4'); sky.addColorStop(.47,'#f4e6f2'); sky.addColorStop(1,'#ffebcc');
  bg.fillStyle = sky; bg.fillRect(0,0,200,205);
  function rect(x,y,w,h,c) { bg.fillStyle=c; bg.fillRect(x,y,w,h); }
  function pixelSun(cx,cy,r) {
    for (let y=-r; y<=r; y++) {
      const dx=Math.round(Math.sqrt(r*r-y*y)/2)*2;
      rect(cx-dx,cy+y,dx*2,1,y>r*.47?'#fde9ac':'#fff0b9');
    }
  }
  pixelSun(153,72,19);
  function cloud(x,y,w,k) {
    rect(x+4*k,y+3*k,w-9*k,6*k,'#f6eef8');
    rect(x+10*k,y,w-21*k,7*k,'#fff9f6');
    rect(x,y+6*k,w,3*k,'#fff9f6');rect(x+2*k,y+9*k,w-6*k,1*k,'#dfd0e7');
  }
  cloud(10,53,43,1);cloud(116,32,43,1);cloud(149,91,45,1);cloud(55,86,25,.7);
  function ridge(base, amplitude, phase, color) {
    bg.fillStyle=color;
    for(let x=0;x<200;x+=2){
      const wave=Math.sin(x*.034+phase)+.5*Math.sin(x*.069+phase*.7)+.25*Math.sin(x*.12+phase);
      const y=Math.round((base+wave*amplitude)/2)*2;bg.fillRect(x,y,2,205-y);
    }
  }
  ridge(149,9,.4,'#d5c7df');ridge(159,8,2.2,'#bdb5ce');ridge(169,5,.6,'#a8b9be');
  ridge(180,4,2.5,'#acbd9a');ridge(191,3,.2,'#b5c78e');
  let seed=32;function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
  for(let i=0;i<108;i++){const x=Math.floor(random()*200),y=Math.floor(178+random()*26);
    if(y<186&&Math.sin(x*.055)>.5)continue;
    const h=1+Math.floor((y-175)/12);rect(x,y,1,h,'#88996f');
    if(i%3){rect(x-1,y-1,3,1,i%2?'#f9d970':'#ffe69a');rect(x,y-2,1,2,'#ffe58a')}
  }

  function circle(context,x,y,r,fill) {
    context.beginPath(); context.arc(x,y,r,0,2*Math.PI); context.fillStyle=fill; context.fill();
  }
  function token(x,y,r,level,angle=0,pop=0) {
    const info=levels[level], im=images[level];
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    const scale=reducedMotion?1:1+Math.sin(pop*Math.PI)*.13;ctx.scale(scale,scale);
    circle(ctx,0,1.4,r+.45,'#4b365a');circle(ctx,0,0,r-1,info.color);
    ctx.save();ctx.beginPath();ctx.arc(0,0,r-2.9,0,Math.PI*2);ctx.clip();
    if(im.complete && im.naturalWidth){
      const size=Math.min(im.naturalWidth,im.naturalHeight);
      ctx.drawImage(im,(im.naturalWidth-size)/2,(im.naturalHeight-size)/2,size,size,-r,-r,2*r,2*r);
    }else{
      ctx.fillStyle=info.color;ctx.fillRect(-r,-r,r*2,r*2);
      ctx.fillStyle='#392346';ctx.font='bold '+Math.round(r*.92)+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(info.name.slice(0,1),0,0);
    }
    ctx.restore();
    const badge=Math.min(10,Math.max(5.4,r*.19));
    const bx=r*.58, by=r*.65;
    circle(ctx,bx,by,badge+.85,'#4a3453');circle(ctx,bx,by,badge,info.color);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#352244';
    ctx.font='900 '+Math.round(badge*1.45)+'px Consolas,monospace';
    ctx.fillText(String(level+1),bx,by+.3);
    ctx.restore();
  }
  function render() {
    ctx.setTransform(board.width/W,0,0,board.height/H,0,0);
    ctx.imageSmoothingEnabled=false;ctx.drawImage(landscape,0,0,W,H);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    const danger=sim.danger>.12;
    ctx.save();ctx.setLineDash([5,6]);ctx.lineWidth=1.1;ctx.strokeStyle=danger?'#b94c67':'#95719d88';
    ctx.beginPath();ctx.moveTo(0,sim.line);ctx.lineTo(W,sim.line);ctx.stroke();ctx.restore();
    ctx.fillStyle=danger?'#8e3048':'#80658d';ctx.font='10px "Microsoft YaHei",sans-serif';ctx.fillText('满格线',8,sim.line-5);
    if(!sim.lost && cooldown<=0){
      let stop=sim.floor;
      const radius=radii[current];
      for(const b of sim.balls){
        const dx=aim-b.x, sum=b.r+radius;
        if(Math.abs(dx)<sum){ const contact=b.y-Math.sqrt(sum*sum-dx*dx); if(contact>launchY)stop=Math.min(stop,contact);}
      }
      ctx.save();ctx.strokeStyle='#745b8e66';ctx.setLineDash([3,6]);ctx.lineWidth=1.4;
      ctx.beginPath();ctx.moveTo(aim,launchY+radius);ctx.lineTo(aim,Math.max(launchY+radius,stop-3));ctx.stroke();ctx.restore();
      if (drops) token(aim,launchY,radius,current);
    }
    for(const b of sim.balls) token(b.x,b.y,b.r,b.level,b.angle,b.pop);
    for(const p of particles){ctx.globalAlpha=Math.min(1,p.life*3);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,p.size,p.size)}
    ctx.globalAlpha=1;ctx.textAlign='center';ctx.font='bold 20px Consolas,monospace';
    ctx.lineWidth=3.3;ctx.lineJoin='round';
    for(const p of points){
      ctx.globalAlpha=Math.min(1,p.life*3);ctx.strokeStyle='#4b315c';ctx.fillStyle='#ffed89';
      const text='+'+p.amount;ctx.strokeText(text,p.x,p.y);ctx.fillText(text,p.x,p.y);
    }
    ctx.globalAlpha=1;ctx.textAlign='left';
  }
  function resize(){
    const rect=board.getBoundingClientRect(), dpr=Math.min(window.devicePixelRatio||1,2);
    if(rect.width){board.width=Math.round(rect.width*dpr);board.height=Math.round(rect.width*H/W*dpr);render()}
  }
  function frame(time) {
    const elapsed=last ? Math.min(.06,(time-last)/1000) : 0;last=time;
    if(!paused() && !document.hidden && !sim.lost){
      accumulator+=elapsed;
      while(accumulator>=fixedStep && !sim.lost && !wonPending){
        if(keyDirection)setAim(aim+keyDirection*220*fixedStep);
        cooldown=Math.max(0,cooldown-fixedStep);sim.step(fixedStep);accumulator-=fixedStep;
      }
      for(const p of particles){p.x+=p.vx*elapsed;p.y+=p.vy*elapsed;p.vy+=220*elapsed;p.life-=elapsed}
      for(const p of points){p.y-=32*elapsed;p.life-=elapsed}
      particles=particles.filter(p=>p.life>0);points=points.filter(p=>p.life>0);
      $('danger').hidden=sim.danger<.2;
    }else accumulator=0;
    render();
    if(!modal.open && (lostPending || wonPending)){
      if(wonPending){wonPending=false; resultModal(true)}
      else{lostPending=false;resultModal(false)}
    }
    requestAnimationFrame(frame);
  }
  function closeModal(){if(modal.open)modal.close();modalKind='';accumulator=0;last=0;keyDirection=0}
  function show(kind,tag,title,copy,picture,actions,closeable=true){
    modalKind=kind;keyDirection=0;activePointer=null;
    $('modal-tag').textContent=tag;$('modal-title').textContent=title;
    $('modal-copy').textContent=copy;$('modal-copy').hidden=!copy;
    $('modal-image').hidden=!picture;
    if(picture){$('modal-photo').src=picture;$('modal-photo').alt=title}
    $('modal-close').hidden=!closeable;$('modal-close').style.display=closeable?'':'none';
    const holder=$('modal-actions');holder.replaceChildren();
    actions.forEach(([label,fn,primary])=>{const b=document.createElement('button');b.type='button';b.textContent=label;
      b.className='key '+(primary?'primary':'secondary');b.onclick=fn;holder.append(b)});
    if(!modal.open) modal.showModal();
  }
  function resultModal(win) {
    window.ArcadeRanking.flush(true);
    note(win?660:175,.17,0,'triangle');
    show(win?'win':'loss',win?'终极合成':'本局结束',win?(window.ARCADE_GAME?.winTitle ?? '油菜花开啦！'):'装满啦！',
      '本局 '+sim.score+' 分 · 最高 '+high+' 分',win?art.hero:null,
      win?[['继续玩',closeModal,true],['再来一局',()=>{closeModal();reset()},false]]:
          [['再来一局',()=>{closeModal();reset()},true]],win);
  }
  $('modal-close').onclick=closeModal;
  modal.addEventListener('cancel',event=>{event.preventDefault();if(modalKind!=='loss')closeModal()});
  modal.addEventListener('click',event=>{if(event.target!==modal||modalKind==='loss')return;
    const box=modal.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)closeModal();
  });
  $('restart-btn').onclick=()=>show('restart','重新开局','再来一局？','本局积分将清零，最高分会保留。',null,
    [['继续玩',closeModal,false],['重新开始',()=>{closeModal();reset()},true]]);
  function pointerAim(e){const rect=board.getBoundingClientRect();setAim((e.clientX-rect.left)/rect.width*W)}
  board.addEventListener('pointerdown', e=>{
    if(modal.open || sim.lost || !e.isPrimary || e.button!==0)return;
    activateAudio();activePointer=e.pointerId;board.setPointerCapture(e.pointerId);pointerAim(e);
  });
  board.addEventListener('pointermove',e=>{if(!paused() && (e.pointerId===activePointer||e.pointerType==='mouse'))pointerAim(e)});
  board.addEventListener('pointerup',e=>{if(e.pointerId===activePointer){activePointer=null;pointerAim(e);drop()}});
  board.addEventListener('pointercancel',()=>{activePointer=null});
  $('drop').onclick=drop;
  for(const [id,dir] of [['move-left',-1],['move-right',1]]){
    const b=$(id);
    b.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;activateAudio();b.setPointerCapture(e.pointerId);setAim(aim+dir*10);keyDirection=dir});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>{keyDirection=0});
    b.addEventListener('click',e=>{if(!e.detail)setAim(aim+dir*16)});
  }
  document.addEventListener('keydown',e=>{
    if(paused())return;
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();const dir=e.key==='ArrowLeft'?-1:1;if(!e.repeat)setAim(aim+dir*6);keyDirection=dir;
    }else if((e.code==='Space'||e.key==='Enter') && !e.repeat && !e.target.closest('button')){
      e.preventDefault();drop();
    }
  });
  document.addEventListener('keyup',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')keyDirection=0});
  window.addEventListener('blur',()=>{keyDirection=0;activePointer=null});
  document.addEventListener('visibilitychange',()=>{last=0;accumulator=0;keyDirection=0;activePointer=null});
  soundState();reset();resize();
  new ResizeObserver(resize).observe(screen);requestAnimationFrame(frame);
})();
