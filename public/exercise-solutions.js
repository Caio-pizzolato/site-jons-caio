import { checked, dom, labelButton } from './tool-ui.js';
import { iconNode } from './icons.js';
import { renderExerciseSteps } from './exercise-steps.js';
import { validBookImage } from './book-media.js';

export function mountExerciseSolution(root,client,item) {
  const panel = dom('section','exercise-solution');
  panel.hidden = true;
  let loaded = false;
  const button = labelButton('',async () => {
    if (!panel.hidden) { display(false); return; }
    display(true);
    if (loaded) return;
    button.disabled = true;
    panel.textContent = 'Carregando gabarito…';
    try {
      const result = item.remoteExercise ? checked(await client.rpc('read_public_exercise_solution',{exercise:item.id})) : item;
      if (!result) throw Error('Este exercício não está mais público.');
      show(result);
    } catch (error) { panel.textContent = error.message || 'Não foi possível abrir o gabarito.'; }
    finally { button.disabled = false; }
  },'button exercise-solution-toggle');
  button.type = 'button';
  function show(result) {
    const title = dom('h3','','Gabarito comentado');
    const commentary = renderExerciseSteps(result.explanation);
    const option = item.options?.[result.answer];
    panel.replaceChildren(title);
    if (option) panel.append(dom('p','exercise-answer-key','Resposta correta: '+option));
    panel.append(commentary);
    loaded = true;
    display(true);
  }
  function display(show) {
    button.setAttribute('aria-expanded',String(show));
    button.replaceChildren(iconNode('eye'),show ? 'Ocultar gabarito' : 'Ver gabarito comentado');
    panel.hidden = !show;
  }
  display(false);
  root.append(button,panel);
  return show;
}

export async function showExerciseIllustrations(root,client,item) {
  if (!item.questionImages?.length && !item.sourceTitle) return;
  const images = item.remoteExercise
    ? checked(await client.rpc('read_public_exercise_illustrations',{exercise:item.id})) : item.questionImages;
  if (!root.isConnected || !Array.isArray(images)) return;
  const valid = images.filter(validBookImage);
  if (!valid.length) return;
  const text = root.querySelector('.exercise-question-text');
  const transcription = dom('details','exercise-transcript');
  transcription.append(dom('summary','','Ler transcrição do enunciado'),text);
  const figures = dom('div','exercise-question-figures');
  for (const [index,source] of valid.entries()) {
    const image = dom('img');
    image.alt = valid.length === 1 ? 'Enunciado original' : 'Enunciado original, parte '+(index+1);
    image.src = source;
    figures.append(image);
  }
  root.append(figures,transcription);
}
