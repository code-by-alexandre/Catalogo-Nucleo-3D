import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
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
  getDocs,
  getDoc,
  serverTimestamp,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCw8KSWMgLOIbQF7Zpm5exa1Y5lRDy9Rhs",
  authDomain: "gerenciamento-de-vendas-3d.firebaseapp.com",
  projectId: "gerenciamento-de-vendas-3d",
  storageBucket: "gerenciamento-de-vendas-3d.firebasestorage.app",
  messagingSenderId: "213141621351",
  appId: "1:213141621351:web:c421198e9447a807aaa2c2",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const COL_VENDAS = "vendas_3d";
const COL_CATALOGO = "catalogo_3d";
const COL_ESTOQUE = "estoque_3d";
const COL_CONFIG = "config_3d";
const COL_PEDIDOS = "pedidos_solicitacoes";
const COL_STATUS = "encomendas_status";
const DOC_VITRINE_PUBLICA = doc(db, "config_publica", "nucleo3d");
const DOC_METRICAS_PUBLICAS = doc(db, "metricas_publicas", "resumo");
const VISIT_SESSION_KEY = "nucleo3d_visit_counted_v2";

// Regra fixa e não alterável: horas * R$ 1,50
const ENERGIA_POR_HORA = 1.5;

const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fmtMoney = (v) => brl.format(num(v));
const fmtPct = (v) => `${num(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const fmtNum = (v, max = 2) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: max });
const fmtDateTime = (ms) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const round2 = (v) => Math.round(num(v) * 100) / 100;
const readNum = (id) => {
  const n = parseFloat(String($(id)?.value ?? "").trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const FALLBACK_SVG =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><rect width="600" height="600" fill="#1e222d"/><polygon points="300,130 450,215 450,385 300,470 150,385 150,215" fill="none" stroke="#6c8cff" stroke-width="14"/><circle cx="300" cy="300" r="56" fill="#6c8cff" opacity="0.25"/><text x="300" y="540" fill="#8b92a5" font-family="system-ui,sans-serif" font-size="28" text-anchor="middle">Núcleo 3D</text></svg>'
  );
const PLACEHOLDER_IMG = "./store-logo.png";

// WhatsApp oficial da loja (o mesmo da bio do Instagram). O número antigo
// abaixo ficou salvo na configuração e mandava os pedidos para o lugar errado.
const WHATSAPP_LOJA = "5583993182508";
const WHATSAPP_ANTIGO = "5583991292508";

function resolveImageUrl(u) {
  const raw = String(u || "").trim();
  if (!raw) return PLACEHOLDER_IMG;
  if (raw.startsWith("data:image/")) return raw;
  if (raw.startsWith("./") || raw.startsWith("../") || !raw.includes("://")) {
    return raw.replace(/^\/+/, "./");
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : PLACEHOLDER_IMG;
  } catch {
    return PLACEHOLDER_IMG;
  }
}

function normalizeWhatsapp(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  let digits = text.replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  if (!text.startsWith("+") && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

// Número que recebe os pedidos do catálogo: usa o configurado, mas corrige
// o número antigo e garante o oficial se a configuração estiver vazia.
function whatsappLoja() {
  const phone = normalizeWhatsapp(state.config.whatsapp);
  if (!phone || phone === WHATSAPP_ANTIGO) return WHATSAPP_LOJA;
  return phone;
}

function toast(msg, isError = false) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 3800);
}
function showError(id, msg) {
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

function calcular({ peso, precoRolo, perdaPct, horas, deprecHora, extras, maoObra, taxaPct, precoVenda, quantidade }) {
  const q = Math.max(1, quantidade || 1);
  const gramasUn = peso * (1 + perdaPct / 100);
  const filamentoUn = (gramasUn / 1000) * precoRolo;
  const energiaUn = horas * ENERGIA_POR_HORA;
  const outrosUn = deprecHora * horas + extras + maoObra;
  const taxaUn = precoVenda * (taxaPct / 100);
  const baseUn = filamentoUn + energiaUn + outrosUn;

  const custoFilamento = filamentoUn * q;
  const custoEnergia = energiaUn * q;
  const custoOutros = outrosUn * q;
  const custoTaxa = taxaUn * q;
  const custoTotal = custoFilamento + custoEnergia + custoOutros + custoTaxa;
  const receita = precoVenda * q;
  const lucro = receita - custoTotal;
  const margem = receita > 0 ? (lucro / receita) * 100 : 0;
  return { baseUn, custoFilamento, custoEnergia, custoOutros, custoTaxa, custoTotal, receita, lucro, margem, gramasTotal: gramasUn * q };
}
function precoSugerido(baseUn, taxaPct, margemAlvo) {
  const divisor = 1 - taxaPct / 100 - margemAlvo / 100;
  return divisor <= 0 ? null : baseUn / divisor;
}

const STATUS_LIST = ["orcamento", "producao", "entregue", "pago"];
const STATUS_LABEL = { orcamento: "Orçamento", producao: "Em produção", entregue: "Entregue", pago: "Pago" };

const DEFAULT_CONFIG = {
  nome: "Núcleo 3D",
  prazo: "3 a 7 dias úteis",
  instagram: "onucleo_3d",
  contato: "",
  whatsapp: WHATSAPP_LOJA,
  validadeDias: 7,
  precoRolo: 110,
  perdaPct: 5,
  deprecHora: 1.5,
  extras: 0,
  maoObra: 0,
  taxaPct: 0,
  margemAlvo: 40,
  desconto2Pct: 0,
  desconto3Pct: 0,
  avisoTexto: "",
  avisoData: "",
};

// Carrinho salvo no aparelho: leitura protegida. Se estiver corrompido ou
// fora do formato, começa vazio em vez de travar o site inteiro.
function carregarCarrinhoSalvo() {
  try {
    const bruto = JSON.parse(localStorage.getItem("nucleo3d_cart") || "[]");
    if (!Array.isArray(bruto)) return [];
    return bruto
      .filter((i) => i && typeof i === "object" && (i.id || i.chave) && Number.isFinite(Number(i.preco)))
      .map((i) => ({
        chave: String(i.chave || i.id),
        id: String(i.id || ""),
        nome: String(i.nome || "Peça 3D").slice(0, 120),
        preco: Math.max(0, Number(i.preco) || 0),
        qtd: Math.max(1, Math.min(999, Math.floor(Number(i.qtd)) || 1)),
        opcoes: i.opcoes && typeof i.opcoes === "object"
          ? { cor: String(i.opcoes.cor || ""), tamanho: String(i.opcoes.tamanho || ""), texto: String(i.opcoes.texto || ""), obs: String(i.opcoes.obs || "") }
          : null,
      }));
  } catch {
    return [];
  }
}

const state = {
  user: null,
  vendas: [],
  catalogo: [],
  estoque: [],
  config: { ...DEFAULT_CONFIG },
  cart: carregarCarrinhoSalvo(),
  unsubs: [],
  publicUnsub: null,
  editingSaleId: null,
  editingProductId: null,
  editingStockId: null,
  activeCategory: "TODAS",
  page: 1,
  lastSuggested: null,
  metricsDocSales: 0,
  catalogoCarregado: false,
  solicitacoes: [],
};

function totalGeralVendasCatalogo() {
  const somaItens = state.catalogo.reduce((acc, p) => acc + Math.max(0, Math.floor(num(p.vendidos))), 0);
  return Math.max(state.metricsDocSales, somaItens);
}

// Se o preço/nome mudou desde que o item entrou no carrinho, atualiza
// pelo catálogo atual (produto que saiu do catálogo fica como estava;
// a ADM confere divergências antes de liberar).
function sincronizarCarrinhoComCatalogo() {
  if (!state.cart.length || !state.catalogo.length) return;
  let mudou = false;
  state.cart = state.cart.map((i) => {
    const prod = state.catalogo.find((p) => p.id === i.id);
    if (!prod) return i;
    const preco = num(prod.precoSugerido);
    const nome = String(prod.nome || i.nome);
    if (preco !== i.preco || nome !== i.nome) mudou = true;
    return { ...i, preco, nome };
  });
  if (mudou) {
    try { localStorage.setItem("nucleo3d_cart", JSON.stringify(state.cart)); } catch {}
    renderCart();
  }
}

function startPublicListeners() {
  if (state.publicUnsub) state.publicUnsub();

  const unsubCat = onSnapshot(
    collection(db, COL_CATALOGO),
    (snap) => {
      state.catalogoCarregado = true;
      state.catalogo = snap.docs
        .map((d) => ({ ...d.data({ serverTimestamps: "estimate" }), id: d.id }))
        .filter((p) => p.publico !== false)
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      sincronizarCarrinhoComCatalogo();
      renderCategoryTabs();
      renderCatalogo();
      renderProductSelect();
      updatePublicSalesCounter();
    },
    (err) => {
      state.catalogoCarregado = true;
      console.error("Erro ao carregar catálogo público:", err);
      toast("Não foi possível carregar o catálogo público.", true);
      renderCatalogo();
    }
  );

  const unsubCfg = onSnapshot(
    DOC_VITRINE_PUBLICA,
    (snap) => {
      if (snap.exists() && !state.user) {
        state.config = { ...DEFAULT_CONFIG, ...snap.data() };
        applyStoreInfo();
        renderCatalogo();
        renderCart();
      }
    },
    () => applyStoreInfo()
  );

  state.publicUnsub = () => {
    unsubCat();
    unsubCfg();
  };
}

function updatePublicSalesCounter() {
  if ($("public-sales-count")) {
    $("public-sales-count").textContent = totalGeralVendasCatalogo().toLocaleString("pt-BR");
  }
}

function startPublicMetricsListener() {
  onSnapshot(
    DOC_METRICAS_PUBLICAS,
    (snap) => {
      const data = snap.data() || {};
      state.metricsDocSales = Math.max(0, Math.floor(num(data.vendasRealizadas)));
      updatePublicSalesCounter();
      if ($("public-visits-count")) $("public-visits-count").textContent = num(data.acessos).toLocaleString("pt-BR");
    },
    () => {
      updatePublicSalesCounter();
      if ($("public-visits-count")) $("public-visits-count").textContent = "0";
    }
  );
}

async function trackVisitOncePerSession() {
  if (sessionStorage.getItem(VISIT_SESSION_KEY)) return;
  sessionStorage.setItem(VISIT_SESSION_KEY, "1");
  try {
    await setDoc(DOC_METRICAS_PUBLICAS, { acessos: increment(1), atualizadoEm: serverTimestamp() }, { merge: true });
  } catch {}
}

// Feriados nacionais de data fixa (mês-dia). Móveis (Carnaval, Páscoa,
// Corpus Christi) e recessos da loja não entram: por isso é estimativa.
const FERIADOS_FIXOS = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);
function ehDiaUtil(d) {
  if (d.getDay() === 0 || d.getDay() === 6) return false;
  const chave = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return !FERIADOS_FIXOS.has(chave);
}
function somarDiasUteis(base, dias) {
  const d = new Date(base);
  let restam = dias;
  while (restam > 0) {
    d.setDate(d.getDate() + 1);
    if (ehDiaUtil(d)) restam -= 1;
  }
  return d;
}
function fmtDiaMes(d) {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function applyStoreInfo() {
  const prazo = state.config.prazo || "3 a 7 dias úteis";
  if ($("store-prazo-text")) $("store-prazo-text").textContent = prazo;
  if ($("cart-prazo")) $("cart-prazo").textContent = prazo;
  // Agenda de produção: datas reais a partir do prazo configurado (ex.: "3 a 7 dias úteis")
  const agenda = $("agenda-producao");
  if (agenda) {
    const nums = String(prazo).match(/\d+/g)?.map(Number) || [3, 7];
    const min = Math.max(1, nums[0] || 3);
    const max = Math.max(min, nums[1] || min);
    const hoje = new Date();
    agenda.textContent = `🟢 Agenda aberta · estimativa inicial: encomendas de hoje ficam prontas entre ${fmtDiaMes(somarDiasUteis(hoje, min))} e ${fmtDiaMes(somarDiasUteis(hoje, max))} (sem contar feriados móveis e a fila; confirmamos no WhatsApp)`;
  }
  // Aviso sazonal configurável na Área ADM (padrão: desligado)
  const aviso = $("aviso-sazonal");
  if (aviso) {
    const texto = String(state.config.avisoTexto || "").trim();
    const ate = String(state.config.avisoData || "").trim();
    const vigente = texto && (!ate || ate >= new Date().toISOString().slice(0, 10));
    aviso.hidden = !vigente;
    aviso.textContent = vigente ? texto : "";
  }
  renderCart();
}

// Login ADM
const AUTH_ERRORS = {
  "auth/invalid-email": "E-mail inválido.",
  "auth/missing-password": "Informe a senha.",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/user-not-found": "Usuário não encontrado no Firebase Authentication.",
  "auth/wrong-password": "Senha incorreta.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos.",
  "auth/unauthorized-domain": "Domínio não autorizado no Firebase Authentication.",
  "auth/invalid-api-key": "apiKey inválida no firebaseConfig.",
  "auth/network-request-failed": "Falha de conexão com a internet.",
};

const loginModal = $("login-modal");
$("open-login-btn")?.addEventListener("click", () => {
  showError("login-error", "");
  loginModal?.showModal();
});
$("close-login-btn")?.addEventListener("click", () => loginModal?.close());

$("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("login-error", "");
  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) return showError("login-error", "Preencha e-mail e senha.");

  const btn = $("login-btn");
  btn.disabled = true;
  btn.textContent = "Entrando…";
  try {
    await signInWithEmailAndPassword(auth, email, password);
    loginModal.close();
    $("login-password").value = "";
    toast("Login realizado com sucesso!");
  } catch (err) {
    console.error("Erro de login:", err);
    showError("login-error", AUTH_ERRORS[err.code] || `Erro ao entrar (${err.code || err.message}).`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar";
  }
});

$("logout-btn")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
    toast("Sessão encerrada.");
  } catch (err) {
    toast(`Erro ao sair: ${err.message}`, true);
  }
});

// O botão da Área ADM só aparece para quem abrir o catálogo com ?adm=1
// (fica salvo no aparelho). Cliente comum não vê a porta de entrada.
function admVisivel() {
  try {
    if (new URLSearchParams(location.search).has("adm") || location.hash === "#adm") {
      localStorage.setItem("nucleo3d_adm", "1");
    }
    return localStorage.getItem("nucleo3d_adm") === "1";
  } catch {
    return false;
  }
}

onAuthStateChanged(auth, (user) => {
  state.user = user;
  const isAdmin = Boolean(user);
  document.body.classList.toggle("public-mode", !isAdmin);
  document.querySelectorAll(".admin-only").forEach((el) => (el.hidden = !isAdmin));
  if ($("open-login-btn")) $("open-login-btn").hidden = isAdmin || !admVisivel();
  if ($("logout-btn")) $("logout-btn").hidden = !isAdmin;
  if ($("user-email")) {
    $("user-email").hidden = !isAdmin;
    $("user-email").textContent = user?.email || "";
  }

  if (isAdmin) startAdminListeners(user.uid);
  else {
    stopAdminListeners();
    switchTab("catalogo");
  }
  renderCatalogo();
});

function startAdminListeners(uid) {
  stopAdminListeners();
  const onErr = (nome) => (err) => toast(`Erro em ${nome}: ${err.code || err.message}`, true);

  state.unsubs.push(
    onSnapshot(query(collection(db, COL_VENDAS), where("uid", "==", uid)), (snap) => {
      state.vendas = snap.docs
        .map((d) => normalizeSale(d.id, d.data({ serverTimestamps: "estimate" })))
        .sort((a, b) => b._ms - a._ms);
      renderVendas();
    }, onErr("vendas")),
    onSnapshot(query(collection(db, COL_ESTOQUE), where("uid", "==", uid)), (snap) => {
      state.estoque = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        pesoInicial: num(d.data().pesoInicial),
        restante: num(d.data().restante),
        preco: num(d.data().preco),
      }));
      renderEstoque();
      renderRoloSelect();
    }, onErr("estoque")),
    onSnapshot(doc(db, COL_CONFIG, uid), (snap) => {
      state.config = { ...DEFAULT_CONFIG, ...(snap.exists() ? snap.data() : {}) };
      fillConfigForm();
      applyStoreInfo();
      renderCatalogo();
      renderCart();
      if (saleFormIsPristine()) applyConfigToSaleForm();
    }, onErr("configurações")),
    onSnapshot(collection(db, COL_PEDIDOS), (snap) => {
      state.solicitacoes = snap.docs
        .map((d) => ({ ...d.data({ serverTimestamps: "estimate" }), id: d.id }))
        .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
      renderSolicitacoes();
    }, onErr("solicitações"))
  );
}
function stopAdminListeners() {
  state.unsubs.forEach((fn) => fn());
  state.unsubs = [];
}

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
    produtoId: data.produtoId || null,
    precoVenda,
    receita: data.receita ?? precoVenda * quantidade,
    custoFilamento: num(data.custoFilamento),
    custoEnergia: num(data.custoEnergia),
    custoOutros: num(data.custoOutros ?? data.extras),
    custoTaxa: num(data.custoTaxa),
    custoTotal: num(data.custoTotal),
    gramasConsumidos: num(data.gramasConsumidos ?? num(data.peso) * quantidade),
    _ms: data.createdAt?.toMillis?.() || Date.now(),
  };
}

// Navegação
function switchTab(name) {
  if (!state.user && name !== "catalogo") return;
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
document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

// Carrinho WhatsApp
function saveCart() {
  localStorage.setItem("nucleo3d_cart", JSON.stringify(state.cart));
  renderCart();
}
function opcoesTexto(opcoes) {
  if (!opcoes) return "";
  return [
    opcoes.cor ? `Cor: ${opcoes.cor}` : "",
    opcoes.tamanho ? `Tamanho: ${opcoes.tamanho}` : "",
    opcoes.texto ? `Nome/texto: ${opcoes.texto}` : "",
    opcoes.obs ? `Obs.: ${opcoes.obs}` : "",
  ].filter(Boolean).join(" · ");
}

function addToCart(product, opcoes = null) {
  const limpas = opcoes && Object.values(opcoes).some(Boolean) ? opcoes : null;
  const chave = `${product.id}|${opcoesTexto(limpas)}`;
  const existing = state.cart.find((i) => (i.chave || i.id) === chave);
  if (existing) existing.qtd += 1;
  else state.cart.push({ chave, id: product.id, nome: product.nome, preco: num(product.precoSugerido), qtd: 1, opcoes: limpas });
  saveCart();
  toast(`"${product.nome}" adicionado ao carrinho.`);
}

// Personalização opcional ao adicionar ao carrinho
let produtoPersonalizando = null;
function abrirPersonalizacao(product) {
  produtoPersonalizando = product;
  const modal = $("personalizar-modal");
  if (!modal?.showModal) return addToCart(product);
  $("personalizar-titulo").textContent = `Personalizar: ${product.nome}`;
  ["pers-cor", "pers-tamanho", "pers-texto", "pers-obs"].forEach((id) => { if ($(id)) $(id).value = ""; });
  modal.showModal();
}
$("personalizar-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!produtoPersonalizando) return;
  addToCart(produtoPersonalizando, {
    cor: $("pers-cor")?.value.trim() || "",
    tamanho: $("pers-tamanho")?.value.trim() || "",
    texto: $("pers-texto")?.value.trim() || "",
    obs: $("pers-obs")?.value.trim() || "",
  });
  produtoPersonalizando = null;
  $("personalizar-modal")?.close();
});
$("personalizar-sem")?.addEventListener("click", () => {
  if (produtoPersonalizando) addToCart(produtoPersonalizando);
  produtoPersonalizando = null;
  $("personalizar-modal")?.close();
});
$("personalizar-cancelar")?.addEventListener("click", () => {
  produtoPersonalizando = null;
  $("personalizar-modal")?.close();
});
function whatsappItemLink(p) {
  const phone = whatsappLoja();
  const msg = [
    `Olá! Quero pedir na *${state.config.nome || "Núcleo 3D"}*:`,
    `• Item: ${p.nome}`,
    `• Valor unitário: ${fmtMoney(p.precoSugerido)}`,
    `• Prazo estimado: ${state.config.prazo || "3 a 7 dias úteis"}`,
  ].join("\n");
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}
function descontoCarrinho(totalQtd, subtotal) {
  const pct = totalQtd >= 3 ? num(state.config.desconto3Pct) : totalQtd === 2 ? num(state.config.desconto2Pct) : 0;
  const limitado = Math.max(0, Math.min(90, pct));
  return { pct: limitado, valor: (subtotal * limitado) / 100 };
}
function renderCart() {
  const totalQtd = state.cart.reduce((s, i) => s + i.qtd, 0);
  const subtotal = state.cart.reduce((s, i) => s + i.qtd * i.preco, 0);
  const desconto = descontoCarrinho(totalQtd, subtotal);
  const totalValor = subtotal - desconto.valor;
  if ($("cart-count")) $("cart-count").textContent = String(totalQtd);
  if ($("cart-total")) $("cart-total").textContent = fmtMoney(totalValor);
  const linhaDesconto = $("cart-desconto");
  if (linhaDesconto) {
    linhaDesconto.hidden = desconto.valor <= 0;
    linhaDesconto.textContent = desconto.valor > 0
      ? `Desconto de ${desconto.pct}% aplicado: −${fmtMoney(desconto.valor)} (de ${fmtMoney(subtotal)})`
      : "";
  }

  if ($("cart-items")) {
    $("cart-items").innerHTML = state.cart.length
      ? state.cart
          .map(
            (i) => `
            <div class="cart-item">
              <div><strong>${esc(i.nome)}</strong><div class="muted small">${fmtMoney(i.preco)} un.</div>${opcoesTexto(i.opcoes) ? `<div class="muted small cart-item-opts">${esc(opcoesTexto(i.opcoes))}</div>` : ""}</div>
              <div class="cart-qtd">
                <button class="btn btn-ghost btn-sm" data-cart-dec="${esc(i.chave || i.id)}">-</button>
                <span>${i.qtd}</span>
                <button class="btn btn-ghost btn-sm" data-cart-inc="${esc(i.chave || i.id)}">+</button>
              </div>
            </div>`
          )
          .join("")
      : `<p class="muted center">Seu carrinho está vazio.</p>`;
  }

  const phone = whatsappLoja();
  const linhas = [
    `Olá! Quero finalizar este pedido na *${state.config.nome || "Núcleo 3D"}*:`,
    ...state.cart.map((i) => `• ${i.qtd}x ${i.nome} — ${fmtMoney(i.qtd * i.preco)}${opcoesTexto(i.opcoes) ? `\n  ${opcoesTexto(i.opcoes)}` : ""}`),
    ...(desconto.valor > 0 ? [`Subtotal: ${fmtMoney(subtotal)}`, `Desconto (${desconto.pct}%): −${fmtMoney(desconto.valor)}`] : []),
    `Total estimado: ${fmtMoney(totalValor)}`,
    `Prazo estimado: ${state.config.prazo || "3 a 7 dias úteis"}`,
  ];
  if ($("cart-send")) {
    const vazio = state.cart.length === 0;
    $("cart-send").href = vazio ? "#" : `https://wa.me/${phone}?text=${encodeURIComponent(linhas.join("\n"))}`;
    $("cart-send").classList.toggle("btn-disabled", vazio);
    $("cart-send").setAttribute("aria-disabled", String(vazio));
  }
  if ($("cart-checkout")) $("cart-checkout").disabled = state.cart.length === 0;
}
$("cart-send")?.addEventListener("click", (e) => {
  if (state.cart.length === 0) e.preventDefault();
});
$("cart-toggle-btn")?.addEventListener("click", () => ($("cart-drawer").hidden = !$("cart-drawer").hidden));
$("cart-close")?.addEventListener("click", () => ($("cart-drawer").hidden = true));
$("cart-clear")?.addEventListener("click", () => {
  if (state.cart.length && !window.confirm("Limpar o carrinho?")) return;
  state.cart = [];
  saveCart();
});
$("cart-items")?.addEventListener("click", (e) => {
  const dec = e.target.dataset.cartDec;
  const inc = e.target.dataset.cartInc;
  if (dec) {
    const item = state.cart.find((i) => (i.chave || i.id) === dec);
    if (!item) return;
    item.qtd -= 1;
    if (item.qtd <= 0) state.cart = state.cart.filter((i) => (i.chave || i.id) !== dec);
    saveCart();
  }
  if (inc) {
    const item = state.cart.find((i) => (i.chave || i.id) === inc);
    if (item) {
      item.qtd += 1;
      saveCart();
    }
  }
});


