/** A provider or empty container alone is not a useful rendered example. */
export function hasVisiblePreview(root: HTMLElement): boolean {
  const document = root.ownerDocument;
  // Fragments and text-only components render text straight into the preview root.
  if (
    [...root.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    ) &&
    root.getBoundingClientRect().height > 0
  )
    return true;
  const elements = [
    ...root.querySelectorAll<HTMLElement>("*"),
    ...document.querySelectorAll<HTMLElement>(
      'dialog[open] *,[role="dialog"] *,[role="menu"] *,[role="listbox"] *,[data-radix-popper-content-wrapper] *',
    ),
  ];
  return elements.some((element) => {
    if (["SCRIPT", "STYLE", "LINK", "OPTION"].includes(element.tagName)) return false;
    const box = element.getBoundingClientRect();
    const style = document.defaultView!.getComputedStyle(element);
    if (
      !box.width ||
      !box.height ||
      style.visibility === "hidden" ||
      style.display === "none" ||
      style.opacity === "0"
    )
      return false;
    if (
      element.checkVisibility &&
      !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    if (element.matches('input,button,select,textarea,img,svg,canvas,video,[role="separator"]'))
      return true;
    if (
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      )
    )
      return true;
    const colored =
      style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
    if (!colored && !(parseFloat(style.borderTopWidth) > 0)) return false;
    // A painted track whose content is collapsed (a progress bar at 0%) is still visible.
    return ![...element.querySelectorAll("*")].some((child) => {
      const rect = child.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  });
}

/**
 * Jump finished-length animations and transitions to their end state, so an entry effect
 * (`animation: fade 400ms backwards`, a Vue <Transition>) is judged by where it lands rather
 * than its transparent first frame. Infinite animations keep running.
 */
export function settleAnimations(document: Document): void {
  for (const animation of document.getAnimations?.() || []) {
    const end = animation.effect?.getComputedTiming().endTime;
    if (typeof end !== "number" || !Number.isFinite(end)) continue;
    try {
      animation.finish();
    } catch {
      // A paused or idle animation with no timeline cannot finish; leave it.
    }
  }
}

/**
 * Open native <dialog> elements that a component renders closed and opens itself later
 * (`dialog.value.showModal()` from a parent or a store). Returns how many were opened.
 */
export function openClosedDialogs(document: Document): number {
  let opened = 0;
  for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog:not([open])")) {
    try {
      dialog.show();
      opened++;
    } catch {
      // A dialog that is not connected or is already modal elsewhere stays as it is.
    }
  }
  return opened;
}
