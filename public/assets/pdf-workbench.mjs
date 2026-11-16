export function positionDivider(container, divider) {
  let size = Number(divider.getAttribute("aria-valuenow"));
  function setSize(value) {
    size = Math.max(30, Math.min(70, Math.round(value)));
    container.style.setProperty("--drawing-width", `${size}%`);
    divider.setAttribute("aria-valuenow", size);
  }
  function move(event) {
    const bounds = container.getBoundingClientRect();
    setSize((event.clientX - bounds.left) / bounds.width * 100);
  }
  divider.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    divider.focus();
    divider.setPointerCapture(event.pointerId);
    move(event);
  });
  divider.addEventListener("pointermove", event => {
    if (divider.hasPointerCapture(event.pointerId)) move(event);
  });
  divider.addEventListener("keydown", event => {
    const targets = { ArrowLeft: size - 2, ArrowRight: size + 2, Home: 30, End: 70 };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    setSize(targets[event.key]);
  });
}

export function preparePdfCanvas(drawing, area, stage, canvas, zoom) {
  const base = drawing.getViewport({ scale: 1 });
  const available = Math.max(180, area.clientWidth - 28);
  const viewport = drawing.getViewport({ scale: available / base.width * zoom });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, Math.sqrt(12_000_000 / (viewport.width * viewport.height)));
  canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
  canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
  stage.style.width = `${viewport.width}px`;
  stage.style.height = `${viewport.height}px`;
  return { base, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] };
}
