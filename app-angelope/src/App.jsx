import { useEffect, useRef, useState } from "react";
import { db, ready } from "./firebase";
import {
  collection, doc, addDoc, setDoc, updateDoc, deleteDoc, getDocs, writeBatch, onSnapshot, serverTimestamp,
} from "firebase/firestore";
import { eur, settle, uid, today, num, withTimeout, fileToThumb, moveTo } from "./lib";

const log = (e) => {
  console.error(e);
  window.dispatchEvent(new CustomEvent("apperr", { detail: e }));
};

function useCol(path) {
  const key = path ? path.join("/") : "";
  const [d, setD] = useState([]);
  useEffect(() => {
    setD([]);
    if (!path) return;
    return onSnapshot(
      collection(db, ...path),
      (s) => setD(s.docs.map((x) => ({ ...x.data(), id: x.id }))),
      log
    );
  }, [key]);
  return d;
}

function useDoc(path) {
  const key = path ? path.join("/") : "";
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(db, ...path),
      (s) => setD(s.exists() ? { ...s.data(), id: s.id } : null),
      log
    );
  }, [key]);
  return d;
}

const byName = (a, b) => (a.name || "").localeCompare(b.name || "", "es", { sensitivity: "base" });
const cleanCode = (v) => v.toLowerCase().replace(/[^a-z0-9_-]/g, "");

function usePhotos(base, socId) {
  const list = useCol(socId ? [...base, "societies", socId, "photos"] : null);
  const m = {};
  list.forEach((x) => (m[x.id] = x.img));
  return m;
}

function Thumb({ src, name }) {
  return src
    ? <img className="thumb" src={src} alt="" />
    : <span className="thumb ph">{(name || "?").trim().charAt(0).toUpperCase()}</span>;
}

function PhotoPick({ img, onPick }) {
  return (
    <label className="photo">
      {img ? <img src={img} alt="" /> : <span>+ Foto</span>}
      <input
        type="file" accept="image/*" hidden
        onChange={async (e) => {
          const f = e.target.files[0];
          e.target.value = "";
          if (!f) return;
          try { onPick(await fileToThumb(f)); } catch (x) { log(x); }
        }}
      />
    </label>
  );
}

