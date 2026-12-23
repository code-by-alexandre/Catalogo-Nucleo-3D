/* =========================================================
   Gestão 3D — app.js
   Firebase v10 (SDK modular via CDN) + JavaScript Vanilla
   Recursos: login, vendas com custos completos, catálogo,
   estoque de filamento, configurações salvas, filtros,
   gráficos (Chart.js), CSV, PDF (jsPDF) e PWA.
   ========================================================= */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  writeBatch,
  increment,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ---------------------------------------------------------
   1. CONFIGURAÇÃO DO FIREBASE
   Substitua pelos valores do seu projeto:
   Console Firebase → Configurações do projeto → Seus apps → Config
   --------------------------------------------------------- */
const firebaseConfig = {
  apiKey: "0obLFAbcXVaKyTHAlZ5CIQbGUcs1",
  authDomain: "SEU_PROJETO.firebaseapp.com",
  projectId: "SEU_PROJETO",
  storageBucket: "SEU_PROJETO.appspot.com",
  messagingSenderId: "SEU_SENDER_ID",
  appId: "SEU_APP_ID",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const COL_VENDAS = "vendas_3d";
const COL_CATALOGO = "catalogo_3d";
const COL_ESTOQUE = "estoque_3d";
const COL_CONFIG = "config_3d"; // um documento por usuário (id == uid)

/* ---------------------------------------------------------
   2. UTILITÁRIOS
   --------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fmtMoney = (v) => brl.format(num(v));
const fmtPct = (v) =>
  `${num(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const fmtNum = (v, max = 2) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: max });
const fmtDateTime = (ms) =>
  new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const fmtDate = (ms) => new Date(ms).toLocaleDateString("pt-BR");
const round2 = (v) => Math.round(num(v) * 100) / 100;

/** Converte o valor de um input em número (aceita vírgula decimal). */
function readNum(id) {
  const raw = String($(id).value ?? "").trim().replace(",", ".");
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
}

/** Escapa texto para uso seguro em innerHTML. */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/** Aceita apenas URLs http(s) para imagens. */
function safeImageUrl(url) {
  try {
    const u = new URL(String(url || "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

/**
 * Normaliza um número de WhatsApp para o formato do link wa.me (somente dígitos, com código do país).
 * Retorna "" se vazio, null se inválido. Números com 10 ou 11 dígitos são tratados como Brasil (+55).
 */
function normalizeWhatsapp(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  let digits = text.replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  // Sem "+" e com 10/11 dígitos (DDD + número): assume Brasil. Com "+", o código do país já foi digitado.
  if (!text.startsWith("+") && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

/** Imagem de fallback (SVG embutido) para produtos sem foto ou com erro. */
const PLACEHOLDER_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <rect width="400" height="300" fill="#1e222d"/>
      <g fill="none" stroke="#6c8cff" stroke-width="6" stroke-linejoin="round" opacity="0.8">
        <path d="M200 90 L260 125 L260 185 L200 220 L140 185 L140 125 Z"/>
        <path d="M200 155 L260 125 M200 155 L140 125 M200 155 L200 220"/>
      </g>
      <text x="200" y="262" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#8b92a5">Sem imagem</text>
    </svg>`
  );

let toastTimer = null;
function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}

function showError(id, message) {
  const el = $(id);
  el.textContent = message;
  el.hidden = !message;
}

/* ---------------------------------------------------------
   3. CÁLCULOS
   Todos os valores de entrada são POR UNIDADE; os totais
   são multiplicados pela quantidade.
   Com perda = 0, depreciação = 0, mão de obra = 0 e
   quantidade = 1 as fórmulas ficam idênticas às originais.
   --------------------------------------------------------- */
// <calc>
function calcular({
  peso, precoRolo, perdaPct, horas, watts, tarifa,
  deprecHora, extras, maoObra, taxaPct, precoVenda, quantidade,
}) {
  const q = Math.max(1, quantidade || 1);

  // Por unidade
  const gramasUn = peso * (1 + perdaPct / 100);
  const filamentoUn = (gramasUn / 1000) * precoRolo;            // (peso/1000) × preço do rolo (+ perda)
  const energiaUn = (watts / 1000) * horas * tarifa;            // (W/1000) × horas × tarifa
  const outrosUn = deprecHora * horas + extras + maoObra;       // depreciação + extras + mão de obra
  const taxaUn = precoVenda * (taxaPct / 100);                  // preço × taxa%
  const baseUn = filamentoUn + energiaUn + outrosUn;            // custo sem a taxa

  // Totais da venda
  const custoFilamento = filamentoUn * q;
  const custoEnergia = energiaUn * q;
  const custoOutros = outrosUn * q;
  const custoTaxa = taxaUn * q;
  const custoTotal = custoFilamento + custoEnergia + custoOutros + custoTaxa;
  const receita = precoVenda * q;
  const lucro = receita - custoTotal;
  const margem = receita > 0 ? (lucro / receita) * 100 : 0;
  const gramasTotal = gramasUn * q;

  return {
    baseUn, custoFilamento, custoEnergia, custoOutros, custoTaxa,
    custoTotal, receita, lucro, margem, gramasTotal,
  };
}

/** Preço unitário que entrega a margem-alvo, já descontando a taxa. Retorna null se impossível. */
function precoSugerido(baseUn, taxaPct, margemAlvo) {
  const divisor = 1 - taxaPct / 100 - margemAlvo / 100;
  if (divisor <= 0) return null;
  return baseUn / divisor;
}
// </calc>

/* ---------------------------------------------------------
   4. ESTADO E CONSTANTES
   --------------------------------------------------------- */
const STATUS_LIST = ["orcamento", "producao", "entregue", "pago"];
const STATUS_LABEL = {
  orcamento: "Orçamento",
  producao: "Em produção",
  entregue: "Entregue",
  pago: "Pago",
};

const DEFAULT_CONFIG = {
  nome: "",
  contato: "",
  whatsapp: "",
  validadeDias: 7,
  precoRolo: 110,
  perdaPct: 0,
  watts: 150,
  tarifa: 0.95,
  deprecHora: 0,
  extras: 0,
  maoObra: 0,
  taxaPct: 0,
  margemAlvo: 40,
};

const state = {
  user: null,
  vendas: [],
  catalogo: [],
  estoque: [],
  config: { ...DEFAULT_CONFIG },
  unsubs: [],
  editingSaleId: null,
  editingProductId: null,
  editingStockId: null,
  page: 1,
  lastSuggested: null,
};

/* ---------------------------------------------------------
   5. AUTENTICAÇÃO
   --------------------------------------------------------- */
const AUTH_ERRORS = {
  "auth/invalid-email": "E-mail inválido.",
  "auth/missing-password": "Informe a senha.",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/user-not-found": "Usuário não encontrado.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-disabled": "Esta conta foi desativada.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
  "auth/network-request-failed": "Falha de conexão. Verifique sua internet.",
  "auth/operation-not-allowed": "Login por e-mail/senha não está habilitado no Firebase.",
  "auth/invalid-api-key": "Configuração do Firebase inválida (apiKey).",
};

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("login-error", "");

  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) {
    showError("login-error", "Preencha e-mail e senha.");
    return;
  }

  const btn = $("login-btn");
  btn.disabled = true;
  btn.textContent = "Entrando…";
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showError("login-error", AUTH_ERRORS[err.code] || `Erro ao entrar (${err.code || err.message}).`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar";
  }
});

$("logout-btn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  state.user = user;
  if (user) {
    $("login-screen").hidden = true;
    $("app").hidden = false;
    $("user-email").textContent = user.email || "";
    $("login-password").value = "";
    startListeners(user.uid);
  } else {
    stopListeners();
    state.vendas = [];
    state.catalogo = [];
    state.estoque = [];
    state.config = { ...DEFAULT_CONFIG };
    resetSaleForm();
    resetCatalogForm();
    resetStockForm();
    fillConfigForm();
    $("app").hidden = true;
    $("login-screen").hidden = false;
  }
});

/* ---------------------------------------------------------
   6. FIRESTORE — listeners em tempo real (sempre filtrando por uid)
   A ordenação é feita no cliente, o que dispensa índice composto.
   --------------------------------------------------------- */
function toMillis(ts) {
  return ts && typeof ts.toMillis === "function" ? ts.toMillis() : Date.now();
}

/** Garante campos padrão em registros antigos (criados antes das novas funções). */
function normalizeSale(id, data) {
  const quantidade = num(data.quantidade) > 0 ? num(data.quantidade) : 1;
  const precoVenda = num(data.precoVenda);
  return {
    ...data,
    id,
    quantidade,
    status: STATUS_LIST.includes(data.status) ? data.status : "pago",
    cliente: data.cliente || "",
    roloId: data.roloId || null,
    precoVenda,
    receita: data.receita ?? precoVenda * quantidade,
    custoFilamento: num(data.custoFilamento),
    custoEnergia: num(data.custoEnergia),
    custoOutros: num(data.custoOutros ?? data.extras),
    custoTaxa: num(data.custoTaxa),
    custoTotal: num(data.custoTotal),
    gramasConsumidos: num(data.gramasConsumidos ?? num(data.peso) * quantidade),
    _ms: toMillis(data.createdAt),
  };
}

function startListeners(uid) {
  stopListeners();

  const byRecent = (a, b) => b._ms - a._ms;
  const onErr = (nome) => (err) => toast(`Erro ao carregar ${nome}: ${err.code || err.message}`, true);

  state.unsubs.push(
    onSnapshot(
      query(collection(db, COL_VENDAS), where("uid", "==", uid)),
      (snap) => {
        state.vendas = snap.docs
          .map((d) => normalizeSale(d.id, d.data({ serverTimestamps: "estimate" })))
          .sort(byRecent);

        // Registro em edição foi excluído em outro lugar
        if (state.editingSaleId && !state.vendas.some((v) => v.id === state.editingSaleId)) {
          resetSaleForm();
          toast("O registro que você estava editando foi excluído.", true);
        }
        renderVendas();
      },
      onErr("vendas")
    )
  );

  state.unsubs.push(
    onSnapshot(
      query(collection(db, COL_CATALOGO), where("uid", "==", uid)),
      (snap) => {
        state.catalogo = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: "estimate" });
            return { ...data, id: d.id, _ms: toMillis(data.createdAt) };
          })
          .sort(byRecent);
        renderCatalogo();
        renderProductSelect();
      },
      onErr("catálogo")
    )
  );

  state.unsubs.push(
    onSnapshot(
      query(collection(db, COL_ESTOQUE), where("uid", "==", uid)),
      (snap) => {
        state.estoque = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: "estimate" });
            return {
              ...data,
              id: d.id,
              pesoInicial: num(data.pesoInicial),
              restante: num(data.restante),
              preco: num(data.preco),
              _ms: toMillis(data.createdAt),
            };
          })
          .sort(byRecent);
        renderEstoque();
        renderRoloSelect();
      },
      onErr("estoque")
    )
  );

  state.unsubs.push(
    onSnapshot(
      doc(db, COL_CONFIG, uid),
      (snap) => {
        state.config = { ...DEFAULT_CONFIG, ...(snap.exists() ? snap.data() : {}) };
        fillConfigForm();
        renderCatalogo();
        if (saleFormIsPristine()) applyConfigToSaleForm();
      },
      onErr("configurações")
    )
  );
}

function stopListeners() {
  state.unsubs.forEach((fn) => fn());
  state.unsubs = [];
}

/* ---------------------------------------------------------
   7. NAVEGAÇÃO ENTRE ABAS
   --------------------------------------------------------- */
function switchTab(name) {
  document.querySelectorAll(".tab").forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    const active = panel.id === `tab-${name}`;
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });
}

document.querySelectorAll(".tab").forEach((btn) =>
  btn.addEventListener("click", () => switchTab(btn.dataset.tab))
);

/* ---------------------------------------------------------
   8. CONFIGURAÇÕES (salvas por usuário)
   --------------------------------------------------------- */
function fillConfigForm() {
  // Não sobrescreve enquanto o usuário digita nesta aba
  if ($("config-form").contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
  const c = state.config;
  $("cfg-nome").value = c.nome || "";
  $("cfg-contato").value = c.contato || "";
  $("cfg-whatsapp").value = c.whatsapp || "";
  $("cfg-validade").value = String(c.validadeDias);
  $("cfg-rolo").value = String(c.precoRolo);
  $("cfg-perda").value = String(c.perdaPct);
  $("cfg-watts").value = String(c.watts);
  $("cfg-tarifa").value = String(c.tarifa);
  $("cfg-deprec").value = String(c.deprecHora);
  $("cfg-extras").value = String(c.extras);
  $("cfg-maoobra").value = String(c.maoObra);
  $("cfg-taxa").value = String(c.taxaPct);
  $("cfg-margem").value = String(c.margemAlvo);
}

$("config-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("config-error", "");

  const user = auth.currentUser;
  if (!user) return showError("config-error", "Sessão expirada. Faça login novamente.");

  const cfg = {
    nome: $("cfg-nome").value.trim().slice(0, 120),
    contato: $("cfg-contato").value.trim().slice(0, 200),
    whatsapp: normalizeWhatsapp($("cfg-whatsapp").value),
    validadeDias: Math.round(readNum("cfg-validade")),
    precoRolo: readNum("cfg-rolo"),
    perdaPct: readNum("cfg-perda"),
    watts: readNum("cfg-watts"),
    tarifa: readNum("cfg-tarifa"),
    deprecHora: readNum("cfg-deprec"),
    extras: readNum("cfg-extras"),
    maoObra: readNum("cfg-maoobra"),
    taxaPct: readNum("cfg-taxa"),
    margemAlvo: readNum("cfg-margem"),
  };

  if (cfg.whatsapp === null) {
    return showError("config-error", "WhatsApp inválido. Informe DDD + número, por exemplo (83) 99999-9999.");
  }
  if (cfg.validadeDias < 1) return showError("config-error", "A validade do orçamento deve ser de pelo menos 1 dia.");
  const numericKeys = ["precoRolo", "perdaPct", "watts", "tarifa", "deprecHora", "extras", "maoObra", "taxaPct", "margemAlvo"];
  if (numericKeys.some((k) => cfg[k] < 0)) return showError("config-error", "Os valores não podem ser negativos.");
  if (cfg.taxaPct > 100) return showError("config-error", "A taxa deve estar entre 0 e 100%.");
  if (cfg.perdaPct > 100) return showError("config-error", "A perda deve estar entre 0 e 100%.");
  if (cfg.margemAlvo > 99) return showError("config-error", "A margem-alvo deve estar entre 0 e 99%.");

  const btn = $("cfg-save");
  btn.disabled = true;
  try {
    await setDoc(
      doc(db, COL_CONFIG, user.uid),
      { ...cfg, uid: user.uid, updatedAt: serverTimestamp() },
      { merge: true }
    );
    toast("Configurações salvas!");
  } catch (err) {
    showError("config-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

/* ---------------------------------------------------------
   9. ABA VENDAS — formulário
   --------------------------------------------------------- */

/** Lê o formulário de venda como objeto. */
function readSaleForm() {
  return {
    nome: $("sale-nome").value.trim(),
    cliente: $("sale-cliente").value.trim().slice(0, 120),
    status: $("sale-status").value,
    roloId: $("sale-rolo-select").value || null,
    produtoId: $("sale-product-select").value || null,
    quantidade: readNum("sale-qtd"),
    peso: readNum("sale-peso"),
    horas: readNum("sale-horas"),
    precoRolo: readNum("sale-rolo"),
    perdaPct: readNum("sale-perda"),
    watts: readNum("sale-watts"),
    tarifa: readNum("sale-tarifa"),
    deprecHora: readNum("sale-deprec"),
    extras: readNum("sale-extras"),
    maoObra: readNum("sale-maoobra"),
    taxaPct: readNum("sale-taxa"),
    margemAlvo: readNum("sale-margem"),
    precoVenda: readNum("sale-preco"),
  };
}

/** Atualiza o painel de pré-visualização e o preço sugerido. */
function updatePreview() {
  const f = readSaleForm();
  const r = calcular(f);

  $("pv-filamento").textContent = fmtMoney(r.custoFilamento);
  $("pv-energia").textContent = fmtMoney(r.custoEnergia);
  $("pv-outros").textContent = fmtMoney(r.custoOutros);
  $("pv-taxa").textContent = fmtMoney(r.custoTaxa);
  $("pv-custo").textContent = fmtMoney(r.custoTotal);
  $("pv-receita").textContent = fmtMoney(r.receita);
  $("pv-lucro").textContent = fmtMoney(r.lucro);
  $("pv-margem").textContent = fmtPct(r.margem);
  $("pv-gramas").textContent = `${fmtNum(r.gramasTotal)} g`;
  const cls = r.lucro >= 0 ? "profit-pos" : "profit-neg";
  $("pv-lucro").className = cls;
  $("pv-margem").className = cls;

  const sug = precoSugerido(r.baseUn, f.taxaPct, f.margemAlvo);
  state.lastSuggested = sug;
  $("pv-sugerido").textContent =
    sug === null ? "Impossível: taxa + margem-alvo somam 100% ou mais" : fmtMoney(Math.ceil(sug * 100) / 100);
  $("use-suggested").disabled = sug === null;
}

$("sale-form").addEventListener("input", updatePreview);

$("use-suggested").addEventListener("click", () => {
  if (state.lastSuggested === null) return;
  // Arredonda para cima (centavos) para garantir pelo menos a margem-alvo
  $("sale-preco").value = String(Math.ceil(state.lastSuggested * 100) / 100);
  updatePreview();
});

/** Preenche o formulário ao escolher um produto do dropdown. */
$("sale-product-select").addEventListener("change", (e) => {
  const produto = state.catalogo.find((p) => p.id === e.target.value);
  if (produto) fillSaleFromProduct(produto);
});

/** Ao escolher um rolo do estoque, usa o preço por kg dele no cálculo. */
$("sale-rolo-select").addEventListener("change", (e) => {
  const rolo = state.estoque.find((r) => r.id === e.target.value);
  if (rolo && rolo.pesoInicial > 0) {
    $("sale-rolo").value = String(round2((rolo.preco / rolo.pesoInicial) * 1000));
  }
  updatePreview();
});

function fillSaleFromProduct(p) {
  // Sai do modo de edição para não sobrescrever um registro existente
  if (state.editingSaleId) resetSaleForm();
  $("sale-nome").value = p.nome || "";
  $("sale-peso").value = String(num(p.peso));
  $("sale-horas").value = String(num(p.horas));
  $("sale-preco").value = String(num(p.precoSugerido));
  $("sale-product-select").value = p.id;
  updatePreview();
}

function renderProductSelect() {
  const select = $("sale-product-select");
  const current = select.value;
  select.innerHTML =
    `<option value="">— Digitar manualmente —</option>` +
    state.catalogo
      .map((p) => `<option value="${esc(p.id)}">${esc(p.nome)} (${esc(p.material || "—")})</option>`)
      .join("");
  select.value = state.catalogo.some((p) => p.id === current) ? current : "";
}

function renderRoloSelect() {
  const select = $("sale-rolo-select");
  const current = select.value;
  const sorted = state.estoque.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
  select.innerHTML =
    `<option value="">— Sem baixa de estoque —</option>` +
    sorted
      .map(
        (r) =>
          `<option value="${esc(r.id)}">${esc(r.nome)} (${esc(r.material || "—")}) — ${fmtNum(Math.max(0, r.restante))} g</option>`
      )
      .join("");
  select.value = state.estoque.some((r) => r.id === current) ? current : "";
}

/** Aplica os padrões salvos nas Configurações aos campos de custo do formulário. */
function applyConfigToSaleForm() {
  const c = state.config;
  $("sale-rolo").value = String(c.precoRolo);
  $("sale-perda").value = String(c.perdaPct);
  $("sale-watts").value = String(c.watts);
  $("sale-tarifa").value = String(c.tarifa);
  $("sale-deprec").value = String(c.deprecHora);
  $("sale-extras").value = String(c.extras);
  $("sale-maoobra").value = String(c.maoObra);
  $("sale-taxa").value = String(c.taxaPct);
  $("sale-margem").value = String(c.margemAlvo);
  updatePreview();
}

/** Formulário "intocado": seguro aplicar padrões vindos do servidor sem apagar o que o usuário digitou. */
function saleFormIsPristine() {
  return (
    !state.editingSaleId &&
    !$("sale-nome").value.trim() &&
    readNum("sale-peso") === 0 &&
    readNum("sale-horas") === 0 &&
    readNum("sale-preco") === 0
  );
}

function setSaleMode(sale) {
  $("sale-form-title").textContent = sale ? "Editar registro" : "Registrar Impressão / Venda";
  $("sale-submit").textContent = sale ? "Salvar alterações" : "Registrar venda";
  $("sale-edit-banner").hidden = !sale;
  if (sale) $("sale-edit-text").textContent = `Editando: ${sale.nome}`;
}

function resetSaleForm() {
  state.editingSaleId = null;
  $("sale-product-select").value = "";
  $("sale-rolo-select").value = "";
  $("sale-status").value = "pago";
  $("sale-nome").value = "";
  $("sale-cliente").value = "";
  $("sale-qtd").value = "1";
  $("sale-peso").value = "0";
  $("sale-horas").value = "0";
  $("sale-preco").value = "0";
  showError("sale-error", "");
  setSaleMode(null);
  applyConfigToSaleForm(); // também atualiza a pré-visualização
}

$("sale-reset").addEventListener("click", resetSaleForm);
$("sale-cancel-edit").addEventListener("click", resetSaleForm);

/** Carrega um registro no formulário (para editar ou duplicar). */
function fillSaleForm(s) {
  $("sale-product-select").value = state.catalogo.some((p) => p.id === s.produtoId) ? s.produtoId : "";
  $("sale-rolo-select").value = state.estoque.some((r) => r.id === s.roloId) ? s.roloId : "";
  $("sale-status").value = s.status;
  $("sale-nome").value = s.nome || "";
  $("sale-cliente").value = s.cliente || "";
  $("sale-qtd").value = String(s.quantidade);
  $("sale-peso").value = String(num(s.peso));
  $("sale-horas").value = String(num(s.horas));
  $("sale-rolo").value = String(num(s.precoRolo));
  $("sale-perda").value = String(num(s.perdaPct));
  $("sale-watts").value = String(num(s.watts));
  $("sale-tarifa").value = String(num(s.tarifa));
  $("sale-deprec").value = String(num(s.deprecHora));
  $("sale-extras").value = String(num(s.extras));
  $("sale-maoobra").value = String(num(s.maoObra));
  $("sale-taxa").value = String(num(s.taxaPct));
  $("sale-margem").value = String(s.margemAlvo ?? state.config.margemAlvo);
  $("sale-preco").value = String(num(s.precoVenda));
  showError("sale-error", "");
  updatePreview();
  switchTab("vendas");
  $("sale-card").scrollIntoView({ behavior: "smooth", block: "start" });
}

function startEditSale(sale) {
  state.editingSaleId = sale.id;
  setSaleMode(sale);
  fillSaleForm(sale);
}

function duplicateSale(sale) {
  state.editingSaleId = null;
  setSaleMode(null);
  fillSaleForm(sale);
  toast("Registro copiado para o formulário. Ajuste e salve como um novo.");
}

/* ---------------------------------------------------------
   10. ESTOQUE — baixa automática por venda
   O rolo só é debitado se a venda tiver rolo selecionado e
   status diferente de "Orçamento". Editar, mudar o status ou
   excluir devolve/reaplica a diferença no mesmo lote (atômico).
   --------------------------------------------------------- */
function stockDeduction(sale) {
  return sale && sale.roloId && sale.status !== "orcamento" ? num(sale.gramasConsumidos) : 0;
}

/** Diferença de estoque por rolo ao trocar o estado antigo da venda pelo novo. */
function stockDeltas(oldSale, newSale) {
  const deltas = new Map();
  const add = (id, v) => {
    if (id) deltas.set(id, (deltas.get(id) || 0) + v);
  };
  if (oldSale) add(oldSale.roloId, stockDeduction(oldSale)); // devolve o que foi baixado
  if (newSale) add(newSale.roloId, -stockDeduction(newSale)); // baixa o novo consumo
  return deltas;
}

function applyStockDeltas(batch, deltas) {
  deltas.forEach((delta, roloId) => {
    if (Math.abs(delta) < 1e-9) return;
    if (!state.estoque.some((r) => r.id === roloId)) return; // rolo foi excluído
    batch.update(doc(db, COL_ESTOQUE, roloId), { restante: increment(delta) });
  });
}

/* ---------------------------------------------------------
   11. SALVAR / ATUALIZAR / EXCLUIR VENDAS
   --------------------------------------------------------- */
$("sale-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("sale-error", "");

  const user = auth.currentUser;
  if (!user) return showError("sale-error", "Sessão expirada. Faça login novamente.");

  const f = readSaleForm();
  if (!f.nome) return showError("sale-error", "Informe o nome do produto.");
  if (f.nome.length > 200) return showError("sale-error", "O nome do produto deve ter no máximo 200 caracteres.");
  if (!STATUS_LIST.includes(f.status)) return showError("sale-error", "Status inválido.");
  if (!Number.isInteger(f.quantidade) || f.quantidade < 1) {
    return showError("sale-error", "A quantidade deve ser um número inteiro de pelo menos 1.");
  }
  if (f.taxaPct < 0 || f.taxaPct > 100) return showError("sale-error", "A taxa deve estar entre 0 e 100%.");
  if (f.perdaPct < 0 || f.perdaPct > 100) return showError("sale-error", "A perda deve estar entre 0 e 100%.");
  const nonNegative = [f.peso, f.horas, f.precoRolo, f.watts, f.tarifa, f.deprecHora, f.extras, f.maoObra, f.margemAlvo, f.precoVenda];
  if (nonNegative.some((n) => n < 0)) return showError("sale-error", "Os valores não podem ser negativos.");

  const editing = state.editingSaleId ? state.vendas.find((v) => v.id === state.editingSaleId) : null;
  if (state.editingSaleId && !editing) {
    return showError("sale-error", "O registro em edição não existe mais. Clique em Limpar e tente de novo.");
  }

  const r = calcular(f);
  const payload = {
    uid: user.uid,
    produtoId: f.produtoId,
    roloId: f.roloId,
    nome: f.nome,
    cliente: f.cliente,
    status: f.status,
    quantidade: f.quantidade,
    peso: f.peso,
    horas: f.horas,
    precoRolo: f.precoRolo,
    perdaPct: f.perdaPct,
    watts: f.watts,
    tarifa: f.tarifa,
    deprecHora: f.deprecHora,
    extras: f.extras,
    maoObra: f.maoObra,
    taxaPct: f.taxaPct,
    margemAlvo: f.margemAlvo,
    precoVenda: f.precoVenda, // preço por unidade
    receita: r.receita,
    custoFilamento: r.custoFilamento,
    custoEnergia: r.custoEnergia,
    custoOutros: r.custoOutros,
    custoTaxa: r.custoTaxa,
    custoTotal: r.custoTotal,
    lucro: r.lucro,
    gramasConsumidos: r.gramasTotal,
    updatedAt: serverTimestamp(),
  };

  const btn = $("sale-submit");
  btn.disabled = true;
  try {
    const batch = writeBatch(db);
    const ref = editing ? doc(db, COL_VENDAS, editing.id) : doc(collection(db, COL_VENDAS));
    if (editing) batch.update(ref, payload);
    else batch.set(ref, { ...payload, createdAt: serverTimestamp() });

    const next = { roloId: f.roloId, status: f.status, gramasConsumidos: r.gramasTotal };
    applyStockDeltas(batch, stockDeltas(editing, next));

    await batch.commit();
    toast(editing ? "Registro atualizado!" : "Venda registrada com sucesso!");
    resetSaleForm();
  } catch (err) {
    showError("sale-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

async function updateSaleStatus(sale, status) {
  if (!STATUS_LIST.includes(status)) return;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, COL_VENDAS, sale.id), { status, updatedAt: serverTimestamp() });
    applyStockDeltas(batch, stockDeltas(sale, { ...sale, status }));
    await batch.commit();
    toast(`Status alterado para "${STATUS_LABEL[status]}".`);
  } catch (err) {
    toast(`Erro ao alterar status: ${err.code || err.message}`, true);
    renderVendas(); // desfaz a mudança visual do select
  }
}

async function deleteSale(sale) {
  if (!window.confirm(`Excluir o registro "${sale.nome}"? Essa ação não pode ser desfeita.`)) return;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, COL_VENDAS, sale.id));
    applyStockDeltas(batch, stockDeltas(sale, null)); // devolve o filamento ao estoque
    await batch.commit();
    if (state.editingSaleId === sale.id) resetSaleForm();
    toast("Registro excluído.");
  } catch (err) {
    toast(`Erro ao excluir: ${err.code || err.message}`, true);
  }
}

/* ---------------------------------------------------------
   12. FILTROS, KPIs, TABELA E PAGINAÇÃO
   --------------------------------------------------------- */
function parseDateInput(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Intervalo [início, fim] em milissegundos para o período escolhido. */
function periodRange(periodo) {
  const now = new Date();
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  switch (periodo) {
    case "mes":
      return [startMonth, Infinity];
    case "30d":
      return [Date.now() - 30 * 864e5, Infinity];
    case "mes_passado":
      return [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), startMonth - 1];
    case "ano":
      return [new Date(now.getFullYear(), 0, 1).getTime(), Infinity];
    case "custom": {
      const de = parseDateInput($("flt-de").value);
      const ate = parseDateInput($("flt-ate").value);
      return [
        de ? de.getTime() : -Infinity,
        ate ? new Date(ate.getFullYear(), ate.getMonth(), ate.getDate() + 1).getTime() - 1 : Infinity,
      ];
    }
    default:
      return [-Infinity, Infinity];
  }
}

function getFilteredVendas() {
  const [from, to] = periodRange($("flt-periodo").value);
  const status = $("flt-status").value;
  const term = $("flt-busca").value.trim().toLowerCase();
  return state.vendas.filter((v) => {
    if (v._ms < from || v._ms > to) return false;
    if (status && v.status !== status) return false;
    if (term && !`${v.nome} ${v.cliente}`.toLowerCase().includes(term)) return false;
    return true;
  });
}

function onFilterChange() {
  state.page = 1;
  renderVendas();
}

$("flt-periodo").addEventListener("change", () => {
  $("flt-custom").hidden = $("flt-periodo").value !== "custom";
  onFilterChange();
});
["flt-de", "flt-ate", "flt-status"].forEach((id) => $(id).addEventListener("change", onFilterChange));
$("flt-busca").addEventListener("input", onFilterChange);

$("flt-clear").addEventListener("click", () => {
  $("flt-periodo").value = "todos";
  $("flt-custom").hidden = true;
  $("flt-de").value = "";
  $("flt-ate").value = "";
  $("flt-status").value = "";
  $("flt-busca").value = "";
  onFilterChange();
});

$("page-size").addEventListener("change", onFilterChange);
$("page-prev").addEventListener("click", () => {
  state.page = Math.max(1, state.page - 1);
  renderVendas();
});
$("page-next").addEventListener("click", () => {
  state.page += 1;
  renderVendas();
});

/** Renderiza KPIs, gráficos e tabela de histórico. */
function renderVendas() {
  const list = getFilteredVendas();
  renderKpis(list);
  renderCharts(list);
  renderTable(list);
}

function renderKpis(list) {
  // Orçamentos ainda não são venda: ficam fora dos indicadores
  const efetivas = list.filter((v) => v.status !== "orcamento");

  const faturamento = efetivas.reduce((s, v) => s + num(v.receita), 0);
  const custo = efetivas.reduce((s, v) => s + num(v.custoTotal), 0);
  const lucro = faturamento - custo;

  const comReceita = efetivas.filter((v) => num(v.receita) > 0);
  const margemMedia = comReceita.length
    ? comReceita.reduce((s, v) => s + ((v.receita - v.custoTotal) / v.receita) * 100, 0) / comReceita.length
    : 0;

  const aReceber = efetivas
    .filter((v) => v.status === "producao" || v.status === "entregue")
    .reduce((s, v) => s + num(v.receita), 0);

  $("kpi-faturamento").textContent = fmtMoney(faturamento);
  $("kpi-custo").textContent = fmtMoney(custo);
  $("kpi-lucro").textContent = fmtMoney(lucro);
  $("kpi-lucro").className = `kpi-value ${lucro >= 0 ? "profit-pos" : "profit-neg"}`;
  $("kpi-margem").textContent = fmtPct(margemMedia);
  $("kpi-margem").className = `kpi-value ${margemMedia >= 0 ? "profit-pos" : "profit-neg"}`;
  $("kpi-receber").textContent = fmtMoney(aReceber);
}

function statusSelectHtml(sale) {
  const opts = STATUS_LIST.map(
    (s) => `<option value="${s}"${s === sale.status ? " selected" : ""}>${STATUS_LABEL[s]}</option>`
  ).join("");
  return `<select class="status-select st-${sale.status}" data-action="status" data-id="${esc(sale.id)}" aria-label="Status">${opts}</select>`;
}

function renderTable(list) {
  const size = Number($("page-size").value) || 10;
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  state.page = Math.min(Math.max(1, state.page), totalPages);

  const start = (state.page - 1) * size;
  const pageItems = list.slice(start, start + size);

  $("sales-empty").hidden = list.length > 0;
  $("sales-body").innerHTML = pageItems
    .map((v) => {
      const lucroVenda = num(v.receita) - num(v.custoTotal);
      const extrasTaxas = num(v.custoOutros) + num(v.custoTaxa);
      const qtd = v.quantidade > 1 ? ` <span class="muted small">×${fmtNum(v.quantidade, 0)}</span>` : "";
      const cliente = v.cliente ? `<div class="muted small">${esc(v.cliente)}</div>` : "";
      return `
        <tr>
          <td>${esc(fmtDateTime(v._ms))}</td>
          <td class="name">${esc(v.nome)}${qtd}${cliente}</td>
          <td>${statusSelectHtml(v)}</td>
          <td class="num">${fmtMoney(v.custoFilamento)}</td>
          <td class="num">${fmtMoney(v.custoEnergia)}</td>
          <td class="num">${fmtMoney(extrasTaxas)}</td>
          <td class="num">${fmtMoney(v.custoTotal)}</td>
          <td class="num">${fmtMoney(v.receita)}</td>
          <td class="num ${lucroVenda >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroVenda)}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm" data-action="edit-sale" data-id="${esc(v.id)}">Editar</button>
              <button class="btn btn-ghost btn-sm" data-action="dup-sale" data-id="${esc(v.id)}">Duplicar</button>
              <button class="btn btn-secondary btn-sm" data-action="pdf-sale" data-id="${esc(v.id)}">${v.status === "orcamento" ? "Orçamento PDF" : "Recibo PDF"}</button>
              <button class="btn btn-danger btn-sm" data-action="delete-sale" data-id="${esc(v.id)}">Excluir</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");

  $("page-info").textContent = list.length
    ? `Mostrando ${start + 1}–${start + pageItems.length} de ${list.length} · Página ${state.page} de ${totalPages}`
    : "0 registros";
  $("page-prev").disabled = state.page <= 1;
  $("page-next").disabled = state.page >= totalPages;
}

$("sales-body").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const sale = state.vendas.find((v) => v.id === btn.dataset.id);
  if (!sale) return;

  switch (btn.dataset.action) {
    case "edit-sale": startEditSale(sale); break;
    case "dup-sale": duplicateSale(sale); break;
    case "pdf-sale": gerarPdf(sale); break;
    case "delete-sale": await deleteSale(sale); break;
  }
});

$("sales-body").addEventListener("change", async (e) => {
  const sel = e.target.closest("select[data-action='status']");
  if (!sel) return;
  const sale = state.vendas.find((v) => v.id === sel.dataset.id);
  if (sale && sale.status !== sel.value) await updateSaleStatus(sale, sel.value);
});

/* ---------------------------------------------------------
   13. GRÁFICOS (Chart.js via CDN)
   --------------------------------------------------------- */
let monthlyChart = null;
let productsChart = null;

function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const get = (name) => cs.getPropertyValue(name).trim();
  return {
    primary: get("--primary"),
    success: get("--success"),
    danger: get("--danger"),
    muted: get("--muted"),
    border: get("--border"),
    text: get("--text"),
  };
}

const compactMoney = (v) => `R$ ${num(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

function renderCharts(list) {
  if (!window.Chart) return; // CDN indisponível (offline na 1ª visita): o restante do app segue funcionando
  const c = themeColors();
  const efetivas = list.filter((v) => v.status !== "orcamento");

  window.Chart.defaults.color = c.muted;
  window.Chart.defaults.borderColor = c.border;
  window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;

  /* ---- Faturamento e lucro por mês (últimos 12 meses com dados) ---- */
  const months = new Map();
  efetivas.forEach((v) => {
    const d = new Date(v._ms);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const acc = months.get(key) || { fat: 0, luc: 0 };
    acc.fat += num(v.receita);
    acc.luc += num(v.receita) - num(v.custoTotal);
    months.set(key, acc);
  });
  const keys = [...months.keys()].sort().slice(-12);
  const labels = keys.map((k) => {
    const [y, m] = k.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
  });

  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new window.Chart($("chart-monthly"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Faturamento", data: keys.map((k) => round2(months.get(k).fat)), backgroundColor: c.primary, borderRadius: 6 },
        { label: "Lucro", data: keys.map((k) => round2(months.get(k).luc)), backgroundColor: c.success, borderRadius: 6 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { labels: { color: c.text } },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${fmtMoney(ctx.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: c.muted } },
        y: { beginAtZero: true, ticks: { color: c.muted, callback: compactMoney } },
      },
    },
  });

  /* ---- Lucro por produto (top 8) ---- */
  const byProduct = new Map();
  efetivas.forEach((v) => {
    const key = (v.nome || "—").trim();
    byProduct.set(key, (byProduct.get(key) || 0) + (num(v.receita) - num(v.custoTotal)));
  });
  const top = [...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  if (productsChart) productsChart.destroy();
  productsChart = new window.Chart($("chart-products"), {
    type: "bar",
    data: {
      labels: top.map(([name]) => (name.length > 24 ? `${name.slice(0, 23)}…` : name)),
      datasets: [
        {
          label: "Lucro",
          data: top.map(([, v]) => round2(v)),
          backgroundColor: top.map(([, v]) => (v >= 0 ? c.success : c.danger)),
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => `Lucro: ${fmtMoney(ctx.parsed.x)}` } },
      },
      scales: {
        x: { ticks: { color: c.muted, callback: compactMoney } },
        y: { grid: { display: false }, ticks: { color: c.text } },
      },
    },
  });
}

/* ---------------------------------------------------------
   14. EXPORTAR CSV (gerado no navegador)
   Respeita os filtros atuais. Separador ";" e vírgula decimal
   para abrir direto no Excel em português, com BOM UTF-8.
   --------------------------------------------------------- */
function csvText(value) {
  let t = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // evita injeção de fórmulas em planilhas
  return `"${t.replace(/"/g, '""')}"`;
}
const csvNum = (v) => String(round2(v)).replace(".", ",");

