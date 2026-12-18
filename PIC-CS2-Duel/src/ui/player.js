import { characterEffect } from './character-effect.js';
import { MAX_HP } from '../serial/protocol.js';

export const SLOTS = {
  p1: { number: '01', theme: 'blue', preview: 'lebron' },
  p2: { number: '02', theme: 'gold', preview: 'kobe' },
};

export const CHARACTERS = {
  lebron: { name: 'LeBron James', mark: '23', team: 'Los Angeles Lakers', image: 'https://cdn.nba.com/headshots/nba/latest/1040x760/2544.png' },
  kobe: { name: 'Kobe Bryant', mark: '24', team: 'Los Angeles Lakers', image: 'https://cdn.nba.com/headshots/nba/latest/1040x760/977.png' },
  godtone: { name: '統神', mark: '統', team: '張嘉航', image: 'https://upload.wikimedia.org/wikipedia/commons/6/6e/Godtone_head_shot_at_wecanLive_ACG_Carnival_20190414.jpg' },
  guodong: { name: '國動', mark: '動', team: '張葦航', image: 'https://img.ttshow.tw/images/media/uploads/2018/07/27/01.jpg' },
  ho: { name: '胡志明', mark: '★', team: 'Việt Nam', image: 'https://upload.wikimedia.org/wikipedia/commons/1/1c/Ho_Chi_Minh_1946.jpg' },
};

export function createPlayer(slot, id, character, sound) {
  const info = { ...SLOTS[id], ...CHARACTERS[character] };
  slot.innerHTML = `
    <article class="player ${info.theme}" data-character="${character}" aria-label="${info.name}">
      <div class="portrait">
        <div class="signature" aria-hidden="true">${info.mark}</div>
        <img src="${info.image}" alt="${info.name}，${info.team}">
        <div class="portrait-shade"></div>
        <div class="player-number"><i></i> PLAYER ${info.number}</div>
        <div class="life-badge"><i></i><span></span></div>
        <div class="identity"><div class="team">${info.team}</div><h2>${info.name}</h2></div>
        <div class="entrance-blade" aria-hidden="true"><b>${info.mark}</b></div>
        <canvas class="character-effect" aria-hidden="true" hidden></canvas>
        <div class="victory-stream" aria-hidden="true">${Array.from({ length: 15 }, (_, i) =>
          `<i style="--left:${(i * 37) % 100}%;--delay:${(i % 5) * .13}s;--tilt:${i * 27}deg"></i>`).join('')}</div>
        <div class="damage-overlay"></div>
      </div>
      <div class="telemetry">
        <div class="health-label"><span class="health-caption">HIT POINTS</span><strong><span class="hp-number">3</span> <small>HP</small></strong></div>
        <div class="hp-segments" role="img">${'<i></i>'.repeat(MAX_HP)}</div>
        <div class="player-links">
          <span class="pic-link"><i></i> PIC <b></b></span>
          <span class="bt-link"><i></i> BT <b></b></span>
        </div>
      </div>
    </article>`;
  const card = slot.firstElementChild;
  const photo = card.querySelector('img');
  photo.onerror = () => { photo.hidden = true; };
  const hp = card.querySelector('.hp-number');
  const segments = card.querySelector('.hp-segments');
  const life = card.querySelector('.life-badge span');
  const pic = card.querySelector('.pic-link');
  const bt = card.querySelector('.bt-link');
  const portrait = card.querySelector('.portrait');
  const effect = characterEffect(card.querySelector('canvas'), character);
  let previousState;
  let previousHp;
  let lastHit = 0;
  let animation;
  return (board, mode, result, state) => {
    if (previousState !== state) {
      effect.stop();
      sound?.stopCharacter?.(id);
    }
    const entry = previousState !== state;
    const lostHp = previousHp != null && board.hp != null && board.hp < previousHp;
    const cue = entry && state === 'COUNTDOWN' ? 'intro'
      : entry && state === 'GAME_OVER' && result === id ? 'win'
      : state === 'PLAYING' && lostHp ? 'hit' : null;
    if (cue) {
      const delay = cue === 'intro' ? (id === 'p1' ? 350 : 830) : 0;
      effect.play(cue, delay);
      sound?.character?.(id, character, cue, delay / 1000);
    }
    previousState = state;
    previousHp = board.hp;
    const winner = result === id;
    const eliminated = board.hp === 0 || Boolean(result && !winner);
    card.classList.toggle('eliminated', eliminated);
    card.classList.toggle('winner', winner);
    card.classList.toggle('critical', board.hp === 1 && !result);
    life.textContent = winner ? 'WINNER' : eliminated ? 'ELIMINATED' : board.hp === null ? 'STANDBY' : board.hp === 1 ? 'CRITICAL' : 'ALIVE';
    hp.textContent = board.hp ?? '–';
    segments.setAttribute('aria-label', board.hp === null ? '血量未知' : `${board.hp} / ${MAX_HP} HP`);
    [...segments.children].forEach((segment, index) => segment.classList.toggle('charged', index < board.hp));
    pic.dataset.active = String(board.ready);
    pic.querySelector('b').textContent = board.ready ? 'READY' : board.link === 'connected' ? 'WAITING' : 'OFFLINE';
    bt.dataset.active = String(board.link === 'connected');
    bt.querySelector('b').textContent = {
      connecting: 'LINKING', closing: 'CLOSING', disconnected: 'OFFLINE', error: 'ERROR',
      connected: mode === 'simulation' ? 'MOCK' : 'LINKED',
    }[board.link];
    if (board.hit !== lastHit) {
      animation?.cancel();
      if (board.hit && !globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        animation = portrait.animate([
          { transform: 'translateX(0)', boxShadow: 'inset 0 0 0 0 #f44a' },
          { transform: 'translateX(-3px)', boxShadow: 'inset 0 0 75px 20px #f446' },
          { transform: 'translateX(2px)', boxShadow: 'inset 0 0 40px 12px #f443' },
          { transform: 'translateX(0)', boxShadow: 'inset 0 0 0 0 #f440' },
        ], { duration: 310, easing: 'ease-out' });
        const flash = card.querySelector('.damage-overlay');
        flash.getAnimations().forEach((effect) => effect.cancel());
        flash.animate([{ opacity: .64 }, { opacity: 0 }], { duration: 350, easing: 'ease-out' });
      }
      lastHit = board.hit;
    }
  };
}
