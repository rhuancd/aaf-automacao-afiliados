const byId = (id) => document.getElementById(id);
const toast = byId('toast');
let toastTimer;

const savedTheme = localStorage.getItem('aaf-theme') || 'light';
document.documentElement.dataset.theme = savedTheme;

function updateThemeButton() {
  const light = document.documentElement.dataset.theme === 'light';
  byId('themeToggle').textContent = light ? 'Tema escuro' : 'Tema claro';
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('aaf-theme', next);
  updateThemeButton();
}

function showToast(message, error = false) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.className = `toast visible${error ? ' error' : ''}`;
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3500);
}

function formatTime(value) {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function renderActivity(items) {
  const container = byId('activityList');
  if (!items.length) {
    container.innerHTML = '<div class="empty-state">Inicie a automação para acompanhar as atividades.</div>';
    return;
  }
  container.replaceChildren(...items.map((item) => {
    const row = document.createElement('div');
    row.className = `activity-row ${item.type}`;
    const dot = document.createElement('span'); dot.className = 'dot';
    const message = document.createElement('span'); message.textContent = item.message;
    const time = document.createElement('time'); time.textContent = formatTime(item.at);
    row.append(dot, message, time);
    return row;
  }));
}

function renderProducts(products) {
  const rail = byId('productRail');
  if (!products.length) {
    rail.innerHTML = '<div class="empty-state">A fila está vazia. Faça uma nova coleta para preencher esta vitrine.</div>';
    byId('heroImage').removeAttribute('src');
    byId('heroTitle').textContent = 'Fila aguardando novas ofertas';
    return;
  }
  const first = products[0];
  byId('heroImage').src = first.imageUrl;
  byId('heroTitle').textContent = first.title;
  rail.replaceChildren(...products.map((product) => {
    const card = document.createElement('article'); card.className = 'product-card';
    const media = document.createElement('div'); media.className = 'product-image';
    const image = document.createElement('img'); image.src = product.imageUrl; image.alt = product.title; image.loading = 'lazy';
    const info = document.createElement('div'); info.className = 'product-info';
    const title = document.createElement('strong'); title.textContent = product.title;
    const summary = document.createElement('small'); summary.textContent = product.summary || 'Produto pronto para publicação.';
    media.append(image); info.append(title, summary); card.append(media, info);
    return card;
  }));
}

async function refresh() {
  try {
    const response = await fetch('/api/status');
    const data = await response.json();
    byId('todayCount').textContent = data.today;
    byId('dailyLimit').textContent = `de ${data.limit} planejadas`;
    byId('queueCount').textContent = data.queue;
    byId('collectedCount').textContent = `${data.collected} coletados no histórico`;
    byId('delayCount').textContent = `${data.schedule.delay} min`;
    byId('scheduleText').textContent = `${String(data.schedule.start).padStart(2,'0')}h–${String(data.schedule.end).padStart(2,'0')}h`;
    byId('partialCount').textContent = data.partial;
    byId('facebookCount').textContent = data.platforms.facebook;
    byId('instagramCount').textContent = data.platforms.instagram;
    byId('telegramCount').textContent = data.platforms.telegram;
    renderProducts(data.featured || []);
    const pill = byId('statusPill');
    pill.classList.toggle('running', data.running);
    pill.querySelector('b').textContent = data.running ? 'Automação ativa' : 'Automação parada';
    byId('startButton').disabled = data.running;
    byId('stopButton').disabled = !data.running;
    renderActivity(data.activity);
  } catch {
    showToast('Não foi possível atualizar o painel.', true);
  }
}

async function action(path) {
  try {
    const response = await fetch(path, { method: 'POST' });
    const data = await response.json();
    showToast(data.message, !response.ok);
    await refresh();
  } catch {
    showToast('A ação não pôde ser concluída.', true);
  }
}

byId('startButton').addEventListener('click', () => action('/api/start'));
byId('stopButton').addEventListener('click', () => action('/api/stop'));
byId('collectButton').addEventListener('click', () => action('/api/collect'));
byId('sendButton').addEventListener('click', () => action('/api/send-next'));
byId('refreshButton').addEventListener('click', refresh);
byId('themeToggle').addEventListener('click', toggleTheme);
updateThemeButton();
refresh();
setInterval(refresh, 5000);