/* ---------- Entrada ---------- */
function Login({ onDone }) {
  const [code, setCode] = useState(localStorage.getItem("code") || "");
  const [step, setStep] = useState(localStorage.getItem("code") ? 1 : 0);
  const [name, setName] = useState("");
  const members = [...useCol(step ? ["groups", code, "members"] : null)].sort(byName);
  const evs = useCol(step ? ["groups", code, "events"] : null);
  const guests = evs
    .filter((e) => e.status === "open")
    .flatMap((e) => (e.guests || []).map((g) => ({ ...g, ev: e.title })))
    .sort(byName);

  const pick = (id) => {
    localStorage.setItem("code", code);
    localStorage.setItem("me", id);
    onDone(code, id);
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    try {
      const r = await withTimeout(addDoc(collection(db, "groups", code, "members"), { name: n }));
      pick(r.id);
    } catch (e) {
      log(e);
    }
  };

  if (!step)
    return (
      <div className="page login">
        <h1 className="brand big">Angelope</h1>
        <p className="muted">
          Escribe el código del grupo, sin espacios. Si es la primera vez, inventa uno largo y pásaselo a la cuadrilla.
        </p>
        <input value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="código-del-grupo" />
        <button className="btn" disabled={code.length < 6} onClick={() => setStep(1)}>
          Continuar
        </button>
        {code.length > 0 && code.length < 6 && <p className="muted small">Mínimo 6 caracteres.</p>}
      </div>
    );

  return (
    <div className="page login">
      <h1 className="brand">¿Quién eres?</h1>
      <div className="list cols2">
        {members.map((m) => (
          <button key={m.id} className="row tap" onClick={() => pick(m.id)}>{m.name}</button>
        ))}
      </div>
      {guests.length > 0 && (
        <>
          <h3>Invitados de eventos abiertos</h3>
          <div className="list">
            {guests.map((g) => (
              <button key={g.id} className="row tap" onClick={() => pick(g.id)}>
                {g.name}<span className="muted small">{g.ev}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {members.length === 0 && <p className="muted">Aún no hay nadie en este grupo. Añade tu nombre abajo.</p>}
      <div className="inline">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mi nombre" />
        <button className="btn" onClick={add}>Añadir</button>
      </div>
      <button className="link" onClick={() => setStep(0)}>Cambiar código del grupo</button>
    </div>
  );
}

/* ---------- Inicio ---------- */
async function deleteEvent(base, id) {
  const path = [...base, "events", id];
  for (const sub of ["consumptions", "expenses"]) {
    const snap = await getDocs(collection(db, ...path, sub));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  }
  await deleteDoc(doc(db, ...path));
}

function Home({ base, members, go, me, logout }) {
  const made = (e) => e.createdAt?.toMillis?.() ?? Date.now();
  const evs = [...useCol([...base, "events"])].sort(
    (a, b) => (b.status === "open") - (a.status === "open") || (b.date || "").localeCompare(a.date || "") || made(b) - made(a)
  );
  const [menu, setMenu] = useState(null);
  const [ren, setRen] = useState(null);
  const isGuest = members.length > 0 && !members.some((m) => m.id === me);
  const myName = members.find((m) => m.id === me)?.name || evs.flatMap((e) => e.guests || []).find((g) => g.id === me)?.name;
  const shownEvs = isGuest ? evs.filter((e) => (e.guests || []).some((g) => g.id === me)) : evs;
  const saveRen = async () => {
    const t = ren.title.trim();
    if (!t) return;
    try {
      await updateDoc(doc(db, ...base, "events", ren.id), { title: t });
      setRen(null); setMenu(null);
    } catch (e) { log(e); }
  };
  const remove = async (e) => {
    if (!window.confirm("¿Eliminar «" + e.title + "»? Se borrarán también sus consumiciones y gastos. No se puede deshacer.")) return;
    try { await deleteEvent(base, e.id); setMenu(null); } catch (x) { log(x); }
  };
  return (
    <div className="page">
      <header className="top">
        <h1 className="brand">Angelope</h1>
        <button className="link" onClick={logout}>{myName} · cambiar</button>
      </header>
      {!isGuest && (
        <div className="inline">
          <button className="btn grow" onClick={() => go({ n: "new" })}>Nuevo evento</button>
          <button className="btn ghost" onClick={() => go({ n: "soc" })}>Sociedades y precios</button>
        </div>
      )}
      <h2>Eventos</h2>
      {shownEvs.length === 0 && <p className="muted">Todavía no hay eventos. Crea el primero con «Nuevo evento».</p>}
      <div className="list">
        {shownEvs.map((e) => (
          <div key={e.id} className="evwrap">
            <div className="row ev">
              <button className="evmain" onClick={() => go({ n: "ev", id: e.id })}>
                <span>
                  <b>{e.title}</b>
                  <span className="muted small block">{e.date} · {e.societyName}</span>
                </span>
                <span className={"chip " + (e.status === "open" ? "on" : "")}>
                  {e.status === "open" ? "Abierto" : "Cerrado"}
                </span>
              </button>
              {e.adminId === me && (
                <button className="dots" aria-label="Opciones del evento" onClick={() => { setRen(null); setMenu(menu === e.id ? null : e.id); }}>⋮</button>
              )}
            </div>
            {menu === e.id && e.adminId === me && (
              <div className="menu">
                {ren?.id === e.id ? (
                  <div className="inline tight">
                    <input value={ren.title} onChange={(x) => setRen({ ...ren, title: x.target.value })} />
                    <button className="btn" onClick={saveRen}>Guardar</button>
                  </div>
                ) : (
                  <>
                    <button className="link" onClick={() => setRen({ id: e.id, title: e.title })}>Cambiar nombre</button>
                    <button className="link danger" onClick={() => remove(e)}>Eliminar evento</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Nuevo evento ---------- */
function NewEvent({ base, members, me, go }) {
  const socs = useCol([...base, "societies"]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today());
  const [soc, setSoc] = useState("");
  const [att, setAtt] = useState(null);
  const [guest, setGuest] = useState("");
  const [guests, setGuests] = useState([]);
  const sel = att || members.map((m) => m.id);
  const toggle = (id) => setAtt(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const socId = soc || socs[0]?.id;

  const addGuest = () => {
    const n = guest.trim();
    if (!n) return;
    const g = { id: uid(), name: n };
    setGuests([...guests, g]);
    setAtt([...sel, g.id]);
    setGuest("");
  };
  const create = async () => {
    const s = socs.find((x) => x.id === socId);
    if (!title.trim() || !s) return;
    const r = await addDoc(collection(db, ...base, "events"), {
      title: title.trim(), date, societyId: s.id, societyName: s.name,
      products: s.products || [], categories: s.categories || [], attendees: sel, guests: guests.filter((g) => sel.includes(g.id)), adminId: me,
      status: "open", invoiceTotal: 0, createdAt: serverTimestamp(),
    });
    go({ n: "ev", id: r.id });
  };

  return (
    <div className="page">
      <header className="top">
        <button className="link" onClick={() => go({ n: "home" })}>‹ Volver</button>
        <h1 className="brand sm">Nuevo evento</h1>
      </header>
      <label>Nombre</label>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cena del viernes" />
      <label>Fecha</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <label>Sociedad</label>
      {socs.length === 0 ? (
        <p className="muted">Primero crea una sociedad con su lista de precios.
          <button className="link" onClick={() => go({ n: "soc" })}> Ir a sociedades</button></p>
      ) : (
        <select value={socId} onChange={(e) => setSoc(e.target.value)}>
          {socs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <label>Asistentes</label>
      <div className="checks">
        {members.map((m) => (
          <label key={m.id} className={"check " + (sel.includes(m.id) ? "on" : "")}>
            <input type="checkbox" checked={sel.includes(m.id)} onChange={() => toggle(m.id)} />
            {m.name}
          </label>
        ))}
        {guests.map((g) => (
          <label key={g.id} className={"check " + (sel.includes(g.id) ? "on" : "")}>
            <input type="checkbox" checked={sel.includes(g.id)} onChange={() => toggle(g.id)} />
            {g.name} <span className="muted small">invitado</span>
          </label>
        ))}
      </div>
      <div className="inline">
        <input value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Añadir invitado (solo este evento)" />
        <button className="btn ghost" onClick={addGuest}>Añadir</button>
      </div>
      <button className="btn wide" disabled={!title.trim() || !socId} onClick={create}>Crear evento</button>
    </div>
  );
}

/* ---------- Sociedades y precios ---------- */
function Societies({ base, go }) {
  const socs = useCol([...base, "societies"]);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(null);
  const [cn, setCn] = useState("");
  const [pn, setPn] = useState("");
  const [pp, setPp] = useState("");
  const [pimg, setPimg] = useState(undefined);
  const [pcat, setPcat] = useState("");
  const [ed, setEd] = useState(null);
  const [catEdit, setCatEdit] = useState(false);
  const [drag, setDrag] = useState(null);
  const [lp, setLp] = useState(null);
  const lpRef = useRef(null);
  const s = socs.find((x) => x.id === open);
  const photos = usePhotos(base, open);
  const cats = s?.categories || [];
  const prods = s?.products || [];
  const view = lp || prods;
  const cat = cats.some((c) => c.id === pcat) ? pcat : cats[0]?.id || "";
  const ref = () => doc(db, ...base, "societies", open);
  const photoRef = (id) => doc(db, ...base, "societies", open, "photos", id);
  const catOf = (p) => (cats.some((c) => c.id === p.categoryId) ? p.categoryId : "");
  const edImg = ed ? (ed.img === undefined ? photos[ed.id] : ed.img) : null;

  // Arrastrar para reordenar (dentro de la misma categoria)
  useEffect(() => {
    if (!drag) return;
    const move = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-pid]");
      if (!el || el.dataset.pid === drag.id || el.dataset.cat !== drag.cat) return;
      const next = moveTo(lpRef.current, drag.id, el.dataset.pid);
      if (next !== lpRef.current) { lpRef.current = next; setLp(next); }
    };
    const up = async () => {
      const fin = lpRef.current;
      setDrag(null);
      try { if (fin !== prods) await updateDoc(ref(), { products: fin }); } catch (e) { log(e); }
      lpRef.current = null;
      setLp(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [drag]);

  const addSoc = async () => {
    const n = name.trim();
    if (!n) return;
    const r = await addDoc(collection(db, ...base, "societies"), { name: n, categories: [], products: [] });
    setName("");
    setOpen(r.id);
  };
  const addCat = () => {
    const n = cn.trim();
    if (!n) return;
    updateDoc(ref(), { categories: [...cats, { id: uid(), name: n }] });
    setCn("");
  };
  const delCat = (c) => {
    if (!window.confirm("¿Quitar la categoría «" + c.name + "»? Sus productos pasarán a «Sin categoría».")) return;
    updateDoc(ref(), {
      categories: cats.filter((x) => x.id !== c.id),
      products: prods.map((p) => (p.categoryId === c.id ? { ...p, categoryId: "" } : p)),
    });
  };
  const addProd = async () => {
    const p = num(pp);
    if (!pn.trim() || Number.isNaN(p)) return;
    const id = uid();
    await updateDoc(ref(), { products: [...prods, { id, name: pn.trim(), price: p, categoryId: cat }] });
    if (pimg) await setDoc(photoRef(id), { img: pimg });
    setPn(""); setPp(""); setPimg(undefined);
  };
  const startEdit = (p) => setEd({ id: p.id, name: p.name, price: String(p.price).replace(".", ","), cat: catOf(p), img: undefined });
  const saveEd = async () => {
    const pr = num(ed.price);
    if (!ed.name.trim() || Number.isNaN(pr)) return;
    await updateDoc(ref(), {
      products: prods.map((p) => (p.id === ed.id ? { ...p, name: ed.name.trim(), price: pr, categoryId: ed.cat } : p)),
    });
    if (ed.img) await setDoc(photoRef(ed.id), { img: ed.img });
    if (ed.img === null) await deleteDoc(photoRef(ed.id));
    setEd(null);
  };
  const delProd = async (p) => {
    if (!window.confirm("¿Eliminar «" + p.name + "»?")) return;
    await updateDoc(ref(), { products: prods.filter((x) => x.id !== p.id) });
    await deleteDoc(photoRef(p.id));
    setEd(null);
  };
  const groups = [...cats, ...(prods.some((p) => catOf(p) === "") ? [{ id: "", name: "Sin categoría" }] : [])];

  return (
    <div className="page">
      <header className="top">
        <button className="link" onClick={() => (s ? setOpen(null) : go({ n: "home" }))}>‹ Volver</button>
        <h1 className="brand sm">{s ? s.name : "Sociedades"}</h1>
      </header>
      {!s && (
        <>
          <div className="list">
            {socs.map((x) => (
              <button key={x.id} className="row tap" onClick={() => setOpen(x.id)}>
                <b>{x.name}</b><span className="muted small">{(x.products || []).length} productos</span>
              </button>
            ))}
          </div>
          {socs.length === 0 && <p className="muted">Crea la primera sociedad para guardar sus precios.</p>}
          <div className="inline">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la sociedad" />
            <button className="btn" onClick={addSoc}>Crear</button>
          </div>
        </>
      )}
      {s && (
        <>

          <div className="h2row">
            <h2>Categorías</h2>
            {cats.length > 0 && (
              <button className="link" onClick={() => setCatEdit(!catEdit)}>{catEdit ? "Listo" : "Editar"}</button>
            )}
          </div>
          <div className="inline">
            <input value={cn} onChange={(e) => setCn(e.target.value)} placeholder="Nueva categoría" />
            <button className="btn" onClick={addCat}>Añadir</button>
          </div>
          <div className="cats">
            {cats.map((c) => (
              <span key={c.id} className={"cat static" + (catEdit ? " editing" : "")}>
                {c.name}
                {catEdit && <button className="x" onClick={() => delCat(c)} aria-label={"Quitar " + c.name}>×</button>}
              </span>
            ))}
          </div>
          {cats.length === 0 && <p className="muted small">Ejemplos: Refrescos, Licores, Vinos, Cocina, Conservas.</p>}

          <h2>Añadir producto</h2>
          {cats.length > 0 && (
            <select value={cat} onChange={(e) => setPcat(e.target.value)}>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <div className="inline">
            <PhotoPick img={pimg} onPick={setPimg} />
            <input value={pn} onChange={(e) => setPn(e.target.value)} placeholder="Producto" />
            <input className="price" inputMode="decimal" value={pp} onChange={(e) => setPp(e.target.value)} placeholder="€" />
          </div>
          <button className="btn wide" onClick={addProd}>Añadir producto</button>

          <h2>Productos</h2>
          {prods.length === 0 && <p className="muted small">Aún no hay productos.</p>}
          {groups.map((g) => (
            <div key={g.id || "none"}>
              <h3>{g.name}</h3>
              <div className="list">
                {view.filter((p) => catOf(p) === g.id).map((p) =>
                  ed?.id === p.id ? (
                    <div key={p.id} className="row editbox">
                      <div className="editgrid">
                        <PhotoPick img={edImg} onPick={(img) => setEd({ ...ed, img })} />
                        <div className="col">
                          <input value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} placeholder="Nombre" />
                          <div className="inline tight">
                            <input className="price" inputMode="decimal" value={ed.price} onChange={(e) => setEd({ ...ed, price: e.target.value })} placeholder="€" />
                            {cats.length > 0 && (
                              <select value={ed.cat} onChange={(e) => setEd({ ...ed, cat: e.target.value })}>
                                {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                              </select>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="inline tight">
                        <button className="btn grow" onClick={saveEd}>Guardar</button>
                        <button className="btn ghost" onClick={() => setEd(null)}>Cancelar</button>
                      </div>
                      <div className="inline tight spread">
                        {edImg ? <button className="link" onClick={() => setEd({ ...ed, img: null })}>Quitar foto</button> : <span />}
                        <button className="link danger" onClick={() => delProd(p)}>Eliminar producto</button>
                      </div>
                    </div>
                  ) : (
                    <div key={p.id} data-pid={p.id} data-cat={g.id} className={"row prodrow " + (drag?.id === p.id ? "dragging" : "")}>
                      <button
                        className="grip" aria-label="Arrastrar para reordenar"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          lpRef.current = prods;
                          setLp(prods);
                          setDrag({ id: p.id, cat: g.id });
                        }}
                      >⠿</button>
                      <span className="l">
                        <Thumb src={photos[p.id]} name={p.name} />
                        <span><b>{p.name}</b><span className="muted block">{eur(p.price)}</span></span>
                      </span>
                      <button className="link" onClick={() => startEdit(p)}>Editar</button>
                    </div>
                  )
                )}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/* ---------- Evento ---------- */
function Mine({ ev, cons, members, me, closed, path }) {
  const who = me;
  const [cat, setCat] = useState(null);
  const photos = usePhotos(path.slice(0, 2), ev.societyId);
  const mine = cons.filter((c) => c.memberId === who);
  const total = mine.reduce((s, c) => s + c.unitPrice, 0);
  const cs = ev.categories || [];
  const prods = ev.products || [];
  const pcOf = (p) => (cs.some((c) => c.id === p.categoryId) ? p.categoryId : "");
  const cats = prods.some((p) => pcOf(p) === "") ? [...cs, { id: "", name: "Otros" }] : cs;
  const sel = cats.some((c) => c.id === cat) ? cat : cats[0]?.id;
  const shown = prods.filter((p) => pcOf(p) === sel);
  const countIn = (id) =>
    mine.filter((c) => {
      const p = prods.find((x) => x.id === c.productId);
      return p && pcOf(p) === id;
    }).length;
  const add = (p) =>
    addDoc(collection(db, ...path, "consumptions"), {
      memberId: who, productId: p.id, productName: p.name, unitPrice: p.price, by: me, createdAt: Date.now(),
    });
  const sub = (p) => {
    const l = mine.filter((c) => c.productId === p.id).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (l) deleteDoc(doc(db, ...path, "consumptions", l.id));
  };
  return (
    <>
      <div className="total">{eur(total)}</div>
      {mine.length > 0 && (
        <div className="tally">
          <div className="tlabel">Lo apuntado</div>
          <div className="tchips">
            {prods.filter((p) => mine.some((c) => c.productId === p.id)).map((p) => (
              <span key={p.id} className="tchip">
                <b>{mine.filter((c) => c.productId === p.id).length}×</b> {p.name}
              </span>
            ))}
          </div>
        </div>
      )}
      {prods.length === 0 && (
        <p className="muted">Esta sociedad no tiene productos. Añádelos en «Sociedades y precios» y crea el evento de nuevo.</p>
      )}
      <div className="cats">
        {cats.map((c) => {
          const n = countIn(c.id);
          return (
            <button key={c.id || "otros"} className={"cat " + (sel === c.id ? "on" : "")} onClick={() => setCat(c.id)}>
              {c.name}{n > 0 && <span className="badge">{n}</span>}
            </button>
          );
        })}
      </div>
      <div className="list">
        {shown.map((p) => {
          const n = mine.filter((c) => c.productId === p.id).length;
          return (
            <div key={p.id} className="row prod">
              <span className="l">
                <Thumb src={photos[p.id]} name={p.name} />
                <span><b>{p.name}</b><span className="muted small block">{eur(p.price)}</span></span>
              </span>
              <span className="stepper">
                <button disabled={closed || n === 0} onClick={() => sub(p)} aria-label="Quitar uno">−</button>
                <span className="n">{n}</span>
                <button disabled={closed} onClick={() => add(p)} aria-label="Añadir uno">+</button>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function General({ ev, exps, members, closed, path }) {
  const [d, setD] = useState("");
  const [a, setA] = useState("");
  const [p, setP] = useState(null);
  const sel = p || ev.attendees || [];
  const toggle = (id) => setP(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const name = (id) => members.find((m) => m.id === id)?.name || "?";
  const add = async () => {
    const amount = num(a);
    if (!d.trim() || Number.isNaN(amount) || sel.length === 0) return;
    await addDoc(collection(db, ...path, "expenses"), { desc: d.trim(), amount, participants: sel, createdAt: Date.now() });
    setD(""); setA(""); setP(null);
  };
  return (
    <>
      <div className="list">
        {exps.length === 0 && <p className="muted">Sin gastos generales. Añade aquí lo que se reparte entre varios, como la comida o el hielo.</p>}
        {exps.map((e) => (
          <div key={e.id} className="row">
            <span>
              <b>{e.desc}</b> <span className="muted">{eur(e.amount)}</span>
              <span className="muted small block">{(e.participants || []).map(name).join(", ")}</span>
            </span>
            {!closed && <button className="link danger" onClick={() => deleteDoc(doc(db, ...path, "expenses", e.id))}>Quitar</button>}
          </div>
        ))}
      </div>
      {!closed && (
        <>
          <h2>Añadir gasto general</h2>
          <div className="inline">
            <input value={d} onChange={(e) => setD(e.target.value)} placeholder="Descripción" />
            <input className="price" inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} placeholder="€" />
          </div>
          <label>Se reparte entre</label>
          <div className="checks">
            {members.map((m) => (
              <label key={m.id} className={"check " + (sel.includes(m.id) ? "on" : "")}>
                <input type="checkbox" checked={sel.includes(m.id)} onChange={() => toggle(m.id)} />
                {m.name}
              </label>
            ))}
          </div>
          <button className="btn wide" onClick={add}>Añadir gasto</button>
        </>
      )}
    </>
  );
}

function Summary({ ev, cons, exps, members, me, admin, closed, path }) {
  const { rows, diff } = settle(ev, cons, exps);
  const [inv, setInv] = useState(ev.invoiceTotal ? String(ev.invoiceTotal) : "");
  const name = (id) => members.find((m) => m.id === id)?.name || "?";
  const sorted = [...rows].sort(
    (a, b) => (b.id === me) - (a.id === me) || name(a.id).localeCompare(name(b.id), "es", { sensitivity: "base" })
  );
  const evRef = doc(db, ...path);
  const saveInv = () => {
    const v = inv.trim() === "" ? 0 : num(inv);
    if (!Number.isNaN(v)) updateDoc(evRef, { invoiceTotal: v });
  };
  const close = () => {
    if (window.confirm("¿Cerrar el evento? Nadie podrá apuntar más consumiciones.")) updateDoc(evRef, { status: "closed" });
  };
  const transfer = (id) => {
    if (id && window.confirm("¿Pasar la administración a " + name(id) + "?")) updateDoc(evRef, { adminId: id });
  };
  const sum = rows.reduce((s, r) => s + r.total, 0);

  return (
    <>
      <div className="list">
        {sorted.map((r) => (
          <div key={r.id} className={"row sum" + (r.id === me ? " me" : "")}>
            <span>
              <b>{name(r.id)}</b>{r.id === me && <span className="youtag">Tú</span>}
              <span className="muted small block">
                Consumos {eur(r.indiv)} · Generales {eur(r.gen)}{r.extra > 0 ? " · Sin apuntar " + eur(r.extra) : ""}
              </span>
            </span>
            <span className="amount">{eur(r.total)}</span>
          </div>
        ))}
      </div>
      <p className="muted">Total a repartir: <b>{eur(sum)}</b></p>

      <h2>Factura</h2>
      {admin && !closed ? (
        <div className="inline">
          <input inputMode="decimal" value={inv} onChange={(e) => setInv(e.target.value)} onBlur={saveInv} placeholder="Total de la factura (opcional)" />
        </div>
      ) : (
        <p>{ev.invoiceTotal ? eur(ev.invoiceTotal) : "Sin factura indicada"}</p>
      )}
      {ev.invoiceTotal > 0 && diff > 0 && <p className="muted small">Faltaban {eur(diff)} por apuntar; se han repartido a partes iguales.</p>}
      {ev.invoiceTotal > 0 && diff < 0 && <p className="warn small">Lo apuntado supera la factura en {eur(-diff)}. Revisa los precios.</p>}

      <h2>Administración</h2>
      <p className="muted small">Administra: <b>{name(ev.adminId)}</b></p>
      {admin ? (
        <>
          {closed
            ? <button className="btn ghost wide" onClick={() => updateDoc(evRef, { status: "open" })}>Reabrir evento</button>
            : <button className="btn wide" onClick={close}>Cerrar evento</button>}
          <label>Pasar la administración a</label>
          <select value="" onChange={(e) => transfer(e.target.value)}>
            <option value="">Elegir persona…</option>
            {members.filter((m) => m.id !== ev.adminId && !m.guest).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </>
      ) : (
        <p className="muted small">Solo el administrador puede cerrar el evento.</p>
      )}
    </>
  );
}

function Account({ ev, cons }) {
  const cs = ev.categories || [];
  const prods = ev.products || [];
  const pcOf = (p) => (cs.some((c) => c.id === p.categoryId) ? p.categoryId : "");
  const groups = [...cs, ...(prods.some((p) => pcOf(p) === "") ? [{ id: "", name: "Otros" }] : [])];
  const qty = (id) => cons.filter((c) => c.productId === id).length;
  const blocks = groups
    .map((g) => ({ g, items: prods.filter((p) => pcOf(p) === g.id && qty(p.id) > 0) }))
    .filter((b) => b.items.length > 0);
  return (
    <>
      {blocks.length === 0 && <p className="muted">Aún no hay consumiciones apuntadas.</p>}
      {blocks.map((b) => (
        <div key={b.g.id || "otros"}>
          <h3>{b.g.name}</h3>
          <div className="list">
            {b.items.map((p) => (
              <div key={p.id} className="row acc">
                <b>{p.name}</b>
                <span className="amount">{qty(p.id)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function EventView({ base, id, me, members, go }) {
  const path = [...base, "events", id];
  const ev = useDoc(path);
  const cons = useCol([...path, "consumptions"]);
  const exps = useCol([...path, "expenses"]);
  const [tab, setTab] = useState("mine");
  if (!ev) return <p className="center">Cargando…</p>;
  const closed = ev.status === "closed";
  const admin = ev.adminId === me;
  const all = [...members, ...(ev.guests || []).map((g) => ({ ...g, guest: true }))];
  const tabs = [["mine", "Consumos"], ["gen", "Generales"], ["sum", "Resumen"], ...(admin ? [["acc", "Cuenta"]] : [])];
  const tabEff = tab === "acc" && !admin ? "mine" : tab;

  return (
    <div className="page withbar">
      <header className="top">
        <button className="link" onClick={() => go({ n: "home" })}>‹ Eventos</button>
        <span className={"chip " + (closed ? "" : "on")}>{closed ? "Cerrado" : "Abierto"}</span>
      </header>
      <h1 className="brand sm">{ev.title}</h1>
      <p className="muted small">{ev.date} · {ev.societyName}</p>
      {closed && <p className="banner">Evento cerrado. Ya no se pueden apuntar consumiciones.</p>}
      {tabEff === "mine" && <Mine ev={ev} cons={cons} members={all} me={me} closed={closed} path={path} />}
      {tabEff === "gen" && <General ev={ev} exps={exps} members={all} closed={closed} path={path} />}
      {tabEff === "sum" && <Summary ev={ev} cons={cons} exps={exps} members={all} me={me} admin={admin} closed={closed} path={path} />}
      {tabEff === "acc" && <Account ev={ev} cons={cons} />}
      <nav className="bar">
        {tabs.map(([k, l]) => (
          <button key={k} className={tabEff === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>
    </div>
  );
}

/* ---------- Raiz ---------- */
function Inner() {
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState(localStorage.getItem("code") || "");
  const [me, setMe] = useState(localStorage.getItem("me") || "");
  const [view, setView] = useState({ n: "home" });

  useEffect(() => {
    ready.then(() => setOk(true)).catch((e) => setErr(e.message));
  }, []);

  const base = ["groups", code || "-"];
  const members = [...useCol(code && me ? [...base, "members"] : null)].sort(byName);

  if (err) return <p className="center">No se pudo conectar: {err}</p>;
  if (!ok) return <p className="center">Cargando…</p>;
  if (!code || !me) return <Login onDone={(c, m) => { setCode(c); setMe(m); }} />;

  const logout = () => { localStorage.removeItem("me"); setMe(""); };
  if (view.n === "new") return <NewEvent base={base} members={members} me={me} go={setView} />;
  if (view.n === "soc") return <Societies base={base} go={setView} />;
  if (view.n === "ev") return <EventView base={base} id={view.id} me={me} members={members} go={setView} />;
  return <Home base={base} members={members} go={setView} me={me} logout={logout} />;
}

/* ---------- Aviso de errores (nada falla en silencio) ---------- */
export default function App() {
  const [fail, setFail] = useState("");
  useEffect(() => {
    const show = (e) => {
      const x = e.detail || e.reason || e;
      setFail((x.code ? x.code + ": " : "") + (x.message || String(x)));
    };
    window.addEventListener("apperr", show);
    window.addEventListener("unhandledrejection", show);
    return () => {
      window.removeEventListener("apperr", show);
      window.removeEventListener("unhandledrejection", show);
    };
  }, []);
  return (
    <>
      {fail && <div className="errbar" onClick={() => setFail("")}>{fail} <u>Cerrar</u></div>}
      <Inner />
    </>
  );
}
