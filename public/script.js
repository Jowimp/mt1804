const API_URL = '/api';

let state = {
  memory: Array(16).fill(null).map(() => Array(8).fill(0)),
  pc: 0,
  executedPc: 0,
  registers: { R0: 0, R1: 0, R2: 0, R3: 0, R4: 0, R5: 0, Q: 0 },
  flags: { Z: 0, F3: 0, OVR: 0, C4: 0 },
  outputY: 0,
  mode: 'LOAD',
  stepMode: true
};

const demoActions = {
  0: "Загрузка → R4", 
  1: "Загрузка → R2",
  2: "Операция Low → R4", 
  3: "Загрузка → R5",
  4: "Загрузка → R1",
  5: "Операция High → R5",
  6: "Вывод R4 (Y)",
  7: "Вывод R5 (Y), конец"
};

// Состояние генератора SA14: 'internal' | 'external'
let generatorMode = 'internal';
let autoTimer = null;
let autoBusy = false;

// ---------- НАСТРОЙКИ ----------
const SETTINGS_KEY = 'mt1804_settings';
let settings = {
  soundEnabled: true,
  volume: 40,
  theme: 'dark',
  brightness: 100
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (saved) settings = { ...settings, ...saved };
  } catch (e) { /* ignore */ }
  applySettings();
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function applySettings() {
  document.body.classList.toggle('light-theme', settings.theme === 'light');
  const themeBtn = document.getElementById('btn-toggle-theme');
  if (themeBtn) themeBtn.textContent = settings.theme === 'light' ? 'Тёмная' : 'Светлая';
  document.body.style.filter = `brightness(${settings.brightness / 100})`;
  
  const soundChk = document.getElementById('set-sound');
  if (soundChk) soundChk.checked = settings.soundEnabled;
  const vol = document.getElementById('set-volume');
  if (vol) vol.value = settings.volume;
  const volVal = document.getElementById('set-volume-val');
  if (volVal) volVal.textContent = settings.volume + '%';
  const br = document.getElementById('set-brightness');
  if (br) br.value = settings.brightness;
  const brVal = document.getElementById('set-brightness-val');
  if (brVal) brVal.textContent = settings.brightness + '%';
}

// ---------- ЗВУК ----------
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return audioCtx;
}

function playSound(type = 'click') {
  if (!settings.soundEnabled) return;
  try {
    const baseGain = (settings.volume / 100) * 0.05;
    if (baseGain <= 0) return;
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;

    if (type === 'click') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.04);
      gain.gain.setValueAtTime(baseGain, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (type === 'toggle') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(500, now);
      osc.frequency.exponentialRampToValueAtTime(700, now + 0.03);
      gain.gain.setValueAtTime(baseGain, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === 'step') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.05);
      gain.gain.setValueAtTime(baseGain * 1.2, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  } catch (e) { /* звук недоступен */ }
}

// ---------- ВСПОМОГАТЕЛЬНЫЕ ----------
function getSwitchVal(bits) {
  let val = 0;
  bits.forEach((id, i) => {
    const el = document.getElementById(id);
    if (el && el.checked) val |= (1 << i);
  });
  return val;
}

function setLeds(prefix, value) {
  for (let i = 0; i < 4; i++) {
    const bit = (value >> i) & 1;
    const led = document.getElementById(`led-${prefix}-${i}`);
    if (led) led.classList.toggle('on', bit === 1);
  }
}

async function fetchState() {
  try {
    const res = await fetch(`${API_URL}/state`);
    state = await res.json();
    updateUI();
  } catch (e) { console.error(e); }
}

