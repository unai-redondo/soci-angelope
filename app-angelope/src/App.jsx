import { useEffect, useState } from "react";
import { db, ready } from "./firebase";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp,
} from "firebase/firestore";
import { eur, settle, uid, today, num } from "./lib";

const log = (e) => console.error(e);

function useCol(path) {
  const key = path ? path.join("/") : "";
  const [d, setD] = useState([]);
  useEffect(() => {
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

const cleanCode = (v) => v.toLowerCase().replace(/[^a-z0-9_-]/g, "");

/* ---------- Entrada ---------- */
function Login({ onDone }) {
  const [code, setCode] = useState(localStorage.getItem("code") || "");
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const members = useCol(step ? ["groups", code, "members"] : null);

  const pick = (id) => {
    localStorage.setItem("code", code);
    localStorage.setItem("me", id);
    onDone(code, id);
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    const r = await addDoc(collection(db, "groups", code, "members"), { name: n });
    pick(r.id);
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
      <div className="list">
        {members.map((m) => (
          <button key={m.id} className="row tap" onClick={() => pick(m.id)}>{m.name}</button>
        ))}
      </div>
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
function Home({ base, members, go, me, logout }) {
  const evs = [...useCol([...base, "events"])].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const mine = members.find((m) => m.id === me)?.name;
  return (
    <div className="page">
      <header className="top">
        <h1 className="brand">Angelope</h1>
        <button className="link" onClick={logout}>{mine} · cambiar</button>
      </header>
      <div className="inline">
        <button className="btn grow" onClick={() => go({ n: "new" })}>Nuevo evento</button>
        <button className="btn ghost" onClick={() => go({ n: "soc" })}>Sociedades y precios</button>
      </div>
      <h2>Eventos</h2>
      {evs.length === 0 && <p className="muted">Todavía no hay eventos. Crea el primero con «Nuevo evento».</p>}
      <div className="list">
        {evs.map((e) => (
          <button key={e.id} className="row tap ev" onClick={() => go({ n: "ev", id: e.id })}>
            <span>
              <b>{e.title}</b>
              <span className="muted small block">{e.date} · {e.societyName}</span>
            </span>
            <span className={"chip " + (e.status === "open" ? "on" : "")}>
              {e.status === "open" ? "Abierto" : "Cerrado"}
            </span>
          </button>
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
  const sel = att || members.map((m) => m.id);
  const toggle = (id) => setAtt(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const socId = soc || socs[0]?.id;

  const addGuest = async () => {
    const n = guest.trim();
    if (!n) return;
    const r = await addDoc(collection(db, ...base, "members"), { name: n });
    setAtt([...sel, r.id]);
    setGuest("");
  };
  const create = async () => {
    const s = socs.find((x) => x.id === socId);
    if (!title.trim() || !s) return;
    const r = await addDoc(collection(db, ...base, "events"), {
      title: title.trim(), date, societyId: s.id, societyName: s.name,
      products: s.products || [], attendees: sel, adminId: me,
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
      </div>
      <div className="inline">
        <input value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Añadir persona nueva" />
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
  const [pn, setPn] = useState("");
  const [pp, setPp] = useState("");
  const s = socs.find((x) => x.id === open);

  const addSoc = async () => {
    const n = name.trim();
    if (!n) return;
    const r = await addDoc(collection(db, ...base, "societies"), { name: n, products: [] });
    setName("");
    setOpen(r.id);
  };
  const save = (ps) => updateDoc(doc(db, ...base, "societies", open), { products: ps });
  const addProd = () => {
    const p = num(pp);
    if (!pn.trim() || Number.isNaN(p)) return;
    save([...(s.products || []), { id: uid(), name: pn.trim(), price: p }]);
    setPn(""); setPp("");
  };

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
          <p className="muted small">Los cambios de precio solo afectan a los eventos nuevos.</p>
          <div className="list">
            {(s.products || []).map((p) => (
              <div key={p.id} className="row">
                <span><b>{p.name}</b> <span className="muted">{eur(p.price)}</span></span>
                <button className="link danger" onClick={() => save(s.products.filter((x) => x.id !== p.id))}>Quitar</button>
              </div>
            ))}
          </div>
          <div className="inline">
            <input value={pn} onChange={(e) => setPn(e.target.value)} placeholder="Producto" />
            <input className="price" inputMode="decimal" value={pp} onChange={(e) => setPp(e.target.value)} placeholder="€" />
            <button className="btn" onClick={addProd}>Añadir</button>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Evento ---------- */
function Mine({ ev, cons, members, me, closed, path }) {
  const [who, setWho] = useState(me);
  const mine = cons.filter((c) => c.memberId === who);
  const total = mine.reduce((s, c) => s + c.unitPrice, 0);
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
      <label>Apuntando a</label>
      <select value={who} onChange={(e) => setWho(e.target.value)}>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? " (yo)" : ""}</option>)}
      </select>
      <div className="total">{eur(total)}</div>
      {(ev.products || []).length === 0 && (
        <p className="muted">Esta sociedad no tiene productos. Añádelos en «Sociedades y precios» y crea el evento de nuevo.</p>
      )}
      <div className="list">
        {(ev.products || []).map((p) => {
          const n = mine.filter((c) => c.productId === p.id).length;
          return (
            <div key={p.id} className="row prod">
              <span><b>{p.name}</b><span className="muted small block">{eur(p.price)}</span></span>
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

function Summary({ ev, cons, exps, members, admin, closed, path }) {
  const { rows, diff } = settle(ev, cons, exps);
  const [inv, setInv] = useState(ev.invoiceTotal ? String(ev.invoiceTotal) : "");
  const name = (id) => members.find((m) => m.id === id)?.name || "?";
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
        {rows.map((r) => (
          <div key={r.id} className="row sum">
            <span>
              <b>{name(r.id)}</b>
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
            {members.filter((m) => m.id !== ev.adminId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </>
      ) : (
        <p className="muted small">Solo el administrador puede cerrar el evento.</p>
      )}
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
  const tabs = [["mine", "Consumos"], ["gen", "Generales"], ["sum", "Resumen"]];

  return (
    <div className="page withbar">
      <header className="top">
        <button className="link" onClick={() => go({ n: "home" })}>‹ Eventos</button>
        <span className={"chip " + (closed ? "" : "on")}>{closed ? "Cerrado" : "Abierto"}</span>
      </header>
      <h1 className="brand sm">{ev.title}</h1>
      <p className="muted small">{ev.date} · {ev.societyName}</p>
      {closed && <p className="banner">Evento cerrado. Ya no se pueden apuntar consumiciones.</p>}
      {tab === "mine" && <Mine ev={ev} cons={cons} members={members} me={me} closed={closed} path={path} />}
      {tab === "gen" && <General ev={ev} exps={exps} members={members} closed={closed} path={path} />}
      {tab === "sum" && <Summary ev={ev} cons={cons} exps={exps} members={members} admin={admin} closed={closed} path={path} />}
      <nav className="bar">
        {tabs.map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>
    </div>
  );
}

/* ---------- Raiz ---------- */
export default function App() {
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState("");
  const [code, setCode] = useState(localStorage.getItem("code") || "");
  const [me, setMe] = useState(localStorage.getItem("me") || "");
  const [view, setView] = useState({ n: "home" });

  useEffect(() => {
    ready.then(() => setOk(true)).catch((e) => setErr(e.message));
  }, []);

  const base = ["groups", code || "-"];
  const members = useCol(code && me ? [...base, "members"] : null);

  if (err) return <p className="center">No se pudo conectar: {err}</p>;
  if (!ok) return <p className="center">Cargando…</p>;
  if (!code || !me) return <Login onDone={(c, m) => { setCode(c); setMe(m); }} />;

  const logout = () => { localStorage.removeItem("me"); setMe(""); };
  if (view.n === "new") return <NewEvent base={base} members={members} me={me} go={setView} />;
  if (view.n === "soc") return <Societies base={base} go={setView} />;
  if (view.n === "ev") return <EventView base={base} id={view.id} me={me} members={members} go={setView} />;
  return <Home base={base} members={members} go={setView} me={me} logout={logout} />;
}
