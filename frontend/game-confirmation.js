const gameConfirmation = (() => {
  const dialog = document.createElement('dialog');
  dialog.className = 'game-confirmation';
  dialog.setAttribute('aria-labelledby', 'game-confirmation-title');
  dialog.setAttribute('aria-describedby', 'game-confirmation-message');
  dialog.innerHTML = `
    <h2 id="game-confirmation-title"></h2>
    <p id="game-confirmation-message"></p>
    <form method="dialog">
      <button type="submit" class="confirm-yes" value="accept" data-menu-sound></button>
      <button type="submit" class="confirm-no" value="cancel" autofocus data-menu-sound></button>
    </form>`;
  document.body.append(dialog);

  const heading = dialog.querySelector('h2');
  const description = dialog.querySelector('p');
  const accept = dialog.querySelector('.confirm-yes');
  const cancel = dialog.querySelector('.confirm-no');
  let resolveChoice;

  dialog.addEventListener('close', () => {
    const resolve = resolveChoice;
    resolveChoice = null;
    resolve?.(dialog.returnValue === 'accept');
  });

  return {
    ask({ title, message, acceptText, cancelText }) {
      if (resolveChoice) return Promise.resolve(false);
      heading.textContent = title;
      description.textContent = message;
      accept.textContent = acceptText;
      cancel.textContent = cancelText;
      dialog.returnValue = '';
      dialog.showModal();
      return new Promise(resolve => { resolveChoice = resolve; });
    },
    dismiss() {
      if (dialog.open) dialog.close('cancel');
    },
  };
})();
