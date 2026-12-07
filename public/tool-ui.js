export function dom(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

export function checked({data,error}) {
  if (error) throw error;
  return data;
}

export function labelButton(label, callback, className = 'button') {
  const button = dom('button',className,label);
  button.type = 'button';
  button.onclick = callback;
  return button;
}

export function wireForm(form, status, task) {
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    try { await task(new FormData(form)); }
    catch (error) { status.textContent = error.message || 'Não foi possível concluir.'; }
    finally { submit.disabled = false; }
  });
}