function exportCsv() {
  const list = getFilteredVendas();
  if (!list.length) return toast("Não há registros para exportar com os filtros atuais.", true);

  const header = [
    "Data", "Produto", "Cliente", "Status", "Quantidade", "Peso por un. (g)", "Tempo por un. (h)",
    "Filamento consumido (g)", "Custo filamento", "Custo energia", "Depreciação/extras/mão de obra",
    "Taxa", "Custo total", "Preço unitário", "Receita", "Lucro líquido", "Margem (%)",
  ];

  const rows = list.map((v) => {
    const lucro = num(v.receita) - num(v.custoTotal);
    const margem = num(v.receita) > 0 ? (lucro / v.receita) * 100 : 0;
    return [
      csvText(fmtDateTime(v._ms)),
      csvText(v.nome),
      csvText(v.cliente),
      csvText(STATUS_LABEL[v.status]),
      csvNum(v.quantidade),
      csvNum(v.peso),
      csvNum(v.horas),
      csvNum(v.gramasConsumidos),
      csvNum(v.custoFilamento),
      csvNum(v.custoEnergia),
      csvNum(v.custoOutros),
      csvNum(v.custoTaxa),
      csvNum(v.custoTotal),
      csvNum(v.precoVenda),
      csvNum(v.receita),
      csvNum(lucro),
      csvNum(margem),
    ].join(";");
  });

  const content = "\uFEFF" + [header.map(csvText).join(";"), ...rows].join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  a.href = url;
  a.download = `gestao3d-vendas-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${list.length} registro(s) exportado(s).`);
}

