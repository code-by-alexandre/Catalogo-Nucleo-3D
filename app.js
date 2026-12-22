import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, collection, getCountFromServer, onSnapshot, increment, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Preencha os dados da loja. Campos vazios não aparecem no rodapé.
const LOJA = {
  "Prazo de produção": "",
  "Pagamento": "",
  "Entrega": "",
  "Instagram": "", // só o usuário, sem @
};

/* ---------- Rodapé ---------- */
const rodape = document.getElementById("store-info");
for (const [titulo, valor] of Object.entries(LOJA)) {
  if (!valor) continue;
  const bloco = document.createElement("div");
  const nome = document.createElement("strong");
  nome.textContent = titulo;
  const conteudo = document.createElement(titulo === "Instagram" ? "a" : "span");
  conteudo.textContent = titulo === "Instagram" ? `@${valor}` : valor;
  if (titulo === "Instagram") {
    conteudo.href = `https://instagram.com/${encodeURIComponent(valor)}`;
    conteudo.target = "_blank";
    conteudo.rel = "noopener";
  }
  bloco.append(nome, conteudo);
  rodape.append(bloco);
}
rodape.hidden = !rodape.children.length;

/* ---------- Janela de detalhes ---------- */
const grade = document.getElementById("catalog-grid");
const janela = document.createElement("dialog");
janela.className = "details";
document.body.append(janela);

function abrir(card) {
  const copia = card.cloneNode(true);
  copia.removeAttribute("tabindex");
  copia.querySelectorAll(".metrics, .product-actions").forEach((el) => el.remove());
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "btn btn-ghost btn-block";
  fechar.textContent = "Fechar";
  fechar.addEventListener("click", () => janela.close());
  janela.replaceChildren(copia, fechar);
  janela.showModal();
  janela.scrollTop = 0;
}

grade.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (card && !e.target.closest("button, a")) abrir(card);
});
grade.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(".product-card")) abrir(e.target);
});
// Permite abrir os detalhes pelo teclado
new MutationObserver(() => grade.querySelectorAll(".product-card").forEach((c) => { c.tabIndex = 0; }))
  .observe(grade, { childList: true });

janela.addEventListener("click", (e) => {
  if (e.target === janela) return janela.close(); // clique fora
  const adicionar = e.target.closest("[data-add]");
  if (!adicionar) return;
  janela.close();
  grade.querySelector(`[data-add="${CSS.escape(adicionar.dataset.add)}"]`)?.click();
});

/* ---------- Métricas: visitantes únicos e cliques no WhatsApp ---------- */
const auth = getAuth(getApp());
const db = getFirestore(getApp());
const CLIQUES_DOC = doc(db, "metricas_cliques", "resumo");
const VID_KEY = "nucleo3d_visitante_id";
const VID_OK_KEY = "nucleo3d_visitante_ok";

// Cria os três contadores, visíveis só para o administrador
const painel = document.querySelector(".public-metrics");
const contadores = {};
for (const [chave, titulo] of [["unicos", "Visitantes únicos (ADM)"], ["pedidos", "Pedidos no WhatsApp (ADM)"], ["consultas", "Consultas no WhatsApp (ADM)"]]) {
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
  } catch {
    // a métrica não pode atrapalhar o catálogo
  }
}

onAuthStateChanged(auth, (user) => {
  parar();
  parar = () => {};
  if (primeiraChecagem && !user) registrarVisitante();
  primeiraChecagem = false;
  Object.values(contadores).forEach(({ item, valor }) => { item.hidden = !user; valor.textContent = "—"; });
  if (!user) return;

  const atualizarUnicos = async () => {
    try {
      const r = await getCountFromServer(collection(db, "metricas_visitantes"));
      contadores.unicos.valor.textContent = fmt(r.data().count);
    } catch { contadores.unicos.valor.textContent = "—"; }
  };
  atualizarUnicos();
  const timer = setInterval(atualizarUnicos, 60000);
  const unsub = onSnapshot(CLIQUES_DOC, (snap) => {
    contadores.pedidos.valor.textContent = fmt(snap.data()?.pedidos);
    contadores.consultas.valor.textContent = fmt(snap.data()?.consultas);
  }, () => {});
  parar = () => { clearInterval(timer); unsub(); };
});

// Conta cliques nos botões de WhatsApp (fora do administrador)
document.addEventListener("click", (e) => {
  const link = e.target.closest('a[href^="https://wa.me/"]');
  if (!link || auth.currentUser) return;
  const campo = link.id === "cart-send" ? "pedidos" : "consultas";
  setDoc(CLIQUES_DOC, { [campo]: increment(1), atualizadoEm: serverTimestamp() }, { merge: true }).catch(() => {});
}, true);