// ---------- Solicitação de pedido pelo site (checkout) ----------
// O cliente monta o carrinho, informa nome/WhatsApp/pagamento/entrega e
// envia. Grava em pedidos_solicitacoes (status aguardando_liberacao) e cria
// o código público em encomendas_status (só código, peça e prazo — sem dados
// pessoais). A venda só nasce quando o ADM libera, na aba Solicitações.
const PAGAMENTO_LABEL = { pix: "Pix", cartao_credito: "Cartão de crédito", cartao_debito: "Cartão de débito", dinheiro_retirada: "Dinheiro na retirada", cartao: "Cartão" }; // "cartao" = pedidos antigos da v7
const ENTREGA_LABEL = { retirada: "Retirada em João Pessoa - PB", entrega: "Entrega / envio (combinar)" };
const SOLICITACAO_LABEL = { aguardando_liberacao: "⏳ Aguardando liberação", liberada: "✅ Liberada", recusada: "🚫 Recusada" };
const ACOMPANHAMENTO_LABEL = { recebido: "Pedido recebido", fila: "Na fila", imprimindo: "Em impressão", pronto: "Pronto", entregue: "Entregue" };

function gerarCodigoPedido() {
  // Sem letras/números que confundem (0/O, 1/I/L): 31^6 ≈ 887 milhões de códigos
  const alfabeto = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  (window.crypto || crypto).getRandomValues(bytes);
  return `N3D-${[...bytes].map((b) => alfabeto[b % alfabeto.length]).join("")}`;
}

