import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  collection,
  getCountFromServer,
  onSnapshot,
  increment,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const LOJA_PADRAO = {
  "Prazo de finalização": "3 a 7 dias úteis",
  "Pagamento": "PIX, cartão ou marketplace",
  "Entrega": "Retirada em João Pessoa - PB ou envio",
  "Instagram": "onucleo_3d",
};

const rodape = document.getElementById("store-info");
if (rodape) {
  for (const [titulo, valor] of Object.entries(LOJA_PADRAO)) {
    if (!valor) continue;
    const bloco = document.createElement("div");
    const nome = document.createElement("strong");
    nome.textContent = titulo;
    const conteudo = document.createElement(titulo === "Instagram" ? "a" : "span");
    conteudo.textContent = titulo === "Instagram" ? `@${valor}` : valor;
    if (titulo === "Instagram") {
      conteudo.href = `https://instagram.com/${encodeURIComponent(valor)}`;
      conteudo.target = "_blank";
      conteudo.rel = "noopener noreferrer";
    }
    bloco.append(nome, conteudo);
    rodape.append(bloco);
  }
}

const grade = document.getElementById("catalog-grid");
const janela = document.createElement("dialog");
janela.className = "details";
document.body.append(janela);

function abrirDetalhes(card) {
  const copia = card.cloneNode(true);
  copia.removeAttribute("tabindex");
  copia.querySelectorAll(".metrics, .admin-actions").forEach((el) => el.remove());
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "btn btn-ghost btn-block";
  fechar.textContent = "Fechar";
  fechar.addEventListener("click", () => janela.close());
  janela.replaceChildren(copia, fechar);
  janela.showModal();
  janela.scrollTop = 0;
}

grade?.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (card && !e.target.closest("button, a")) abrirDetalhes(card);
});

janela.addEventListener("click", (e) => {
  if (e.target === janela) return janela.close();
  const addBtn = e.target.closest("[data-add-cart]");
  if (!addBtn) return;
  janela.close();
  grade?.querySelector(`[data-add-cart="${CSS.escape(addBtn.dataset.addCart)}"]`)?.click();
});

const auth = getAuth(getApp());
const db = getFirestore(getApp());
const CLIQUES_DOC = doc(db, "metricas_cliques", "resumo");
const VID_KEY = "nucleo3d_visitante_id";
const VID_OK_KEY = "nucleo3d_visitante_ok";

const painel = document.querySelector(".public-metrics");
const contadores = {};
if (painel) {
  for (const [chave, titulo] of [
    ["unicos", "Visitantes únicos (ADM)"],
    ["pedidos", "Pedidos WhatsApp (ADM)"],
    ["consultas", "Consultas WhatsApp (ADM)"],
  ]) {
    const item = document.createElement("div");
    item.className = "public-metric-item";
    item.hidden = true;
    const nome = document.createElement("span");
    nome.textContent = titulo;
    const valor = document.createElement("strong");
    valor.textContent = "—";
    item.append(nome, valor);
    painel.append(item);
    contadores[chave] = { item, valor };
  }
}

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR");
let primeiraChecagem = true;
let parar = () => {};

function idVisitante() {
  let id = localStorage.getItem(VID_KEY);
  if (!id) {
    id = (crypto.randomUUID?.() || `${Date.now()}${Math.random().toString(16).slice(2)}`).replaceAll("-", "").slice(0, 32);
    localStorage.setItem(VID_KEY, id);
  }
  return id;
}

async function registrarVisitante() {
  try {
    if (localStorage.getItem(VID_OK_KEY)) return;
    await setDoc(doc(db, "metricas_visitantes", idVisitante()), { primeiroAcesso: serverTimestamp() });
    localStorage.setItem(VID_OK_KEY, "1");
  } catch {}
}

onAuthStateChanged(auth, (user) => {
  parar();
  parar = () => {};
  if (primeiraChecagem && !user) registrarVisitante();
  primeiraChecagem = false;
  Object.values(contadores).forEach(({ item, valor }) => {
    item.hidden = !user;
    valor.textContent = "—";
  });
  if (!user) return;

  const atualizarUnicos = async () => {
    try {
      const r = await getCountFromServer(collection(db, "metricas_visitantes"));
      if (contadores.unicos) contadores.unicos.valor.textContent = fmt(r.data().count);
    } catch {
      if (contadores.unicos) contadores.unicos.valor.textContent = "—";
    }
  };
  atualizarUnicos();
  const timer = setInterval(atualizarUnicos, 60000);
  const unsub = onSnapshot(
    CLIQUES_DOC,
    (snap) => {
      if (contadores.pedidos) contadores.pedidos.valor.textContent = fmt(snap.data()?.pedidos);
      if (contadores.consultas) contadores.consultas.valor.textContent = fmt(snap.data()?.consultas);
    },
    () => {}
  );
  parar = () => {
    clearInterval(timer);
    unsub();
  };
});

document.addEventListener(
  "click",
  (e) => {
    const link = e.target.closest('a[href^="https://wa.me/"]');
    if (!link || auth.currentUser) return;
    const campo = link.id === "cart-send" ? "pedidos" : "consultas";
    setDoc(CLIQUES_DOC, { [campo]: increment(1), atualizadoEm: serverTimestamp() }, { merge: true }).catch(() => {});
  },
  true
);
