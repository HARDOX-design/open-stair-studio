// The Blueprint icon sprite, loaded once into this document. A `<use>` that points into another file is blocked in a
// sandboxed iframe with an opaque origin (the SuperCloud workspace); a reference within the document always works.
let loading = null;

export function loadIconSprite(url, doc = globalThis.document) {
  if (!doc || loading) return loading;
  loading = fetch(url)
    .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((text) => {
      const holder = doc.createElement('div');
      holder.hidden = true;
      holder.setAttribute('aria-hidden', 'true');
      holder.innerHTML = text;
      const sprite = holder.querySelector('svg');
      if (sprite) {
        sprite.setAttribute('aria-hidden', 'true');
        sprite.style.display = 'none';
        doc.body.prepend(sprite);
      }
    })
    .catch((error) => {
      console.warn('Icon sprite', error);
      loading = null;
    });
  return loading;
}