function resumoCarrinho() {
  const itens = state.cart.map((i) => ({
    produtoId: String(i.id || ""),
    nome: String(i.nome || "").slice(0, 120),
    precoUnitario: round2(i.preco),
    quantidade: Math.max(1, Math.floor(num(i.qtd)) || 1),
    personalizacao: opcoesTexto(i.opcoes).slice(0, 300),
  }));
  const totalQtd = itens.reduce((s, i) => s + i.quantidade, 0);
  const subtotal = round2(itens.reduce((s, i) => s + i.quantidade * i.precoUnitario, 0));
  const desconto = descontoCarrinho(totalQtd, subtotal);
  return { itens, totalQtd, subtotal, descontoValor: round2(desconto.valor), descontoPct: desconto.pct, total: round2(subtotal - desconto.valor) };
}

function validarCheckout({ nome, whatsapp, pagamento, entrega }) {
  if (!state.cart.length) return "Seu carrinho está vazio.";
  if (nome.trim().length < 2) return "Informe seu nome.";
  const fone = normalizeWhatsapp(whatsapp);
  if (!fone) return "Informe um WhatsApp válido, com DDD.";
  if (!PAGAMENTO_LABEL[pagamento]) return "Escolha a forma de pagamento.";
  if (!ENTREGA_LABEL[entrega]) return "Escolha entrega ou retirada.";
  return "";
}

const ULTIMO_CODIGO_KEY = "nucleo3d_ultimo_codigo";
let ultimoCodigoPedido = (() => {
  try { return localStorage.getItem(ULTIMO_CODIGO_KEY) || ""; } catch { return ""; }
})();
function salvarUltimoCodigo(codigo) {
  ultimoCodigoPedido = codigo;
  try { localStorage.setItem(ULTIMO_CODIGO_KEY, codigo); } catch {}
  mostrarAtalhoUltimoCodigo();
}
function mostrarAtalhoUltimoCodigo() {
  const atalho = $("ultimo-codigo-atalho");
  if (!atalho) return;
  if (!ultimoCodigoPedido) { atalho.hidden = true; atalho.innerHTML = ""; return; }
  atalho.hidden = false;
  atalho.innerHTML = `<span>Seu último pedido neste aparelho: <strong>${esc(ultimoCodigoPedido)}</strong></span>
    <button type="button" class="btn btn-secondary btn-sm" id="ultimo-codigo-consultar">Consultar agora</button>
    <button type="button" class="btn btn-ghost btn-sm" id="ultimo-codigo-copiar">📋 Copiar</button>`;
  $("ultimo-codigo-consultar")?.addEventListener("click", () => {
    if ($("status-codigo")) $("status-codigo").value = ultimoCodigoPedido;
    $("status-form")?.requestSubmit();
  });
  $("ultimo-codigo-copiar")?.addEventListener("click", () => copiarCodigo(ultimoCodigoPedido));
}
async function copiarCodigo(codigo) {
  if (!codigo) return;
  try {
    await navigator.clipboard.writeText(codigo);
    toast(`Código ${codigo} copiado!`);
  } catch {
    window.prompt("Copie seu código de acompanhamento:", codigo);
  }
}
function abrirCheckout() {
  if (!state.cart.length) return toast("Seu carrinho está vazio.", true);
  const modal = $("checkout-modal");
  if (!modal?.showModal) return;
  const r = resumoCarrinho();
  $("checkout-resumo").innerHTML =
    r.itens.map((i) => `<div class="checkout-linha"><span>${i.quantidade}x ${esc(i.nome)}${i.personalizacao ? `<br><span class="muted small">${esc(i.personalizacao)}</span>` : ""}</span><strong>${fmtMoney(i.quantidade * i.precoUnitario)}</strong></div>`).join("") +
    (r.descontoValor > 0 ? `<div class="checkout-linha"><span>Desconto (${r.descontoPct}%)</span><strong>−${fmtMoney(r.descontoValor)}</strong></div>` : "") +
    `<div class="checkout-linha checkout-total"><span>Total estimado</span><strong>${fmtMoney(r.total)}</strong></div>
     <p class="muted small">Prazo de produção: ${esc(state.config.prazo || "3 a 7 dias úteis")} após a confirmação da loja.</p>`;
  showError("checkout-error", "");
  $("checkout-form").hidden = false;
  $("checkout-sucesso").hidden = true;
  $("cart-drawer").hidden = true;
  modal.showModal();
}
$("cart-checkout")?.addEventListener("click", abrirCheckout);
$("checkout-cancelar")?.addEventListener("click", () => {
  $("checkout-modal")?.close();
  $("cart-drawer").hidden = false;
});
$("checkout-fechar")?.addEventListener("click", () => $("checkout-modal")?.close());
$("checkout-copiar-codigo")?.addEventListener("click", () => copiarCodigo(ultimoCodigoPedido));
mostrarAtalhoUltimoCodigo();
$("checkout-acompanhar")?.addEventListener("click", () => {
  $("checkout-modal")?.close();
  if ($("status-codigo")) $("status-codigo").value = ultimoCodigoPedido;
  document.getElementById("acompanhar")?.scrollIntoView({ behavior: "smooth" });
  $("status-form")?.requestSubmit();
});

$("checkout-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("checkout-error", "");
  if ($("ck-site")?.value) return; // campo anti-robô
  const dados = {
    nome: $("ck-nome").value.trim().slice(0, 80),
    whatsapp: $("ck-whatsapp").value.trim(),
    pagamento: $("ck-pagamento").value,
    entrega: $("ck-entrega").value,
    observacoes: $("ck-obs").value.trim().slice(0, 500),
  };
  const erro = validarCheckout(dados);
  if (erro) return showError("checkout-error", erro);
  const fone = normalizeWhatsapp(dados.whatsapp);
  const r = resumoCarrinho();
  const prazo = String(state.config.prazo || "3 a 7 dias úteis").slice(0, 60);
  const pecaResumo = r.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(", ").slice(0, 120);

  const btn = $("checkout-submit");
  btn.disabled = true;
  btn.textContent = "Enviando…";
  try {
    let codigo = "";
    // Transação: só grava se o código ainda não existir (sem colisão nem sobrescrita)
    for (let tentativa = 0; tentativa < 5 && !codigo; tentativa += 1) {
      const candidato = gerarCodigoPedido();
      const statusRef = doc(db, COL_STATUS, candidato);
      const pedidoRef = doc(collection(db, COL_PEDIDOS));
      const gravou = await runTransaction(db, async (tx) => {
        const existente = await tx.get(statusRef);
        if (existente.exists()) return false;
        tx.set(statusRef, {
          codigo: candidato,
          status: "aguardando_liberacao",
          peca: pecaResumo,
          prazoEstimado: prazo,
          criadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
        });
        tx.set(pedidoRef, {
          codigo: candidato,
          status: "aguardando_liberacao",
          clienteNome: dados.nome,
          clienteWhatsapp: fone,
          formaPagamento: dados.pagamento,
          entrega: dados.entrega,
          observacoes: dados.observacoes,
          itens: r.itens,
          subtotal: r.subtotal,
          desconto: r.descontoValor,
          total: r.total,
          prazoEstimado: prazo,
          origem: "site",
          criadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
        });
        return true;
      });
      if (gravou) codigo = candidato;
    }
    if (!codigo) throw new Error("Não consegui gerar um código agora. Tente de novo.");

    salvarUltimoCodigo(codigo);
    const linhasWhats = [
      `Olá! Acabei de solicitar um pedido pelo site da *${state.config.nome || "Núcleo 3D"}*.`,
      `• Código: *${codigo}*`,
      `• Nome: ${dados.nome}`,
      ...r.itens.map((i) => `• ${i.quantidade}x ${i.nome} — ${fmtMoney(i.quantidade * i.precoUnitario)}${i.personalizacao ? `\n  ${i.personalizacao}` : ""}`),
      ...(r.descontoValor > 0 ? [`Desconto: −${fmtMoney(r.descontoValor)}`] : []),
      `Total estimado: ${fmtMoney(r.total)}`,
      `Pagamento: ${PAGAMENTO_LABEL[dados.pagamento]}`,
      `Entrega: ${ENTREGA_LABEL[dados.entrega]}`,
      ...(dados.observacoes ? [`Obs.: ${dados.observacoes}`] : []),
      "Pode confirmar meu pedido, por favor?",
    ];
    $("checkout-codigo").textContent = codigo;
    $("checkout-whatsapp").href = `https://wa.me/${whatsappLoja()}?text=${encodeURIComponent(linhasWhats.join("\n"))}`;
    $("checkout-form").hidden = true;
    $("checkout-sucesso").hidden = false;
    state.cart = [];
    saveCart();
    e.target.reset();
  } catch (err) {
    console.error("Erro ao enviar solicitação:", err);
    showError("checkout-error", "Não consegui enviar pelo site agora. Você pode finalizar pelo WhatsApp no carrinho, ou tentar de novo em instantes.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Enviar solicitação";
  }
});

