const backgrounds = {graphite:'Grafite',classic:'Cinza clássico',midnight:'Azul meia-noite',black:'Preto profundo'};
const preference = 'estudio-code-background';
let selected = 'graphite';
try {
  const stored = localStorage.getItem(preference);
  if (Object.hasOwn(backgrounds,stored)) selected = stored;
} catch {}
document.documentElement.dataset.codeBackground = selected;

export function connectCodeBackground(select) {
  for (const [key,label] of Object.entries(backgrounds)) select.add(new Option(label,key));
  select.value = selected;
  select.onchange = () => {
    selected = select.value;
    document.documentElement.dataset.codeBackground = selected;
    try { localStorage.setItem(preference,selected); } catch {}
  };
}
