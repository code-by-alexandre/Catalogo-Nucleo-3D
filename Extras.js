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
  getDoc,
  onSnapshot,
  increment,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const LOJA_PADRAO = {
  "Prazo de finalização": "3 a 7 dias úteis",
  "Pagamento": "Pix, cartão de crédito, cartão de débito ou dinheiro na retirada",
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

// ---------- Botão de avaliação bem visível + ?avaliar=1 ----------
function abrirAvaliacao() {
  const caixa = document.getElementById("avaliar-box");
  if (caixa) caixa.open = true;
  document.getElementById("depoimentos")?.scrollIntoView({ behavior: "smooth", block: "start" });
  window.setTimeout(() => document.getElementById("av-nome")?.focus({ preventScroll: true }), 650);
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-abrir-avaliacao]")) abrirAvaliacao();
});
if (new URLSearchParams(window.location.search).get("avaliar") === "1") {
  window.addEventListener("load", () => window.setTimeout(abrirAvaliacao, 400));
}

// Vídeo do hero: se falhar, mostra a foto
const heroVideo = document.querySelector(".hero-video");
heroVideo?.addEventListener("error", () => {
  heroVideo.hidden = true;
  const foto = document.querySelector(".hero-video-fallback");
  if (foto) foto.hidden = false;
}, true);

// ---------- Kits por ocasião ----------
document.addEventListener("click", (e) => {
  const kit = e.target.closest("[data-kit-busca]");
  if (!kit) return;
  const busca = document.getElementById("cat-busca");
  const termos = (kit.dataset.kitBusca || "").split(" ").filter(Boolean);
  // Todos os termos do kit: "a | b | c" na busca do catálogo significa
  // "qualquer um destes" (cada termo sozinho continua valendo por palavra)
  if (busca) {
    busca.value = termos.join(" | ");
    busca.dispatchEvent(new Event("input", { bubbles: true }));
  }
  document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth" });
  window.setTimeout(() => {
    const vazio = document.getElementById("catalog-empty");
    const msg = document.getElementById("kit-msg");
    if (vazio && !vazio.hidden && msg) {
      const nome = kit.dataset.kitNome || "essa ocasião";
      msg.innerHTML = `Não achei peça pronta pra ${escTxt(nome)} no catálogo agora. <a href="https://wa.me/5583993182508?text=${encodeURIComponent(`Olá! Quero uma peça de impressão 3D para ${nome}. Pode me ajudar com ideias e orçamento?`)}" target="_blank" rel="noopener noreferrer"><strong>Chama no WhatsApp</strong></a> que a gente faz sob medida.`;
      if (busca) { busca.value = ""; busca.dispatchEvent(new Event("input", { bubbles: true })); }
    } else if (msg) {
      msg.textContent = "";
    }
  }, 350);
});