// ---------- ADM: solicitações, liberação e acompanhamento ----------
// Confere a solicitação contra o catálogo ATUAL e lista divergências
// (preço diferente, produto fora do catálogo, total que não fecha).
// É só aviso visual pra conferir antes de liberar — não bloqueia.
function divergenciasSolicitacao(sol) {
  const avisos = [];
  const itens = Array.isArray(sol.itens) ? sol.itens : [];
  let subtotalRecalculado = 0;
  for (const i of itens) {
    const qtd = Math.max(1, Math.floor(num(i.quantidade)) || 1);
    subtotalRecalculado += qtd * num(i.precoUnitario);
    const prod = state.catalogo.find((p) => p.id === i.produtoId);
    if (!prod) {
      avisos.push(`“${i.nome}” não está mais no catálogo atual.`);
    } else if (Math.abs(num(prod.precoSugerido) - num(i.precoUnitario)) > 0.005) {
      avisos.push(`“${i.nome}”: pedido a ${fmtMoney(i.precoUnitario)}, catálogo atual ${fmtMoney(prod.precoSugerido)}.`);
    }
  }
  if (Math.abs(round2(subtotalRecalculado) - num(sol.subtotal)) > 0.01) {
    avisos.push(`Subtotal gravado ${fmtMoney(sol.subtotal)} não fecha com os itens (${fmtMoney(subtotalRecalculado)}).`);
  }
  if (Math.abs(round2(num(sol.subtotal) - num(sol.desconto)) - num(sol.total)) > 0.01) {
    avisos.push(`Total gravado ${fmtMoney(sol.total)} não é subtotal − desconto (${fmtMoney(num(sol.subtotal) - num(sol.desconto))}).`);
  }
  return avisos;
}
function renderSolicitacoes() {
  const lista = $("solicitacoes-lista");
  if (!lista) return;
  const ordem = { aguardando_liberacao: 0, liberada: 1, recusada: 2 };
  const itens = [...state.solicitacoes].sort((a, b) =>
    (ordem[a.status] ?? 3) - (ordem[b.status] ?? 3) ||
    (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
  const pendentes = itens.filter((s) => s.status === "aguardando_liberacao").length;
  const badge = $("solicitacoes-badge");
  if (badge) {
    badge.hidden = pendentes === 0;
    badge.textContent = String(pendentes);
  }
  if ($("solicitacoes-resumo")) {
    $("solicitacoes-resumo").textContent = pendentes
      ? `${pendentes} aguardando liberação`
      : "Nenhuma aguardando liberação";
  }
  if (!itens.length) {
    lista.innerHTML = `<p class="muted small">Nenhuma solicitação pelo site ainda. Quando um cliente solicitar, ela aparece aqui.</p>`;
    return;
  }
  lista.innerHTML = itens.map((s) => {
    const quando = s.criadoEm?.toMillis?.() ? fmtDateTime(s.criadoEm.toMillis()) : "";
    const fone = normalizeWhatsapp(s.clienteWhatsapp);
    const itensTxt = (Array.isArray(s.itens) ? s.itens : [])
      .map((i) => `<li>${Math.max(1, Math.floor(num(i.quantidade)) || 1)}x ${esc(i.nome)} — ${fmtMoney(num(i.quantidade) * num(i.precoUnitario))}${i.personalizacao ? `<br><span class="muted small">${esc(i.personalizacao)}</span>` : ""}</li>`)
      .join("");
    const acoes = s.status === "aguardando_liberacao"
      ? `<div class="actions">
           <button type="button" class="btn btn-primary btn-sm" data-sol-liberar="${esc(s.id)}">✅ Liberar e gerar venda</button>
           <button type="button" class="btn btn-danger btn-sm" data-sol-recusar="${esc(s.id)}">Recusar</button>
           ${fone ? `<a class="btn btn-whatsapp btn-sm" href="https://wa.me/${esc(fone)}?text=${encodeURIComponent(`Olá, ${s.clienteNome || ""}! Aqui é da Núcleo 3D, sobre seu pedido ${s.codigo} solicitado pelo site.`)}" target="_blank" rel="noopener noreferrer">WhatsApp do cliente</a>` : ""}
         </div>`
      : s.status === "liberada"
        ? `<div class="actions solicitacao-status">
             <label class="field"><span>Status do acompanhamento (código ${esc(s.codigo)})</span>
               <select data-sol-status="${esc(s.id)}">
                 ${["recebido", "imprimindo", "pronto", "entregue"].map((st) => `<option value="${st}" ${st === (s.statusAcompanhamento || "recebido") ? "selected" : ""}>${ACOMPANHAMENTO_LABEL[st]}</option>`).join("")}
               </select></label>
             ${fone ? `<a class="btn btn-whatsapp btn-sm" href="https://wa.me/${esc(fone)}?text=${encodeURIComponent(`Olá, ${s.clienteNome || ""}! Aqui é da Núcleo 3D, sobre seu pedido ${s.codigo}.`)}" target="_blank" rel="noopener noreferrer">WhatsApp do cliente</a>` : ""}
           </div>`
        : "";
    return `
      <article class="solicitacao-card ${s.status === "aguardando_liberacao" ? "pendente" : ""}">
        <div class="solicitacao-head">
          <strong>${esc(s.codigo || "—")}</strong>
          <span class="pill">${esc(SOLICITACAO_LABEL[s.status] || s.status || "")}</span>
          <span class="muted small">${esc(quando)}</span>
        </div>
        <p><strong>${esc(s.clienteNome || "Cliente")}</strong>${s.clienteWhatsapp ? ` · WhatsApp ${esc(s.clienteWhatsapp)}` : ""}</p>
        <ul class="solicitacao-itens">${itensTxt}</ul>
        <p class="muted small">
          Pagamento: <strong>${esc(PAGAMENTO_LABEL[s.formaPagamento] || s.formaPagamento || "—")}</strong> ·
          ${esc(ENTREGA_LABEL[s.entrega] || s.entrega || "")}
          ${num(s.desconto) > 0 ? ` · Desconto ${fmtMoney(s.desconto)}` : ""}
        </p>
        ${s.observacoes ? `<p class="muted small">Obs.: ${esc(s.observacoes)}</p>` : ""}
        <p>Total: <strong>${fmtMoney(s.total)}</strong></p>
        ${s.status === "aguardando_liberacao" && divergenciasSolicitacao(s).length
          ? `<div class="divergencia-aviso" role="alert">⚠️ <strong>Confira antes de liberar:</strong><ul>${divergenciasSolicitacao(s).map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>`
          : ""}
        ${acoes}
      </article>`;
  }).join("");
}

// Liberar: cria a venda automática (uma por item, formato de vendas_3d),
// sobe contadores como a venda manual e abre o acompanhamento do código.
async function liberarSolicitacao(sol) {
  const user = auth.currentUser;
  if (!user) return;
  const c = state.config;
  const itens = Array.isArray(sol.itens) ? sol.itens : [];
  if (!itens.length) return toast("Solicitação sem itens.", true);
  const fatorDesconto = num(sol.subtotal) > 0 ? num(sol.total) / num(sol.subtotal) : 1;

  const vendaIds = await runTransaction(db, async (tx) => {
    const solRef = doc(db, COL_PEDIDOS, sol.id);
    const atual = await tx.get(solRef);
    if (!atual.exists() || atual.data().status !== "aguardando_liberacao") {
      throw new Error("Esta solicitação já foi liberada ou recusada.");
    }
    const ids = [];
    let totalQtd = 0;
    const vendidosPorProduto = new Map();
    for (const item of itens) {
      const qtd = Math.max(1, Math.floor(num(item.quantidade)) || 1);
      const prod = state.catalogo.find((p) => p.id === item.produtoId);
      const precoVenda = round2(num(item.precoUnitario) * fatorDesconto);
      const f = {
        nome: String(item.nome || prod?.nome || "Peça 3D").slice(0, 120),
        cliente: String(sol.clienteNome || "").slice(0, 80),
        status: "producao",
        roloId: null,
        produtoId: prod ? prod.id : null,
        quantidade: qtd,
        peso: num(prod?.peso),
        horas: num(prod?.horas),
        precoRolo: num(c.precoRolo),
        perdaPct: num(c.perdaPct),
        energiaPorHora: ENERGIA_POR_HORA,
        deprecHora: num(c.deprecHora),
        extras: num(c.extras),
        maoObra: num(c.maoObra),
        taxaPct: num(c.taxaPct),
        margemAlvo: num(c.margemAlvo),
        precoVenda,
      };
      const r = calcular(f);
      const ref = doc(collection(db, COL_VENDAS));
      tx.set(ref, {
        uid: user.uid,
        ...f,
        receita: r.receita,
        custoFilamento: r.custoFilamento,
        custoEnergia: r.custoEnergia,
        custoOutros: r.custoOutros,
        custoTaxa: r.custoTaxa,
        custoTotal: r.custoTotal,
        lucro: r.lucro,
        gramasConsumidos: r.gramasTotal,
        codigoPedido: sol.codigo || "",
        solicitacaoId: sol.id,
        formaPagamento: sol.formaPagamento || "",
        entrega: sol.entrega || "",
        personalizacao: String(item.personalizacao || "").slice(0, 300),
        origem: "site",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      ids.push(ref.id);
      totalQtd += qtd;
      if (prod) vendidosPorProduto.set(prod.id, (vendidosPorProduto.get(prod.id) || 0) + qtd);
    }
    tx.set(DOC_METRICAS_PUBLICAS, { vendasRealizadas: increment(totalQtd), atualizadoEm: serverTimestamp() }, { merge: true });
    vendidosPorProduto.forEach((qtd, prodId) => {
      tx.update(doc(db, COL_CATALOGO, prodId), { vendidos: increment(qtd) });
    });
    tx.update(solRef, {
      status: "liberada",
      statusAcompanhamento: "recebido",
      vendaIds: ids,
      liberadaEm: serverTimestamp(),
      atualizadoEm: serverTimestamp(),
    });
    tx.set(doc(db, COL_STATUS, sol.codigo), {
      codigo: sol.codigo,
      status: "recebido",
      peca: itens.map((i) => `${Math.max(1, Math.floor(num(i.quantidade)) || 1)}x ${i.nome}`).join(", ").slice(0, 120),
      prazoEstimado: String(sol.prazoEstimado || c.prazo || "3 a 7 dias úteis").slice(0, 60),
      atualizadoEm: serverTimestamp(),
    }, { merge: true });
    return ids;
  });
  toast(`Pedido ${sol.codigo} liberado: ${vendaIds.length} venda(s) criada(s) e acompanhamento aberto.`);
}

$("solicitacoes-lista")?.addEventListener("click", async (e) => {
  const liberarId = e.target.closest("[data-sol-liberar]")?.dataset.solLiberar;
  const recusarId = e.target.closest("[data-sol-recusar]")?.dataset.solRecusar;
  const sol = state.solicitacoes.find((s) => s.id === (liberarId || recusarId));
  if (!sol) return;
  try {
    if (liberarId) {
      const divergencias = divergenciasSolicitacao(sol);
      const avisoDiv = divergencias.length ? `\n\n⚠️ Divergências com o catálogo atual:\n- ${divergencias.join("\n- ")}\n` : "";
      if (!window.confirm(`Liberar o pedido ${sol.codigo} de ${sol.clienteNome || "cliente"} (${fmtMoney(sol.total)})?${avisoDiv}\nA venda é criada automaticamente e o acompanhamento do cliente é aberto.`)) return;
      await liberarSolicitacao(sol);
    }
    if (recusarId) {
      if (!window.confirm(`Recusar a solicitação ${sol.codigo}? O cliente verá que o pedido não foi confirmado ao consultar o código.`)) return;
      const batch = writeBatch(db);
      batch.update(doc(db, COL_PEDIDOS, sol.id), { status: "recusada", atualizadoEm: serverTimestamp() });
      if (sol.codigo) {
        batch.set(doc(db, COL_STATUS, sol.codigo), { codigo: sol.codigo, status: "recusado", atualizadoEm: serverTimestamp() }, { merge: true });
      }
      await batch.commit();
      toast(`Solicitação ${sol.codigo} recusada.`);
    }
  } catch (err) {
    toast(err.message || "Não consegui concluir. Confira as regras do Firebase.", true);
  }
});
$("solicitacoes-lista")?.addEventListener("change", async (e) => {
  const id = e.target.closest("[data-sol-status]")?.dataset.solStatus;
  const sol = state.solicitacoes.find((s) => s.id === id);
  if (!sol?.codigo) return;
  const novo = e.target.value;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, COL_STATUS, sol.codigo), { codigo: sol.codigo, status: novo, atualizadoEm: serverTimestamp() }, { merge: true });
    batch.update(doc(db, COL_PEDIDOS, sol.id), { statusAcompanhamento: novo, atualizadoEm: serverTimestamp() });
    await batch.commit();
    toast(`Pedido ${sol.codigo}: ${ACOMPANHAMENTO_LABEL[novo] || novo}. O cliente já vê no site.`);
  } catch (err) {
    toast(err.message || "Não consegui atualizar o status.", true);
    renderSolicitacoes();
  }
});


// Configurações
function fillConfigForm() {
  const c = state.config;
  $("cfg-nome").value = c.nome || "";
  $("cfg-prazo").value = c.prazo || "";
  $("cfg-instagram").value = c.instagram || "";
  $("cfg-contato").value = c.contato || "";
  $("cfg-whatsapp").value = c.whatsapp || "";
  $("cfg-validade").value = String(c.validadeDias ?? 7);
  $("cfg-rolo").value = String(c.precoRolo ?? 110);
  $("cfg-perda").value = String(c.perdaPct ?? 5);
  $("cfg-deprec").value = String(c.deprecHora ?? 1.5);
  $("cfg-extras").value = String(c.extras ?? 0);
  $("cfg-maoobra").value = String(c.maoObra ?? 0);
  $("cfg-taxa").value = String(c.taxaPct ?? 0);
  $("cfg-margem").value = String(c.margemAlvo ?? 40);
  if ($("cfg-desconto2")) $("cfg-desconto2").value = String(c.desconto2Pct ?? 0);
  if ($("cfg-desconto3")) $("cfg-desconto3").value = String(c.desconto3Pct ?? 0);
  if ($("cfg-aviso-texto")) $("cfg-aviso-texto").value = c.avisoTexto || "";
  if ($("cfg-aviso-data")) $("cfg-aviso-data").value = c.avisoData || "";
}

$("config-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("config-error", "");
  const user = auth.currentUser;
  if (!user) return;
  const wa = normalizeWhatsapp($("cfg-whatsapp").value);
  if (wa === null) return showError("config-error", "WhatsApp inválido.");

  const cfg = {
    uid: user.uid,
    nome: $("cfg-nome").value.trim() || "Núcleo 3D",
    prazo: $("cfg-prazo").value.trim() || "3 a 7 dias úteis",
    instagram: $("cfg-instagram").value.trim().replace(/^@/, ""),
    contato: $("cfg-contato").value.trim(),
    whatsapp: wa,
    validadeDias: Math.max(1, Math.round(readNum("cfg-validade"))),
    precoRolo: readNum("cfg-rolo"),
    perdaPct: readNum("cfg-perda"),
    energiaPorHora: ENERGIA_POR_HORA,
    deprecHora: readNum("cfg-deprec"),
    extras: readNum("cfg-extras"),
    maoObra: readNum("cfg-maoobra"),
    taxaPct: readNum("cfg-taxa"),
    margemAlvo: readNum("cfg-margem"),
    desconto2Pct: Math.max(0, Math.min(90, readNum("cfg-desconto2"))),
    desconto3Pct: Math.max(0, Math.min(90, readNum("cfg-desconto3"))),
    avisoTexto: $("cfg-aviso-texto")?.value.trim().slice(0, 140) || "",
    avisoData: $("cfg-aviso-data")?.value || "",
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, COL_CONFIG, user.uid), cfg, { merge: true });
    await setDoc(DOC_VITRINE_PUBLICA, { nome: cfg.nome, prazo: cfg.prazo, instagram: cfg.instagram, contato: cfg.contato, whatsapp: cfg.whatsapp, desconto2Pct: cfg.desconto2Pct, desconto3Pct: cfg.desconto3Pct, avisoTexto: cfg.avisoTexto, avisoData: cfg.avisoData }, { merge: true });
    toast("Configurações salvas e vitrine atualizada!");
  } catch (err) {
    showError("config-error", err.message || "Falha ao salvar configurações.");
  }
});

