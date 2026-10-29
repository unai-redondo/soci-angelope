export const eur = (n) =>
  (n || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

export const uid = () => Math.random().toString(36).slice(2, 9);
export const today = () => new Date().toISOString().slice(0, 10);
export const num = (s) => {
  const v = parseFloat(String(s).replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};

// Reparto final: consumos propios + parte de gastos generales + parte de lo no apuntado.
export function settle(ev, cons, exps) {
  const t = {};
  const g = (id) => (t[id] ||= { indiv: 0, gen: 0, extra: 0 });
  (ev.attendees || []).forEach(g);
  cons.forEach((c) => (g(c.memberId).indiv += c.unitPrice));
  exps.forEach((e) => {
    const p = e.participants || [];
    p.forEach((id) => (g(id).gen += e.amount / p.length));
  });
  const ids = Object.keys(t);
  const noted = ids.reduce((s, id) => s + t[id].indiv + t[id].gen, 0);
  const inv = ev.invoiceTotal || 0;
  const diff = inv > 0 ? inv - noted : 0;
  if (diff > 0 && ids.length) ids.forEach((id) => (t[id].extra = diff / ids.length));
  const rows = ids
    .map((id) => ({ id, ...t[id], total: t[id].indiv + t[id].gen + t[id].extra }))
    .sort((a, b) => b.total - a.total);
  return { rows, diff, noted };
}

// Si Firestore no responde, falla en vez de quedarse esperando en silencio.
export const withTimeout = (p, ms = 8000) =>
  Promise.race([
    p,
    new Promise((_, rej) =>
      setTimeout(() => rej(new Error("Firestore no responde (tiempo agotado). Revisa que la base de datos exista en la consola de Firebase.")), ms)
    ),
  ]);

// Reduce una foto a una miniatura cuadrada (~6-10 KB) para guardarla en Firestore.
export function fileToThumb(file, size = 128) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const m = Math.min(img.width, img.height);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
      URL.revokeObjectURL(url);
      res(c.toDataURL("image/jpeg", 0.72));
    };
    img.onerror = () => rej(new Error("No se pudo leer la imagen"));
    img.src = url;
  });
}

// Mueve el elemento `id` a la posicion de `targetId`.
export function moveTo(arr, id, targetId) {
  const from = arr.findIndex((p) => p.id === id);
  const to = arr.findIndex((p) => p.id === targetId);
  if (from < 0 || to < 0 || from === to) return arr;
  const a = [...arr];
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
  return a;
}
