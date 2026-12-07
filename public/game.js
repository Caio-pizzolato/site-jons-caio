export function play(root, ranking, writable, save, userId) {
  root.innerHTML = '<div class="arena"><section class="game-panel"><canvas width="640" height="360" aria-label="Percurso do vaga-lume"></canvas><p id="game-status" role="status">Pressione Espaço, toque no percurso ou use o botão para voar.</p><div class="actions"><button class="button primary" id="jump">Começar</button></div></section><section class="card"><h2>Recordes</h2><ol id="ranking"></ol><form id="score" hidden><label id="player-label">Jogador<select name="player"><option>Caio</option><option>Jons</option></select></label><button class="button">Registrar pontuação</button><p class="meta" role="status"></p></form></section></div>';
  const select = selector => root.querySelector(selector);
  const canvas = select('canvas');
  const ctx = canvas.getContext('2d');
  const status = select('#game-status');
  const jump = select('#jump');
  const form = select('#score');
  if (userId) select('#player-label').hidden = true;
  const birdX = 124;
  const radius = 13;
  let y = 175, speed = 0, points = 0, obstacles = [], frame, lastTime, state = 'ready', bestRun = null;
  let disposed = false;

  function showRanking(entries) {
    const list = select('#ranking');
    list.replaceChildren();
    for (const row of entries.slice(0, 10)) {
      const li = document.createElement('li');
      li.textContent = row.name + ' · ' + row.score + ' pts';
      list.append(li);
    }
    if (!entries.length) {
      const li = document.createElement('li');
      li.textContent = 'Nenhum recorde registrado.';
      list.append(li);
    }
  }

  function draw() {
    const sky = ctx.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, '#181330');
    sky.addColorStop(1, '#39305e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#b9a7fb';
    for (let index = 0; index < 33; index++) {
      ctx.globalAlpha = .25 + (index % 5) * .13;
      ctx.fillRect(index * 83 % 638, index * 59 % 356, 2, 2);
    }
    ctx.globalAlpha = 1;
    for (const rock of obstacles) {
      ctx.fillStyle = '#7560a7';
      for (const [top,bottom] of [[0,rock.gap-18],[rock.gap+134,360]]) {
        ctx.beginPath();
        ctx.moveTo(rock.x,top);
        ctx.lineTo(rock.x+50,top);
        ctx.lineTo(rock.x+50,bottom);
        ctx.lineTo(rock.x,bottom);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#9d85de';
        ctx.fillRect(rock.x+4,top,4,bottom-top);
        ctx.fillStyle = '#7560a7';
      }
    }
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#a4ffcd';
    ctx.fillStyle = '#a4ffcd';
    ctx.beginPath();
    ctx.ellipse(birdX, y, radius, 10, .1, 0, Math.PI*2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#f4f2fc';
    ctx.beginPath();
    ctx.ellipse(birdX-5, y-8, 11, 5, -.46, 0, Math.PI*2);
    ctx.fill();
    ctx.fillStyle = '#221e39';
    ctx.fillRect(birdX+5,y-3,3,3);
    ctx.fillStyle = '#f4f2fc';
    ctx.font = 'bold 26px system-ui';
    ctx.fillText(String(points), 20, 37);
  }

  const obstacle = x => ({x,gap:70+Math.random()*110,counted:false});
  function tick(time) {
    const delta = lastTime === undefined ? 0 : Math.min((time-lastTime)/1000, .035);
    lastTime = time;
    speed += 920*delta;
    y += speed*delta;
    const pace = 190 + Math.min(points,35)*3;
    for (const rock of obstacles) {
      rock.x -= pace*delta;
      if (!rock.counted && rock.x+50 < birdX-radius) {
        rock.counted = true;
        points++;
      }
    }
    obstacles = obstacles.filter(rock => rock.x+50 > 0);
    const last = obstacles.at(-1);
    if (last && last.x < 412) obstacles.push(obstacle(last.x+228));
    draw();
    if (y-radius < 0 || y+radius > 360 || obstacles.some(rock =>
      birdX+radius > rock.x && birdX-radius < rock.x+50 &&
      (y-radius < rock.gap-18 || y+radius > rock.gap+134)
    )) {
      state = 'ended';
      status.textContent = 'Fim da rodada. Pontuação: ' + points + '.';
      jump.textContent = 'Jogar novamente';
      if (writable && points > 0) {
        bestRun = Math.max(bestRun || 0, points);
        form.hidden = false;
      }
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function flap() {
    if (state !== 'running') {
      y = 173;
      points = 0;
      obstacles = [obstacle(560)];
      lastTime = undefined;
      state = 'running';
      jump.textContent = 'Voar';
      status.textContent = 'Passe pelos espaços entre os cristais.';
      frame = requestAnimationFrame(tick);
    }
    speed = -325;
  }

  const key = event => {
    if (event.code !== 'Space' || document.querySelector('dialog[open]') ||
      event.target.closest('button,input,select,textarea,a,summary')) return;
    event.preventDefault();
    if (!event.repeat) flap();
  };

  jump.onclick = flap;
  canvas.onpointerdown = flap;
  window.addEventListener('keydown', key);
  form.onsubmit = async event => {
    event.preventDefault();
    if (bestRun === null) return;
    const button = select('#score button');
    const feedback = select('#score [role="status"]');
    const submitted = bestRun;
    button.disabled = true;
    try {
      const result = await save(new FormData(form).get('player'), submitted);
      if (!disposed) {
        showRanking(result);
        feedback.textContent = submitted + ' pontos registrados.';
        if (bestRun === submitted) bestRun = null;
      }
    } catch (error) {
      feedback.textContent = error.message || 'Falha ao registrar a pontuação.';
    } finally { button.disabled = false; }
  };
  draw();
  showRanking(ranking);
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', key);
  };
}