// Abas de categoria e catálogo público
function renderCategoryTabs() {
  const wrap = $("cat-tabs");
  if (!wrap) return;
  const categorias = [...new Set(state.catalogo.map((p) => String(p.categoria || p.material || "Geral").trim()).filter(Boolean))];
  const tabs = ["TODAS", ...categorias];
  if (state.activeCategory !== "TODAS" && !categorias.includes(state.activeCategory)) {
    state.activeCategory = "TODAS";
  }
  wrap.innerHTML = tabs
    .map((cat) => {
      const label = cat === "TODAS" ? "Todas as categorias" : cat;
      const active = state.activeCategory === cat ? "active" : "";
      return `<button type="button" class="cat-tab ${active}" role="tab" data-cat-tab="${esc(cat)}">${esc(label)}</button>`;
    })
    .join("");
}

$("cat-tabs")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-cat-tab]");
  if (!btn) return;
  state.activeCategory = btn.dataset.catTab;
  renderCategoryTabs();
  renderCatalogo();
});

const semAcento = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Link próprio de cada produto (?produto=<id>), para mandar no story/WhatsApp
function linkProduto(p) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("produto", p.id);
  return url.href;
}

async function compartilharProduto(p) {
  const url = linkProduto(p);
  const dados = { title: `${p.nome} — Núcleo 3D`, text: `${p.nome} por ${fmtMoney(p.precoSugerido)} na Núcleo 3D (impressão 3D em João Pessoa)`, url };
  try {
    if (navigator.share) {
      await navigator.share(dados);
      return;
    }
    throw new Error("sem compartilhamento nativo");
  } catch (err) {
    if (err?.name === "AbortError") return;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link do produto copiado!");
    } catch {
      window.prompt("Copie o link do produto:", url);
    }
  }
}
document.addEventListener("click", (e) => {
  const shareId = e.target.closest("[data-share-prod]")?.dataset.shareProd;
  if (!shareId) return;
  const prod = state.catalogo.find((p) => p.id === shareId);
  if (prod) compartilharProduto(prod);
});

