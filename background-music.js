/* STRIKE ARENA — original procedural background score (no external copyrighted audio) */
(() => {
  'use strict';
  if (window.__SA_BACKGROUND_MUSIC__) return;
  window.__SA_BACKGROUND_MUSIC__ = true;
  const style = document.createElement('style');
  style.textContent = `
    #saMusicDock{position:fixed;z-index:99990;right:18px;bottom:18px;display:flex;align-items:center;gap:9px;padding:9px 12px;border:1px solid rgba(92,178,255,.38);border-radius:15px;background:linear-gradient(145deg,rgba(9,18,34,.96),rgba(16,31,53,.94));box-shadow:0 8px 28px #0008;color:#eaf3ff;font:700 12px system-ui,sans-serif;backdrop-filter:blur(12px);direction:rtl}
    #saMusicDock button{border:0;border-radius:10px;background:linear-gradient(135deg,#f6c453,#d58b22);color:#101827;font-weight:900;padding:8px 12px;cursor:pointer}
    #saMusicDock button:focus-visible,#saMusicDock input:focus-visible{outline:2px solid #fff;outline-offset:3px}
    #saMusicDock input{width:82px;accent-color:#f6c453;cursor:pointer}
    #saMusicDock .sa-music-name{white-space:nowrap}
    @media(max-width:600px){#saMusicDock{right:10px;bottom:10px;padding:7px 9px;gap:6px}#saMusicDock input{width:58px}#saMusicDock .sa-music-name{font-size:10px}}
  `;
  document.head.appendChild(style);
  const dock=document.createElement('div');
  dock.id='saMusicDock';
  dock.innerHTML='<span aria-hidden="true">♫</span><span class="sa-music-name">موسيقى STRIKE ARENA</span><button type="button" id="saMusicToggle">▶ تشغيل</button><input id="saMusicLevel" type="range" min="0" max="40" value="16" aria-label="مستوى صوت الموسيقى" title="مستوى صوت الموسيقى">';
  document.body.appendChild(dock);
  const toggle=dock.querySelector('#saMusicToggle'), level=dock.querySelector('#saMusicLevel');
  try{level.value=localStorage.getItem('sa-bg-music-volume')||'16'}catch(e){}
  let ctx=null, master=null, running=false, timer=null, step=0, nextAt=0;
  const progression=[
    {root:146.83,notes:[293.66,349.23,440,523.25]},
    {root:116.54,notes:[233.08,293.66,349.23,466.16]},
    {root:174.61,notes:[261.63,349.23,440,523.25]},
    {root:130.81,notes:[261.63,329.63,392,493.88]}
  ];
  function voice(freq,when,duration,volume,type='sine',endFreq=null){
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type=type;osc.frequency.setValueAtTime(freq,when);
    if(endFreq)osc.frequency.exponentialRampToValueAtTime(endFreq,when+duration);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume),when+.22);
    gain.gain.setValueAtTime(Math.max(.0002,volume),when+Math.max(.24,duration-.45));
    gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
    osc.connect(gain);gain.connect(master);
    osc.start(when);osc.stop(when+duration+.04);
  }
  function bar(){
    if(!running||!ctx)return;
    const chord=progression[step%progression.length],t=nextAt;
    voice(chord.root/2,t,7.5,.045,'sine');
    chord.notes.forEach((n,i)=>voice(n,t,7.2,.018+(i===0?.004:0),'sine'));
    for(let i=0;i<8;i++){
      const note=chord.notes[(i*3+step)%chord.notes.length]*(i===7?2:1);
      voice(note,t+i*.48,.72,.012,'triangle');
    }
    voice(chord.root,t,.32,.018,'triangle',chord.root*.72);
    nextAt+=3.84;step++;
  }
  function schedule(){
    if(!running)return;
    while(nextAt<ctx.currentTime+1.2)bar();
    timer=setTimeout(schedule,220);
  }
  function setVolume(){
    const v=Number(level.value)/100;
    if(master&&ctx)master.gain.setTargetAtTime(v,ctx.currentTime,.12);
    try{localStorage.setItem('sa-bg-music-volume',level.value)}catch(e){}
  }
  async function start(){
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC){toggle.textContent='غير مدعوم';return}
    if(!ctx){ctx=new AC();master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination)}
    await ctx.resume();
    running=true;step=0;nextAt=ctx.currentTime+.08;
    master.gain.setTargetAtTime(Number(level.value)/100,ctx.currentTime,.7);
    toggle.textContent='Ⅱ إيقاف';
    schedule();
  }
  function stop(){
    running=false;if(timer)clearTimeout(timer);timer=null;
    if(master&&ctx)master.gain.setTargetAtTime(0,ctx.currentTime,.18);
    toggle.textContent='▶ تشغيل';
  }
  toggle.addEventListener('click',()=>{if(running)stop();else start().catch(()=>{toggle.textContent='اضغط للتشغيل'})});
  level.addEventListener('input',setVolume);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&running){if(master&&ctx)master.gain.setTargetAtTime(.035,ctx.currentTime,.4)}else if(!document.hidden&&running)setVolume()});
})();