// ---------- Calculadora rápida de orçamento (estimativa) ----------
const CALC_BASE = {
  miniatura: [9.9, 14.9],
  chaveiro: [9.9, 19.9],
  decoracao: [19.9, 59.9],
  topo: [14.9, 34.9],
  personalizado: [34.9, 59.9],
};
const CALC_TAMANHO = { pequeno: 0.8, medio: 1, grande: 1.5 };
const CALC_NOMES = { miniatura: "Miniatura", chaveiro: "Chaveiro/brinde", decoracao: "Decoração", topo: "Topo de bolo", personalizado: "Personalizado/Funko" };
const brl = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
function atualizarCalculadora() {
  const tipo = document.getElementById("calc-tipo")?.value || "miniatura";
  const tamanho = document.getElementById("calc-tamanho")?.value || "medio";
  const qtd = Math.max(1, Math.min(500, Math.round(Number(document.getElementById("calc-qtd")?.value) || 1)));
  const pers = document.getElementById("calc-pers")?.value === "sim";
  const [baseMin, baseMax] = CALC_BASE[tipo] || CALC_BASE.miniatura;
  const fator = (CALC_TAMANHO[tamanho] || 1) * (pers ? 1.2 : 1);
  const min = baseMin * fator * qtd;
  const max = baseMax * fator * qtd;
  const resultado = document.getElementById("calc-resultado");
  if (resultado) {
    resultado.innerHTML = `Estimativa: <strong>${brl(min)} a ${brl(max)}</strong> <span class="muted">(${qtd}x ${escTxt(CALC_NOMES[tipo])}, tamanho ${escTxt(tamanho)}${pers ? ", com personalização" : ""}). Valor final confirmado no WhatsApp.</span>`;
  }
  const link = document.getElementById("calc-whatsapp");
  if (link) {
    const texto = `Olá! Fiz uma estimativa no site da Núcleo 3D:\n• Tipo: ${CALC_NOMES[tipo]}\n• Tamanho: ${tamanho}\n• Quantidade: ${qtd}\n• Personalização: ${pers ? "sim" : "não"}\n• Estimativa do site: ${brl(min)} a ${brl(max)}\nPode confirmar o orçamento?`;
    link.href = `https://wa.me/5583993182508?text=${encodeURIComponent(texto)}`;
  }
}
document.getElementById("calc-form")?.addEventListener("input", atualizarCalculadora);
document.getElementById("calc-form")?.addEventListener("submit", (e) => e.preventDefault());
atualizarCalculadora();

// ---------- Status da encomenda ----------
const STATUS_COL = "encomendas_status";
const STATUS_ROTULOS = {
  aguardando_liberacao: "⏳ Aguardando confirmação da loja",
  recebido: "🧾 Pedido recebido pela loja",
  fila: "🕐 Na fila de produção",
  imprimindo: "🖨️ Em impressão agora",
  pronto: "✅ Pronto pra retirada/entrega",
  entregue: "🎉 Entregue",
  recusado: "🚫 Pedido não confirmado",
};
const STATUS_ETAPAS = ["recebido", "imprimindo", "pronto", "entregue"];
const STATUS_ETAPA_ROTULOS = { recebido: "Recebido", imprimindo: "Em impressão", pronto: "Pronto", entregue: "Entregue" };
document.getElementById("status-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const codigo = (document.getElementById("status-codigo")?.value || "").trim().toUpperCase();
  const saida = document.getElementById("status-resultado");
  if (!saida) return;
  if (!codigo) { saida.textContent = "Digite o código que a loja te passou."; return; }
  saida.textContent = "Consultando…";
  try {
    const snap = await getDoc(doc(db, STATUS_COL, codigo));
    if (!snap.exists()) {
      saida.innerHTML = `Não encontrei esse código. Confere se digitou igualzinho ou <a href="https://wa.me/5583993182508?text=${encodeURIComponent(`Olá! Quero saber o status da minha encomenda (código ${codigo}).`)}" target="_blank" rel="noopener noreferrer"><strong>pergunta no WhatsApp</strong></a>.`;
      return;
    }
    const dados = snap.data();
    // Consulta pública mostra só código, peça, prazo e etapa — nenhum dado pessoal
    const etapaAtual = dados.status === "fila" ? "recebido" : dados.status;
    const indice = STATUS_ETAPAS.indexOf(etapaAtual);
    const etapas = indice >= 0
      ? `<ol class="status-etapas">${STATUS_ETAPAS.map((et, i) => `<li class="${i <= indice ? "feita" : ""}">${i < indice ? "✓ " : ""}${escTxt(STATUS_ETAPA_ROTULOS[et])}</li>`).join("")}</ol>`
      : "";
    const aviso = dados.status === "aguardando_liberacao"
      ? `<br><span class="muted">Sua solicitação chegou. Assim que a loja confirmar, as etapas da impressão aparecem aqui.</span>`
      : dados.status === "recusado"
        ? `<br><span class="muted">Fala com a loja no WhatsApp pra entender e refazer o pedido, se quiser.</span>`
        : "";
    saida.innerHTML = `<strong>${escTxt(STATUS_ROTULOS[dados.status] || dados.status || "Em andamento")}</strong>${dados.peca ? `<br><span class="muted">${escTxt(dados.peca)} · código ${escTxt(codigo)}</span>` : ""}${dados.prazoEstimado ? `<br><span class="muted">Prazo estimado de produção: ${escTxt(dados.prazoEstimado)}</span>` : ""}${aviso}${etapas}`;
  } catch {
    saida.innerHTML = `A consulta pelo site ainda não está liberada. <a href="https://wa.me/5583993182508?text=${encodeURIComponent(`Olá! Quero saber o status da minha encomenda (código ${codigo}).`)}" target="_blank" rel="noopener noreferrer"><strong>Pergunta no WhatsApp</strong></a> que a gente responde rapidinho.`;
  }
});