// Campeões de venda: top 4 por vendas registradas, acima da grade completa
function renderCampeoes() {
  const secao = $("campeoes");
  const grid = $("campeoes-grid");
  if (!secao || !grid) return;
  const top = state.catalogoCarregado
    ? [...state.catalogo]
        .filter((p) => Math.floor(num(p.vendidos)) > 0)
        .sort((a, b) => Math.floor(num(b.vendidos)) - Math.floor(num(a.vendidos)))
        .slice(0, 4)
    : [];
  secao.hidden = top.length === 0;
  if (top.length && !renderCampeoes.rolouParaCampeoes
      && (new URLSearchParams(window.location.search).get("campeoes") === "1" || window.location.hash === "#campeoes")) {
    renderCampeoes.rolouParaCampeoes = true;
    setTimeout(() => secao.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
  }
  if (!top.length) {
    grid.innerHTML = "";
    return;
  }
  grid.innerHTML = top
    .map((p, i) => {
      const vendidos = Math.max(0, Math.floor(num(p.vendidos)));
      const img = resolveImageUrl(p.imagem || p.foto || p.imageUrl);
      return `
        <article class="product-card" data-produto-id="${esc(p.id)}">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-img="1" />
            <span class="campeao-badge">${i + 1}º · ${vendidos} ${vendidos === 1 ? "venda" : "vendas"}</span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${esc(p.nome)}</h3>
            <div class="product-price">${fmtMoney(p.precoSugerido)}</div>
            <div class="product-actions">
              <button type="button" class="btn btn-primary btn-sm" data-add-cart="${esc(p.id)}">+ Carrinho</button>
              <a class="btn btn-whatsapp btn-sm" href="${esc(whatsappItemLink(p))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
              <button type="button" class="btn btn-ghost btn-sm" data-share-prod="${esc(p.id)}" aria-label="Compartilhar ${esc(p.nome)}">🔗 Compartilhar</button>
            </div>
          </div>
        </article>`;
    })
    .join("");
  grid.querySelectorAll('img[data-fallback-img="1"]').forEach((imgEl) => {
    imgEl.addEventListener("error", () => {
      if (!imgEl.dataset.fallbackStage) {
        imgEl.dataset.fallbackStage = "1";
        imgEl.src = PLACEHOLDER_IMG;
      }
    }, { once: true });
  });
}
$("campeoes-grid")?.addEventListener("click", (e) => {
  const addId = e.target.closest("[data-add-cart]")?.dataset.addCart;
  if (!addId) return;
  const prod = state.catalogo.find((p) => p.id === addId);
  if (prod) abrirPersonalizacao(prod);
});

// Ao abrir um link ?produto=<id>, rola até a peça, destaca e abre os detalhes
let destaqueProdutoFeito = false;
function destacarProdutoDoLink() {
  if (destaqueProdutoFeito || !state.catalogoCarregado) return;
  const id = new URLSearchParams(window.location.search).get("produto");
  if (!id) {
    destaqueProdutoFeito = true;
    return;
  }
  const card = document.querySelector(`#catalog-grid [data-produto-id="${CSS.escape(id)}"]`);
  if (!card) return;
  destaqueProdutoFeito = true;
  card.classList.add("destaque");
  setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
  setTimeout(() => card.click(), 900);
  setTimeout(() => card.classList.remove("destaque"), 6000);
}

function renderCatalogo() {
  const grid = $("catalog-grid");
  if (!grid) return;
  if (!state.catalogoCarregado) {
    grid.innerHTML = `<p class="muted center empty">Carregando produtos…</p>`;
    if ($("catalog-empty")) $("catalog-empty").hidden = true;
    renderCampeoes();
    return;
  }
  const busca = semAcento(($("cat-busca")?.value || "").trim());
  // Palavras em qualquer ordem ("jesus mini" acha "Mini Jesus");
  // grupos separados por "|" são alternativas (kits por ocasião).
  const gruposBusca = busca.split("|").map((g) => g.trim().split(/\s+/).filter(Boolean)).filter((g) => g.length);
  const ordem = $("cat-ordem")?.value || "recentes";

  let lista = state.catalogo.filter((p) => {
    const cat = String(p.categoria || p.material || "Geral").trim();
    if (state.activeCategory !== "TODAS" && cat !== state.activeCategory) return false;
    if (gruposBusca.length) {
      const texto = semAcento(`${p.nome} ${cat} ${p.material} ${p.descricao}`);
      if (!gruposBusca.some((termos) => termos.every((t) => texto.includes(t)))) return false;
    }
    return true;
  });

  if (ordem === "mais_vendidos") {
    lista = [...lista].sort((a, b) => Math.floor(num(b.vendidos)) - Math.floor(num(a.vendidos)));
  } else if (ordem === "menor_preco") {
    lista = [...lista].sort((a, b) => num(a.precoSugerido) - num(b.precoSugerido));
  } else if (ordem === "maior_preco") {
    lista = [...lista].sort((a, b) => num(b.precoSugerido) - num(a.precoSugerido));
  }

  if ($("catalog-empty")) $("catalog-empty").hidden = lista.length > 0;
  const c = state.config;

  grid.innerHTML = lista
    .map((p) => {
      const peso = num(p.peso);
      const horas = num(p.horas);
      const preco = num(p.precoSugerido);
      const vendidos = Math.max(0, Math.floor(num(p.vendidos)));
      const categoria = String(p.categoria || p.material || "Geral").trim();
      const calc = calcular({
        peso,
        precoRolo: num(c.precoRolo),
        perdaPct: num(c.perdaPct),
        horas,
        deprecHora: num(c.deprecHora),
        extras: num(c.extras),
        maoObra: num(c.maoObra),
        taxaPct: num(c.taxaPct),
        precoVenda: preco,
        quantidade: 1,
      });
      const img = resolveImageUrl(p.imagem || p.foto || p.imageUrl);
      return `
        <article class="product-card" data-produto-id="${esc(p.id)}">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-img="1" />
            <span class="tag">${esc(categoria)}</span>
          </div>
          <div class="product-body">
            <div class="product-meta-line">
              <span>Material: ${esc(p.material || "3D")}</span>
              <strong>${vendidos > 0 ? `${vendidos} ${vendidos === 1 ? "venda" : "vendas"}` : "Sob encomenda"}</strong>
            </div>
            <h3 class="product-title">${esc(p.nome)}</h3>
            <p class="product-desc">${esc(p.descricao || "")}</p>
            <div class="product-price">${fmtMoney(preco)}</div>
            ${state.user ? `<div class="metrics admin-only">
              <div><span>Peso</span><strong>${fmtNum(peso)} g</strong></div>
              <div><span>Tempo</span><strong>${fmtNum(horas)} h</strong></div>
              <div><span>Custo base</span><strong>${fmtMoney(calc.custoTotal)}</strong></div>
              <div><span>Lucro est.</span><strong>${fmtMoney(calc.lucro)}</strong></div>
            </div>` : ""}
            <div class="product-actions">
              <button type="button" class="btn btn-primary btn-sm" data-add-cart="${esc(p.id)}">+ Carrinho</button>
              <a class="btn btn-whatsapp btn-sm" href="${esc(whatsappItemLink(p))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
              <button type="button" class="btn btn-ghost btn-sm" data-share-prod="${esc(p.id)}" aria-label="Compartilhar ${esc(p.nome)}">🔗 Compartilhar</button>
            </div>
            ${state.user ? `<div class="product-actions admin-actions admin-only">
              <button type="button" class="btn btn-secondary btn-sm" data-sell="${esc(p.id)}">Vender</button>
              <button type="button" class="btn btn-ghost btn-sm" data-edit-prod="${esc(p.id)}">Editar</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-prod="${esc(p.id)}">Excluir</button>
            </div>` : ""}
          </div>
        </article>`;
    })
    .join("");

  grid.querySelectorAll('img[data-fallback-img="1"]').forEach((imgEl) => {
    imgEl.addEventListener("error", () => {
      const stage = Number(imgEl.dataset.fallbackStage || "0");
      if (stage === 0) {
        imgEl.dataset.fallbackStage = "1";
        imgEl.src = PLACEHOLDER_IMG;
      } else if (stage === 1) {
        imgEl.dataset.fallbackStage = "2";
        imgEl.src = FALLBACK_SVG;
      }
    });
  });

  renderCampeoes();
  destacarProdutoDoLink();
}

$("cat-busca")?.addEventListener("input", renderCatalogo);
$("cat-ordem")?.addEventListener("change", renderCatalogo);

function setCatalogEditMode(prod) {
  state.editingProductId = prod.id;
  if ($("cat-form-title")) $("cat-form-title").textContent = "Editando produto";
  if ($("cat-submit")) $("cat-submit").textContent = "Atualizar produto";
  $("cat-nome").value = prod.nome || "";
  $("cat-categoria").value = prod.categoria || prod.material || "";
  $("cat-material").value = prod.material || "";
  $("cat-peso").value = String(num(prod.peso));
  $("cat-horas").value = String(num(prod.horas));
  $("cat-preco").value = String(num(prod.precoSugerido));
  $("cat-imagem").value = prod.imagem || "";
  $("cat-descricao").value = prod.descricao || "";
  $("cat-cancel").hidden = false;
  $("catalog-form-card")?.scrollIntoView({ behavior: "smooth" });
}

function clearCatalogEditMode() {
  state.editingProductId = null;
  if ($("cat-form-title")) $("cat-form-title").textContent = "Novo produto";
  if ($("cat-submit")) $("cat-submit").textContent = "Salvar no catálogo";
  $("catalog-form")?.reset();
  showError("catalog-error", "");
  $("cat-cancel").hidden = true;
}

$("catalog-grid")?.addEventListener("click", async (e) => {
  const addId = e.target.closest("[data-add-cart]")?.dataset.addCart;
  if (addId) {
    const prod = state.catalogo.find((p) => p.id === addId);
    if (prod) abrirPersonalizacao(prod);
    return;
  }
  const sellId = e.target.closest("[data-sell]")?.dataset.sell;
  if (sellId) {
    const prod = state.catalogo.find((p) => p.id === sellId);
    if (!prod) return;
    $("sale-product-select").value = prod.id;
    $("sale-nome").value = prod.nome || "";
    $("sale-peso").value = String(num(prod.peso));
    $("sale-horas").value = String(num(prod.horas));
    $("sale-preco").value = String(num(prod.precoSugerido));
    updatePreview();
    switchTab("vendas");
  }
  const editId = e.target.closest("[data-edit-prod]")?.dataset.editProd;
  if (editId) {
    const prod = state.catalogo.find((p) => p.id === editId);
    if (prod) setCatalogEditMode(prod);
  }
  const delId = e.target.closest("[data-del-prod]")?.dataset.delProd;
  if (delId && window.confirm("Excluir produto do catálogo?")) {
    try {
      await deleteDoc(doc(db, COL_CATALOGO, delId));
      toast("Produto removido.");
    } catch (err) {
      toast(`Erro ao remover: ${err.message}`, true);
    }
  }
});

$("cat-cancel")?.addEventListener("click", clearCatalogEditMode);

$("catalog-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("catalog-error", "");
  const user = auth.currentUser;
  if (!user) return;
  const rawImg = $("cat-imagem").value.trim();
  const categoria = $("cat-categoria").value.trim();
  const material = $("cat-material").value.trim();
  const payload = {
    uid: user.uid,
    publico: true,
    nome: $("cat-nome").value.trim(),
    categoria,
    material,
    peso: readNum("cat-peso"),
    horas: readNum("cat-horas"),
    precoSugerido: readNum("cat-preco"),
    imagem: rawImg ? resolveImageUrl(rawImg) : "",
    descricao: $("cat-descricao").value.trim(),
  };
  if (!payload.nome || !categoria || !material) return showError("catalog-error", "Preencha nome, categoria e material.");
  if (!(payload.precoSugerido > 0)) return showError("catalog-error", "Informe um preço maior que zero. Produto com preço zerado aparece de graça no catálogo.");
  if (payload.peso < 0 || payload.horas < 0) return showError("catalog-error", "Peso e tempo de impressão não podem ser negativos.");

  try {
    if (state.editingProductId) {
      await updateDoc(doc(db, COL_CATALOGO, state.editingProductId), { ...payload, updatedAt: serverTimestamp() });
      clearCatalogEditMode();
    } else {
      await addDoc(collection(db, COL_CATALOGO), { ...payload, vendidos: 0, createdAt: serverTimestamp() });
      $("catalog-form").reset();
    }
    toast("Catálogo salvo!");
  } catch (err) {
    showError("catalog-error", err.message || "Falha ao salvar produto.");
  }
});

$("vitrine-btn")?.addEventListener("click", () => {
  const ativo = document.body.classList.toggle("vitrine");
  $("vitrine-btn").setAttribute("aria-pressed", String(ativo));
});

// Vendas
function readSaleForm() {
  return {
    nome: $("sale-nome").value.trim(),
    cliente: $("sale-cliente").value.trim(),
    status: $("sale-status").value,
    roloId: $("sale-rolo-select").value || null,
    produtoId: $("sale-product-select").value || null,
    quantidade: Math.max(1, Math.round(readNum("sale-qtd"))),
    peso: readNum("sale-peso"),
    horas: readNum("sale-horas"),
    precoRolo: readNum("sale-rolo"),
    perdaPct: readNum("sale-perda"),
    energiaPorHora: ENERGIA_POR_HORA,
    deprecHora: readNum("sale-deprec"),
    extras: readNum("sale-extras"),
    maoObra: readNum("sale-maoobra"),
    taxaPct: readNum("sale-taxa"),
    margemAlvo: readNum("sale-margem"),
    precoVenda: readNum("sale-preco"),
  };
}
function saleFormIsPristine() {
  return !state.editingSaleId && !$("sale-nome")?.value.trim() && readNum("sale-peso") === 0 && readNum("sale-preco") === 0;
}
function applyConfigToSaleForm() {
  const c = state.config;
  if (!$("sale-rolo")) return;
  $("sale-rolo").value = String(c.precoRolo);
  $("sale-perda").value = String(c.perdaPct);
  $("sale-deprec").value = String(c.deprecHora);
  $("sale-extras").value = String(c.extras);
  $("sale-maoobra").value = String(c.maoObra);
  $("sale-taxa").value = String(c.taxaPct);
  $("sale-margem").value = String(c.margemAlvo);
  updatePreview();
}
function resetSaleFormState() {
  state.editingSaleId = null;
  if ($("sale-edit-banner")) $("sale-edit-banner").hidden = true;
  if ($("sale-form-title")) $("sale-form-title").textContent = "Registrar Impressão / Venda";
  if ($("sale-submit")) $("sale-submit").textContent = "Registrar venda";
  if ($("sale-product-select")) $("sale-product-select").value = "";
  if ($("sale-rolo-select")) $("sale-rolo-select").value = "";
  if ($("sale-nome")) $("sale-nome").value = "";
  if ($("sale-cliente")) $("sale-cliente").value = "";
  if ($("sale-status")) $("sale-status").value = "pago";
  if ($("sale-qtd")) $("sale-qtd").value = "1";
  if ($("sale-peso")) $("sale-peso").value = "0";
  if ($("sale-horas")) $("sale-horas").value = "0";
  if ($("sale-preco")) $("sale-preco").value = "0";
  showError("sale-error", "");
  applyConfigToSaleForm();
}
$("sale-cancel-edit")?.addEventListener("click", resetSaleFormState);
$("sale-reset")?.addEventListener("click", resetSaleFormState);

