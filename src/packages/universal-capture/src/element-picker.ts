/**
 * Interactive 1-2 tap CSS selector generator for custom reader/gallery templates.
 */
export function buildStableSelectorForElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(el.id)) {
    return `${tag}#${el.id}`;
  }
  const classes = Array.from(el.classList)
    .filter((c) => c.trim().length > 0 && !c.startsWith('wbtoon-'))
    .slice(0, 2);
  if (classes.length > 0) {
    return `${tag}.${classes.join('.')}`;
  }
  const parent = el.parentElement;
  if (parent) {
    const parentClasses = Array.from(parent.classList).slice(0, 1);
    const parentSel = parentClasses.length > 0
      ? `${parent.tagName.toLowerCase()}.${parentClasses[0]}`
      : parent.tagName.toLowerCase();
    return `${parentSel} > ${tag}`;
  }
  return tag;
}

export function attachElementPicker(
  doc: Document,
  onSelected: (selector: string) => void,
): () => void {
  const handler = (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
    const target = ev.target;
    if (target instanceof Element) {
      onSelected(buildStableSelectorForElement(target));
    }
    doc.removeEventListener('click', handler, true);
  };
  doc.addEventListener('click', handler, true);
  return () => doc.removeEventListener('click', handler, true);
}