// ADM: cadastrar/listar status + relatório de cliques
let pararStatusAdm = () => {};
let pararRelatorio = () => {};
onAuthStateChanged(auth, (user) => {
  pararStatusAdm(); pararRelatorio();
  pararStatusAdm = () => {}; pararRelatorio = () => {};
  if (!user) return;
  pararRelatorio = onSnapshot(CLIQUES_DOC, (snap) => {
    const d = snap.data() || {};
    for (const campo of ["pedidos", "consultas", "produtos", "compartilhamentos"]) {
      const el = document.getElementById(`rel-${campo}`);
      if (el) el.textContent = fmt(d[campo]);
    }
  }, () => {});
  const lista = document.getElementById("status-adm-lista");
  if (lista) {
    pararStatusAdm = onSnapshot(collection(db, STATUS_COL), (snap) => {
      const itens = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.atualizadoEm?.toMillis?.() || 0) - (a.atualizadoEm?.toMillis?.() || 0));
      lista.innerHTML = itens.length
        ? itens.map((i) => `<div class="avaliacao-adm-item"><p><strong>${escTxt(i.id)}</strong> · ${escTxt(STATUS_ROTULOS[i.status] || i.status || "")}</p>${i.peca ? `<p class="muted small">${escTxt(i.peca)}</p>` : ""}<div class="actions"><button type="button" class="btn btn-danger btn-sm" data-status-excluir="${escTxt(i.id)}">Excluir</button></div></div>`).join("")
        : `<p class="muted small">Nenhum código cadastrado ainda.</p>`;
    }, () => { lista.innerHTML = `<p class="muted small">Não consegui carregar os códigos. Confira se a regra do Firebase foi liberada.</p>`; });
  }
});
document.getElementById("status-adm-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("status-adm-msg");
  const codigo = (document.getElementById("adm-status-codigo")?.value || "").trim().toUpperCase();
  if (!codigo) { if (msg) msg.textContent = "Digite um código."; return; }
  try {
    await setDoc(doc(db, STATUS_COL, codigo), {
      peca: (document.getElementById("adm-status-peca")?.value || "").trim().slice(0, 80),
      status: document.getElementById("adm-status-valor")?.value || "fila",
      atualizadoEm: serverTimestamp(),
    }, { merge: true });
    if (msg) msg.textContent = `Status do código ${codigo} salvo. Passe esse código pro cliente acompanhar no site.`;
    e.target.reset();
  } catch {
    if (msg) msg.textContent = "Não consegui salvar. Confira se a regra do Firebase (encomendas_status) foi liberada.";
  }
});
document.getElementById("status-adm-lista")?.addEventListener("click", async (e) => {
  const id = e.target.closest("[data-status-excluir]")?.dataset.statusExcluir;
  if (id && window.confirm(`Excluir o código ${id}?`)) {
    try { await deleteDoc(doc(db, STATUS_COL, id)); } catch {}
  }
});