$("sale-product-select")?.addEventListener("change", (e) => {
  const prodId = e.target.value;
  if (!prodId) return;
  const prod = state.catalogo.find((p) => p.id === prodId);
  if (!prod) return;
  $("sale-nome").value = prod.nome || "";
  $("sale-peso").value = String(num(prod.peso));
  $("sale-horas").value = String(num(prod.horas));
  $("sale-preco").value = String(num(prod.precoSugerido));
  updatePreview();
});

function updatePreview() {
  if (!$("pv-filamento")) return;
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
  const sug = precoSugerido(r.baseUn, f.taxaPct, f.margemAlvo);
  state.lastSuggested = sug;
  $("pv-sugerido").textContent = sug === null ? "Inválido" : fmtMoney(Math.ceil(sug * 100) / 100);
}
$("sale-form")?.addEventListener("input", updatePreview);
$("use-suggested")?.addEventListener("click", () => {
  if (state.lastSuggested !== null) {
    $("sale-preco").value = String(Math.ceil(state.lastSuggested * 100) / 100);
    updatePreview();
  }
});

function renderProductSelect() {
  if (!$("sale-product-select")) return;
  $("sale-product-select").innerHTML =
    `<option value="">— Manual —</option>` +
    state.catalogo.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join("");
}
function renderRoloSelect() {
  if (!$("sale-rolo-select")) return;
  $("sale-rolo-select").innerHTML =
    `<option value="">— Sem baixa —</option>` +
    state.estoque.map((r) => `<option value="${esc(r.id)}">${esc(r.nome)} (${fmtNum(r.restante)} g)</option>`).join("");
}

function stockDeduction(sale) {
  return sale && sale.roloId && sale.status !== "orcamento" ? num(sale.gramasConsumidos) : 0;
}
function applyStockDeltas(batch, oldSale, newSale) {
  const deltas = new Map();
  if (oldSale?.roloId) deltas.set(oldSale.roloId, (deltas.get(oldSale.roloId) || 0) + stockDeduction(oldSale));
  if (newSale?.roloId) deltas.set(newSale.roloId, (deltas.get(newSale.roloId) || 0) - stockDeduction(newSale));
  deltas.forEach((delta, id) => {
    if (Math.abs(delta) > 1e-9 && state.estoque.some((r) => r.id === id)) {
      batch.update(doc(db, COL_ESTOQUE, id), { restante: increment(delta) });
    }
  });
}

async function deleteSaleWithReversal(sale) {
  const batch = writeBatch(db);
  batch.delete(doc(db, COL_VENDAS, sale.id));
  applyStockDeltas(batch, sale, null);

  if (sale.status !== "orcamento") {
    const qtd = Math.max(1, Math.floor(num(sale.quantidade)));
    const deltaMetricas = -Math.min(qtd, Math.max(0, state.metricsDocSales));
    if (deltaMetricas !== 0) {
      batch.set(
        DOC_METRICAS_PUBLICAS,
        { vendasRealizadas: increment(deltaMetricas), atualizadoEm: serverTimestamp() },
        { merge: true }
      );
    }
    const prod = sale.produtoId ? state.catalogo.find((p) => p.id === sale.produtoId) : null;
    if (prod) {
      const deltaProd = -Math.min(qtd, Math.max(0, Math.floor(num(prod.vendidos))));
      if (deltaProd !== 0) {
        batch.update(doc(db, COL_CATALOGO, prod.id), { vendidos: increment(deltaProd) });
      }
    }
  }

  await batch.commit();
}

$("sale-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("sale-error", "");
  const user = auth.currentUser;
  if (!user) return;
  const f = readSaleForm();
  if (!f.nome) return showError("sale-error", "Informe o nome do produto.");
  if (f.status !== "orcamento" && !(f.precoVenda > 0)) return showError("sale-error", "Informe o preço de venda (maior que zero). Se ainda é só orçamento, troque o status para Orçamento.");
  if (f.peso < 0 || f.horas < 0) return showError("sale-error", "Peso e tempo de impressão não podem ser negativos.");
  if (f.roloId && f.status !== "orcamento") {
    const rolo = state.estoque.find((r) => r.id === f.roloId);
    const editingAtual = state.editingSaleId ? state.vendas.find((v) => v.id === state.editingSaleId) : null;
    const jaBaixado = editingAtual && editingAtual.roloId === f.roloId ? stockDeduction(editingAtual) : 0;
    const disponivel = rolo ? num(rolo.restante) + jaBaixado : 0;
    const consumo = stockDeduction({ ...f, gramasConsumidos: calcular(f).gramasTotal });
    if (rolo && consumo > disponivel && !window.confirm(`Atenção: esta venda consome ${fmtNum(consumo)} g, mas o rolo "${rolo.nome}" tem só ${fmtNum(disponivel)} g restantes. O estoque vai ficar negativo. Registrar mesmo assim?`)) return;
  }
  const r = calcular(f);
  const editing = state.editingSaleId ? state.vendas.find((v) => v.id === state.editingSaleId) : null;

  const payload = {
    uid: user.uid,
    ...f,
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

  try {
    const batch = writeBatch(db);
    const ref = editing ? doc(db, COL_VENDAS, editing.id) : doc(collection(db, COL_VENDAS));
    if (editing) batch.update(ref, payload);
    else batch.set(ref, { ...payload, createdAt: serverTimestamp() });
    applyStockDeltas(batch, editing, { roloId: f.roloId, status: f.status, gramasConsumidos: r.gramasTotal });

    if (!editing && f.status !== "orcamento") {
      batch.set(DOC_METRICAS_PUBLICAS, { vendasRealizadas: increment(f.quantidade), atualizadoEm: serverTimestamp() }, { merge: true });
      if (f.produtoId && state.catalogo.some((p) => p.id === f.produtoId)) {
        batch.update(doc(db, COL_CATALOGO, f.produtoId), { vendidos: increment(f.quantidade) });
      }
    }

    await batch.commit();
    resetSaleFormState();
    toast(editing ? "Venda atualizada!" : "Venda registrada!");
  } catch (err) {
    showError("sale-error", err.message || "Falha ao salvar venda.");
  }
});

function getFilteredVendas() {
  const periodo = $("flt-periodo").value;
  const status = $("flt-status").value;
  const busca = $("flt-busca").value.trim().toLowerCase();
  const now = new Date();
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  return state.vendas.filter((v) => {
    if (periodo === "mes" && v._ms < startMonth) return false;
    if (periodo === "30d" && v._ms < Date.now() - 30 * 864e5) return false;
    if (periodo === "mes_passado") {
      const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
      if (v._ms < prevStart || v._ms >= startMonth) return false;
    }
    if (periodo === "ano" && v._ms < new Date(now.getFullYear(), 0, 1).getTime()) return false;
    if (periodo === "custom") {
      const de = $("flt-de").value ? new Date(`${$("flt-de").value}T00:00:00`).getTime() : -Infinity;
      const ate = $("flt-ate").value ? new Date(`${$("flt-ate").value}T23:59:59`).getTime() : Infinity;
      if (v._ms < de || v._ms > ate) return false;
    }
    if (status && v.status !== status) return false;
    if (busca && !`${v.nome} ${v.cliente}`.toLowerCase().includes(busca)) return false;
    return true;
  });
}