$("export-csv-btn").addEventListener("click", exportCsv);

/* ---------------------------------------------------------
   15. PDF DE RECIBO / ORÇAMENTO (jsPDF via CDN)
   O documento mostra apenas dados para o cliente: nunca
   exibe custos nem lucro.
   --------------------------------------------------------- */

/** Remove caracteres fora do Latin-1 (fontes padrão do jsPDF não os suportam). */
const pdfSafe = (s) => String(s ?? "").replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, "").trim();

function gerarPdf(sale) {
  const lib = window.jspdf;
  if (!lib || !lib.jsPDF) {
    toast("Biblioteca de PDF indisponível. Verifique a conexão e recarregue a página.", true);
    return;
  }

  const pdf = new lib.jsPDF({ unit: "mm", format: "a4" });
  const W = 210, M = 16, R = W - M;
  const cfg = state.config;
  const negocio = pdfSafe(cfg.nome) || "Gestão 3D";
  const contato = pdfSafe(cfg.contato);
  const validade = Math.max(1, Math.round(num(cfg.validadeDias)) || 7);

  const isQuote = sale.status === "orcamento";
  const isPaid = sale.status === "pago";
  const titulo = isQuote ? "ORÇAMENTO" : isPaid ? "RECIBO" : "COMPROVANTE DE PEDIDO";
  const slug = isQuote ? "orcamento" : isPaid ? "recibo" : "pedido";
  const numero = String(sale.id).slice(0, 6).toUpperCase();
  const money = (v) => fmtMoney(v).replace(/\u00a0/g, " ");
  const validoAte = sale._ms + validade * 864e5;

  /* Faixa do cabeçalho */
  pdf.setFillColor(15, 17, 23);
  pdf.rect(0, 0, W, 38, "F");
  pdf.setFillColor(108, 140, 255);
  pdf.rect(0, 38, W, 1.5, "F");

  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(20);
  pdf.text(pdf.splitTextToSize(negocio, 100)[0], M, 17);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(200, 205, 220);
  if (contato) pdf.text(pdf.splitTextToSize(contato, 100).slice(0, 2), M, 25);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.text(titulo, R, 17, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(200, 205, 220);
  pdf.text(`Nº ${numero}`, R, 25, { align: "right" });

  /* Dados do documento */
  let y = 54;
  pdf.setTextColor(40, 40, 40);
  const info = (label, value) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(label, M, y);
    pdf.setFont("helvetica", "normal");
    const lines = pdf.splitTextToSize(value, R - (M + 38));
    pdf.text(lines, M + 38, y);
    y += Math.max(1, lines.length) * 5 + 2;
  };
  info("Data de emissão:", fmtDate(sale._ms));
  info("Cliente:", pdfSafe(sale.cliente) || "-");
  if (isQuote) info("Válido até:", fmtDate(validoAte));
  else info("Situação:", isPaid ? "Pago" : `${STATUS_LABEL[sale.status]} - pagamento pendente`);

  /* Tabela de itens */
  y += 6;
  const cQtd = 124, cUnit = 160, cTot = R - 3;
  pdf.setFillColor(240, 242, 247);
  pdf.rect(M, y, R - M, 9, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9.5);
  pdf.setTextColor(60, 60, 60);
  pdf.text("Descrição", M + 3, y + 6);
  pdf.text("Qtd", cQtd, y + 6, { align: "center" });
  pdf.text("Valor unit.", cUnit, y + 6, { align: "right" });
  pdf.text("Total", cTot, y + 6, { align: "right" });
  y += 9;

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(40, 40, 40);
  const desc = pdf.splitTextToSize(pdfSafe(sale.nome) || "Item", 92);
  const rowH = Math.max(10, desc.length * 5 + 5);
  pdf.text(desc, M + 3, y + 6.5);
  pdf.text(String(sale.quantidade), cQtd, y + 6.5, { align: "center" });
  pdf.text(money(sale.precoVenda), cUnit, y + 6.5, { align: "right" });
  pdf.text(money(sale.receita), cTot, y + 6.5, { align: "right" });
  y += rowH;
  pdf.setDrawColor(220, 223, 230);
  pdf.line(M, y, R, y);

  /* Total */
  y += 10;
  pdf.setFillColor(15, 17, 23);
  pdf.roundedRect(R - 70, y, 70, 14, 2, 2, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.text("TOTAL", R - 65, y + 9);
  pdf.setFontSize(13);
  pdf.text(money(sale.receita), R - 5, y + 9.2, { align: "right" });

  /* Observação final */
  y += 28;
  pdf.setTextColor(110, 110, 110);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  const nota = isQuote
    ? `Orçamento válido por ${validade} dia(s), até ${fmtDate(validoAte)}. Após esse prazo, os valores podem ser reajustados.`
    : isPaid
      ? "Recebemos o valor acima. Obrigado pela preferência!"
      : "Pagamento pendente. Obrigado pela preferência!";
  pdf.text(pdf.splitTextToSize(nota, R - M), M, y);

  pdf.save(`${slug}-${numero}.pdf`);
}

/* ---------------------------------------------------------
   16. ABA CATÁLOGO
   --------------------------------------------------------- */
function resetCatalogForm() {
  state.editingProductId = null;
  $("catalog-form").reset();
  $("cat-form-title").textContent = "Novo produto";
  $("cat-submit").textContent = "Salvar no catálogo";
  $("cat-cancel").hidden = true;
  showError("catalog-error", "");
}

$("cat-cancel").addEventListener("click", resetCatalogForm);

function startEditProduct(p) {
  state.editingProductId = p.id;
  $("cat-nome").value = p.nome || "";
  $("cat-material").value = p.material || "";
  $("cat-peso").value = String(num(p.peso));
  $("cat-horas").value = String(num(p.horas));
  $("cat-preco").value = String(num(p.precoSugerido));
  $("cat-imagem").value = p.imagem || "";
  $("cat-descricao").value = p.descricao || "";
  $("cat-form-title").textContent = "Editar produto";
  $("cat-submit").textContent = "Salvar alterações";
  $("cat-cancel").hidden = false;
  showError("catalog-error", "");
  $("catalog-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Cadastra ou atualiza um produto do catálogo. */
$("catalog-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("catalog-error", "");

  const user = auth.currentUser;
  if (!user) return showError("catalog-error", "Sessão expirada. Faça login novamente.");

  const nome = $("cat-nome").value.trim();
  const material = $("cat-material").value.trim();
  const peso = readNum("cat-peso");
  const horas = readNum("cat-horas");
  const precoSugeridoProd = readNum("cat-preco");
  const imagem = $("cat-imagem").value.trim();
  const descricao = $("cat-descricao").value.trim();

  if (!nome) return showError("catalog-error", "Informe o nome do modelo.");
  if (nome.length > 200) return showError("catalog-error", "O nome deve ter no máximo 200 caracteres.");
  if (!material) return showError("catalog-error", "Informe o material/categoria.");
  if (peso < 0 || horas < 0 || precoSugeridoProd < 0) return showError("catalog-error", "Os valores não podem ser negativos.");
  if (imagem && !safeImageUrl(imagem)) return showError("catalog-error", "A URL da imagem deve começar com http:// ou https://.");

  const data = {
    uid: user.uid,
    nome,
    material,
    peso,
    horas,
    precoSugerido: precoSugeridoProd,
    imagem: safeImageUrl(imagem),
    descricao,
  };

  const btn = $("cat-submit");
  btn.disabled = true;
  try {
    if (state.editingProductId) {
      await updateDoc(doc(db, COL_CATALOGO, state.editingProductId), { ...data, updatedAt: serverTimestamp() });
      toast("Produto atualizado!");
    } else {
      await addDoc(collection(db, COL_CATALOGO), { ...data, createdAt: serverTimestamp() });
      toast("Produto adicionado ao catálogo!");
    }
    resetCatalogForm();
  } catch (err) {
    showError("catalog-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

/** Link wa.me com mensagem pronta para pedir o produto. Retorna "" se o WhatsApp não estiver configurado. */
function whatsappLink(p) {
  const phone = state.config.whatsapp;
  if (!phone) return "";
  const negocio = state.config.nome ? ` da ${state.config.nome}` : "";
  const linhas = [
    `Olá! Vi o catálogo${negocio} e quero fazer um pedido:`,
    "",
    `• Produto: ${p.nome}`,
    p.material ? `• Material: ${p.material}` : null,
    `• Valor: ${fmtMoney(p.precoSugerido).replace(/\u00a0/g, " ")}`,
    "• Quantidade: 1",
  ].filter((l) => l !== null);
  return `https://wa.me/${phone}?text=${encodeURIComponent(linhas.join("\n"))}`;
}

/** Renderiza a grade. Custo base e lucro estimado usam os padrões salvos em Configurações. */
function renderCatalogo() {
  $("catalog-empty").hidden = state.catalogo.length > 0;
  const c = state.config;

  $("catalog-grid").innerHTML = state.catalogo
    .map((p) => {
      const peso = num(p.peso);
      const horas = num(p.horas);
      const preco = num(p.precoSugerido);
      const custoBase =
        ((peso * (1 + num(c.perdaPct) / 100)) / 1000) * num(c.precoRolo) +
        (num(c.watts) / 1000) * horas * num(c.tarifa) +
        num(c.deprecHora) * horas +
        num(c.extras) +
        num(c.maoObra);
      const lucroEst = preco - custoBase - preco * (num(c.taxaPct) / 100);
      const img = safeImageUrl(p.imagem) || PLACEHOLDER_IMG;
      const waHref = whatsappLink(p);
      return `
        <article class="product-card">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy" referrerpolicy="no-referrer" />
            <span class="tag">${esc(p.material || "—")}</span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${esc(p.nome)}</h3>
            <p class="product-desc">${esc(p.descricao || "")}</p>
            <div class="product-price">${fmtMoney(preco)}</div>

            <div class="metrics">
              <div><span>Peso</span><strong>${fmtNum(peso)} g</strong></div>
              <div><span>Tempo</span><strong>${fmtNum(horas)} h</strong></div>
              <div><span>Custo base est.</span><strong>${fmtMoney(custoBase)}</strong></div>
              <div><span>Lucro est.</span><strong class="${lucroEst >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroEst)}</strong></div>
            </div>

            <div class="product-actions">
              <button class="btn btn-primary btn-sm" data-action="sell" data-id="${esc(p.id)}">Vender</button>
              <button class="btn btn-secondary btn-sm" data-action="edit-product" data-id="${esc(p.id)}">Editar</button>
              <button class="btn btn-danger btn-sm" data-action="delete-product" data-id="${esc(p.id)}">Excluir</button>
            </div>
            ${
              waHref
                ? `<div class="product-order"><a class="btn btn-whatsapp" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">💬 Pedir pelo WhatsApp</a></div>`
                : ""
            }
          </div>
        </article>`;
    })
    .join("");
}

// Fallback automático quando a imagem falha ao carregar (o evento 'error' não propaga → captura)
$("catalog-grid").addEventListener(
  "error",
  (e) => {
    const el = e.target;
    if (el.tagName === "IMG" && el.src !== PLACEHOLDER_IMG) el.src = PLACEHOLDER_IMG;
  },
  true
);

$("catalog-grid").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const produto = state.catalogo.find((p) => p.id === btn.dataset.id);
  if (!produto) return;

  if (btn.dataset.action === "sell") {
    fillSaleFromProduct(produto);
    switchTab("vendas");
    $("sale-card").scrollIntoView({ behavior: "smooth", block: "start" });
    toast(`"${produto.nome}" carregado no formulário de venda.`);
  }

  if (btn.dataset.action === "edit-product") startEditProduct(produto);

  if (btn.dataset.action === "delete-product") {
    if (!window.confirm(`Excluir "${produto.nome}" do catálogo?`)) return;
    try {
      await deleteDoc(doc(db, COL_CATALOGO, produto.id));
      if (state.editingProductId === produto.id) resetCatalogForm();
      toast("Produto removido do catálogo.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.code || err.message}`, true);
    }
  }
});

/** Modo Vitrine: oculta cadastro, métricas internas e ações (via classe no <body>). */
$("vitrine-btn").addEventListener("click", () => {
  const ativo = document.body.classList.toggle("vitrine");
  const btn = $("vitrine-btn");
  btn.setAttribute("aria-pressed", String(ativo));
  btn.textContent = ativo ? "✖ Sair do Modo Vitrine" : "🖼️ Modo Vitrine";
});

/* ---------------------------------------------------------
   17. ABA ESTOQUE DE FILAMENTO
   --------------------------------------------------------- */
function resetStockForm() {
  state.editingStockId = null;
  $("stock-form").reset();
  $("stk-form-title").textContent = "Novo rolo";
  $("stk-submit").textContent = "Salvar rolo";
  $("stk-cancel").hidden = true;
  showError("stock-error", "");
}

$("stk-cancel").addEventListener("click", resetStockForm);

function startEditStock(r) {
  state.editingStockId = r.id;
  $("stk-nome").value = r.nome || "";
  $("stk-material").value = r.material || "";
  $("stk-peso").value = String(r.pesoInicial);
  $("stk-preco").value = String(r.preco);
  $("stk-restante").value = String(r.restante);
  $("stk-form-title").textContent = "Editar rolo";
  $("stk-submit").textContent = "Salvar alterações";
  $("stk-cancel").hidden = false;
  showError("stock-error", "");
  $("stock-form").scrollIntoView({ behavior: "smooth", block: "center" });
}

$("stock-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("stock-error", "");

  const user = auth.currentUser;
  if (!user) return showError("stock-error", "Sessão expirada. Faça login novamente.");

  const nome = $("stk-nome").value.trim();
  const material = $("stk-material").value.trim();
  const pesoInicial = readNum("stk-peso");
  const preco = readNum("stk-preco");
  const restanteRaw = $("stk-restante").value.trim();
  const restante = restanteRaw === "" ? pesoInicial : readNum("stk-restante");

  if (!nome) return showError("stock-error", "Informe o nome/cor do rolo.");
  if (nome.length > 200) return showError("stock-error", "O nome deve ter no máximo 200 caracteres.");
  if (!material) return showError("stock-error", "Informe o material.");
  if (pesoInicial <= 0) return showError("stock-error", "O peso inicial deve ser maior que zero.");
  if (preco < 0 || restante < 0) return showError("stock-error", "Os valores não podem ser negativos.");

  const data = { uid: user.uid, nome, material, pesoInicial, preco, restante };

  const btn = $("stk-submit");
  btn.disabled = true;
  try {
    if (state.editingStockId) {
      await updateDoc(doc(db, COL_ESTOQUE, state.editingStockId), { ...data, updatedAt: serverTimestamp() });
      toast("Rolo atualizado!");
    } else {
      await addDoc(collection(db, COL_ESTOQUE), { ...data, createdAt: serverTimestamp() });
      toast("Rolo adicionado ao estoque!");
    }
    resetStockForm();
  } catch (err) {
    showError("stock-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

function renderEstoque() {
  $("stock-empty").hidden = state.estoque.length > 0;

  $("stock-grid").innerHTML = state.estoque
    .map((r) => {
      const pct = r.pesoInicial > 0 ? Math.max(0, Math.min(100, (r.restante / r.pesoInicial) * 100)) : 0;
      const low = r.restante <= r.pesoInicial * 0.2;
      const porKg = r.pesoInicial > 0 ? (r.preco / r.pesoInicial) * 1000 : 0;
      return `
        <article class="stock-card${low ? " low" : ""}">
          <div class="stock-head">
            <h3>${esc(r.nome)}</h3>
            <span class="pill">${esc(r.material || "—")}</span>
          </div>
          <div class="bar" role="img" aria-label="${fmtNum(pct, 0)}% restante"><i style="width:${pct.toFixed(1)}%"></i></div>
          <div class="stock-meta">
            <span><strong class="${r.restante < 0 ? "profit-neg" : ""}">${fmtNum(r.restante)} g</strong> de ${fmtNum(r.pesoInicial)} g</span>
            <span class="muted">${fmtMoney(porKg)}/kg</span>
          </div>
          ${low ? `<div class="small" style="color: var(--warning)">⚠ Estoque baixo</div>` : ""}
          <div class="stock-actions">
            <button class="btn btn-secondary btn-sm" data-action="edit-stock" data-id="${esc(r.id)}">Editar</button>
            <button class="btn btn-danger btn-sm" data-action="delete-stock" data-id="${esc(r.id)}">Excluir</button>
          </div>
        </article>`;
    })
    .join("");
}

$("stock-grid").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const rolo = state.estoque.find((r) => r.id === btn.dataset.id);
  if (!rolo) return;

  if (btn.dataset.action === "edit-stock") startEditStock(rolo);

  if (btn.dataset.action === "delete-stock") {
    if (!window.confirm(`Excluir o rolo "${rolo.nome}" do estoque? As vendas já registradas continuam salvas.`)) return;
    try {
      await deleteDoc(doc(db, COL_ESTOQUE, rolo.id));
      if (state.editingStockId === rolo.id) resetStockForm();
      toast("Rolo removido do estoque.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.code || err.message}`, true);
    }
  }
});

/* ---------------------------------------------------------
   18. PWA — service worker e botão "Instalar app"
   --------------------------------------------------------- */
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" || location.hostname === "localhost";
  if (!secure) return;
  navigator.serviceWorker.register("sw.js").catch(() => {
    /* sem service worker o app continua funcionando normalmente */
  });
}

if (document.readyState === "complete") registerServiceWorker();
else window.addEventListener("load", registerServiceWorker);

let deferredInstallPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  $("install-btn").hidden = false;
});

$("install-btn").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try {
    await deferredInstallPrompt.userChoice;
  } finally {
    deferredInstallPrompt = null;
    $("install-btn").hidden = true;
  }
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  $("install-btn").hidden = true;
  toast("App instalado!");
});

/* ---------------------------------------------------------
   19. INICIALIZAÇÃO
   --------------------------------------------------------- */
updatePreview();