async function apiCall(endpoint, method = 'POST', body = null) {
  try {
    const res = await fetch(`${API_URL}${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : null
    });
    const data = await res.json();
    if (data.state) {
      state = data.state;
      updateUI();
    }
  } catch (e) { console.error(e); }
}

// ---------- АВТОМАТИЧЕСКИЙ РЕЖИМ ----------
function getAutoDelay() {
  // Реальные 1 МГц / 2 МГц визуально не воспроизвести.
  // Для наглядности: ВНУТР. — 700 мс, ВНЕШН. — 350 мс.
  return generatorMode === 'external' ? 350 : 700;
}

function updateStartButton() {
  const btn = document.getElementById('btn-start');
  if (!btn) return;
  const running = state.mode === 'RUN' && state.stepMode === false && autoTimer !== null;
  btn.title = running
    ? 'Остановить автоматическое выполнение'
    : 'Пуск / выполнить шаг';
}

function stopAutoRun() {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  autoBusy = false;
  updateStartButton();
}

async function autoTick() {
  if (autoBusy) return;
  if (state.mode !== 'RUN' || state.stepMode !== false) {
    stopAutoRun();
    return;
  }
  autoBusy = true;
  try {
    await apiCall('/step');
  } finally {
    autoBusy = false;
  }
}

function startAutoRun() {
  stopAutoRun();
  if (state.mode !== 'RUN' || state.stepMode !== false) return;
  autoTimer = setInterval(autoTick, getAutoDelay());
  updateStartButton();
}

function setGeneratorMode(mode) {
  generatorMode = mode;
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = setInterval(autoTick, getAutoDelay());
  }
  syncControlButtons();
}

function syncControlButtons() {
  document.getElementById('sa12-load')?.classList.toggle('active', state.mode === 'LOAD');
  document.getElementById('sa12-run')?.classList.toggle('active', state.mode === 'RUN');

  document.getElementById('sa13-step')?.classList.toggle('active', state.stepMode !== false);
  document.getElementById('sa13-auto')?.classList.toggle('active', state.stepMode === false);

  document.getElementById('sa14-int')?.classList.toggle('active', generatorMode === 'internal');
  document.getElementById('sa14-ext')?.classList.toggle('active', generatorMode === 'external');

  updateStartButton();
}

function updateResult() {
  const high = state.registers.R5 || 0;
  const low = state.registers.R4 || 0;
  const fullBin = (high << 4) | low;
  
  const isNegative = (fullBin & 0x80) !== 0;
  const signedVal = isNegative ? fullBin - 256 : fullBin;
  
  document.getElementById('result-bin').textContent = fullBin.toString(2).padStart(8, '0');
  document.getElementById('result-dec').innerHTML = isNegative 
    ? `<span style="color:#ff5555">${signedVal}</span> <span style="font-size:0.8em;color:#888">(беззнак: ${fullBin})</span>` 
    : `${fullBin}`;
}

function updateUI() {
  const tbody = document.getElementById('memory-body');
  if (tbody) {
    tbody.innerHTML = '';
    for (let addr = 0; addr < 16; addr++) {
      const tr = document.createElement('tr');
      if (addr === (state.executedPc !== undefined ? state.executedPc : state.pc)) {
        tr.classList.add('active-row');
      }
      let actionText = demoActions[addr] || "";
      let rowHtml = `<td>${addr.toString(2).padStart(4, '0')}</td>`;
      if (state.memory[addr]) {
        for (let t = 0; t < 8; t++) {
          rowHtml += `<td>${state.memory[addr][t].toString(2).padStart(4, '0')}</td>`;
        }
      } else {
        for (let t = 0; t < 8; t++) rowHtml += `<td>0000</td>`;
      }
      rowHtml += `<td>${actionText}</td>`;
      tr.innerHTML = rowHtml;
      tbody.appendChild(tr);
    }
  }

  for (let i = 0; i <= 5; i++) {
    const regEl = document.getElementById(`reg-r${i}`);
    if (regEl) {
      regEl.textContent = (state.registers[`R${i}`] || 0).toString(2).padStart(4, '0');
    }
  }

  updateResult();

  const muxVal = getSwitchVal(['sa1', 'sa2', 'sa3']);
  const addrVal = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);

  let dataLedValue = 0;
  if (muxVal === 0) {
    dataLedValue = state.pc;
  } else if (muxVal === 1) {
    dataLedValue = state.outputY;
  } else if (muxVal === 2) {
    dataLedValue = (state.flags.C4 << 3) | (state.flags.OVR << 2) | (state.flags.F3 << 1) | state.flags.Z;
  }
  setLeds('data', dataLedValue);

  const currentMC = state.memory[state.executedPc] || [0,0,0,0,0,0,0,0];
  setLeds('mc', currentMC[muxVal]);

  const currentReadAddr = (state.mode === 'RUN') ? state.pc : addrVal;
  const memoryMC = state.memory[currentReadAddr] || [0,0,0,0,0,0,0,0];
  setLeds('mem', memoryMC[muxVal]);

  syncControlButtons();
}

// ---------- МОДАЛКИ ----------
function openModal(id) {
  document.getElementById(id)?.classList.add('open');
}
function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
}

// ---------- ИНИЦИАЛИЗАЦИЯ ----------
document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  fetchState();

  // Открытие/закрытие модалок
  document.getElementById('btn-open-instructions')?.addEventListener('click', () => {
    playSound('click');
    openModal('modal-instructions');
  });
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    playSound('click');
    openModal('modal-settings');
  });

  document.querySelectorAll('.modal-close').forEach(btn => {
    btn.addEventListener('click', () => {
      playSound('click');
      closeModal(btn.dataset.close);
    });
  });

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal(overlay.id);
    });
  });

  // Вкладки инструкции
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playSound('click');
      const container = btn.closest('.modal-body');
      container.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      container.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      container.querySelector('#' + btn.dataset.tab)?.classList.add('active');
    });
  });

  // Глобальный звук для кнопок
  document.addEventListener('click', (e) => {
    if (e.target.closest('.tab-btn, .modal-close, .icon-btn')) return;
    if (e.target.closest('button')) playSound('click');
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches('input[type="checkbox"]')) playSound('toggle');
  });

  // Настройки
  document.getElementById('set-sound')?.addEventListener('change', (e) => {
    settings.soundEnabled = e.target.checked;
    saveSettings();
    applySettings();
  });
  document.getElementById('set-volume')?.addEventListener('input', (e) => {
    settings.volume = parseInt(e.target.value, 10);
    saveSettings();
    applySettings();
  });
  document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    saveSettings();
    applySettings();
  });
  document.getElementById('set-brightness')?.addEventListener('input', (e) => {
    settings.brightness = parseInt(e.target.value, 10);
    saveSettings();
    applySettings();
  });

  // Тумблеры
  ['sa1','sa2','sa3','sa4','sa5','sa6','sa7','sa8','sa9','sa10','sa11'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', updateUI);
  });

  // Режим SA12
  document.getElementById('sa12-load')?.addEventListener('click', () => {
    stopAutoRun();
    apiCall('/mode', 'POST', { mode: 'LOAD' });
  });
  document.getElementById('sa12-run')?.addEventListener('click', () => {
    apiCall('/mode', 'POST', { mode: 'RUN' });
  });

  // Синхронизация SA13
  document.getElementById('sa13-step')?.addEventListener('click', async () => {
    stopAutoRun();
    await apiCall('/stepmode', 'POST', { stepMode: true });
    syncControlButtons();
  });
  document.getElementById('sa13-auto')?.addEventListener('click', async () => {
    stopAutoRun();
    await apiCall('/stepmode', 'POST', { stepMode: false });
    syncControlButtons();
  });

  // Генератор SA14
  document.getElementById('sa14-int')?.addEventListener('click', () => {
    setGeneratorMode('internal');
  });
  document.getElementById('sa14-ext')?.addEventListener('click', () => {
    setGeneratorMode('external');
  });

  // Загрузка тетрады (SB1)
  document.getElementById('btn-load')?.addEventListener('click', () => {
    if (state.mode !== 'LOAD') return alert('Переключите режим в ЗАГРУЗКА');
    const address = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);
    const tetrad = getSwitchVal(['sa1', 'sa2', 'sa3']);
    const value = getSwitchVal(['sa4', 'sa5', 'sa6', 'sa7']);
    apiCall('/load', 'POST', { address, tetrad, value });
  });

  // Пуск (SB2)
  document.getElementById('btn-start')?.addEventListener('click', () => {
    playSound('step');

    if (state.mode === 'LOAD') {
      const addr = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);
      stopAutoRun();
      alert(`Начальная установка выполнена! Программа будет выполняться с адреса ${addr.toString(2).padStart(4, '0')}`);
      apiCall('/init-pc', 'POST', { pc: addr });
      return;
    }

    if (state.mode === 'RUN') {
      if (state.stepMode) {
        // ШАГ: одна микрокоманда на нажатие
        stopAutoRun();
        apiCall('/step');
      } else {
        // АВТОМАТ: первое нажатие — старт, повторное — стоп
        if (autoTimer) {
          stopAutoRun();
        } else {
          startAutoRun();
        }
      }
    }
  });

  // Калькулятор
  document.getElementById('btn-custom-calc')?.addEventListener('click', async () => {
    stopAutoRun();

    const num1 = parseInt(document.getElementById('calc-num1').value, 10);
    const op = document.getElementById('calc-op').value;
    const isUnary = (op === '~' || op === '*2');
    const num2 = isUnary ? 0 : parseInt(document.getElementById('calc-num2').value, 10);

    if (isNaN(num1)) return alert('Введите корректное первое число');
    if (!isUnary && isNaN(num2)) return alert('Введите корректное второе число');

    try {
      const res = await fetch(`${API_URL}/load-custom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ num1, num2, op })
      });
      const data = await res.json();
      if (!res.ok) {
        return alert(data.error || 'Ошибка загрузки');
      }
      if (data.state) {
        state = data.state;
        updateUI();
      }
    } catch (e) {
      alert('Ошибка соединения с сервером');
      console.error(e);
    }
  });

  // Сброс
  document.getElementById('btn-reset')?.addEventListener('click', () => {
    stopAutoRun();
    apiCall('/reset');
  });

  // Остановить автомат при закрытии страницы
  window.addEventListener('beforeunload', stopAutoRun);
});