let monthlyChart = null;
let productsChart = null;
function renderVendas() {
  const list = getFilteredVendas();
  const efetivas = list.filter((v) => v.status !== "orcamento");
  const fat = efetivas.reduce((s, v) => s + num(v.receita), 0);
  const cst = efetivas.reduce((s, v) => s + num(v.custoTotal), 0);
  const luc = fat - cst;
  $("kpi-faturamento").textContent = fmtMoney(fat);
  $("kpi-custo").textContent = fmtMoney(cst);
  $("kpi-lucro").textContent = fmtMoney(luc);
  $("kpi-margem").textContent = fmtPct(fat > 0 ? (luc / fat) * 100 : 0);
  $("kpi-receber").textContent = fmtMoney(efetivas.filter((v) => v.status === "producao" || v.status === "entregue").reduce((s, v) => s + num(v.receita), 0));

  const size = Number($("page-size").value) || 10;
  const pages = Math.max(1, Math.ceil(list.length / size));
  state.page = Math.min(Math.max(1, state.page), pages);
  const slice = list.slice((state.page - 1) * size, state.page * size);

  $("sales-empty").hidden = slice.length > 0;
  $("sales-body").innerHTML = slice
    .map((v) => {
      const lucroItem = num(v.receita) - num(v.custoTotal);
      return `
        <tr>
          <td>${esc(fmtDateTime(v._ms))}</td>
          <td>${esc(v.nome)} ×${v.quantidade} <span class="muted small">${esc(v.cliente)}</span></td>
          <td>
            <select data-status-id="${esc(v.id)}">
              ${STATUS_LIST.map((s) => `<option value="${s}" ${s === v.status ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
            </select>
          </td>
          <td class="num">${fmtMoney(v.custoFilamento)}</td>
          <td class="num">${fmtMoney(v.custoEnergia)}</td>
          <td class="num">${fmtMoney(num(v.custoOutros) + num(v.custoTaxa))}</td>
          <td class="num">${fmtMoney(v.custoTotal)}</td>
          <td class="num">${fmtMoney(v.receita)}</td>
          <td class="num ${lucroItem >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroItem)}</td>
          <td class="row-actions">
            <button class="btn btn-ghost btn-sm" data-edit-sale="${esc(v.id)}">Editar</button>
            <button class="btn btn-ghost btn-sm" data-dup-sale="${esc(v.id)}">Duplicar</button>
            <button class="btn btn-danger btn-sm" data-del-sale="${esc(v.id)}">Excluir</button>
          </td>
        </tr>`;
    })
    .join("");
  $("page-info").textContent = `${list.length} registro(s) · Página ${state.page}/${pages}`;
  renderCharts(efetivas);
}

function renderCharts(efetivas) {
  if (!window.Chart) return;
  const meses = new Map();
  const prods = new Map();
  efetivas.forEach((v) => {
    const d = new Date(v._ms);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const m = meses.get(k) || { fat: 0, luc: 0 };
    m.fat += num(v.receita);
    m.luc += num(v.receita) - num(v.custoTotal);
    meses.set(k, m);
    prods.set(v.nome, (prods.get(v.nome) || 0) + (num(v.receita) - num(v.custoTotal)));
  });
  const mKeys = [...meses.keys()].sort().slice(-12);
  monthlyChart?.destroy();
  monthlyChart = new window.Chart($("chart-monthly"), {
    type: "bar",
    data: {
      labels: mKeys,
      datasets: [
        { label: "Faturamento", data: mKeys.map((k) => round2(meses.get(k).fat)), backgroundColor: "#6c8cff" },
        { label: "Lucro", data: mKeys.map((k) => round2(meses.get(k).luc)), backgroundColor: "#3ddc97" },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, animation: false },
  });
  const topProds = [...prods.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  productsChart?.destroy();
  productsChart = new window.Chart($("chart-products"), {
    type: "bar",
    data: {
      labels: topProds.map(([n]) => n),
      datasets: [{ label: "Lucro", data: topProds.map(([, v]) => round2(v)), backgroundColor: "#3ddc97" }],
    },
    options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false },
  });
}

$("sales-body")?.addEventListener("click", async (e) => {
  const sale = state.vendas.find((v) => v.id === (e.target.dataset.editSale || e.target.dataset.dupSale || e.target.dataset.delSale));
  if (!sale) return;
  if (e.target.dataset.editSale || e.target.dataset.dupSale) {
    const isEdit = Boolean(e.target.dataset.editSale);
    state.editingSaleId = isEdit ? sale.id : null;
    $("sale-edit-banner").hidden = !state.editingSaleId;
    if ($("sale-form-title")) $("sale-form-title").textContent = isEdit ? "Editando venda" : "Duplicando venda";
    if ($("sale-submit")) $("sale-submit").textContent = isEdit ? "Salvar alterações" : "Registrar venda";
    $("sale-product-select").value = sale.produtoId || "";
    $("sale-rolo-select").value = sale.roloId || "";
    $("sale-nome").value = sale.nome;
    $("sale-cliente").value = sale.cliente;
    $("sale-status").value = sale.status;
    $("sale-qtd").value = String(sale.quantidade);
    $("sale-peso").value = String(sale.peso);
    $("sale-horas").value = String(sale.horas);
    $("sale-rolo").value = String(sale.precoRolo ?? state.config.precoRolo);
    $("sale-perda").value = String(sale.perdaPct ?? state.config.perdaPct);
    $("sale-deprec").value = String(sale.deprecHora ?? state.config.deprecHora);
    $("sale-extras").value = String(sale.extras ?? state.config.extras);
    $("sale-maoobra").value = String(sale.maoObra ?? state.config.maoObra);
    $("sale-taxa").value = String(sale.taxaPct ?? state.config.taxaPct);
    $("sale-margem").value = String(sale.margemAlvo ?? state.config.margemAlvo);
    $("sale-preco").value = String(sale.precoVenda);
    updatePreview();
    switchTab("vendas");
  }
  if (e.target.dataset.delSale && window.confirm(`Excluir "${sale.nome}"?`)) {
    try {
      await deleteSaleWithReversal(sale);
      toast("Venda excluída, estoque devolvido e métricas estornadas.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.message}`, true);
    }
  }
});
$("sales-body")?.addEventListener("change", async (e) => {
  const id = e.target.dataset.statusId;
  const sale = state.vendas.find((v) => v.id === id);
  if (!sale) return;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, COL_VENDAS, id), { status: e.target.value, updatedAt: serverTimestamp() });
    applyStockDeltas(batch, sale, { ...sale, status: e.target.value });
    await batch.commit();
    toast("Status atualizado.");
  } catch (err) {
    toast(`Erro ao atualizar status: ${err.message}`, true);
  }
});

["flt-periodo", "flt-status", "flt-de", "flt-ate", "page-size"].forEach((id) => {
  $(id)?.addEventListener("change", () => {
    $("flt-custom").hidden = $("flt-periodo").value !== "custom";
    state.page = 1;
    renderVendas();
  });
});
$("flt-busca")?.addEventListener("input", () => {
  state.page = 1;
  renderVendas();
});
$("flt-clear")?.addEventListener("click", () => {
  $("flt-periodo").value = "todos";
  $("flt-status").value = "";
  $("flt-busca").value = "";
  $("flt-custom").hidden = true;
  renderVendas();
});
$("page-prev")?.addEventListener("click", () => {
  state.page = Math.max(1, state.page - 1);
  renderVendas();
});
$("page-next")?.addEventListener("click", () => {
  state.page += 1;
  renderVendas();
});

$("export-csv-btn")?.addEventListener("click", () => {
  const list = getFilteredVendas();
  if (!list.length) return toast("Sem dados para exportar.", true);
  const header = ["Data", "Produto", "Cliente", "Status", "Qtd", "Custo", "Receita", "Lucro"];
  const rows = list.map((v) => [fmtDateTime(v._ms), v.nome, v.cliente, v.status, v.quantidade, v.custoTotal, v.receita, v.receita - v.custoTotal].map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(";"));
  const blob = new Blob(["\uFEFF" + [header.join(";"), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "nucleo3d-vendas.csv";
  a.click();
});

// Estoque
function setStockEditMode(rolo) {
  state.editingStockId = rolo.id;
  if ($("stk-form-title")) $("stk-form-title").textContent = "Editando rolo";
  if ($("stk-submit")) $("stk-submit").textContent = "Atualizar rolo";
  $("stk-nome").value = rolo.nome;
  $("stk-material").value = rolo.material;
  $("stk-peso").value = String(rolo.pesoInicial);
  $("stk-preco").value = String(rolo.preco);
  $("stk-restante").value = String(rolo.restante);
  if ($("stk-cancel")) $("stk-cancel").hidden = false;
}

function clearStockEditMode() {
  state.editingStockId = null;
  if ($("stk-form-title")) $("stk-form-title").textContent = "Novo rolo";
  if ($("stk-submit")) $("stk-submit").textContent = "Salvar rolo";
  $("stock-form")?.reset();
  showError("stock-error", "");
  if ($("stk-cancel")) $("stk-cancel").hidden = true;
}

$("stk-cancel")?.addEventListener("click", clearStockEditMode);

$("stock-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("stock-error", "");
  const user = auth.currentUser;
  if (!user) return;
  const pesoInicial = readNum("stk-peso");
  const restanteRaw = $("stk-restante").value.trim();
  const payload = {
    uid: user.uid,
    nome: $("stk-nome").value.trim(),
    material: $("stk-material").value.trim(),
    pesoInicial,
    preco: readNum("stk-preco"),
    restante: restanteRaw === "" ? pesoInicial : readNum("stk-restante"),
  };
  if (!payload.nome || !payload.material) return showError("stock-error", "Preencha nome e material do rolo.");
  if (!(payload.pesoInicial > 0)) return showError("stock-error", "Informe o peso inicial do rolo (maior que zero).");
  if (payload.preco < 0) return showError("stock-error", "O preço do rolo não pode ser negativo.");
  if (payload.restante < 0) return showError("stock-error", "O restante não pode ser negativo. Se o rolo acabou, coloque 0.");
  if (payload.restante > payload.pesoInicial && !window.confirm("O restante está maior que o peso inicial do rolo. Salvar assim mesmo?")) return;
  try {
    if (state.editingStockId) {
      await updateDoc(doc(db, COL_ESTOQUE, state.editingStockId), payload);
      clearStockEditMode();
    } else {
      await addDoc(collection(db, COL_ESTOQUE), { ...payload, createdAt: serverTimestamp() });
      $("stock-form").reset();
    }
    toast("Rolo salvo!");
  } catch (err) {
    showError("stock-error", err.message || "Falha ao salvar rolo.");
  }
});
function renderEstoque() {
  if (!$("stock-grid")) return;
  $("stock-empty").hidden = state.estoque.length > 0;
  $("stock-grid").innerHTML = state.estoque
    .map((r) => {
      const pct = r.pesoInicial > 0 ? Math.max(0, Math.min(100, (r.restante / r.pesoInicial) * 100)) : 0;
      return `
        <article class="stock-card ${pct <= 20 ? "low" : ""}">
          <div class="stock-head"><h3>${esc(r.nome)}</h3><span class="pill">${esc(r.material)}</span></div>
          <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
          <div class="stock-meta"><span>${fmtNum(r.restante)} g / ${fmtNum(r.pesoInicial)} g</span><span>${fmtMoney((r.preco / Math.max(1, r.pesoInicial)) * 1000)}/kg</span></div>
          <div class="stock-actions">
            <button class="btn btn-secondary btn-sm" data-edit-stk="${esc(r.id)}">Editar</button>
            <button class="btn btn-danger btn-sm" data-del-stk="${esc(r.id)}">Excluir</button>
          </div>
        </article>`;
    })
    .join("");
}
$("stock-grid")?.addEventListener("click", async (e) => {
  const rolo = state.estoque.find((r) => r.id === (e.target.dataset.editStk || e.target.dataset.delStk));
  if (!rolo) return;
  if (e.target.dataset.editStk) setStockEditMode(rolo);
  if (e.target.dataset.delStk && window.confirm(`Excluir rolo "${rolo.nome}"?`)) {
    try {
      await deleteDoc(doc(db, COL_ESTOQUE, rolo.id));
      toast("Rolo removido.");
    } catch (err) {
      toast(`Erro ao remover rolo: ${err.message}`, true);
    }
  }
});


// Backup completo (só ADM logado): baixa JSON com os dados da loja
$("export-tudo-btn")?.addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) return toast("Entre na Área ADM para exportar o backup.", true);
  const btn = $("export-tudo-btn");
  btn.disabled = true;
  const falhas = [];
  const serializar = (v) => {
    if (v && typeof v.toDate === "function") return v.toDate().toISOString();
    if (Array.isArray(v)) return v.map(serializar);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serializar(x)]));
    return v;
  };
  const buscar = async (nome, promessa) => {
    try { return await promessa; } catch (err) { falhas.push(nome); return null; }
  };
  const docsDe = async (q) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...serializar(d.data()) }));
  try {
    const backup = {
      loja: "Núcleo 3D",
      exportadoEm: new Date().toISOString(),
      produtos: await buscar("produtos", docsDe(collection(db, COL_CATALOGO))),
      vendas: await buscar("vendas", docsDe(query(collection(db, COL_VENDAS), where("uid", "==", user.uid)))),
      estoque: await buscar("estoque", docsDe(query(collection(db, COL_ESTOQUE), where("uid", "==", user.uid)))),
      configuracoes: await buscar("configurações", getDoc(doc(db, COL_CONFIG, user.uid)).then((d) => (d.exists() ? serializar(d.data()) : null))),
      avaliacoes: await buscar("avaliações", docsDe(collection(db, "avaliacoes_3d"))),
      statusEncomendas: await buscar("status de encomendas", docsDe(collection(db, "encomendas_status"))),
      pedidosSolicitacoes: await buscar("solicitações de pedido", docsDe(collection(db, COL_PEDIDOS))),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nucleo3d-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast(falhas.length ? `Backup baixado, mas sem: ${falhas.join(", ")} (permissão/regras do Firebase).` : "Backup completo baixado!", falhas.length > 0);
  } catch (err) {
    toast(`Erro ao gerar backup: ${err.message}`, true);
  } finally {
    btn.disabled = false;
  }
});

// PWA
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("SW.js").catch(() => {}));
}
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if ($("install-btn")) $("install-btn").hidden = false;
});
$("install-btn")?.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $("install-btn").hidden = true;
});

startPublicListeners();
startPublicMetricsListener();
trackVisitOncePerSession();
applyStoreInfo();
renderCart();
updatePreview();
