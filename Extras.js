import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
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
document.getElementById("campeoes-grid")?.addEventListener("click", (e) => {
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
    ["produtos", "Cliques em produtos (ADM)"],
    ["compartilhamentos", "Compartilhamentos (ADM)"],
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
      if (contadores.produtos) contadores.produtos.valor.textContent = fmt(snap.data()?.produtos);
      if (contadores.compartilhamentos) contadores.compartilhamentos.valor.textContent = fmt(snap.data()?.compartilhamentos);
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
    if (auth.currentUser) return;
    const registrar = (campo) =>
      setDoc(CLIQUES_DOC, { [campo]: increment(1), atualizadoEm: serverTimestamp() }, { merge: true }).catch(() => {});
    const link = e.target.closest('a[href^="https://wa.me/"]');
    if (link) return registrar(link.id === "cart-send" ? "pedidos" : "consultas");
    if (e.target.closest("[data-share-prod]")) return registrar("compartilhamentos");
    if (e.target.closest("[data-add-cart]") || e.target.closest("#catalog-grid .product-card, #campeoes-grid .product-card")) {
      registrar("produtos");
    }
  },
  true
);

// Depoimentos de clientes, com moderação na Área ADM
const AVALIACOES_COL = "avaliacoes_3d";
const escTxt = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const estrelas = (n) => "★".repeat(Math.max(1, Math.min(5, Math.round(Number(n) || 5))));

const listaDepoimentos = document.getElementById("depoimentos-lista");
if (listaDepoimentos) {
  onSnapshot(
    query(collection(db, AVALIACOES_COL), where("aprovada", "==", true)),
    (snap) => {
      const itens = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0))
        .slice(0, 9);
      listaDepoimentos.innerHTML = itens.length
        ? itens.map((a) => `
          <article class="depoimento-card">
            <div class="depoimento-estrelas" aria-label="${escTxt(a.nota)} de 5 estrelas">${estrelas(a.nota)}</div>
            <p>“${escTxt(a.texto)}”</p>
            <p class="depoimento-autor"><strong>${escTxt(a.nome)}</strong>${a.local ? ` · ${escTxt(a.local)}` : ""}${a.produto ? `<br><span class="muted">${escTxt(a.produto)}</span>` : ""}</p>
          </article>`).join("")
        : `<p class="muted center empty">Em breve, os depoimentos de quem já encomendou aparecem aqui. Já comprou? Deixe a sua avaliação abaixo.</p>`;
    },
    () => {
      listaDepoimentos.innerHTML = `<p class="muted center empty">Em breve, os depoimentos de quem já encomendou aparecem aqui.</p>`;
    }
  );
}

document.getElementById("avaliacao-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("avaliacao-msg");
  const nome = document.getElementById("av-nome")?.value.trim() || "";
  const texto = document.getElementById("av-texto")?.value.trim() || "";
  if (document.getElementById("av-site")?.value) return;
  if (nome.length < 2 || texto.length < 10) {
    if (msg) msg.textContent = "Conta um pouquinho mais pra gente (nome e pelo menos uma frase).";
    return;
  }
  try {
    await addDoc(collection(db, AVALIACOES_COL), {
      nome: nome.slice(0, 60),
      local: (document.getElementById("av-local")?.value.trim() || "").slice(0, 60),
      produto: (document.getElementById("av-produto")?.value.trim() || "").slice(0, 80),
      nota: Math.max(1, Math.min(5, Number(document.getElementById("av-nota")?.value) || 5)),
      texto: texto.slice(0, 500),
      aprovada: false,
      criadoEm: serverTimestamp(),
    });
    e.target.reset();
    if (msg) msg.textContent = "Obrigado! Sua avaliação foi enviada e aparece no site depois de aprovada pela loja.";
  } catch {
    if (msg) {
      const local = document.getElementById("av-local")?.value.trim() || "";
      const produto = document.getElementById("av-produto")?.value.trim() || "";
      const nota = document.getElementById("av-nota")?.value || "5";
      const textoWpp = `Oi! Quero deixar minha avaliação na Núcleo 3D:%0A%0A"${encodeURIComponent(texto)}"%0A${encodeURIComponent(nome)}${local ? encodeURIComponent(" · " + local) : ""}${produto ? encodeURIComponent(" · " + produto) : ""} · ${nota} estrela(s)`;
      msg.innerHTML = `Não consegui enviar pelo site agora. <a href="https://wa.me/5583993182508?text=${textoWpp}" target="_blank" rel="noopener noreferrer"><strong>Toque aqui para enviar sua avaliação pelo WhatsApp</strong></a> — já vai tudo preenchido, é só apertar enviar.`;
    }
  }
});

// Moderação das avaliações (só carrega com login ADM)
let pararAvaliacoesAdm = () => {};
onAuthStateChanged(auth, (user) => {
  pararAvaliacoesAdm();
  pararAvaliacoesAdm = () => {};
  const caixa = document.getElementById("avaliacoes-adm");
  if (!caixa || !user) return;
  pararAvaliacoesAdm = onSnapshot(
    collection(db, AVALIACOES_COL),
    (snap) => {
      const itens = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
      caixa.innerHTML = itens.length
        ? itens.map((a) => `
          <div class="avaliacao-adm-item">
            <p><strong>${escTxt(a.nome)}</strong>${a.local ? ` · ${escTxt(a.local)}` : ""} · ${estrelas(a.nota)} · ${a.aprovada ? "✅ publicada" : "⏳ aguardando aprovação"}</p>
            ${a.produto ? `<p class="muted small">${escTxt(a.produto)}</p>` : ""}
            <p>“${escTxt(a.texto)}”</p>
            <div class="actions">
              ${a.aprovada ? "" : `<button type="button" class="btn btn-primary btn-sm" data-av-aprovar="${escTxt(a.id)}">Aprovar e publicar</button>`}
              <button type="button" class="btn btn-danger btn-sm" data-av-excluir="${escTxt(a.id)}">Excluir</button>
            </div>
          </div>`).join("")
        : `<p class="muted small">Nenhuma avaliação recebida ainda.</p>`;
    },
    () => { caixa.innerHTML = `<p class="muted small">Não consegui carregar as avaliações.</p>`; }
  );
});

document.getElementById("avaliacoes-adm")?.addEventListener("click", async (e) => {
  const aprovar = e.target.closest("[data-av-aprovar]")?.dataset.avAprovar;
  const excluir = e.target.closest("[data-av-excluir]")?.dataset.avExcluir;
  try {
    if (aprovar) await updateDoc(doc(db, AVALIACOES_COL, aprovar), { aprovada: true });
    if (excluir && window.confirm("Excluir esta avaliação?")) await deleteDoc(doc(db, AVALIACOES_COL, excluir));
  } catch {}
});
